import * as M from './model.js';

const $ = (sel) => document.querySelector(sel);
const GROUP_W = 110;
const ROW_LABEL_W = 130;
const LABEL_W = GROUP_W + ROW_LABEL_W;
const LANE_H = 28;
const PAD = 8;

const LS_KEY = 'timeline-manager-v1';

const state = {
  static: false, // true when there is no Node server (e.g. GitHub Pages): edits live in this browser only
  tl: null,
  origin: 0, // first visible day; only ever moves left so the view doesn't jump
  ppd: 6, // pixels per day
  mode: 'push',
  ratio: 50,
  dragging: false,
};

const opts = () => ({ mode: state.mode, ratio: state.ratio });

// ---------- tiny DOM helper ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') {
      for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? e.style.setProperty(sk, sv) : (e.style[sk] = sv);
    } else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((c) => c != null && c !== false));
  return e;
}

const fmtShort = (iso) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const fmtMonth = (day) =>
  new Date(day * M.DAY_MS).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------- persistence ----------
let saveTimer;
function setStatus(text, cls = '') {
  const s = $('#status');
  s.textContent = text;
  s.className = cls;
  $('#float-hint').textContent = cls === 'hint' ? text : '';
}
function persist() {
  if (state.static) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state.tl));
      setStatus('Saved in this browser ✓');
    } catch {
      setStatus('Could not save in this browser', 'err');
    }
    return;
  }
  setStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const r = await fetch('/api/timeline', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(state.tl),
      });
      if (!r.ok) throw new Error(r.status);
      setStatus('Saved to data/timeline.json ✓');
    } catch {
      setStatus('Not saved - is the server running?', 'err');
    }
  }, 300);
}

// ---------- state changes ----------
function commit(next) {
  state.tl = next;
  render();
  persist();
}

// ---------- rendering ----------
function render() {
  syncToolbar();
  renderTable();
  renderGrid();
  renderHidden();
}

// ---------- hide / show (display only; never changes dates) ----------
function setHidden(obj, hidden) {
  if (hidden) obj.hidden = true;
  else delete obj.hidden;
  persist();
  render();
}

function hiddenList() {
  const out = [];
  for (const t of state.tl.teams) {
    if (t.hidden) out.push({ kind: 'Team', label: t.name, obj: t });
    for (const r of t.rows) {
      if (r.hidden) out.push({ kind: 'Row', label: `${t.name} › ${r.name}`, obj: r });
      for (const k of r.tasks || []) if (k.hidden) out.push({ kind: 'Bar', label: `${t.name} › ${r.name} › ${k.name}`, obj: k });
      for (const e of r.events || []) if (e.hidden) out.push({ kind: 'Event', label: `${t.name} › ${r.name} › ${e.name}`, obj: e });
    }
  }
  return out;
}

function renderHidden() {
  const list = hiddenList();
  $('#hidden-btn').textContent = `Hidden (${list.length})`;
  const panel = $('#hidden-panel');
  if (!list.length) panel.hidden = true;
  panel.replaceChildren(
    ...(list.length
      ? [
          ...list.map(({ kind, label, obj }) =>
            h('div', { class: 'hrow' }, h('small', {}, kind), h('span', {}, label), h('button', { type: 'button', onclick: () => setHidden(obj, false) }, 'Show'))),
          h('div', { class: 'hrow' }, h('span', {}), h('button', { type: 'button', onclick: () => { list.forEach((x) => delete x.obj.hidden); persist(); render(); } }, 'Show all')),
        ]
      : [h('div', { class: 'empty' }, 'Nothing hidden.')]),
  );
}

function syncToolbar() {
  const { tl } = state;
  const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  set('#title', tl.title);
  $('#present-title').textContent = tl.title;
  set('#start', tl.start);
  set('#end', tl.end);
  $('#mode').value = state.mode;
  $('#ratio').value = state.ratio;
  $('#ratio-wrap').hidden = state.mode !== 'ratio';
  $('#zoom').value = state.ppd;
}

