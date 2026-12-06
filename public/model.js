// Pure timeline logic (no DOM) so it can be unit-tested with `npm test`.
//
// A timeline is:
//   { title, start, end,                       // ISO dates (YYYY-MM-DD)
//     gates: [{ id, name, phase, date }],      // ordered review gates; gate i ends phase i
//     teams: [{ id, name, color,
//               rows: [{ id, name, scopes: { [gateId]: "text" },
//                        tasks: [{ id, name, start, end }],
//                        events: [{ id, name, date }] }] }] }
//
// Phase i runs from the previous gate (or `start`) up to gate i, so rows stay connected
// across the whole timeline and stretch/shift automatically when gates move.

export const DAY_MS = 86400000;

export const toDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};
export const toIso = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);

export const uid = () => Math.random().toString(36).slice(2, 8);
const clone = (x) => structuredClone(x);

const PALETTE = ['#4f7cff', '#16a085', '#e67e22', '#8e44ad', '#d6336c', '#2c7a7b', '#b7791f'];

/**
 * How far the gates AFTER a moved date follow it.
 *   mode 'push'   -> 1:1 (everything to the right moves by the same duration)
 *   mode 'ratio'  -> `ratio` percent of the move (0-100), so phases shrink/grow
 *   mode 'single' -> 0 (only the dragged date moves; neighbours stay put)
 */
export function factorOf({ mode = 'push', ratio = 100 } = {}) {
  if (mode === 'single') return 0;
  if (mode === 'ratio') return Math.min(100, Math.max(0, Number(ratio) || 0)) / 100;
  return 1;
}

const work = (tl) => ({ start: toDay(tl.start), end: toDay(tl.end), gates: tl.gates.map((g) => toDay(g.date)) });

// Piecewise-linear remap: a date keeps its relative position inside its phase when
// the phase anchors (start, gates, end) move, so tasks stretch/shift with their phase.
function remap(A, B, d) {
  const n = A.length;
  if (d <= A[0]) return d + (B[0] - A[0]);
  if (d >= A[n - 1]) return d + (B[n - 1] - A[n - 1]);
  for (let i = 0; i < n - 1; i++) {
    if (A[i] <= d && d < A[i + 1]) return Math.round(B[i] + ((d - A[i]) / (A[i + 1] - A[i])) * (B[i + 1] - B[i]));
  }
  return d;
}

const finish = (tl, w, extra) => {
  const oldA = [toDay(tl.start), ...tl.gates.map((g) => toDay(g.date)), toDay(tl.end)];
  // Keep order: start <= gate0 <= gate1 ... <= end.
  let floor = w.start;
  for (let i = 0; i < w.gates.length; i++) {
    w.gates[i] = Math.max(w.gates[i], floor);
    floor = w.gates[i];
  }
  w.end = Math.max(w.end, floor);
  let newA = [w.start, ...w.gates, w.end];
  let oldAnchors = oldA;
  if (extra) {
    // an extra anchor at a non-gate date (e.g. the end of a task bar being resized)
    const at = oldA.findIndex((a) => a >= extra.cut);
    const idx = at < 0 ? oldA.length : at;
    const lo = idx > 0 ? newA[idx - 1] : -Infinity;
    const hi = idx < newA.length ? newA[idx] : Infinity;
    extra.to = Math.min(hi, Math.max(lo, extra.to));
    oldAnchors = [...oldA.slice(0, idx), extra.cut, ...oldA.slice(idx)];
    newA = [...newA.slice(0, idx), extra.to, ...newA.slice(idx)];
  }
  const out = clone(tl);
  out.start = toIso(w.start);
  out.end = toIso(w.end);
  out.gates.forEach((g, i) => (g.date = toIso(w.gates[i])));
  const map = (iso) => toIso(remap(oldAnchors, newA, toDay(iso)));
  for (const t of out.teams) {
    for (const r of t.rows) {
      for (const k of r.tasks ?? []) { k.start = map(k.start); k.end = map(k.end); }
      for (const ev of r.events ?? []) ev.date = map(ev.date);
    }
  }
  if (extra?.target) {
    const { teamId, rowId, id } = extra.target;
    const k = out.teams.find((t) => t.id === teamId)?.rows.find((r) => r.id === rowId)?.tasks.find((x) => x.id === id);
    if (k) k.end = toIso(extra.to);
  }
  return out;
};

/** Move gate `index` to `newIso`; later gates (and the end date) follow per `opts`. */
export function moveGate(tl, index, newIso, opts) {
  const w = work(tl);
  const f = factorOf(opts);
  const lo = index === 0 ? w.start : w.gates[index - 1];
  let target = Math.max(toDay(newIso), lo);
  if (f === 0 && index < w.gates.length - 1) target = Math.min(target, w.gates[index + 1]);
  const delta = target - w.gates[index];
  w.gates[index] = target;
  const shift = Math.round(delta * f);
  for (let j = index + 1; j < w.gates.length; j++) w.gates[j] += shift;
  if (f > 0) w.end += shift;
  return finish(tl, w);
}

/** Move the start date; gates and end follow per `opts`. */
export function moveStart(tl, newIso, opts) {
  const w = work(tl);
  const f = factorOf(opts);
  let target = toDay(newIso);
  if (f === 0) target = Math.min(target, w.gates.length ? w.gates[0] : w.end);
  const delta = target - w.start;
  w.start = target;
  const shift = Math.round(delta * f);
  w.gates = w.gates.map((d) => d + shift);
  if (f > 0) w.end += shift;
  return finish(tl, w);
}

