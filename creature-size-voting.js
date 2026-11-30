(() => {
  'use strict';
  const api = 'https://thats-my-egg-size-votes.djorchard-eggs.workers.dev/votes';
  const cookieName = 'tme_size_voter';
  const interval = 75000;
  let sequence = 0;

  function browserId() {
    const read = () => document.cookie.split('; ').find(pair => pair.startsWith(cookieName + '='))?.split('=')[1];
    try {
      const current = read();
      if (current) return current;
      const id = crypto.randomUUID();
      const path = new URL('.', location.href).pathname;
      document.cookie = cookieName + '=' + id + '; Max-Age=31536000; Path=' + path + '; SameSite=Lax; Secure';
      return read();
    } catch {
      return undefined;
    }
  }

  function suggestedScale(score) {
    return 2 ** (-score / 3);
  }

  function summarize(counts) {
    if (!Array.isArray(counts) || counts.length !== 7 ||
        counts.some(value => !Number.isSafeInteger(value) || value < 0)) {
      throw new Error('Invalid shared vote counts');
    }
    const count = counts.reduce((sum, value) => sum + value, 0);
    const average = count ? counts.reduce((sum, value, i) => sum + value * (i - 3), 0) / count : null;
    return {count, average, multiplier: count ? suggestedScale(average) : 1};
  }

  const number = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
  function signed(value) {
    return (value > 0 ? '+' : '') + number.format(value);
  }
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function mount({root, creatureId, revision, labels, onScore}) {
    if (!(root instanceof HTMLElement) || typeof creatureId !== 'string' || !creatureId ||
        creatureId.length > 96 || /[\x00-\x1f\x7f]/.test(creatureId) ||
        !/^[a-f0-9]{64}$/.test(revision) || !Array.isArray(labels) || labels.length !== 7) {
      throw new Error('A named creature, exact preview SHA-256, and seven score labels are required');
    }
    const name = 'size-score-' + (++sequence);
    const url = api + '?' + new URLSearchParams({creature: creatureId, revision});
    const voter = browserId();
    let selected;
    let saved = null;
    let saving = false;
    let reading = false;
    let destroyed = false;
    let latestRead = 0;
    const box = element('section');
    box.className = 'size-review-voting';
    const form = element('fieldset');
    form.append(element('legend', "How does this creature's size feel?"));
    const choiceList = element('div');
    choiceList.className = 'size-vote-options';
    const inputs = labels.map((label, i) => {
      const value = i - 3;
      const input = element('input');
      input.type = 'radio';
      input.name = name;
      input.value = value;
      input.addEventListener('change', () => { selected = value; updateControls(); });
      const option = element('label');
      option.append(input, document.createTextNode(' ' + label + ' (' + signed(value) + ')'));
      choiceList.append(option);
      return input;
    });
    form.append(choiceList);
    const instructions = element('p', 'Choose a size and submit one vote per browser for this preview.');
    const actions = element('div');
    actions.className = 'size-vote-actions';
    const submit = element('button', 'Submit vote');
    submit.type = 'button';
    const message = element('p');
    message.setAttribute('role', 'status');
    function updateControls() {
      const locked = !voter || saving || saved !== null;
      for (const input of inputs) input.disabled = locked;
      submit.disabled = locked || selected === undefined;
      submit.textContent = saved !== null ? 'Vote submitted' : saving ? 'Submitting…' : 'Submit vote';
    }
    if (!voter) message.textContent = 'Enable cookies on the wiki to vote.';
    updateControls();
    actions.append(submit);
    form.append(instructions, actions, message);
    const board = element('section');
    board.className = 'size-vote-results';
    board.append(element('h3', 'Team votes'));
    const summary = element('p', 'Loading shared results…');
    summary.setAttribute('aria-live', 'polite');
    const table = element('table');
    table.setAttribute('aria-label', 'Team votes for this exact preview');
    const head = table.createTHead().insertRow();
    for (const caption of ['Option', 'Score', 'Target size', 'Votes']) {
      const th = element('th', caption);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    const cells = labels.map((label, i) => {
      const row = body.insertRow();
      const th = element('th', label);
      th.scope = 'row';
      row.append(th);
      row.insertCell().textContent = signed(i - 3);
      row.insertCell().textContent = number.format(suggestedScale(i - 3) * 100) + '%';
      return row.insertCell();
    });
    const status = element('span');
    const refresh = element('button', 'Refresh votes');
    refresh.type = 'button';
    refresh.addEventListener('click', fetchResults);
    board.append(summary, table, refresh, status);
    box.append(form, board);
    root.replaceChildren(box);
    let previous;
    for (const cell of cells) cell.textContent = '…';
    function render({counts, myScore, accepted}) {
      const result = summarize(counts);
      if (myScore !== null && (!Number.isInteger(myScore) || myScore < -3 || myScore > 3)) {
        throw new Error('Invalid saved score.');
      }
      if (myScore !== null) {
        saved = myScore;
        inputs[myScore + 3].checked = true;
        message.textContent = accepted ? 'Your vote was counted.' : 'This browser has already voted for this preview.';
      }
      updateControls();
      cells.forEach((cell, i) => { cell.textContent = String(counts[i]); });
      const target = number.format(result.multiplier * 100);
      summary.textContent = result.count
        ? `${result.count} ${result.count === 1 ? 'vote' : 'votes'} · Average ${signed(result.average)} · Suggested dimensions ${target}% of this preview.`
        : 'No team votes for this preview yet. Average pending. Suggested dimensions are 100% until the first vote.';
      status.textContent = ' Checked ' + new Date().toLocaleTimeString() + '.';
      const signature = counts.join(',');
      if (signature !== previous) {
        previous = signature;
        if (typeof onScore === 'function') onScore(result);
      }
    }
    async function load(body) {
      const currentVoter = browserId();
      const headers = currentVoter ? {'X-Size-Voter': currentVoter} : {};
      const response = await fetch(url, {method: body === undefined ? 'GET' : 'POST',
        headers, body, cache: 'no-store', signal: AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error('Vote service unavailable.');
      return response.json();
    }
    async function fetchResults() {
      if (reading || saving || destroyed) return;
      reading = true;
      const attempt = ++latestRead;
      try {
        const data = await load();
        if (!destroyed && attempt === latestRead) render(data);
      } catch {
        if (!destroyed && attempt === latestRead) {
          if (previous === undefined) summary.textContent = 'Shared results are temporarily unavailable.';
          else status.textContent = ' Showing the last available count.';
        }
      } finally {
        reading = false;
      }
    }
    submit.addEventListener('click', async () => {
      if (submit.disabled) return;
      saving = true;
      ++latestRead;
      updateControls();
      message.textContent = '';
      try {
        const data = await load(String(selected));
        if (!destroyed) render(data);
      } catch {
        if (!destroyed) message.textContent = 'Could not confirm your vote. Submit again to check.';
      } finally {
        saving = false;
        updateControls();
      }
    });
    if (!document.hidden) fetchResults();
    const poll = setInterval(() => { if (!document.hidden) fetchResults(); }, interval);
    const resume = () => { if (!document.hidden) fetchResults(); };
    document.addEventListener('visibilitychange', resume);
    return {destroy() {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', resume);
      destroyed = true;
      box.remove();
    }};
  }
  window.SizeReviewVotes = {mount};
})();