function renderTable() {
  if (state.dragging) return; // don't rebuild inputs mid-drag
  const { tl } = state;
  const startDay = M.toDay(tl.start);
  const rows = tl.gates.map((g, i) => {
    const prev = i === 0 ? startDay : M.toDay(tl.gates[i - 1].date);
    return h('tr', {},
      h('td', {}, String(i + 1)),
      h('td', {}, h('input', {
        type: 'text', value: g.name, spellcheck: 'false',
        oninput: (e) => { g.name = e.target.value; renderGrid(); persist(); },
      })),
      h('td', {}, h('input', {
        type: 'text', value: g.phase || '', spellcheck: 'false', placeholder: `Phase ${i + 1}`,
        oninput: (e) => { g.phase = e.target.value; renderGrid(); persist(); },
      })),
      h('td', {}, h('input', {
        type: 'date', value: g.date,
        onchange: (e) => e.target.value && commit(M.moveGate(tl, i, e.target.value, opts())),
      })),
      h('td', {}, h('input', {
        type: 'number', min: 0, value: M.toDay(g.date) - prev,
        onchange: (e) => {
          const n = Math.max(0, Math.round(Number(e.target.value) || 0));
          commit(M.moveGate(tl, i, M.toIso(prev + n), opts()));
        },
      })),
      h('td', {},
        h('button', { type: 'button', title: 'Insert a gate after this one', onclick: () => commit(M.insertGate(tl, i)) }, '+ after'),
        ' ',
        h('button', { type: 'button', class: 'icon', title: 'Remove gate', onclick: () => commit(M.removeGate(tl, i)) }, '×'),
      ),
    );
  });
  $('#gate-rows').replaceChildren(...rows);
}

function renderGrid() {
  const { tl, ppd } = state;
  const sD = M.toDay(tl.start);
  const eD = M.toDay(tl.end);
  const oD = state.origin;
  const lastD = eD + 30;
  const x = (d) => (d - oD) * ppd;
  const dayAt = (px) => oD + px / ppd;
  const trackW = Math.max(Math.round(x(lastD)), 600);
  const gates = tl.gates.map((g) => ({ ...g, day: M.toDay(g.date) }));
  const today = M.toDay(new Date().toLocaleDateString('en-CA'));

  const grid = $('#grid');
  grid.style.width = LABEL_W + trackW + 'px';
  grid.style.setProperty('--wk', 7 * ppd + 'px');
  grid.style.setProperty('--off', ((((4 - (oD % 7)) % 7) + 7) % 7) * ppd + 'px'); // align to Mondays

  const lines = (parent) => {
    for (const g of gates) parent.append(h('div', { class: 'line', style: { left: x(g.day) + 'px' } }));
    if (today >= oD && today <= lastD) parent.append(h('div', { class: 'line today', title: 'Today', style: { left: x(today) + 'px' } }));
  };

  // ----- header: gate markers, phase band, month ruler -----
  const hdr = h('div', { class: 'track hdr-track', style: { width: trackW + 'px' } });
  const band = h('div', { class: 'band' });
  const bounds = [sD, ...gates.map((g) => g.day), eD];
  for (let i = 0; i < bounds.length - 1; i++) {
    const w = x(bounds[i + 1]) - x(bounds[i]);
    if (w <= 0) continue;
    const label = i < gates.length ? gates[i].phase || `Phase ${i + 1}` : '';
    band.append(h('div', { class: 'bseg' + (i % 2 ? ' alt' : ''), style: { left: x(bounds[i]) + 'px', width: w + 'px' } }, label));
  }
  band.append(
    h('div', { class: 'edge l', title: `Start ${tl.start} - drag to move`, style: { left: x(sD) - 4 + 'px' }, onpointerdown: (e) => startDrag(e, 'start') }),
    h('div', { class: 'edge r', title: `End ${tl.end} - drag to move`, style: { left: x(eD) - 4 + 'px' }, onpointerdown: (e) => startDrag(e, 'end') }),
  );
  hdr.append(band);

  let cur = new Date(oD * M.DAY_MS);
  cur = Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), 1);
  while (cur / M.DAY_MS <= lastD) {
    const day = Math.round(cur / M.DAY_MS);
    if (x(day) >= 0) hdr.append(h('div', { class: 'month', style: { left: x(day) + 'px' } }, fmtMonth(day)));
    const d = new Date(cur);
    cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }

  let prevX = -1e9;
  let prevLane = 1;
  gates.forEach((g, i) => {
    const px = x(g.day);
    const lane = px - prevX < 110 ? 1 - prevLane : 0;
    prevX = px;
    prevLane = lane;
    const top = 4 + lane * 34;
    const down = (e) => startDrag(e, 'gate', i);
    hdr.append(
      h('div', { class: 'pole', style: { left: px + 'px', top: top + 30 + 'px' } }),
      h('div', { class: 'gflag', title: 'Drag to move', style: { left: px + 'px', top: top + 'px' }, onpointerdown: down },
        h('b', {}, g.name), h('small', {}, fmtShort(g.date))),
      h('div', { class: 'tri', title: 'Drag to move', style: { left: px - 8 + 'px' }, onpointerdown: down }),
    );
  });
  lines(hdr);

  const nodes = [h('div', { class: 'hdr' }, h('div', { class: 'hdr-pad' }), hdr)];

  // ----- teams -----
  for (const team of tl.teams.filter((t) => !t.hidden)) {
    const rowEls = team.rows.filter((r) => !r.hidden).map((row) => renderRow(team, row, { x, dayAt, gates, sD, trackW, lines }));
    nodes.push(h('div', { class: 'team', style: { '--c': team.color } },
      h('div', { class: 'group' },
        h('input', { type: 'color', value: team.color, title: 'Team colour', onchange: (e) => { team.color = e.target.value; renderGrid(); persist(); } }),
        h('input', { class: 'name', value: team.name, spellcheck: 'false', oninput: (e) => { team.name = e.target.value; persist(); } }),
        h('span', {},
          h('button', { type: 'button', class: 'icon', title: 'Add scope row', onclick: () => commit(M.addRow(tl, team.id)) }, '+ row'),
          h('button', { type: 'button', class: 'icon', title: 'Hide team (dates unaffected)', onclick: () => setHidden(team, true) }, '👁'),
          h('button', { type: 'button', class: 'icon', title: 'Remove team', onclick: () => confirm(`Remove team "${team.name}"?`) && commit(M.removeTeam(tl, team.id)) }, '×'),
        ),
      ),
      h('div', { class: 'rows', style: { width: ROW_LABEL_W + trackW + 'px' } }, ...rowEls),
    ));
  }

  grid.replaceChildren(...nodes);
}

