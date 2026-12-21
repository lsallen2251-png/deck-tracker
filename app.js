(function () {
  'use strict';
  const { CARDS, NEW_DECK_ORDER, parseList, checkDeck } = window.Cards;
  const N = 52;
  const LS_TPL = 'deckTracker.templates.v1';
  const LS_SESSION = 'deckTracker.session.v1';
  const LS_CAM = 'deckTracker.camera.v1';
  const LS_FLASH = 'deckTracker.flash.v1';
  const LS_PICS = 'deckTracker.pictures.v1';
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().filter((k) => k != null && k !== false && k !== '').forEach((k) => e.append(k instanceof Node ? k : document.createTextNode(String(k))));
    return e;
  };
  const cardSpan = (id, extra = '') => el('span', { class: 'card ' + (CARDS[id].red ? 'red ' : '') + extra }, CARDS[id].label);
  const pct = (p) => (p >= 0.995 ? '100%' : p < 0.005 && p > 0 ? '<1%' : Math.round(p * 100) + '%');

  const state = {
    start: null,
    steps: [],
    stats: null,
    templates: Vision.loadTemplates(LS_TPL),
    verify: null,
    view: 'card',
    tab: 'teach',
  };
  let stepSeq = 1;

  // A picture of every card you scan, kept on this phone.
  let pics = {};
  try { pics = JSON.parse(localStorage.getItem(LS_PICS) || '{}'); } catch (e) { pics = {}; }
  function savePics() {
    try {
      localStorage.setItem(LS_PICS, JSON.stringify(pics));
      return true;
    } catch (e) {
      return false; // phone storage full: the card itself is still learned
    }
  }

  try {
    const s = JSON.parse(localStorage.getItem(LS_SESSION) || 'null');
    if (s && Array.isArray(s.start) && checkDeck(s.start).length === 0) state.start = s.start;
    if (s && Array.isArray(s.steps)) state.steps = s.steps.map((st) => ({ ...st, uid: stepSeq++ }));
  } catch (e) { /* ignore a bad saved session */ }

  const saveSession = () =>
    localStorage.setItem(LS_SESSION, JSON.stringify({ start: state.start, steps: state.steps.map(({ uid, ...st }) => st) }));
  const taughtCount = () => CARDS.filter((c) => state.templates[c.id] && state.templates[c.id].length).length;

  // ---------- tabs ----------
  function showTab(name) {
    state.tab = name;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== 'tab-' + name));
    if (name === 'results') renderResults();
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- teach ----------
  function renderTeach() {
    renderPics();
    const n = taughtCount();
    $('#teach-status').textContent =
      n === 52 ? 'Done: all 52 cards learned. You never need to do this again for this deck.' :
      n === 0 ? 'Not scanned yet.' :
      `${n} of 52 cards done. Tap Continue to pick up where you left off.`;
    $('#teach-status').className = 'status ' + (n === 52 ? 'good' : 'warn');
    $('#teach-start').textContent = n === 52 ? 'Scan again from scratch' : n ? 'Continue' : 'Start';
    $('#teach-start').className = n === 52 ? '' : 'primary';
    $('#scan-start').disabled = n < 52;
    $('#verify-start').disabled = n < 52 || !state.start;
    $('#scan-start').title = n < 52 ? 'Teach the camera your deck first (step 1)' : '';
  }
  $('#teach-start').addEventListener('click', () => Scanner.open('teach'));
  $('#teach-reset').addEventListener('click', () => {
    if (!confirm('Forget the taught cards for this deck?')) return;
    state.templates = {};
    localStorage.removeItem(LS_TPL);
    pics = {};
    localStorage.removeItem(LS_PICS);
    renderTeach();
  });

  // ---------- saved card pictures and backup ----------
  const picIds = () => NEW_DECK_ORDER.filter((id) => pics[id]);
  function renderPics() {
    const ids = picIds();
    const box = $('#pics-grid');
    box.replaceChildren(...ids.map((id) => el('figure', { class: 'pic' }, el('img', { src: pics[id], alt: CARDS[id].label }), el('figcaption', {}, cardSpan(id)))));
    $('#pics-status').textContent = ids.length
      ? `${ids.length} card picture${ids.length === 1 ? '' : 's'} saved on this phone.`
      : 'No card pictures yet. They\u2019re saved as you scan from now on.';
    $('#pics-photos').disabled = !ids.length;
  }
  function dataUrlToFile(url, name) {
    const [head, b64] = url.split(',');
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new File([u8], name, { type: head.match(/:(.*?);/)[1] });
  }
  const fileName = (id) => CARDS[id].label.replace('\u2660', 'S').replace('\u2665', 'H').replace('\u2666', 'D').replace('\u2663', 'C') + '.jpg';
  function download(blob, name) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  // On iPhone the share sheet has "Save N Images", which puts them in Photos.
  $('#pics-photos').addEventListener('click', async () => {
    const files = picIds().map((id) => dataUrlToFile(pics[id], fileName(id)));
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files }); } catch (e) { /* closed the share sheet */ }
      return;
    }
    files.forEach((f, i) => setTimeout(() => download(f, f.name), i * 150));
  });
  // Everything for this deck in one file: what the camera learned, the pictures and the starting order.
  $('#backup-save').addEventListener('click', async () => {
    const data = {
      app: 'deck-tracker', version: 1, saved: new Date().toISOString(),
      templates: JSON.parse(localStorage.getItem(LS_TPL) || '{}'),
      pictures: pics, start: state.start,
    };
    const file = new File([JSON.stringify(data)], 'deck-tracker-backup.json', { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    download(file, file.name);
  });
  $('#backup-load').addEventListener('click', () => $('#backup-file').click());
  $('#backup-file').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'deck-tracker' || !data.templates) throw new Error('not a backup');
      if (taughtCount() && !confirm('Replace the deck saved on this phone with the one in this backup?')) return;
      localStorage.setItem(LS_TPL, JSON.stringify(data.templates));
      state.templates = Vision.loadTemplates(LS_TPL);
      pics = data.pictures || {};
      savePics();
      if (Array.isArray(data.start) && checkDeck(data.start).length === 0) setStart(data.start);
      renderTeach();
      alert(`Loaded: ${taughtCount()} of 52 cards learned, ${picIds().length} pictures.`);
    } catch (e) {
      alert('That file isn\u2019t a Deck Tracker backup.');
    }
  });

  // ---------- starting order ----------
  function setStart(ids) {
    state.start = ids.slice();
    state.verify = null;
    saveSession();
    renderDeck();
    recompute();
  }
  function renderDeck() {
    const box = $('#deck-chips');
    box.replaceChildren();
    if (!state.start) {
      $('#deck-status').textContent = 'No starting order yet.';
      $('#deck-status').className = 'status warn';
    } else {
      $('#deck-status').textContent = 'Starting order set, top card first:';
      $('#deck-status').className = 'status good';
      state.start.forEach((id, i) => box.append(el('span', { class: 'chip' }, el('i', {}, i + 1), cardSpan(id))));
    }
    renderTeach();
  }
  $('#use-ndo').addEventListener('click', () => setStart(NEW_DECK_ORDER));
  $('#reverse').addEventListener('click', () => state.start && setStart(state.start.slice().reverse()));
  $('#order-apply').addEventListener('click', () => {
    const { ids, errors } = parseList($('#order-text').value);
    const problems = errors.concat(checkDeck(ids));
    if (problems.length) {
      $('#deck-status').textContent = 'Can\u2019t use that order: ' + problems.join('; ');
      $('#deck-status').className = 'status bad';
      return;
    }
    setStart(ids);
  });
  $('#scan-start').addEventListener('click', () => Scanner.open('scan'));

  // ---------- shuffles ----------
  const DEFAULTS = {
    riffle: { type: 'riffle', count: 26, sd: 4 },
    cut: { type: 'cut', count: 26, sd: 4 },
    overhand: { type: 'overhand', packet: 6 },
    faro: { type: 'faro', mode: 'out' },
  };
  const NAMES = { riffle: 'Riffle', cut: 'Cut', overhand: 'Overhand', faro: 'Perfect weave' };
  const SURE = [
    [0, 'I counted exactly'],
    [2, 'Within about 2 cards'],
    [4, 'Eyeballed (about 4)'],
    [8, 'Rough guess (about 8)'],
  ];

  document.querySelectorAll('[data-add]').forEach((b) =>
    b.addEventListener('click', () => {
      state.steps.push({ ...DEFAULTS[b.dataset.add], uid: stepSeq++ });
      changedSteps();
    })
  );
  $('#steps-clear').addEventListener('click', () => {
    state.steps = [];
    changedSteps();
  });

  function changedSteps() {
    saveSession();
    renderSteps();
    recompute();
  }

  function select(options, value, onchange) {
    const s = el('select', { onchange: (e) => onchange(e.target.value) });
    options.forEach(([v, text]) => s.append(el('option', { value: v, selected: String(v) === String(value) }, text)));
    return s;
  }

  function countControl(step, label) {
    const out = el('output', {}, step.count);
    const input = el('input', { type: 'range', min: 1, max: 51, value: step.count });
    input.addEventListener('input', () => (out.textContent = input.value));
    input.addEventListener('change', () => {
      step.count = +input.value;
      changedSteps();
    });
    return el('label', { class: 'ctl' }, label + ' ', input, ' ', out, ' cards');
  }

  function renderSteps() {
    const list = $('#step-list');
    list.replaceChildren();
    $('#steps-empty').hidden = state.steps.length > 0;
    state.steps.forEach((step, i) => {
      const remove = el('button', { class: 'x', title: 'Remove', onclick: () => {
        state.steps.splice(i, 1);
        changedSteps();
      } }, '✕');
      const ctls = el('div', { class: 'ctls' });
      if (step.type === 'riffle' || step.type === 'cut') {
        ctls.append(countControl(step, step.type === 'riffle' ? 'Top half:' : 'Cut off the top:'));
        ctls.append(el('label', { class: 'ctl' }, 'How sure: ', select(SURE, step.sd, (v) => {
          step.sd = +v;
          changedSteps();
        })));
      } else if (step.type === 'overhand') {
        ctls.append(el('label', { class: 'ctl' }, 'Chunks: ', select([[3, 'Small (about 3 cards)'], [6, 'Medium (about 6)'], [10, 'Large (about 10)']], step.packet, (v) => {
          step.packet = +v;
          changedSteps();
        })));
      } else if (step.type === 'faro') {
        ctls.append(el('label', { class: 'ctl' }, 'Type: ', select([['out', 'Out (top card stays on top)'], ['in', 'In (top card goes second)']], step.mode, (v) => {
          step.mode = v;
          changedSteps();
        })));
      }
      list.append(el('li', {}, el('div', { class: 'step-head' }, el('strong', {}, `${i + 1}. ${NAMES[step.type]}`), remove), ctls));
    });
  }

  // ---------- engine ----------
  let recomputeTimer = 0;
  function recompute() {
    clearTimeout(recomputeTimer);
    recomputeTimer = setTimeout(() => {
      if (!state.start) {
        state.stats = null;
      } else {
        const t = new Engine.Tracker(state.start, 10000);
        state.steps.forEach((s) => t.apply(s));
        state.stats = t.stats(0.9);
      }
      if (state.tab === 'results') renderResults();
    }, 30);
  }

  // ---------- results ----------
  function rangeText(r) {
    if (r.size === 1) return 'exactly ' + (r.lo + 1);
    if (r.wrap) return `${r.lo + 1}–52 or 1–${(r.hi % N) + 1}`;
    return `${r.lo + 1}–${r.hi + 1}`;
  }

  function verdict(s) {
    if (!state.steps.length) return 'No shuffles logged, so every card is exactly where it started.';
    if (s.mixing > 0.93) return 'The deck is effectively random now. No tracking can do much better than a blind guess for any single card.';
    if (s.mixing > 0.75) return 'Mostly mixed. Ranges are wide, but some cards still lean toward certain spots.';
    if (s.mixing > 0.4) return 'Partly mixed. Most cards can still be narrowed down to a section of the deck.';
    return 'Barely mixed. Most cards are still close to predictable.';
  }

  const lookup = $('#lookup-card');
  CARDS.forEach((c) => lookup.append(el('option', { value: c.id }, c.label)));
  lookup.addEventListener('change', renderLookup);

  function drawDist(canvas, row, highlight, actual) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || canvas.width;
    const cssH = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(cssW * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    let max = 0;
    for (let i = 0; i < N; i++) max = Math.max(max, row[i]);
    const bw = cssW / N;
    const labels = cssH > 40;
    const plotH = labels ? cssH - 14 : cssH;
    for (let i = 0; i < N; i++) {
      const h = max ? (row[i] / max) * (plotH - 2) : 0;
      ctx.fillStyle = highlight && highlight.has(i) ? '#2f6fde' : '#b9c6dc';
      ctx.fillRect(i * bw + 0.5, plotH - h, Math.max(1, bw - 1), h);
    }
    if (actual != null) {
      ctx.fillStyle = '#d2463c';
      ctx.fillRect(actual * bw, 0, Math.max(2, bw), plotH);
    }
    if (labels) {
      ctx.fillStyle = '#666';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textBaseline = 'bottom';
      [1, 13, 26, 39, 52].forEach((p) => {
        ctx.textAlign = p === 1 ? 'left' : p === 52 ? 'right' : 'center';
        ctx.fillText(String(p), p === 1 ? 0 : p === 52 ? cssW : (p - 0.5) * bw, cssH);
      });
    }
  }

  function rangeSet(r) {
    const s = new Set();
    for (let i = r.lo; i <= r.hi; i++) s.add(i % N);
    return s;
  }

  function actualPos(id) {
    return state.verify ? state.verify.indexOf(id) : null;
  }

  function renderLookup() {
    const s = state.stats;
    const out = $('#lookup-out');
    const chart = $('#lookup-chart');
    if (!s) {
      out.textContent = '';
      chart.hidden = true;
      return;
    }
    chart.hidden = false;
    const id = +lookup.value;
    const c = s.cards[id];
    out.replaceChildren(
      el('div', { class: 'big' }, 'Most likely at position ', el('b', {}, c.mode + 1), ` (${pct(c.modeProb)} chance).`),
      el('div', {}, `90% sure it\u2019s at position ${rangeText(c.range)}.`)
    );
    drawDist(chart, s.probs.subarray(id * N, id * N + N), rangeSet(c.range), actualPos(id));
  }

  function renderResults() {
    const s = state.stats;
    const summary = $('#summary');
    if (!s) {
      summary.replaceChildren(el('p', { class: 'status warn' }, 'Set a starting order first (step 2).'));
      ['#view-card', '#view-slot'].forEach((q) => $(q).replaceChildren());
      renderLookup();
      return;
    }
    const meter = el('div', { class: 'meter' }, el('span', { style: `width:${Math.round(s.mixing * 100)}%` }));
    summary.replaceChildren(
      el('div', { class: 'kpis' },
        el('div', {}, el('b', {}, state.steps.length), el('small', {}, 'shuffles logged')),
        el('div', {}, el('b', {}, pct(s.avgTopGuess)), el('small', {}, 'average chance a card is at its top-guess spot (blind guess: 2%)')),
        el('div', {}, el('b', {}, Math.round(s.mixing * 100) + '%'), el('small', {}, 'how mixed'), meter)
      ),
      el('p', {}, verdict(s))
    );
    renderLookup();
    renderCardView(s);
    renderSlotView(s);
    renderHeat(s);
    renderVerify();
  }

  function renderCardView(s) {
    // Listed in predicted deck order: by most likely position.
    const order = s.cards.slice().sort((a, b) => a.mode - b.mode || b.modeProb - a.modeProb);
    const table = el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Card'), el('th', {}, 'Started at'), el('th', {}, 'Most likely now'), el('th', {}, '90% range'), el('th', { class: 'dist' }, 'Where it could be (1 → 52)'),
        state.verify ? el('th', {}, 'Actually') : null))
    );
    const body = el('tbody');
    order.forEach((c) => {
      const cv = el('canvas', { class: 'spark', width: 156, height: 22 });
      const act = actualPos(c.id);
      const hit = act != null && rangeSet(c.range).has(act);
      body.append(el('tr', {},
        el('td', {}, cardSpan(c.id)),
        el('td', {}, state.start.indexOf(c.id) + 1),
        el('td', {}, `${c.mode + 1} `, el('small', {}, `(${pct(c.modeProb)})`)),
        el('td', {}, rangeText(c.range)),
        el('td', { class: 'dist' }, cv),
        state.verify ? el('td', { class: hit ? 'hit' : 'miss' }, `${act + 1} ${hit ? '✓' : '✗'}`) : null
      ));
      requestAnimationFrame(() => drawDist(cv, s.probs.subarray(c.id * N, c.id * N + N), rangeSet(c.range), act));
    });
    table.append(body);
    $('#view-card').replaceChildren(table);
  }

  function renderSlotView(s) {
    const table = el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Position'), el('th', {}, 'Most likely cards there'), state.verify ? el('th', {}, 'Actually') : null)));
    const body = el('tbody');
    s.slots.forEach((slot) => {
      const tops = el('div', { class: 'tops' });
      slot.top.forEach((t) => tops.append(el('span', { class: 'chip' }, cardSpan(t.id), ' ', el('small', {}, pct(t.p)))));
      const rest = 1 - slot.top.reduce((a, t) => a + t.p, 0);
      if (rest > 0.005) tops.append(el('small', { class: 'muted' }, ` other cards ${pct(rest)}`));
      body.append(el('tr', {}, el('td', {}, slot.pos + 1), el('td', {}, tops), state.verify ? el('td', {}, cardSpan(state.verify[slot.pos])) : null));
    });
    table.append(body);
    $('#view-slot').replaceChildren(table);
  }

  function heatColor(t) {
    // white -> deep blue, perceptually even-ish
    const a = [247, 250, 255], b = [16, 63, 145];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
  }
  function renderHeat(s) {
    const cv = $('#heat');
    const cell = 9, pad = 34;
    const dpr = window.devicePixelRatio || 1;
    const w = pad + N * cell, h = pad + N * cell;
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    let max = 0;
    for (let i = 0; i < s.probs.length; i++) max = Math.max(max, s.probs[i]);
    state.start.forEach((id, r) => {
      for (let pos = 0; pos < N; pos++) {
        const p = s.probs[id * N + pos];
        ctx.fillStyle = heatColor(Math.sqrt(p / max));
        ctx.fillRect(pad + pos * cell, pad + r * cell, cell, cell);
      }
    });
    ctx.fillStyle = '#555';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    [1, 13, 26, 39, 52].forEach((p) => ctx.fillText(p, pad + (p - 0.5) * cell, pad - 6));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    [1, 13, 26, 39, 52].forEach((p) => ctx.fillText(p, pad - 5, pad + (p - 0.5) * cell));
    ctx.save();
    ctx.translate(10, pad + (N * cell) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('starting position', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillText('position now →', pad, 8);
    cv.onmousemove = (e) => {
      const rect = cv.getBoundingClientRect();
      const pos = Math.floor((e.clientX - rect.left - pad) / cell);
      const r = Math.floor((e.clientY - rect.top - pad) / cell);
      const tip = $('#heat-tip');
      if (pos < 0 || r < 0 || pos >= N || r >= N) {
        tip.hidden = true;
        return;
      }
      const id = state.start[r];
      tip.hidden = false;
      tip.textContent = `${CARDS[id].label} (started at ${r + 1}): ${pct(s.probs[id * N + pos])} at position ${pos + 1}`;
      tip.style.left = e.clientX - rect.left + 12 + 'px';
      tip.style.top = e.clientY - rect.top + 12 + 'px';
    };
    cv.onmouseleave = () => ($('#heat-tip').hidden = true);
  }

  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      state.view = b.dataset.view;
      document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
      ['card', 'slot', 'heat'].forEach((v) => ($('#view-' + v).hidden = v !== state.view));
    })
  );

  function renderVerify() {
    const out = $('#verify-out');
    if (!state.verify || !state.stats) {
      out.replaceChildren();
      return;
    }
    const r = Engine.score(state.stats, state.verify);
    out.replaceChildren(
      el('div', { class: 'kpis' },
        el('div', {}, el('b', {}, `${r.inside}/52`), el('small', {}, 'inside their 90% range (about 47 is right on target)')),
        el('div', {}, el('b', {}, r.exact), el('small', {}, 'at exactly the top-guess spot')),
        el('div', {}, el('b', {}, r.avgMiss.toFixed(1)), el('small', {}, 'average positions off from the top guess'))
      ),
      el('p', { class: 'hint' }, r.inside < 40
        ? 'Fewer cards landed inside their range than expected. The shuffles may have been messier, or split differently, than logged. Try a lower "How sure" setting.'
        : 'The predictions held up. Real positions are marked in red on the charts above.'),
      el('div', { class: 'row' }, el('button', { onclick: () => {
        setStart(state.verify);
        state.steps = [];
        changedSteps();
      } }, 'Start fresh from this order'))
    );
  }
  $('#verify-start').addEventListener('click', () => Scanner.open('verify'));

  // ---------- picker ----------
  function pickCard() {
    return new Promise((resolve) => {
      const grid = $('#picker-grid');
      grid.replaceChildren();
      CARDS.forEach((c) => grid.append(el('button', { class: 'pick' + (c.red ? ' red' : ''), onclick: () => done(c.id) }, c.label)));
      const done = (v) => {
        $('#picker').hidden = true;
        resolve(v);
      };
      $('#picker-cancel').onclick = () => done(null);
      $('#picker').hidden = false;
    });
  }

  // ---------- camera scanner ----------
  const Scanner = {
    mode: null,
    caps: [],
    stream: null,
    rect: null,
    prev: null,
    lastCapTiny: null,
    armed: true,
    still: 0,
    lastCheck: 0,
    lastCap: 0,
    audio: null,

    async open(mode) {
      if (mode === 'teach') {
        if (taughtCount() === N) {
          if (!confirm('Teach the whole deck again from the start? This replaces what the camera learned.')) return;
          state.templates = {};
          Vision.saveTemplates(LS_TPL, state.templates);
          pics = {};
          savePics();
        }
        // Pick up where you left off: only cards not taught yet, in new deck order.
        this.teachQueue = NEW_DECK_ORDER.filter((id) => !(state.templates[id] && state.templates[id].length));
      }
      this.mode = mode;
      this.caps = [];
      this.prev = null;
      this.lastCapTiny = null;
      this.armed = true;
      this.still = 0;
      $('#scan-title').textContent = { teach: 'Scan your deck', scan: 'Scan the starting order', verify: 'Scan the shuffled deck' }[mode];
      $('#scanner').hidden = false;
      this.render();
      await this.startCamera();
    },

    async startCamera(deviceId) {
      this.stopCamera();
      deviceId = deviceId || localStorage.getItem(LS_CAM) || undefined;
      const msg = $('#cam-msg');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        msg.textContent = 'This browser won\u2019t share the camera here. Open the app\u2019s https link in Safari or Chrome.';
        return;
      }
      msg.textContent = 'Starting camera…';
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        if (deviceId && e.name === 'OverconstrainedError') {
          // The remembered camera (e.g. the iPhone) isn't connected right now.
          localStorage.removeItem(LS_CAM);
          return this.startCamera();
        }
        msg.textContent = e.name === 'NotAllowedError'
          ? 'Camera access is off. Allow the camera for this site (on iPhone: tap “aA” in Safari\u2019s address bar → Website Settings → Camera → Allow), then try again.'
          : 'Couldn\u2019t open the camera (' + e.name + '). Close other apps using the camera and try again.';
        return;
      }
      const video = $('#video');
      video.srcObject = this.stream;
      await video.play().catch(() => {});
      await new Promise((r) => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
      const vw = video.videoWidth, vh = video.videoHeight;
      this.rect = Vision.guideRect(vw, vh);
      const cam = $('#cam');
      cam.style.aspectRatio = `${vw} / ${vh}`;
      // Keep the whole camera view on screen, even a tall phone picture.
      cam.style.width = `min(100%, calc(62vh * ${(vw / vh).toFixed(4)}))`;
      cam.style.margin = '0 auto';
      const g = $('#guide');
      g.style.left = (this.rect.x / vw) * 100 + '%';
      g.style.top = (this.rect.y / vh) * 100 + '%';
      g.style.width = (this.rect.w / vw) * 100 + '%';
      g.style.height = (this.rect.h / vh) * 100 + '%';
      msg.textContent = '';
      if (await this.fillCameraList()) return; // switched to the iPhone
      await this.setFlash(localStorage.getItem(LS_FLASH) !== 'off');
      requestAnimationFrame(() => this.loop());
    },

    // Lists cameras. The first time, if an iPhone (Continuity Camera) is
    // available and the user hasn't picked a camera, switch to it.
    // Returns true if it restarted the camera.
    async fillCameraList() {
      const sel = $('#cam-select');
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const current = this.stream && this.stream.getVideoTracks()[0].getSettings().deviceId;
      const phone = devices.find((d) => /iphone/i.test(d.label));
      if (phone && phone.deviceId !== current && !localStorage.getItem(LS_CAM)) {
        localStorage.setItem(LS_CAM, phone.deviceId);
        await this.startCamera(phone.deviceId);
        return true;
      }
      sel.replaceChildren(...devices.map((d, i) => el('option', { value: d.deviceId, selected: d.deviceId === current }, d.label || 'Camera ' + (i + 1))));
      sel.hidden = devices.length < 2;
      sel.onchange = () => {
        localStorage.setItem(LS_CAM, sel.value);
        this.startCamera(sel.value);
      };
      return false;
    },

    // Turns the phone's light (flash LED) on or off while the camera runs.
    // Phones without a controllable light, and computers, just hide the button.
    async setFlash(on) {
      const btn = $('#scan-flash');
      const track = this.stream && this.stream.getVideoTracks()[0];
      if (!track) return;
      try {
        await track.applyConstraints({ advanced: [{ torch: on }] });
        // Browsers quietly ignore a light they can't control, so check the
        // camera says it has one.
        const s = track.getSettings ? track.getSettings() : {};
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if (!('torch' in caps) && !('torch' in s)) throw new Error('no torch');
        if (on && s.torch === false) throw new Error('torch refused');
        this.flashOn = on;
        btn.hidden = false;
        btn.textContent = on ? '⚡ Flash on' : '⚡ Flash off';
        btn.classList.toggle('on', on);
      } catch (e) {
        this.flashOn = false;
        btn.hidden = true;
      }
      // The picture brightens or darkens; don't treat that as a new card.
      this.prev = null;
      this.still = 0;
    },

    stopCamera() {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    },

    close() {
      this.stopCamera();
      this.mode = null;
      $('#scanner').hidden = true;
      renderTeach();
    },

    loop() {
      if (!this.mode || !this.stream) return;
      requestAnimationFrame(() => this.loop());
      const now = performance.now();
      if (now - this.lastCheck < 70) return;
      this.lastCheck = now;
      const video = $('#video');
      if (video.readyState < 2 || !this.rect) return;
      const t = Vision.tiny(video, this.rect);
      if (this.prev) {
        const d = Vision.diff(t, this.prev);
        if (d > 10) {
          this.armed = true;
          this.still = 0;
        } else if (d < 3.5) this.still++;
        else this.still = 0;
      }
      this.prev = t;
      const card = Vision.looksLikeCard(t);
      const msg = $('#cam-msg');
      if (this.isFull()) msg.textContent = 'All 52 done. Tap Done.';
      else if (!card) msg.textContent = 'Hold a card face-up inside the box';
      else if (!this.armed) msg.textContent = 'Got it. Next card.';
      else msg.textContent = this.still >= 4 ? '' : 'Hold still…';
      const auto = $('#scan-auto').checked;
      const changed = !this.lastCapTiny || Vision.diff(t, this.lastCapTiny) > 4;
      if (auto && card && this.armed && this.still >= 4 && changed && now - this.lastCap > 350 && !this.isFull()) {
        this.capture(true, t);
      }
    },

    isFull() {
      return this.caps.length >= (this.mode === 'teach' ? this.teachQueue.length : N);
    },

    beep(ok) {
      try {
        this.audio = this.audio || new (window.AudioContext || window.webkitAudioContext)();
        const o = this.audio.createOscillator();
        const g = this.audio.createGain();
        o.frequency.value = ok ? 880 : 300;
        g.gain.value = 0.08;
        o.connect(g).connect(this.audio.destination);
        o.start();
        o.stop(this.audio.currentTime + 0.08);
      } catch (e) { /* sound is optional */ }
      if (navigator.vibrate) navigator.vibrate(ok ? 25 : [20, 40, 20]);
    },

    flash(cls) {
      const g = $('#guide');
      g.classList.remove('ok', 'bad');
      void g.offsetWidth;
      g.classList.add(cls);
    },

    capture(auto, tinyNow) {
      const video = $('#video');
      if (!this.stream || !this.rect || this.isFull()) return;
      const img = Vision.grab(video, this.rect);
      this.lastCapTiny = tinyNow || Vision.tiny(video, this.rect);
      this.armed = false;
      this.lastCap = performance.now();
      if (this.mode === 'teach') {
        const id = this.teachQueue[this.caps.length];
        const tpl = Vision.makeTemplates(img);
        this.caps.push({ id, tpl });
        // Save each card right away, so stopping partway loses nothing.
        state.templates[id] = tpl.slice();
        Vision.saveTemplates(LS_TPL, state.templates);
        try { pics[id] = Vision.snapshot(video, this.rect); savePics(); } catch (e) { /* picture is optional */ }
      } else {
        const query = Vision.makeQuery(img);
        const scores = Vision.scoreAll(query, state.templates);
        const best = Math.max(...scores);
        if (auto && best < 0.3) {
          this.flash('bad');
          this.beep(false);
          $('#scan-note').textContent = 'That didn\u2019t look like a card I know. Press Capture if it was one.';
          return;
        }
        this.caps.push({ scores, tpl: Vision.makeTemplates(img), locked: null, id: -1, sure: true });
        this.resolve();
      }
      $('#scan-note').textContent = '';
      this.flash('ok');
      this.beep(true);
      this.render();
    },

    // Pick one card per capture so that no card is used twice and the total
    // match quality is as high as possible. Cards you corrected stay fixed.
    resolve() {
      const BIG = 1000;
      const locked = new Set(this.caps.filter((c) => c.locked != null).map((c) => c.locked));
      const cost = this.caps.map((c) =>
        Array.from({ length: N }, (_, j) => {
          if (c.locked != null) return j === c.locked ? -BIG : BIG;
          if (locked.has(j)) return BIG;
          return -c.scores[j];
        })
      );
      const res = Engine.assign(cost);
      this.caps.forEach((c, i) => {
        c.id = res[i];
        if (c.locked != null) {
          c.sure = true;
          return;
        }
        const own = c.scores[c.id];
        let second = -Infinity;
        let top = -Infinity;
        for (let j = 0; j < N; j++) {
          top = Math.max(top, c.scores[j]);
          if (j !== c.id) second = Math.max(second, c.scores[j]);
        }
        c.sure = own >= top - 1e-6 && own > 0.45 && own - second > 0.05;
      });
    },

    undo() {
      const last = this.caps.pop();
      if (!last) return;
      if (this.mode === 'teach') {
        delete state.templates[last.id];
        Vision.saveTemplates(LS_TPL, state.templates);
        delete pics[last.id];
        savePics();
      }
      this.lastCapTiny = null;
      this.armed = true;
      if (this.mode !== 'teach') this.resolve();
      this.render();
    },

    render() {
      const box = $('#scan-chips');
      box.replaceChildren();
      const n = this.caps.length;
      if (this.mode === 'teach') {
        const q = this.teachQueue;
        const done = N - q.length + n;
        $('#scan-prompt').replaceChildren(
          n < q.length ? el('span', {}, 'Show: ', cardSpan(q[n], 'big'), ` (${done + 1} of 52)`) : 'All 52 cards captured. Tap Done.'
        );
        this.caps.forEach((c) => box.append(el('span', { class: 'chip' }, cardSpan(c.id))));
        $('#scan-done').disabled = n < q.length;
        box.scrollTop = box.scrollHeight;
        return;
      } else {
        const unsure = this.caps.filter((c) => !c.sure).length;
        $('#scan-prompt').replaceChildren(
          el('span', {}, n < N ? `Card ${n + 1} of 52: show the next card from the top.` : 'All 52 cards read.'),
          unsure ? el('span', { class: 'warn-text' }, ` ${unsure} unsure: tap orange cards to check them.`) : ''
        );
        this.caps.forEach((c, i) => {
          const chip = el('button', { class: 'chip' + (c.sure ? '' : ' unsure') + (c.locked != null ? ' fixed' : ''), title: 'Tap to correct',
            onclick: async () => {
              const id = await pickCard();
              if (id == null) return;
              c.locked = id;
              this.resolve();
              this.render();
            } }, el('i', {}, i + 1), cardSpan(c.id));
          box.append(chip);
        });
      }
      box.scrollTop = box.scrollHeight;
      $('#scan-done').disabled = n < N;
    },

    done() {
      if (this.mode === 'teach') {
        this.close();
        renderTeach();
        if (taughtCount() === N) {
          // You went through the deck in new deck order, moving each card to
          // the bottom, so it's back in that order: that's the starting order.
          // No second scan needed.
          state.steps = [];
          setStart(NEW_DECK_ORDER);
          changedSteps();
          showTab('shuffles');
          $('#shuffle-note').hidden = false;
        }
        return;
      }
      // Learn from corrections so the same card reads better next time.
      let learned = false;
      this.caps.forEach((c) => {
        if (c.locked != null) {
          (state.templates[c.locked] = state.templates[c.locked] || []).push(...c.tpl);
          if (state.templates[c.locked].length > 8) state.templates[c.locked].splice(2, state.templates[c.locked].length - 8);
          learned = true;
        }
      });
      if (learned) Vision.saveTemplates(LS_TPL, state.templates);
      const ids = this.caps.map((c) => c.id);
      const mode = this.mode;
      this.close();
      if (mode === 'scan') {
        setStart(ids);
      } else {
        state.verify = ids;
        renderResults();
      }
    },
  };

  $('#scan-close').addEventListener('click', () => Scanner.close());
  $('#scan-capture').addEventListener('click', () => Scanner.capture(false));
  $('#scan-flash').addEventListener('click', () => {
    const on = !Scanner.flashOn;
    localStorage.setItem(LS_FLASH, on ? 'on' : 'off');
    Scanner.setFlash(on);
  });
  $('#scan-undo').addEventListener('click', () => Scanner.undo());
  $('#scan-done').addEventListener('click', () => Scanner.done());
  document.addEventListener('keydown', (e) => {
    if (!Scanner.mode || !$('#picker').hidden) return;
    if (e.code === 'Space') {
      e.preventDefault();
      Scanner.capture(false);
    } else if (e.code === 'Backspace') {
      e.preventDefault();
      Scanner.undo();
    } else if (e.code === 'Escape') Scanner.close();
  });

  // ---------- start ----------
  renderTeach();
  renderDeck();
  renderSteps();
  recompute();
  showTab(taughtCount() === 52 ? (state.start ? 'shuffles' : 'deck') : 'teach');

  // For testing in the console.
  // ---------- splay photo ----------
  const SplayUI = {
    mode: null, res: null, readings: null, ids: null,
    pick(mode) {
      if (mode !== 'teach' && taughtCount() < N) {
        alert('Teach the app your deck first (step 1). Then one splay photo is enough.');
        return;
      }
      this.mode = mode;
      $('#splay-file').click();
    },
    async read(file) {
      $('#splay-view').hidden = false;
      $('#splay-title').textContent = this.mode === 'teach' ? 'Teach from a splay' : this.mode === 'start' ? 'Starting order from a splay' : 'Check from a splay';
      $('#splay-status').textContent = 'Reading the photo\u2026';
      $('#splay-status').className = 'status';
      $('#splay-chips').replaceChildren();
      $('#splay-use').disabled = true;
      await new Promise((r) => setTimeout(r, 30));
      try {
        const img = await Splay.loadFile(file);
        this.res = Splay.analyze(img, N);
        this.readings = this.res.strips.map((st) => Splay.stripReading(this.res.canvas, st));
        this.solve(false);
      } catch (e) {
        this.res = null;
        $('#splay-status').textContent = e.message;
        $('#splay-status').className = 'status warn';
      }
    },
    solve(reversed) {
      const rd = reversed ? this.readings.slice().reverse() : this.readings;
      this.reversed = reversed;
      if (this.mode === 'teach') {
        this.ids = NEW_DECK_ORDER.slice();
        this.sure = this.ids.map(() => true);
      } else {
        const scores = rd.map((r) => Splay.scoreStrip(r, state.templates));
        this.ids = Engine.assign(scores.map((sc) => Array.from(sc, (v) => -v)));
        this.sure = this.ids.map((id, i) => {
          const sc = scores[i];
          let other = -2;
          for (let j = 0; j < N; j++) if (j !== id && sc[j] > other) other = sc[j];
          return sc[id] - other > 0.015;
        });
      }
      this.draw();
    },
    draw() {
      const { canvas, strips } = this.res;
      const out = $('#splay-canvas');
      const k = 240 / canvas.height;
      out.width = Math.round(canvas.width * k);
      out.height = 240;
      const x = out.getContext('2d');
      x.drawImage(canvas, 0, 0, out.width, out.height);
      const order = this.reversed ? strips.slice().reverse() : strips;
      x.lineWidth = 2;
      x.font = 'bold 12px system-ui';
      order.forEach((st, i) => {
        x.strokeStyle = this.sure[i] ? '#2ecc71' : '#f39c12';
        x.strokeRect(st.x * k, st.y * k, Math.max(4, st.vis * st.w * k), st.h * k);
        x.fillStyle = '#000a';
        x.fillRect(st.x * k, st.y * k + st.h * k - 16, 26, 16);
        x.fillStyle = '#fff';
        x.fillText(CARDS[this.ids[i]].label, st.x * k + 2, st.y * k + st.h * k - 4);
      });
      const unsure = this.sure.filter((v) => !v).length;
      $('#splay-status').textContent = this.mode === 'teach'
        ? 'Found 52 cards. They\u2019ll be learned as new deck order (A\u2660 first). Check the boxes line up with the cards.'
        : unsure ? `Read all 52. ${unsure} are less certain (orange): tap one below to fix it.` : 'Read all 52 cards.';
      $('#splay-status').className = 'status ' + (unsure ? 'warn' : 'good');
      $('#splay-hint').textContent = 'Position 1 = the first card on the left = the top of the face-down deck. If it\u2019s backwards, tap Reverse order.';
      $('#splay-chips').replaceChildren(...this.ids.map((id, i) =>
        el('button', { class: 'chip' + (this.sure[i] ? '' : ' unsure'), onclick: async () => {
          if (this.mode === 'teach') return;
          const v = await pickCard(i + 1);
          if (v == null) return;
          const j = this.ids.indexOf(v);
          if (j >= 0) this.ids[j] = this.ids[i];
          this.ids[i] = v;
          this.sure[i] = true;
          this.draw();
        } }, `${i + 1}. `, cardSpan(id))));
      $('#splay-use').disabled = false;
    },
    use() {
      const rd = this.reversed ? this.readings.slice().reverse() : this.readings;
      const ids = this.ids.slice();
      // Every confirmed splay teaches the corners a little more.
      rd.forEach((r, i) => {
        const t = Splay.stripTemplate(r);
        if (t.m < 2) return;
        const list = (state.templates[ids[i]] = state.templates[ids[i]] || []);
        list.push(t);
        if (list.length > 8) list.splice(2, list.length - 8);
      });
      Vision.saveTemplates(LS_TPL, state.templates);
      $('#splay-view').hidden = true;
      renderTeach();
      if (this.mode === 'verify') {
        state.verify = ids;
        renderResults();
      } else {
        state.steps = [];
        setStart(ids);
        changedSteps();
        if (this.mode === 'teach') { showTab('shuffles'); $('#shuffle-note').hidden = false; }
      }
    },
  };
  $('#splay-teach').addEventListener('click', () => SplayUI.pick('teach'));
  $('#splay-start').addEventListener('click', () => SplayUI.pick('start'));
  $('#splay-verify').addEventListener('click', () => SplayUI.pick('verify'));
  $('#splay-file').addEventListener('change', (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (f) SplayUI.read(f);
  });
  $('#splay-retake').addEventListener('click', () => $('#splay-file').click());
  $('#splay-flip').addEventListener('click', () => SplayUI.res && SplayUI.solve(!SplayUI.reversed));
  $('#splay-close').addEventListener('click', () => ($('#splay-view').hidden = true));
  $('#splay-use').addEventListener('click', () => SplayUI.use());

  window.DeckTracker = { state, Scanner, SplayUI };
})();
