(() => {
  "use strict";
  const byId = key => document.getElementById("size-" + key);
  const biome = byId("biome"), creature = byId("creature"), stage = byId("stage");
  const animal = byId("animal"), player = byId("player"), proposed = byId("suggested");
  const playerLabel = byId("player-label"), animalLabel = byId("animal-label"), proposedLabel = byId("suggested-label");
  const choices = ["Way too small", "Too small", "Small", "Just right", "Big", "Too big", "Way too big"];
  const fmt = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});
  let dataset, rows = [], row, activeArt, ballot, sequence = 0, viewRequest = 0, visible = false, suggested = null;

  function showStatus(message) {
    byId("state").textContent = message;
    byId("state").hidden = !message;
  }
  function facts(items) {
    const nodes = items.map(([label, value]) => {
      const pair = document.createElement("div"), term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value;
      pair.append(term, detail);
      return pair;
    });
    byId("facts").replaceChildren(...nodes);
  }
  function position() {
    if (!visible || !stage.clientWidth) return;
    const width = stage.clientWidth, height = stage.clientHeight;
    const left = 40, right = 12, gap = Math.min(22, width * .045), ground = height - 43;
    const ph = dataset.player.heightStuds, ch = row.heightStuds;
    const pw = ph * dataset.player.aspect, cw = ch * activeArt.aspect;
    const subjects = [
      {image:player, label:playerLabel, height:ph, width:pw, labelWidth:42},
      {image:animal, label:animalLabel, height:ch, width:cw, labelWidth:65}
    ];
    if (suggested !== null) {
      subjects.push({image:proposed, label:proposedLabel, height:ch * suggested, width:cw * suggested, labelWidth:78});
    }
    const available = width - left - right - (subjects.length - 1) * gap;
    if (available <= 0) return;
    const labelScale = Math.min(1, .85 * available / subjects.reduce((sum, subject) => sum + subject.labelWidth, 0));
    const slotWidths = scale => subjects.map(subject => Math.max(subject.width * scale, subject.labelWidth * labelScale));
    const total = slots => slots.reduce((sum, slot) => sum + slot, 0);
    let low = 0;
    let high = (ground - 19) / Math.max(...subjects.map(subject => subject.height));
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (total(slotWidths(mid)) <= available) low = mid;
      else high = mid;
    }
    const ppu = low;
    const slots = slotWidths(ppu);
    let x = left + (available - total(slots)) / 2;
    subjects.forEach(({image, label, height, width}, i) => {
      const centre = x + slots[i] / 2;
      Object.assign(image.style, {left:(centre-width*ppu/2)+"px", top:(ground-height*ppu)+"px",
        height:(height*ppu)+"px", width:(width*ppu)+"px"});
      Object.assign(label.style, {left:centre+"px", top:(ground+5)+"px", width:slots[i]+"px"});
      x += slots[i] + gap;
    });
    byId("caption").textContent = "The player stands " + fmt.format(ph) + " studs tall. In this view the creature spans "
      + fmt.format(cw) + " studs across and stands " + fmt.format(ch) + " studs tall. One stud is 0.28 metres.";
    const interval = [1,2,5,10,20,50,100].find(n => n * ppu >= 38) || Math.ceil(38 / ppu / 100) * 100;
    const lines = [];
    for (let studs = 0; ground - studs * ppu >= 10; studs += interval) {
      const line = document.createElement("span");
      line.className = "size-line";
      line.textContent = studs + " st";
      line.style.top = (ground - studs * ppu) + "px";
      line.style.transform = "translateY(-50%)";
      if (studs === 0) line.dataset.ground = "";
      lines.push(line);
    }
    byId("ruler").replaceChildren(...lines);
  }
  function loadArt(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Preview image unavailable"));
      image.src = url;
    });
  }
  async function select(id) {
    const revision = ++sequence;
    row = rows.find(item => item.id === id) || rows[0];
    ballot?.destroy();
    ballot = null;
    visible = false;
    byId("ballot").replaceChildren();
    byId("projection").hidden = true;
    byId("reference").hidden = true;
    byId("scoring-note").hidden = true;
    stage.hidden = false;
    suggested = null;
    for (const element of [animal, player, proposed, playerLabel, animalLabel, proposedLabel]) element.hidden = true;
    byId("ruler").replaceChildren();
    if (!row) {
      byId("specimen").hidden = true;
      showStatus("No creatures in this biome.");
      return;
    }
    creature.value = row.id;
    const index = rows.indexOf(row);
    byId("prev").disabled = index <= 0;
    byId("next").disabled = index >= rows.length-1;
    const url = new URL(location.href);
    url.searchParams.set("creature", row.id);
    history.replaceState(null, "", url);
    byId("specimen").hidden = false;
    byId("name").textContent = row.name;
    const habitat = [row.biome];
    if (row.biomeId === "meteor" && row.referenceBiome) {
      habitat.push(row.referenceBiome + " impact", "Level " + row.referenceRank);
    } else if (row.rank) {
      habitat.push("Level " + row.rank);
    } else if (row.biomeId) {
      habitat.push("Unranked");
    }
    byId("habitat").textContent = habitat.join(" · ");
    const length = n => Number.isFinite(n) ? fmt.format(n) + " studs (" + fmt.format(n * .28) + " m)" : "Unmeasured";
    facts([
      ["Parents", row.parents?.length ? row.parents.join(" + ") : "Unrecorded"],
      ["Quality", row.quality + " · " + fmt.format(row.roll) + "× size roll"],
      ["Game height", length(row.heightStuds)], ["Game length", length(row.lengthStuds)],
      ["Weight", Number.isFinite(row.weightKg) ? fmt.format(row.weightKg) + " kg" : "Unmeasured"]
    ]);
    const figure = byId("stage").closest("figure");
    figure.hidden = true;
    if (!row.modeled || !row.art) {
      const unavailable = {
        unassigned:"This creature has a model. Its biome assignment is pending.",
        inactive:"This creature is currently outside the playable roster.",
        "no-model":"This creature has no in-game model to review yet."
      };
      showStatus(row.previewStatus || unavailable[row.availability] || "A measured model preview is needed before this creature can be scored.");
      return;
    }
    activeArt = row.art;
    const views = Object.entries(row.art.views || {});
    byId("view-control").hidden = views.length < 2;
    byId("view").replaceChildren(...views.map(([key]) => new Option(key.charAt(0).toUpperCase()+key.slice(1), key)));
    byId("view").value = views.find(([, value]) => value.src === activeArt.src)?.[0] || views[0]?.[0] || "";
    if (row.voteEligible === false) {
      const reference = byId("reference");
      reference.src = row.art.src;
      reference.alt = row.name + " in the recorded Studio view";
      reference.hidden = false;
      stage.hidden = true;
      byId("view-control").hidden = true;
      byId("caption").textContent = row.art.source;
      figure.hidden = false;
      showStatus("Voting opens when there is a measured view alongside the player.");
      return;
    }
    showStatus("Loading the scale comparison.");
    try {
      const [petImage, playerImage] = await Promise.all([loadArt(row.art.src), loadArt(dataset.player.src)]);
      if (revision !== sequence) return;
      animal.src = petImage.src;
      proposed.src = petImage.src;
      player.src = playerImage.src;
      animal.alt = row.name + " at its " + row.quality + " height";
      proposed.alt = row.name + " at the size suggested by team votes";
      for (const e of [animal, player, playerLabel, animalLabel, figure]) e.hidden = false;
      visible = true;
      position();
      showStatus("");
    } catch {
      if (revision === sequence) showStatus("The comparison could not load. Refresh to try again.");
      return;
    }
    if (!window.SizeReviewVotes || !/^[a-f0-9]{64}$/.test(row.revision)) {
      byId("ballot").textContent = "Voting is temporarily unavailable.";
      return;
    }
    byId("scoring-note").hidden = false;
    ballot = window.SizeReviewVotes.mount({
      root:byId("ballot"), creatureId:row.id, revision:row.revision, labels:choices,
      onScore(score) {
        if (revision !== sequence) return;
        const result = byId("projection");
        suggested = score?.count && Number.isFinite(score.multiplier) && score.multiplier > 0 ? score.multiplier : null;
        result.hidden = proposed.hidden = proposedLabel.hidden = suggested === null;
        position();
        if (!result.hidden) result.textContent = "At the team’s suggested size, this specimen would stand "
          + fmt.format(row.heightStuds * score.multiplier) + " studs tall and measure "
          + fmt.format(row.lengthStuds * score.multiplier) + " studs long.";
      }
    });
    const navigation = document.createElement("button");
    navigation.type = "button";
    navigation.textContent = "Next creature";
    navigation.disabled = index >= rows.length - 1;
    navigation.addEventListener("click", () => {
      const next = rows[index + 1];
      if (!next) return;
      select(next.id);
      const heading = byId("name");
      heading.focus({preventScroll: true});
      heading.scrollIntoView({block: "start"});
    });
    byId("ballot").querySelector(".size-vote-actions")?.append(navigation);
  }
  function filter(preferred) {
    rows = dataset.rows.filter(item => !biome.value || item.biome === biome.value);
    creature.replaceChildren(...rows.map(item => new Option(item.name + (item.art ? "" : " (preview pending)"), item.id)));
    select(preferred);
  }
  biome.addEventListener("change", () => filter(creature.value));
  creature.addEventListener("change", () => select(creature.value));
  byId("view").addEventListener("change", async () => {
    const selected = row.art.views[byId("view").value];
    const specimen = sequence, request = ++viewRequest;
    try {
      const image = await loadArt(selected.src);
      if (specimen !== sequence || request !== viewRequest) return;
      animal.src = image.src;
      proposed.src = image.src;
      activeArt = selected;
      position();
      showStatus("");
    } catch {
      if (specimen !== sequence || request !== viewRequest) return;
      byId("view").value = Object.keys(row.art.views).find(key => row.art.views[key].src === activeArt.src);
      showStatus("This view could not load. The previous view is still displayed.");
    }
  });
  byId("prev").addEventListener("click", () => select(rows[rows.indexOf(row)-1]?.id));
  byId("next").addEventListener("click", () => select(rows[rows.indexOf(row)+1]?.id));
  new ResizeObserver(position).observe(stage);
  fetch("creature-size-preview.json?v=fine-v1").then(response => {
    if (!response.ok) throw new Error("Roster unavailable");
    return response.json();
  }).then(data => {
    if (!Array.isArray(data.rows) || !data.rows.length) throw new Error("Empty roster");
    dataset = data;
    const groups = new Map(data.rows.map(item => [item.biome, item.rank || 999]));
    biome.replaceChildren(new Option("All biomes", ""), ...[...groups].sort((a,b) => a[1]-b[1] || a[0].localeCompare(b[0])).map(([name]) => new Option(name, name)));
    biome.disabled = creature.disabled = false;
    const first = data.rows.find(item => item.id === "ladymole" && item.art) || data.rows.find(item => item.modeled && item.art);
    filter(new URLSearchParams(location.search).get("creature") || first?.id);
  }).catch(() => showStatus("The creature roster could not load. Refresh to try again."));
})();