/** Set the end date (never before the last gate). */
export function setEnd(tl, newIso) {
  const w = work(tl);
  w.end = toDay(newIso);
  return finish(tl, w);
}

/** Insert a gate after gate `afterIndex` (-1 = right after start), halfway to the next one. */
export function insertGate(tl, afterIndex, name = 'New gate') {
  const out = clone(tl);
  const prev = afterIndex < 0 ? out.start : out.gates[afterIndex].date;
  const next = afterIndex + 1 < out.gates.length ? out.gates[afterIndex + 1].date : out.end;
  const date = toIso(Math.floor((toDay(prev) + toDay(next)) / 2));
  out.gates.splice(afterIndex + 1, 0, { id: uid(), name, phase: '', date });
  return out;
}

export function removeGate(tl, index) {
  const out = clone(tl);
  const [gone] = out.gates.splice(index, 1);
  for (const t of out.teams) for (const r of t.rows) delete r.scopes[gone.id];
  return out;
}

export function addTeam(tl, name = 'New team') {
  const out = clone(tl);
  out.teams.push({
    id: uid(),
    name,
    color: PALETTE[out.teams.length % PALETTE.length],
    rows: [{ id: uid(), name: 'Scope 1', scopes: {}, tasks: [], events: [] }],
  });
  return out;
}

export function removeTeam(tl, teamId) {
  const out = clone(tl);
  out.teams = out.teams.filter((t) => t.id !== teamId);
  return out;
}

export function addRow(tl, teamId, name) {
  const out = clone(tl);
  const t = out.teams.find((x) => x.id === teamId);
  t.rows.push({ id: uid(), name: name || `Scope ${t.rows.length + 1}`, scopes: {}, tasks: [], events: [] });
  return out;
}

export function removeRow(tl, teamId, rowId) {
  const out = clone(tl);
  const t = out.teams.find((x) => x.id === teamId);
  t.rows = t.rows.filter((r) => r.id !== rowId);
  return out;
}

// `hidden: true` only affects display (hide in meetings); hidden items still move with the plan.
const vis = (x) => (x?.hidden ? { hidden: true } : {});

/** Fill in defaults and enforce ordering on loaded/imported data. */
export function normalize(raw) {
  const today = new Date().toLocaleDateString('en-CA');
  const tl = {
    title: raw?.title || 'Timeline',
    start: raw?.start || today,
    end: raw?.end || raw?.start || today,
    gates: (raw?.gates || []).map((g) => ({ id: g.id || uid(), name: g.name || 'Gate', phase: g.phase || '', date: g.date || raw.start || today })),
    teams: (raw?.teams || []).map((t, i) => ({
      ...vis(t),
      id: t.id || uid(),
      name: t.name || 'Team',
      color: t.color || PALETTE[i % PALETTE.length],
      rows: (t.rows || []).map((r) => ({
        ...vis(r),
        id: r.id || uid(),
        name: r.name || 'Scope',
        scopes: r.scopes || {},
        tasks: (r.tasks || []).map((k) => ({ ...vis(k), id: k.id || uid(), name: k.name || 'Task', start: k.start || raw.start || today, end: k.end || k.start || raw.start || today })),
        events: (r.events || []).map((e) => ({ ...vis(e), id: e.id || uid(), name: e.name || 'Event', date: e.date || raw.start || today })),
      })),
    })),
  };
  tl.gates.sort((a, b) => toDay(a.date) - toDay(b.date));
  return finish(tl, work(tl));
}

const findRow = (out, teamId, rowId) => out.teams.find((t) => t.id === teamId).rows.find((r) => r.id === rowId);

/** Add a task bar spanning the first phase (or a quarter of the timeline if there are no gates). */
export function addTask(tl, teamId, rowId, name = 'New task') {
  const out = clone(tl);
  const s = toDay(out.start);
  const e = out.gates.length ? toDay(out.gates[0].date) : s + Math.round((toDay(out.end) - s) / 4);
  (findRow(out, teamId, rowId).tasks ??= []).push({ id: uid(), name, start: toIso(s), end: toIso(Math.max(s, e)) });
  return out;
}

export function addEvent(tl, teamId, rowId, name = 'New event') {
  const out = clone(tl);
  const s = toDay(out.start);
  const e = out.gates.length ? toDay(out.gates[0].date) : s;
  (findRow(out, teamId, rowId).events ??= []).push({ id: uid(), name, date: toIso(Math.floor((s + e) / 2)) });
  return out;
}

export function removeItem(tl, teamId, rowId, kind, itemId) {
  const out = clone(tl);
  const r = findRow(out, teamId, rowId);
  r[kind] = (r[kind] ?? []).filter((x) => x.id !== itemId);
  return out;
}

/**
 * Stretch/shrink the timeline at an arbitrary date, e.g. when the right edge of a task bar
 * is dragged from `cutIso` to `newIso`. Gates and the end date at/after the cut follow per
 * `opts` (1:1 for 'push'); tasks and events keep their relative position inside their phase.
 * `target` ({teamId,rowId,id}) is the task being resized; its end lands exactly on `newIso`.
 */
export function stretchAt(tl, cutIso, newIso, opts, target) {
  const f = factorOf(opts);
  const cut = toDay(cutIso);
  const to = toDay(newIso);
  const shift = Math.round((to - cut) * f);
  const w = work(tl);
  w.gates = w.gates.map((d) => (d >= cut ? d + shift : d));
  if (f > 0 && w.end >= cut) w.end += shift;
  return finish(tl, w, { cut, to, target });
}
