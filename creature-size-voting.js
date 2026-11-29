(() => {
  'use strict';
  const repo = 'djorchard/thats-my-egg-wiki';
  const issue = 1;
  const issueURL = `https://github.com/${repo}/issues/${issue}#new_comment_field`;
  const resultsURL = `https://api.github.com/repos/${repo}/contents/scores.json?ref=size-review-results`;
  const interval = 75000;
  let latest = null;
  let request = null;
  let lastAttempt = 0;
  let nextAllowed = 0;
  let sequence = 0;
  const panels = new Set();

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
  function deliver() {
    for (const panel of panels) panel.render(latest);
  }
  function fetchResults(manual = false) {
    if (request) return request;
    const now = Date.now();
    if (now < nextAllowed || now - lastAttempt < (manual ? 10000 : interval - 500)) return;
    lastAttempt = now;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12000);
    request = (async () => {
      try {
        const response = await fetch(resultsURL, {
          headers: {Accept: 'application/vnd.github.raw+json'}, cache: 'no-cache', signal: controller.signal,
        });
        if (!response.ok) {
          if (response.status === 403 || response.status === 429) {
            const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
            const retry = Number(response.headers.get('retry-after')) * 1000;
            nextAllowed = Math.max(now + interval, reset, now + retry);
          }
          throw new Error('Shared results are temporarily unavailable.');
        }
        const data = await response.json();
        if (data.format !== 1 || data.issue !== issue || !data.scores || typeof data.scores !== 'object') {
          throw new Error('Unexpected shared results format.');
        }
        latest = {data, fetched: Date.now(), stale: false};
      } catch {
        latest = {data: latest?.data, fetched: latest?.fetched, stale: true};
      } finally {
        clearTimeout(deadline);
        request = null;
        deliver();
      }
    })();
    return request;
  }

  function mount({root, creatureId, revision, labels, onScore}) {
    if (!(root instanceof HTMLElement) || typeof creatureId !== 'string' || !creatureId ||
        creatureId.length > 96 || /[\x00-\x1f\x7f]/.test(creatureId) ||
        !/^[a-f0-9]{64}$/.test(revision) || !Array.isArray(labels) || labels.length !== 7) {
      throw new Error('A named creature, exact preview SHA-256, and seven score labels are required');
    }
    const name = 'size-score-' + (++sequence);
    const box = element('section');
    box.className = 'size-review-voting';
    const form = element('fieldset');
    form.append(element('legend', "How does this creature's size feel?"));
    const choiceList = element('div');
    choiceList.className = 'size-vote-options';
    let selected;
    const inputs = labels.map((label, i) => {
      const value = i - 3;
      const input = element('input');
      input.type = 'radio';
      input.name = name;
      input.value = value;
      input.addEventListener('change', () => { selected = value; buildBallot(); });
      const option = element('label');
      option.append(input, document.createTextNode(' ' + label + ' (' + signed(value) + ')'));
      choiceList.append(option);
      return input;
    });
    form.append(choiceList);
    const instructions = element('p', 'Choose a score, copy the ballot and submit it as a GitHub comment using your team account. Return here for the results. Each team member gets one vote per preview and can change it. GitHub usernames and comments are public.');
    const actions = element('div');
    actions.className = 'size-vote-actions';
    const submit = element('a', 'Copy vote and open GitHub');
    submit.target = '_blank';
    submit.rel = 'noopener noreferrer';
    const withdraw = element('button', 'Prepare withdrawal');
    withdraw.type = 'button';
    const message = element('p');
    message.setAttribute('role', 'status');
    const fallback = element('details');
    fallback.append(element('summary', 'Copy the ballot manually'));
    const ballot = element('textarea');
    ballot.readOnly = true;
    ballot.setAttribute('aria-label', 'Ballot to paste into GitHub');
    const open = element('a', 'Open the team ballot on GitHub');
    open.href = issueURL;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    fallback.append(ballot, open);
    function buildBallot() {
      ballot.value = selected === undefined ? '' : 'TME-SIZE-VOTE ' + JSON.stringify({creature: creatureId, revision, score: selected});
      if (ballot.value) submit.href = issueURL;
      else submit.removeAttribute('href');
      submit.setAttribute('aria-disabled', String(!ballot.value));
      submit.textContent = selected === null ? 'Copy withdrawal and open GitHub' : 'Copy vote and open GitHub';
      message.textContent = '';
    }
    submit.addEventListener('click', event => {
      if (!ballot.value) {
        event.preventDefault();
        message.textContent = 'Choose a score first.';
        return;
      }
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(ballot.value).then(() => {
          message.textContent = 'Ballot copied. Paste it into the GitHub comment, then submit.';
        }).catch(manualCopy);
      } else manualCopy();
    });
    function manualCopy() {
      fallback.open = true;
      ballot.focus();
      ballot.select();
      message.textContent = 'Copy the selected ballot manually and paste it into the GitHub comment.';
    }
    withdraw.addEventListener('click', () => {
      selected = null;
      for (const input of inputs) input.checked = false;
      buildBallot();
      message.textContent = 'Submit the withdrawal on GitHub to remove your current vote.';
    });
    buildBallot();
    actions.append(submit, withdraw);
    form.append(instructions, actions, message, fallback);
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
    refresh.addEventListener('click', () => fetchResults(true));
    board.append(summary, table, refresh, status);
    box.append(form, board);
    root.replaceChildren(box);
    let previous;
    const panel = {render(snapshot) {
      if (!snapshot?.data) {
        for (const cell of cells) cell.textContent = '…';
        summary.textContent = snapshot?.stale ? 'Shared results are temporarily unavailable.' : 'Loading shared results…';
        return;
      }
      const scores = snapshot.data.scores;
      const records = Object.hasOwn(scores, creatureId) ? scores[creatureId] : null;
      const counts = records && Object.hasOwn(records, revision) ? records[revision] : [0, 0, 0, 0, 0, 0, 0];
      const result = summarize(counts);
      cells.forEach((cell, i) => { cell.textContent = String(counts[i]); });
      const target = number.format(result.multiplier * 100);
      summary.textContent = result.count
        ? `${result.count} ${result.count === 1 ? 'vote' : 'votes'} · Average ${signed(result.average)} · Suggested dimensions ${target}% of this preview.`
        : 'No team votes for this preview yet. Average pending. Suggested dimensions are 100% until the first vote.';
      status.textContent = (snapshot.stale ? ' Showing the last available count from ' : ' Checked ') +
        new Date(snapshot.fetched).toLocaleTimeString() + '. Updates after GitHub processes a ballot.';
      const signature = counts.join(',');
      if (signature !== previous) {
        previous = signature;
        if (typeof onScore === 'function') onScore(result);
      }
    }};
    panels.add(panel);
    panel.render(latest);
    if (!document.hidden) fetchResults();
    const poll = setInterval(() => { if (!document.hidden) fetchResults(); }, interval);
    const resume = () => { if (!document.hidden) fetchResults(true); };
    document.addEventListener('visibilitychange', resume);
    return {destroy() {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', resume);
      panels.delete(panel);
      box.remove();
    }};
  }
  window.SizeReviewVotes = {mount};
})();
