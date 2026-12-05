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

const scheduledFixture = (startDate, history = true) => {
  const catalog = [
    ...(history ? [{
      id: 'history', title: 'When the Tide Turns', author: 'Rowan Grey',
      status: 'finished', pages: 100, startDate: '2026-12-01', endDate: '2026-12-05',
    }] : []),
    {
      id: 'scheduled', title: 'The Cartographer’s Lantern', author: 'Avery North',
      status: 'reading', pages: 100, currentPage: 0, startDate,
    },
    {id: 'queued', title: 'The Quiet Coast', author: 'Rowan Grey', status: 'tbr', pages: 40},
  ];
  const plan = lanes.reduce(empty(),
    catalog.map(book => add('a', book.id)), catalog, 'schedule-test');
  return {catalog, plan};
};

test('anchors a scheduled book to its future start and moves the queue behind it', () => {
  const {catalog, plan} = scheduledFixture('2026-12-10');
  const [lane] = lanes.forecast(plan, catalog, '2026-12-05');
  assert.equal(lane.pace.rate, 20);
  assert.equal(lane.current[0].v.start, '2026-12-10');
  assert.equal(lane.current[0].v.finish, '2026-12-14');
  assert.equal(lane.next.v.start, '2026-12-15');
  assert.equal(lane.next.v.finish, '2026-12-16');
});

test('carries a future-start forecast and queued dates across a year boundary', () => {
  const {catalog, plan} = scheduledFixture('2026-12-29');
  const [lane] = lanes.forecast(plan, catalog, '2026-12-27');
  assert.equal(lane.current[0].v.finish, '2027-01-02');
  assert.equal(lane.next.v.start, '2027-01-03');
  assert.equal(lane.next.v.finish, '2027-01-04');
});

test('preserves the scheduled start but does not invent a finish without history', () => {
  const {catalog, plan} = scheduledFixture('2026-12-10', false);
  const [lane] = lanes.forecast(plan, catalog, '2026-12-05');
  assert.equal(lane.current[0].v.start, '2026-12-10');
  assert.equal(lane.current[0].v.finish, '');
  assert.equal(lane.pace.rate, null);
  assert.equal(lane.next.v.start, '');
  assert.equal(lane.next.v.finish, '');
});
