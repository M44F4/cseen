import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/index.ts';
import { uml, Uml, type UmlSpec } from '../src/uml/index.ts';
import { HeadMark } from '../src/draw/heads.ts';
import { Words } from '../src/draw/words.ts';
import { crosses, type Placed } from '../src/draw/overlap.ts';

const all: UmlSpec = {
  kind: 'class', name: 'Everything',
  nodes: {
    user: { actor: 'User' }, add: { useCase: 'Borrow a book' },
    item: { class: 'Item', stereotype: 'dataclass', attrs: ['+ name : str'], ops: ['+ price() : int'] },
    shape: { class: 'Shape', stereotype: 'interface', ops: ['+ area() : float'] },
    s1: { state: 'open' }, a1: { action: 'Check it' }, d: { decision: true }, st: { start: true }, en: { end: true }, bx: { box: 'plain' },
  },
  frames: [{ title: 'System', around: ['add'] }],
  edges: [
    { from: 'user', to: 'add' }, { from: 'item', to: 'shape' }, { from: 'item', to: 'bx', head: 'compose', ends: ['*', '1'] },
    { from: 'st', to: 's1' }, { from: 's1', to: 'a1', label: 'go' }, { from: 'a1', to: 'd' }, { from: 'd', to: 'en', label: 'done' },
  ],
  wide: ['user add .', 'item shape bx', 'st s1 a1', 'd en .'],
};

test('every kind of node draws, and the diagram is clean', () => {
  const d = uml(all);
  assert.deepEqual(d.problems(), []);
  assert.deepEqual([...d.nodes.keys()], Object.keys(all.nodes));
  const svg = (() => { const s = new Scene({ view: 'front', size: [700, 700], padding: 8 }); s.add(d); return s.svg(); })();
  for (const word of ['User', 'Borrow a book', '«dataclass»', '+ price() : int', '«interface»', 'open', 'Check it', 'plain', 'class Everything', 'System']) assert.ok(svg.includes(`>${word}<`), word);
});

test('lines take their ends from UML unless told otherwise', () => {
  const d = uml(all);
  const heads = d.children.filter((c): c is HeadMark => c instanceof HeadMark).map((h) => h.kind);
  // actor to use case, class to interface, explicit compose, then plain transitions
  assert.deepEqual(heads, ['none', 'inherit', 'compose', 'open', 'open', 'open', 'open']);
  const dashes = d.lines.map((l) => l.o.dash);
  assert.deepEqual(dashes.map(Boolean), [false, true, false, false, false, false, false]);
});

test('a label in guillemets makes a dashed dependency; a guard after a decision gets brackets', () => {
  const d = uml({ kind: 'act', nodes: { a: { action: 'x' }, b: { action: 'y' }, c: { decision: true }, e: { end: true } }, edges: [{ from: 'a', to: 'b', label: '«use»' }, { from: 'c', to: 'e', label: 'yes' }], wide: ['a b', 'c e'] });
  assert.equal(d.lines[0].o.dash, '5 4');
  const s = new Scene({ view: 'front', size: [400, 300] });
  s.add(d);
  assert.match(s.svg(), />\[yes\]</);
  assert.match(s.svg(), />«use»</);
});

test('line ends are drawn in the size of the diagram', () => {
  for (const [kind, cut] of [['none', 0], ['open', 0], ['solid', 0.24], ['inherit', 0.32], ['compose', 0.42], ['aggregate', 0.42]] as const) {
    const m = new HeadMark(kind, 'ink');
    const stop = m.aim([10, 0], [0, 0]);
    assert.ok(Math.abs(stop[0] - (10 - cut)) < 1e-9 && Math.abs(stop[1]) < 1e-9, kind);
  }
});

test('the grid decides the places, and a key that repeats spans its cells', () => {
  const d = uml({ kind: 'class', nodes: { a: { class: 'A' }, b: { class: 'B' }, c: { class: 'C' } }, wide: ['a a', 'b c'] });
  const [a, b, c] = ['a', 'b', 'c'].map((k) => d.nodes.get(k)!.rect);
  assert.ok(a.y1 <= b.y0 && a.y1 <= c.y0, 'a is above b and c');
  assert.ok(b.x1 <= c.x0, 'b is left of c');
  assert.ok(Math.abs((a.x0 + a.x1) / 2 - (b.x0 + c.x1) / 2) < 1, 'a is centred over both columns');
});