function renderRow(team, row, { x, dayAt, gates, sD, trackW, lines }) {
  const tl = state.tl;
  const track = h('div', { class: 'track' });
  lines(track);

  // pale per-phase scope text (double-click the empty track to set one)
  gates.forEach((g, i) => {
    const text = row.scopes[g.id];
    if (!text) return;
    const from = i === 0 ? sD : gates[i - 1].day;
    if (x(g.day) - x(from) <= 0) return;
    track.append(h('div', { class: 'scope', style: { left: x(from) + 4 + 'px', width: x(g.day) - x(from) - 8 + 'px' } }, text));
  });
  track.addEventListener('dblclick', (e) => {
    if (e.target !== track && !e.target.classList.contains('line')) return;
    const day = dayAt(e.clientX - track.getBoundingClientRect().left);
    const i = gates.findIndex((g) => day < g.day);
    if (i < 0) return;
    const v = prompt(`Scope for "${row.name}" in ${gates[i].phase || gates[i].name} (empty to clear)`, row.scopes[gates[i].id] || '');
    if (v === null) return;
    if (v.trim()) row.scopes[gates[i].id] = v.trim();
    else delete row.scopes[gates[i].id];
    persist();
    renderGrid();
  });

  // lay tasks and events out in lanes so they never overlap
  const items = [
    ...(row.tasks || []).filter((i) => !i.hidden).map((it) => {
      const x1 = x(M.toDay(it.start));
      return { it, kind: 'tasks', x1, x2: Math.max(x(M.toDay(it.end)), x1 + 36) };
    }),
    ...(row.events || []).filter((i) => !i.hidden).map((it) => {
      const cx = x(M.toDay(it.date));
      return { it, kind: 'events', x1: cx - 9, x2: cx + 14 + it.name.length * 6.2 };
    }),
  ].sort((a, b) => a.x1 - b.x1);
  const laneEnds = [];
  for (const item of items) {
    let lane = laneEnds.findIndex((end) => end + 4 <= item.x1);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = item.x2;
    item.lane = lane;
  }
  const height = Math.max(1, laneEnds.length) * LANE_H + PAD * 2;
  track.style.height = height + 'px';
  track.style.width = trackW + 'px';

  for (const { it, kind, x1, x2, lane } of items) {
    const top = PAD + lane * LANE_H + 'px';
    const del = h('b', { class: 'del', title: 'Remove', onclick: (e) => { e.stopPropagation(); commit(M.removeItem(tl, team.id, row.id, kind, it.id)); } }, '×');
    const hideBtn = h('b', { class: 'del hide', title: 'Hide (not deleted, dates unaffected)', onclick: (e) => { e.stopPropagation(); setHidden(it, true); } }, '👁');
    let el;
    if (kind === 'tasks') {
      el = h('div', {
        class: 'task', title: `${it.name}\n${fmtShort(it.start)} - ${fmtShort(it.end)}\n(double-click to rename)`,
        style: { left: x1 + 'px', top, width: x2 - x1 + 'px' },
        onpointerdown: (e) => startItemDrag(e, it, kind, team.id, row.id),
        ondblclick: () => renameItem(el, it),
      }, h('i', { class: 'grip l' }), h('span', {}, it.name), h('i', { class: 'grip r' }), del, hideBtn);
    } else {
      el = h('div', {
        class: 'event', title: `${it.name} - ${fmtShort(it.date)}\n(double-click to rename)`,
        style: { left: x1 + 'px', top },
        onpointerdown: (e) => startItemDrag(e, it, kind),
        ondblclick: () => renameItem(el, it),
      }, h('i', { class: 'dia' }), h('span', {}, it.name), del, hideBtn);
    }
    track.append(el);
  }

  return h('div', { class: 'row', style: { '--c': team.color } },
    h('div', { class: 'rlabel' },
      h('input', { class: 'name', value: row.name, spellcheck: 'false', oninput: (e) => { row.name = e.target.value; persist(); } }),
      h('span', {},
        h('button', { type: 'button', class: 'icon', title: 'Add a task bar', onclick: () => commit(M.addTask(tl, team.id, row.id)) }, '+ bar'),
        h('button', { type: 'button', class: 'icon', title: 'Add a diamond event', onclick: () => commit(M.addEvent(tl, team.id, row.id)) }, '+ ◆'),
        h('button', { type: 'button', class: 'icon', title: 'Hide row (dates unaffected)', onclick: () => setHidden(row, true) }, '👁'),
        h('button', { type: 'button', class: 'icon', title: 'Remove row', onclick: () => commit(M.removeRow(tl, team.id, row.id)) }, '×'),
      ),
    ),
    track,
  );
}

