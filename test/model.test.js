import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../public/model.js';

const base = () => ({
  title: 't',
  start: '2027-01-04',
  end: '2027-05-01',
  gates: [
    { id: 'a', name: 'A', date: '2027-02-01' },
    { id: 'b', name: 'B', date: '2027-03-01' },
    { id: 'c', name: 'C', date: '2027-04-01' },
  ],
  teams: [{ id: 't1', name: 'T', color: '#000', rows: [{ id: 'r1', name: 'R', scopes: { a: 'x', b: 'y' } }] }],
});
const dates = (tl) => tl.gates.map((g) => g.date);

test('push moves every later gate and the end 1:1', () => {
  const tl = M.moveGate(base(), 1, '2027-03-11', { mode: 'push' });
  assert.deepEqual(dates(tl), ['2027-02-01', '2027-03-11', '2027-04-11']);
  assert.equal(tl.end, '2027-05-11');
});

test('push also works backwards', () => {
  const tl = M.moveGate(base(), 1, '2027-02-24', { mode: 'push' });
  assert.deepEqual(dates(tl), ['2027-02-01', '2027-02-24', '2027-03-27']);
  assert.equal(tl.end, '2027-04-26');
});

test('ratio moves later gates by a fraction of the shift', () => {
  const tl = M.moveGate(base(), 0, '2027-02-11', { mode: 'ratio', ratio: 50 });
  assert.deepEqual(dates(tl), ['2027-02-11', '2027-03-06', '2027-04-06']);
  assert.equal(tl.end, '2027-05-06');
});

test('single moves only that gate and is capped by the next gate', () => {
  let tl = M.moveGate(base(), 1, '2027-03-11', { mode: 'single' });
  assert.deepEqual(dates(tl), ['2027-02-01', '2027-03-11', '2027-04-01']);
  tl = M.moveGate(base(), 1, '2027-06-01', { mode: 'single' });
  assert.equal(tl.gates[1].date, '2027-04-01');
});

test('a gate cannot move before the previous gate or the start', () => {
  assert.equal(M.moveGate(base(), 1, '2027-01-01', { mode: 'push' }).gates[1].date, '2027-02-01');
  assert.equal(M.moveGate(base(), 0, '2026-12-01', { mode: 'push' }).gates[0].date, '2027-01-04');
});

test('moving the start in push mode shifts everything', () => {
  const tl = M.moveStart(base(), '2027-01-11', { mode: 'push' });
  assert.equal(tl.start, '2027-01-11');
  assert.deepEqual(dates(tl), ['2027-02-08', '2027-03-08', '2027-04-08']);
  assert.equal(tl.end, '2027-05-08');
});

test('moving the start in single mode keeps gates and stops at the first gate', () => {
  let tl = M.moveStart(base(), '2027-01-11', { mode: 'single' });
  assert.deepEqual(dates(tl), ['2027-02-01', '2027-03-01', '2027-04-01']);
  tl = M.moveStart(base(), '2027-03-20', { mode: 'single' });
  assert.equal(tl.start, '2027-02-01');
});

test('end date never goes before the last gate', () => {
  assert.equal(M.setEnd(base(), '2027-01-01').end, '2027-04-01');
});

test('insertGate adds a gate halfway; removeGate drops its scopes', () => {
  let tl = M.insertGate(base(), 0, 'Mid');
  assert.equal(tl.gates.length, 4);
  assert.equal(tl.gates[1].name, 'Mid');
  assert.equal(tl.gates[1].date, '2027-02-15');
  tl = M.removeGate(base(), 0);
  assert.equal(tl.gates.length, 2);
  assert.deepEqual(tl.teams[0].rows[0].scopes, { b: 'y' });
});

test('operations do not mutate their input', () => {
  const tl = base();
  M.moveGate(tl, 0, '2027-02-20', { mode: 'push' });
  M.addTeam(tl);
  assert.deepEqual(tl, base());
});

test('normalize sorts gates and fills ids', () => {
  const tl = M.normalize({ start: '2027-01-01', end: '2027-01-02', gates: [{ name: 'late', date: '2027-03-01' }, { name: 'early', date: '2027-02-01' }] });
  assert.deepEqual(tl.gates.map((g) => g.name), ['early', 'late']);
  assert.ok(tl.gates.every((g) => g.id));
  assert.equal(tl.end, '2027-03-01');
});

