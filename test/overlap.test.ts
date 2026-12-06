import test from 'node:test';
import assert from 'node:assert/strict';
import { collisions, crosses, textWidth, wrap, type Placed } from '../src/draw/overlap.ts';

const page = (p: Partial<Placed>): Placed => ({ area: { x0: 0, y0: 0, x1: 300, y1: 200 }, boxes: [], texts: [], segments: [], borders: [], ...p });
const box = (id: number, x0: number, y0: number, x1: number, y1: number, name = `b${id}`) => ({ id, x0, y0, x1, y1, name });
const text = (s: string, x0: number, y0: number, o: object = {}) => ({ s, x0, y0, x1: x0 + textWidth(s), y1: y0 + 14, ...o });

test('a clean page has no problems', () => {
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 100, 60), box(2, 150, 10, 250, 60)], texts: [text('one', 20, 20, { box: 1 })], segments: [{ a: [100, 35], b: [150, 35], line: 1 }] })), []);
});

test('a box over a box, and a box that leaves the diagram', () => {
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 100, 60, 'A'), box(2, 90, 20, 180, 70, 'B')] })), ['box "A" over box "B"']);
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 100, 60), box(2, 260, 10, 340, 60, 'wide')] })), ['box "wide" leaves the diagram']);
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 100, 60), box(2, 100, 10, 190, 60)] })), [], 'boxes that touch do not overlap');
});

test('a label over a label, over a box that is not its own, and one that leaves the diagram', () => {
  assert.deepEqual(collisions(page({ texts: [text('first', 20, 20), text('second', 40, 24)] })), ['label "first" over label "second"']);
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 200, 60, 'X')], texts: [text('loose', 30, 30)] })), ['label "loose" over box "X"']);
  assert.deepEqual(collisions(page({ texts: [text('out', 290, 20)] })), ['label "out" leaves the diagram']);
  assert.deepEqual(collisions(page({ texts: [text('top', 20, -5)] })), ['label "top" leaves the diagram']);
});

test('text wider than its box', () => {
  const t = text('a long text', 15, 20, { box: 1 });
  assert.deepEqual(collisions(page({ boxes: [box(1, 10, 10, 60, 60)], texts: [t] })), ['"a long text" is wider than its box']);
});

test('a line through a label of another line, a box, or a column border', () => {
  assert.deepEqual(collisions(page({ texts: [text('word', 100, 90, { line: 1 })], segments: [{ a: [0, 97], b: [300, 97], line: 2 }] })), ['a line crosses label "word"']);
  assert.deepEqual(collisions(page({ texts: [text('word', 100, 90, { line: 1 })], segments: [{ a: [0, 97], b: [300, 97], line: 1 }] })), [], 'its own line may run under it');
  assert.deepEqual(collisions(page({ texts: [text('word', 100, 90, { line: 1, mask: true })], segments: [{ a: [0, 97], b: [300, 97], line: 2 }] })), [], 'a label with a background hides the line');
  assert.match(collisions(page({ boxes: [box(1, 100, 50, 200, 100, 'Z')], segments: [{ a: [50, 75], b: [250, 75], line: 1 }] }))[0], /a line crosses box "Z"/);
  assert.deepEqual(collisions(page({ boxes: [box(1, 100, 50, 200, 100)], segments: [{ a: [50, 75], b: [100, 75], line: 1 }] })), [], 'a line may end at a box');
  assert.deepEqual(collisions(page({ boxes: [box(1, 100, 50, 200, 100)], segments: [{ a: [50, 75], b: [250, 75], line: 1, joins: [1] }] })), [], 'a line may enter the box it joins');
  assert.deepEqual(collisions(page({ texts: [text('lane', 90, 20)], borders: [[[100, 0], [100, 200]]] })), ['a column border crosses label "lane"']);
});

test('crosses is exact for slanted lines too', () => {
  const r = { x0: 100, y0: 100, x1: 200, y1: 200 };
  assert.equal(crosses([0, 0], [300, 300], r, 2), true);
  assert.equal(crosses([0, 100], [100, 0], r, 2), false);
  assert.equal(crosses([150, 0], [150, 300], r, 2), true);
  assert.equal(crosses([0, 150], [100, 150], r, 2), false);
  assert.equal(crosses([0, 99], [300, 99], r, 0), false);
});

test('wrap breaks between words and keeps long words whole', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('extraordinarily short', 5), ['extraordinarily', 'short']);
  assert.deepEqual(wrap('a\nbb cc', 4), ['a', 'bb', 'cc']);
});