function renameItem(el, item) {
  const input = h('input', { class: 'seg-edit', value: item.name, spellcheck: 'false' });
  el.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save && input.value.trim()) {
      item.name = input.value.trim();
      persist();
    }
    renderGrid();
  };
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
}

// ---------- dragging ----------
// Task bars: drag the body to move, the left/right grips to resize. Diamonds just move.
function startItemDrag(e, item, kind, teamId, rowId) {
  if (e.target.classList.contains('del') || e.target.tagName === 'INPUT') return;
  e.preventDefault();
  const zone = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
  const x0 = e.clientX;
  const base = { ...item };
  const baseTl = structuredClone(state.tl);
  // Right edge of a bar ripples through the timeline unless the mode is "move only that date".
  const ripple = kind === 'tasks' && zone === 'r' && state.mode !== 'single';
  let last = 0;
  if (ripple) state.dragging = true;
  document.body.classList.add('dragging');
  const onMove = (ev) => {
    const d = Math.round((ev.clientX - x0) / state.ppd);
    if (d === last) return;
    last = d;
    if (ripple) {
      const newEnd = Math.max(M.toDay(base.end) + d, M.toDay(base.start));
      state.tl = M.stretchAt(baseTl, base.end, M.toIso(newEnd), opts(), { teamId, rowId, id: base.id });
      const own = newEnd - M.toDay(base.end);
      const moved = state.tl.gates.filter((g, i) => g.date !== baseTl.gates[i].date).length;
      setStatus(`${base.name}: ${own >= 0 ? '+' : ''}${own} d` + (moved ? ` · ${moved} gate${moved > 1 ? 's' : ''} moved` : ''), 'hint');
      syncToolbar();
      renderGrid();
      return;
    }
    if (kind === 'events') item.date = M.toIso(M.toDay(base.date) + d);
    else {
      const s = M.toDay(base.start);
      const en = M.toDay(base.end);
      if (zone === 'move') { item.start = M.toIso(s + d); item.end = M.toIso(en + d); }
      else if (zone === 'l') item.start = M.toIso(Math.min(s + d, en));
      else item.end = M.toIso(Math.max(en + d, s));
    }
    renderGrid();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    document.body.classList.remove('dragging');
    if (ripple) {
      state.dragging = false;
      render();
    }
    if (last !== 0) persist();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp, { once: true });
  window.addEventListener('pointercancel', onUp, { once: true });
}