const withItems = () => {
  const tl = base();
  tl.teams[0].rows[0].tasks = [{ id: 'k1', name: 'K', start: '2027-02-01', end: '2027-03-01' }];
  tl.teams[0].rows[0].events = [{ id: 'e1', name: 'E', date: '2027-03-16' }];
  return tl;
};

test('push shifts tasks and events that sit after the moved gate', () => {
  const tl = M.moveGate(withItems(), 0, '2027-02-11', { mode: 'push' });
  const r = tl.teams[0].rows[0];
  assert.equal(r.tasks[0].start, '2027-02-11');
  assert.equal(r.tasks[0].end, '2027-03-11');
  assert.equal(r.events[0].date, '2027-03-26');
});

test('single mode never stretches a task; it keeps its duration and start phase position', () => {
  const tl = M.moveGate(withItems(), 1, '2027-03-15', { mode: 'single' });
  const r = tl.teams[0].rows[0];
  assert.equal(r.tasks[0].start, '2027-02-01');
  assert.equal(r.tasks[0].end, '2027-03-01'); // unchanged length
  assert.equal(r.events[0].date, '2027-03-23'); // events still follow their phase
});

test('addTask / addEvent / removeItem', () => {
  let tl = M.addTask(base(), 't1', 'r1');
  tl = M.addEvent(tl, 't1', 'r1');
  const r = tl.teams[0].rows[0];
  assert.equal(r.tasks.length, 1);
  assert.equal(r.events.length, 1);
  tl = M.removeItem(tl, 't1', 'r1', 'tasks', r.tasks[0].id);
  assert.equal(tl.teams[0].rows[0].tasks.length, 0);
});

test('stretchAt: extending a task end pushes later gates, tasks and the end 1:1', () => {
  const tl = withItems(); // task 02-01 -> 03-01, event 03-16
  const out = M.stretchAt(tl, '2027-03-01', '2027-03-11', { mode: 'push' }, { teamId: 't1', rowId: 'r1', id: 'k1' });
  assert.deepEqual(dates(out), ['2027-02-01', '2027-03-11', '2027-04-11']); // gate b sits on the cut, so it follows
  assert.equal(out.teams[0].rows[0].tasks[0].end, '2027-03-11');
  assert.equal(out.teams[0].rows[0].events[0].date, '2027-03-26');
  assert.equal(out.end, '2027-05-11');
});

test('stretchAt: gates before the cut stay; shrinking pulls later ones in', () => {
  const out = M.stretchAt(withItems(), '2027-02-15', '2027-02-10', { mode: 'push' });
  assert.equal(out.gates[0].date, '2027-02-01');
  assert.equal(out.gates[1].date, '2027-02-24');
  assert.equal(out.end, '2027-04-26');
});

test('normalize keeps hidden flags; hidden tasks still move with the plan', () => {
  const tl = withItems();
  tl.teams[0].hidden = true;
  tl.teams[0].rows[0].tasks[0].hidden = true;
  const n = M.normalize(tl);
  assert.equal(n.teams[0].hidden, true);
  assert.equal(n.teams[0].rows[0].tasks[0].hidden, true);
  assert.equal(n.teams[0].rows[0].hidden, undefined);
  const moved = M.moveGate(n, 0, '2027-02-11', { mode: 'push' });
  assert.equal(moved.teams[0].rows[0].tasks[0].start, '2027-02-11');
  assert.equal(moved.teams[0].rows[0].tasks[0].hidden, true);
});

test('stretchAt never stretches other tasks: a bar crossing the cut keeps its length and place', () => {
  const tl = withItems();
  tl.teams[0].rows[0].tasks.push({ id: 'k2', name: 'Across', start: '2027-02-10', end: '2027-03-20' }); // spans cut 03-01
  tl.teams[0].rows[0].tasks.push({ id: 'k3', name: 'After', start: '2027-03-05', end: '2027-03-15' });
  const out = M.stretchAt(tl, '2027-03-01', '2027-03-11', { mode: 'push' }, { teamId: 't1', rowId: 'r1', id: 'k1' });
  const t = Object.fromEntries(out.teams[0].rows[0].tasks.map((k) => [k.id, k]));
  assert.deepEqual([t.k2.start, t.k2.end], ['2027-02-10', '2027-03-20']); // unchanged
  assert.deepEqual([t.k3.start, t.k3.end], ['2027-03-15', '2027-03-25']); // shifted, same length
  assert.equal(t.k1.end, '2027-03-11'); // only the dragged bar grew
});