test('mistakes in the grid are refused with a message', () => {
  const nodes = { a: { box: 'a' }, b: { box: 'b' } };
  assert.throws(() => uml({ kind: 'state', nodes, wide: ['a z'] }), /"z", which is not a node/);
  assert.throws(() => uml({ kind: 'state', nodes, wide: ['a'] }), /"b" is not in the wide grid/);
  assert.throws(() => uml({ kind: 'state', nodes, wide: ['a b', 'b a'] }), /does not fill a rectangle/);
  assert.throws(() => uml({ kind: 'state', nodes, wide: ['a b'] , narrow: ['a'] }, { narrow: true }), /not in the narrow grid/);
  assert.throws(() => uml({ kind: 'state', nodes, edges: [{ from: 'a', to: 'q' }], wide: ['a b'] }), /names a node that does not exist/);
  assert.throws(() => uml({ kind: 'state', nodes, frames: [{ title: 'f', around: ['q'] }], wide: ['a b'] }), /holds "q"/);
});

test('the same spec draws the same picture', () => {
  const draw = () => { const s = new Scene({ view: 'front', size: [700, 700] }); s.add(uml(all)); return s.svg(); };
  assert.equal(draw(), draw());
});

test('extent is the size of the drawing in diagram units, outer frame included', () => {
  const d = uml({ kind: 'state', name: 'S', nodes: { a: { state: 'a' } }, wide: ['a'] });
  const [w, h] = d.extent();
  assert.ok(w > 1 && h > 1);
  const s = new Scene({ view: 'front', size: [Math.ceil(w * 40) + 16, Math.ceil(h * 40) + 16], padding: 8 });
  s.add(d);
  assert.ok(s.frame().fit.s > 39.5 && s.frame().fit.s < 40.5, 'the scene draws it at 40 pixels to the unit');
});

test('lanes: columns in a wide diagram; a narrow one names the lane above an action that changes it', () => {
  const spec: UmlSpec = {
    kind: 'act', name: 'Flow', lanes: ['User', 'Server'],
    nodes: { a: { action: 'ask' }, b: { action: 'answer' }, c: { action: 'thanks' } },
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    wide: ['a .', '. b', 'c .'], narrow: ['a', 'b', 'c'],
  };
  const render = (narrow: boolean) => { const s = new Scene({ view: 'front', size: [500, 500] }); s.add(uml(spec, { narrow })); return s.svg(); };
  assert.match(render(false), />Server</);
  const n = render(true);
  assert.doesNotMatch(n, />Server</);
  assert.equal([...n.matchAll(/>\((User|Server)\)</g)].map((m) => m[1]).join(), 'User,Server,User');
});

test('narrow is at most 358 px wide with text of at least 12 px, and so is wide text', () => {
  const spec: UmlSpec = {
    kind: 'uc', name: 'Library',
    nodes: { u: { actor: 'The librarian' }, a: { useCase: 'Add a book from a paper form' }, b: { useCase: 'Check the stock' }, c: { class: 'Cls', attrs: ['+ x : int'] } },
    edges: [{ from: 'u', to: 'a' }, { from: 'a', to: 'b', label: '«include»' }],
    wide: ['u a c', '. b .'], narrow: ['u a', 'u b', '. c'],
  };
  for (const narrow of [false, true]) {
    const d = uml(spec, { narrow });
    const [w] = d.extent();
    if (narrow) assert.ok(w * 40 + 16 <= 358, `${w * 40 + 16} px`);
    const sizes: number[] = [];
    const walk = (n: any) => { if (n instanceof Words) sizes.push(n.fs * 40); n.children?.forEach(walk); };
    walk(d);
    assert.ok(sizes.length > 5 && Math.min(...sizes) >= 12, `smallest text ${Math.min(...sizes)}px`);
    assert.deepEqual(d.problems(), [], narrow ? 'narrow' : 'wide');
  }
});

test('a narrow diagram that cannot fit says so instead of shrinking the text', () => {
  const d = uml({ kind: 'class', nodes: { a: { class: 'A', attrs: ['+ a_very_long_member_name_indeed : dictionary<str, list<int>> [0..1]'] } }, wide: ['a'] }, { narrow: true });
  assert.ok(d.problems().some((p) => /px wide, and a narrow diagram has 358 px/.test(p)));
  assert.throws(() => d.check(), /narrow diagram has 358 px/);
  const wide = uml({ kind: 'class', nodes: { a: { class: 'A', attrs: ['+ a_very_long_member_name_indeed : dictionary<str, list<int>> [0..1]'] } }, wide: ['a'] });
  assert.deepEqual(wide.problems(), []);
});

