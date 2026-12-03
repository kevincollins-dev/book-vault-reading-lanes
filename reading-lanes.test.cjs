const {test} = require('node:test');
const assert = require('node:assert/strict');
const lanes = require('./reading-lanes.cjs');

const books = [
  {id: 'harbor', title: 'The Lantern Harbor', author: 'Avery North', status: 'reading', pages: 300, currentPage: 100, startDate: '2026-01-01'},
  {id: 'orchard', title: 'The Clockwork Orchard', author: 'Rowan Grey', status: 'tbr', pages: 150},
  {id: 'map', title: 'A Map of Winter', author: 'Avery North', status: 'tbr', pages: 240},
];
const empty = () => ({version: 1, stamp: 'start', warnings: true, lanes: [
  {id: 'a', name: 'Lane A', entries: []},
  {id: 'b', name: 'Lane B', entries: []},
]});
const add = (lane, id, options = {}) => ({op: 'add_book', lane, id, bookId: id, ...options});
const apply = (plan, commands) => lanes.reduce(plan, commands, books, 'test-revision');

test('adds, reorders and moves entries without mutating the original plan', () => {
  const original = apply(empty(), [add('a', 'harbor'), add('a', 'orchard'), add('a', 'map')]);
  const changed = apply(original, [
    {op: 'move', entry: 'map', lane: 'a', before: 'orchard'},
    {op: 'move', entry: 'orchard', lane: 'b'},
  ]);
  assert.deepEqual(changed.lanes.map(l => l.entries.map(e => e.id)), [['harbor', 'map'], ['orchard']]);
  assert.deepEqual(original.lanes.map(l => l.entries.map(e => e.id)), [['harbor', 'orchard', 'map'], []]);
});

test('rejects the same book in two lanes', () => {
  const plan = apply(empty(), [add('a', 'orchard')]);
  assert.throws(() => apply(plan, [{...add('b', 'orchard'), id: 'duplicate'}]), /already planned/);
});

test('guards against starting while another book is active in that lane', () => {
  const blocked = apply(empty(), [add('a', 'harbor'), add('a', 'orchard')]);
  assert.throws(() => lanes.guard(blocked, books, 'a', 'orchard', 0, '2026-01-05', false), /Finish or move/);
  const independent = apply(blocked, [{op: 'move', entry: 'orchard', lane: 'b'}]);
  assert.equal(lanes.guard(independent, books, 'b', 'orchard', 0, '2026-01-05', false).id, 'orchard');
});

test('guards against starting before a prerequisite is finished', () => {
  const plan = apply(empty(), [add('b', 'map', {requires:[{bookId:'harbor'}]})]);
  assert.throws(() => lanes.guard(plan, books, 'b', 'map', 0, '2026-01-05', false), /prerequisite/);
});

test('separates the current book from the queue and avoids inventing a pace', () => {
  const plan = apply(empty(), [add('a', 'harbor'), add('a', 'map'), add('b', 'orchard')]);
  const [a, b] = lanes.forecast(plan, books, '2026-01-05');
  assert.equal(a.current[0].v.book.id, 'harbor');
  assert.equal(a.next.v.book.id, 'map');
  assert.equal(a.pace.rate, 20);
  assert.equal(a.next.v.start, '2026-01-16');
  assert.equal(b.pace.rate, null);
  assert.equal(b.next.v.finish, '');
});