function startDrag(e, kind, index) {
  e.preventDefault();
  const base = structuredClone(state.tl);
  const x0 = e.clientX;
  const baseDay = kind === 'start' ? M.toDay(base.start) : kind === 'end' ? M.toDay(base.end) : M.toDay(base.gates[index].date);
  const label = kind === 'gate' ? base.gates[index].name : kind === 'start' ? 'Start' : 'End';
  state.dragging = true;
  document.body.classList.add('dragging');

  const onMove = (ev) => {
    const days = Math.round((ev.clientX - x0) / state.ppd);
    const iso = M.toIso(baseDay + days);
    const next = kind === 'start' ? M.moveStart(base, iso, opts())
      : kind === 'end' ? M.setEnd(base, iso)
      : M.moveGate(base, index, iso, opts());
    state.tl = next;
    const moved = next.gates.filter((g, i) => g.date !== base.gates[i].date && !(kind === 'gate' && i === index)).length;
    const own = kind === 'start' ? M.toDay(next.start) - baseDay : kind === 'end' ? M.toDay(next.end) - baseDay : M.toDay(next.gates[index].date) - baseDay;
    setStatus(`${label}: ${own >= 0 ? '+' : ''}${own} d` + (moved ? ` · ${moved} later gate${moved > 1 ? 's' : ''} moved` : ''), 'hint');
    syncToolbar();
    renderGrid();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    state.dragging = false;
    document.body.classList.remove('dragging');
    render();
    persist();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp, { once: true });
  window.addEventListener('pointercancel', onUp, { once: true });
}

// ---------- toolbar wiring ----------
function fit() {
  const { tl } = state;
  state.origin = M.toDay(tl.start) - 14;
  const span = M.toDay(tl.end) + 30 - state.origin;
  const avail = $('#scroller').clientWidth - LABEL_W - 24;
  state.ppd = Math.min(24, Math.max(2, Math.round((avail / span) * 2) / 2));
  render();
  $('#scroller').scrollLeft = 0;
}

function setPresenting(on) {
  document.body.classList.toggle('presenting', on);
  history.replaceState(null, '', on ? '#present' : location.pathname + location.search);
  $('#hidden-panel').hidden = true;
  requestAnimationFrame(fit); // the toolbar is gone, so use the extra space
}

function wire() {
  $('#reset').addEventListener('click', () => {
    if (!confirm('Discard your changes in this browser and go back to the sample plan?')) return;
    localStorage.removeItem(LS_KEY);
    location.reload();
  });
  $('#present').addEventListener('click', () => setPresenting(true));
  $('#exit-present').addEventListener('click', () => setPresenting(false));
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const on = document.body.classList.contains('presenting');
    if (e.key === 'Escape' && on) setPresenting(false);
    else if (e.key.toLowerCase() === 'p') setPresenting(!on);
  });
  $('#title').addEventListener('input', (e) => { state.tl.title = e.target.value; document.title = e.target.value || 'Timeline Manager'; persist(); });
  $('#start').addEventListener('change', (e) => e.target.value && commit(M.moveStart(state.tl, e.target.value, opts())));
  $('#end').addEventListener('change', (e) => e.target.value && commit(M.setEnd(state.tl, e.target.value)));
  $('#mode').addEventListener('change', (e) => { state.mode = e.target.value; syncToolbar(); });
  $('#ratio').addEventListener('input', (e) => { state.ratio = Math.min(100, Math.max(0, Number(e.target.value) || 0)); });
  $('#zoom').addEventListener('input', (e) => { state.ppd = Number(e.target.value); renderGrid(); });
  $('#fit').addEventListener('click', fit);
  $('#hidden-btn').addEventListener('click', () => { $('#hidden-panel').hidden = !$('#hidden-panel').hidden; });
  $('#add-team').addEventListener('click', () => commit(M.addTeam(state.tl)));
  $('#add-gate').addEventListener('click', () => commit(M.insertGate(state.tl, state.tl.gates.length - 1)));

  $('#export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state.tl, null, 2)], { type: 'application/json' }));
    const a = h('a', { href: url, download: `${(state.tl.title || 'timeline').replace(/\W+/g, '-').toLowerCase()}.json` });
    a.click();
    URL.revokeObjectURL(url);
  });
  $('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      state.tl = M.normalize(JSON.parse(await file.text()));
      fit();
      persist();
    } catch {
      setStatus('Import failed: not a valid timeline file', 'err');
    }
  });
}

async function init() {
  wire();
  let raw = null;
  try {
    const r = await fetch('/api/timeline');
    if (!r.ok) throw new Error(r.status);
    raw = await r.json();
  } catch {
    // No server: use this browser's saved copy, else the bundled sample (timeline.json).
    state.static = true;
    $('#reset').hidden = false;
    try { raw = JSON.parse(localStorage.getItem(LS_KEY)); } catch { /* ignore */ }
    if (!raw) {
      try { raw = await (await fetch('timeline.json')).json(); } catch { /* ignore */ }
    }
  }
  const today = new Date().toLocaleDateString('en-CA');
  state.tl = M.normalize(raw || { title: 'New timeline', start: today, end: M.toIso(M.toDay(today) + 180), gates: [], teams: [] });
  document.title = state.tl.title;
  fit();
  setStatus('');
  if (location.hash === '#present') setPresenting(true);
}

init();