test('problems lists every collision at once, check throws with them, and problems is repeatable', () => {
  // a long word in a tiny box and a line forced through another box
  const d = new Uml({ kind: 'state', name: 'Bad', nodes: { a: { state: 'a' }, b: { state: 'b' }, c: { state: 'c' } }, edges: [{ from: 'a', to: 'c', label: 'x' }], wide: ['a b c'] });
  assert.deepEqual(d.problems(), d.problems());
  assert.equal(d.check(), d);
  const tight = uml({ kind: 'state', name: 'A very long title that the diagram cannot hold', nodes: { a: { state: 'a' } }, wide: ['a'] }, {});
  assert.ok(tight.problems().some((p) => /title .* is wider than the diagram/.test(p)));
  assert.throws(() => tight.check(), /wider than the diagram/);
});

test('a frame holds only its own nodes', () => {
  const d = uml({ kind: 'uc', nodes: { a: { useCase: 'a' }, b: { useCase: 'b' }, c: { useCase: 'c' } }, frames: [{ title: 'F', around: ['a', 'c'] }], wide: ['a b c'] });
  assert.ok(d.problems().some((p) => /box "b" is inside the frame "F"/.test(p)));
});

test('lines never go through a box when a way round exists', () => {
  const d = uml({
    kind: 'state', nodes: { a: { state: 'a' }, b: { state: 'b' }, c: { state: 'c' } },
    edges: [{ from: 'a', to: 'c' }], wide: ['a b c'],
  });
  assert.deepEqual(d.problems(), []);
});

test('an edge takes a colour role for its line and head', () => {
  const s = new Scene({ view: 'front', size: [300, 120] });
  s.add(uml({
    kind: 'state', nodes: { a: { state: 'a' }, b: { state: 'b' } },
    edges: [{ from: 'a', to: 'b', role: 'accent' }, { from: 'b', to: 'a' }], wide: ['a b'],
  }));
  const svg = s.svg();
  // two lines and two open heads: the accent edge draws both in accent, the other in ink
  assert.equal((svg.match(/cn-r-accent/g) ?? []).length, 2);
});

test('a line between two nodes of a frame stays inside the frame', () => {
  const d = uml({
    kind: 'uc', name: 'Library',
    nodes: { a: { useCase: 'Borrow a book' }, b: { useCase: 'Return a book' }, c: { useCase: 'Check the stock' } },
    frames: [{ title: 'Library', around: ['a', 'b', 'c'] }],
    edges: [{ from: 'a', to: 'c', label: '«include»' }, { from: 'b', to: 'c' }],
    wide: ['a b', '. c'],
  });
  assert.deepEqual(d.problems(), []);
  const boxes = ['a', 'b', 'c'].map((k) => d.nodes.get(k)!.rect);
  const x0 = Math.min(...boxes.map((r) => r.x0)) - 18, x1 = Math.max(...boxes.map((r) => r.x1)) + 18;
  const y0 = Math.min(...boxes.map((r) => r.y0)) - 18 - 18, y1 = Math.max(...boxes.map((r) => r.y1)) + 18;
  for (const l of d.lines) {
    for (const p of l.pts as [number, number, number][]) {
      const px = p[0] * 40, py = -p[2] * 40 - 34; // the diagram starts below its title tab
      assert.ok(px >= x0 - 1 && px <= x1 + 1 && py >= y0 - 1 && py <= y1 + 1, `${px},${py} outside ${x0},${y0},${x1},${y1}`);
    }
  }
});

test('text of several lines is centred in its box', () => {
  for (const narrow of [false, true]) {
    const d = uml({ kind: 'act', name: 'Shop', nodes: { a: { action: 'Check that the stock\nof the shop is enough\nfor the order' } }, wide: ['a'] }, { narrow });
    const r = d.nodes.get('a')!.rect;
    const found: number[] = [];
    const walk = (n: any) => { if (n instanceof Words && n.text.includes('\n')) found.push(-(n.props as any).pos[2] * 40 - 34 - (n.size[1] * 40) / 2); n.children?.forEach(walk); };
    walk(d);
    assert.equal(found.length, 1);
    assert.ok(Math.abs(found[0] - (r.y0 + r.y1) / 2) < 0.5, `${found[0]} against ${(r.y0 + r.y1) / 2}`);
  }
});

test('two labelled lines, one each way, between nodes of one column', () => {
  const spec: UmlSpec = {
    kind: 'class', nodes: { a: { class: 'Client' }, b: { class: 'Server' } },
    edges: [{ from: 'a', to: 'b', label: 'request data' }, { from: 'b', to: 'a', label: 'send response' }], wide: ['a', 'b'],
  };
  assert.deepEqual(uml(spec).problems(), []);
  assert.deepEqual(uml(spec, { narrow: true }).problems(), []);
});

test('a line never runs through the boxes at its own ends', () => {
  const library: UmlSpec = {
    kind: 'uc', name: 'Library',
    nodes: { member: { actor: 'Member' }, staff: { actor: 'Librarian' }, borrow: { useCase: 'Borrow a book' }, back: { useCase: 'Return a book' }, fine: { useCase: 'Pay a fine' }, stock: { useCase: 'Check the stock' } },
    frames: [{ title: 'Library', around: ['borrow', 'back', 'fine', 'stock'] }],
    edges: [
      { from: 'member', to: 'borrow' }, { from: 'member', to: 'back' }, { from: 'back', to: 'fine', label: '«extend»' },
      { from: 'staff', to: 'back' }, { from: 'staff', to: 'stock' }, { from: 'borrow', to: 'stock', label: '«include»' },
    ],
    wide: ['. . borrow .', 'member . back fine', '. . stock .', '. . . staff'],
  };
  for (const [spec, narrow] of [[all, false], [all, true], [library, false], [library, true]] as const) {
    const placed = (uml(spec, { narrow }) as any).placed as Placed;
    for (const s of placed.segments) for (const b of placed.boxes) if (s.joins?.includes(b.id)) assert.ok(!crosses(s.a, s.b, b, 3), `line ${s.line} through "${b.name}"`);
  }
  const loop: UmlSpec = {
    kind: 'act', nodes: { n0: { decision: true }, n1: { start: true }, n2: { action: 'Do the thing n2' } },
    edges: [{ from: 'n1', to: 'n0' }, { from: 'n1', to: 'n0', label: 'validate input data' }, { from: 'n1', to: 'n1' }, { from: 'n0', to: 'n1', label: 'notify' }, { from: 'n1', to: 'n2', label: 'notify' }],
    wide: ['n0', 'n1', 'n2'],
  };
  const users: UmlSpec = {
    kind: 'uc', nodes: { n0: { actor: 'User n0' }, n1: { actor: 'User n1' }, n2: { actor: 'User n2' }, n3: { useCase: 'Do a thing n3' } },
    edges: [{ from: 'n0', to: 'n3' }, { from: 'n2', to: 'n3' }, { from: 'n1', to: 'n0' }, { from: 'n1', to: 'n2', label: 'cancel the request' }, { from: 'n3', to: 'n2', label: 'notify' }],
    wide: ['n0', 'n1', 'n2', 'n3'],
  };
  assert.deepEqual(uml(loop, { narrow: true }).problems(), []);
  assert.deepEqual(uml(users).problems(), []);
});

test('the edges of a frame are borders, and a frame round an actor clears its name', () => {
  const placed = (uml(all) as any).placed as Placed;
  assert.equal(placed.borders.length, 4);
  const spec: UmlSpec = { kind: 'uc', nodes: { m: { actor: 'Member' }, b: { useCase: 'Borrow a book' } }, frames: [{ title: 'Shop', around: ['m'] }], edges: [{ from: 'm', to: 'b' }], wide: ['m', 'b'] };
  assert.deepEqual(uml(spec).problems(), []);
  assert.deepEqual(uml(spec, { narrow: true }).problems(), []);
});

test('words with no room beside their line sit on it, but never on its ends', () => {
  const tight: UmlSpec = {
    kind: 'act', nodes: { n0: { end: true }, n1: { action: 'Check that the stock\nis enough n1' }, n2: { decision: true } },
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n2' }, { from: 'n1', to: 'n2', label: 'notify' }, { from: 'n2', to: 'n1', label: '«extend»' }],
    wide: ['n0', 'n1', 'n2'], frames: [{ title: 'System', around: ['n1', 'n2'] }],
  };
  assert.deepEqual(uml(tight).problems(), []);
  assert.deepEqual(uml(tight, { narrow: true }).problems(), []);
  const busy: UmlSpec = {
    kind: 'state', nodes: { n0: { state: 'closedn0' }, n1: { state: 'waiting n1' }, n2: { state: 'waiting n2' }, n3: { end: true }, n4: { state: 'waiting n4' }, n5: { state: 'waiting n5' } },
    edges: [
      { from: 'n4', to: 'n0', label: 'log in' }, { from: 'n0', to: 'n3' }, { from: 'n5', to: 'n4', label: 'cancel the request' }, { from: 'n0', to: 'n5' }, { from: 'n2', to: 'n3', label: 'pay' },
      { from: 'n0', to: 'n3', label: 'log in' }, { from: 'n2', to: 'n0' }, { from: 'n0', to: 'n5' }, { from: 'n3', to: 'n2', label: '«extend»' },
    ],
    wide: ['n0 n1 n2', 'n3 n4 n5'],
  };
  for (const spec of [tight, busy]) for (const narrow of [false, true]) {
    const placed = (uml(spec, { narrow }) as any).placed as Placed;
    for (const t of placed.texts) {
      if (!t.mask || t.line === undefined) continue;
      const own = placed.segments.filter((g) => g.line === t.line), ends = [own[0].a, own[own.length - 1].b];
      for (const [x, y] of ends) assert.ok(!(x > t.x0 && x < t.x1 && y > t.y0 && y < t.y1), `"${t.s}" hides an end of its line at ${x},${y}`);
    }
  }
});

test('frames side by side keep their padding and titles apart', () => {
  const spec: UmlSpec = {
    kind: 'uc', nodes: { a: { useCase: 'Borrow a book' }, b: { useCase: 'Pay a fine' }, c: { useCase: 'Return a book' }, d: { useCase: 'Order a book' } },
    frames: [{ title: 'Desk', around: ['a', 'c'] }, { title: 'Shop', around: ['b', 'd'] }], wide: ['a b', 'c d'], narrow: ['a', 'c', 'b', 'd'],
  };
  assert.deepEqual(uml(spec).problems(), []);
  assert.deepEqual(uml(spec, { narrow: true }).problems(), []);
  // frames are not boxes, so problems() would not see two that overlap
  const pair = uml({ kind: 'uc', nodes: { a: { box: 'A' }, b: { box: 'B' } }, frames: [{ title: 'Desk', around: ['a'] }, { title: 'Shop', around: ['b'] }], wide: ['a b'], narrow: ['a b'] }, { narrow: true });
  const [, right, , , , , , left] = ((pair as any).placed as Placed).borders;
  assert.ok(right[0][0] < left[0][0], `${right[0][0]} against ${left[0][0]}`);
});

test('a narrow diagram keeps to 358 px rather than to fewer overlaps', () => {
  const d = uml({
    kind: 'class', name: 'D977',
    nodes: {
      n0: { class: 'Xn0' }, n1: { class: 'Accountn1', attrs: ['+ id : int'] }, n2: { class: 'Shapen2', stereotype: 'interface', ops: ['+ area() : float'] }, n3: { class: 'Xn3' },
      n4: { class: 'Xn4' }, n5: { class: 'Shapen5', stereotype: 'interface', ops: ['+ area() : float'] }, n6: { class: 'Accountn6', attrs: ['+ id : int'] },
    },
    edges: [
      { from: 'n4', to: 'n0' }, { from: 'n2', to: 'n0', label: 'place order' }, { from: 'n5', to: 'n6', label: '«extend»' }, { from: 'n3', to: 'n5', label: '«include»' },
      { from: 'n1', to: 'n6', label: 'log in' }, { from: 'n3', to: 'n5' }, { from: 'n2', to: 'n3', label: 'validate input data' },
    ],
    wide: ['n0 n1', 'n2 n3', 'n4 n5', 'n6 .'], frames: [{ title: 'System', around: ['n1', 'n2'] }],
  }, { narrow: true });
  assert.ok(d.problems().length > 0);
  assert.ok(!d.problems().some((p) => p.includes('px wide')), d.problems().join('\n'));
});

test('a narrow diagram with many labels keeps to 358 px, two labels in one column included', () => {
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const words = ['place order', 'ship', 'cancel the request', 'pay', 'validate input data', 'notify', 'retry', 'log in'];
  for (let i = 0; i < 60; i++) {
    const keys = Array.from({ length: 3 + Math.floor(r() * 4) }, (_, k) => `n${k}`), nodes: UmlSpec['nodes'] = {};
    for (const k of keys) nodes[k] = pick<any>([{ class: 'Account' + k }, { state: 'waiting ' + k }, { action: 'Do the thing ' + k }, { box: 'Box ' + k }]);
    const edges: UmlSpec['edges'] = [];
    for (let e = 0; e <= keys.length; e++) { const a = pick(keys), b = pick(keys); if (a !== b) edges.push({ from: a, to: b, ...(r() < 0.6 ? { label: pick(words) } : {}) }); }
    const d = uml({ kind: 'class', nodes, edges, wide: [keys.join(' ')] }, { narrow: true });
    assert.ok(!d.problems().some((p) => p.includes('px wide')), d.problems().join('\n'));
  }
});
