import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from '../src/index.ts';
import { sequence, type SequenceSpec } from '../src/flow/index.ts';
import { Words } from '../src/draw/words.ts';

const spec: SequenceSpec = {
  participants: ['User', 'App', 'API', { id: 'model', label: 'Image classification model' }, { id: 'db', label: 'Database' }],
  messages: [
    { from: 'User', to: 'App', label: 'upload' },
    { from: 'App', to: 'App', label: 'resize the picture' },
    { from: 'App', to: 'API', label: 'POST /images' },
    { from: 'API', to: 'model', label: 'classify' },
    { from: 'model', to: 'API', label: 'JSON', reply: true },
    { opt: 'the result is unsure', messages: [{ from: 'App', to: 'User', label: 'choices', reply: true }, { from: 'User', to: 'App', label: 'pick one' }] },
    { alt: 'valid and new', messages: [{ from: 'API', to: 'db', label: 'store it' }], otherwise: { when: 'otherwise', messages: [{ from: 'API', to: 'App', label: 'rejected', reply: true }] } },
    { note: 'one round trip', over: ['App', 'API'] },
    { from: 'db', to: 'db', label: 'a rather long message to myself' },
  ],
};

/** a plain measure of the boxes, the lifelines and the routes of the messages, without the words of a message to itself */
function naive(q: ReturnType<typeof sequence>): number {
  const xs: number[] = [];
  for (const n of [...q.nodes.values(), ...q.notes]) { const x = (n as any).get('pos')[0]; xs.push(x - n.box[0] / 2, x + n.box[0] / 2); }
  for (const e of [...q.lifelines.values(), ...q.messages]) for (const [x] of e.route) xs.push(x);
  return Math.max(...xs) - Math.min(...xs);
}

test('extent includes the words of a message to itself, which a measure of the routes misses', () => {
  const q = sequence({ participants: ['a', 'b'], messages: [{ from: 'a', to: 'b', label: 'hi' }, { from: 'b', to: 'b', label: 'a long note to myself' }] });
  const [w, h] = q.extent();
  assert.ok(w > naive(q) + 1, `extent ${w} against routes ${naive(q)}`);
  assert.ok(h > 0);
  // every word sits inside the extent
  const words: { x0: number; x1: number; z0: number; z1: number }[] = [];
  for (const m of q.messages) { const wd = (m as any).word; if (wd) { const p = wd.props.pos; words.push({ x0: p[0], x1: p[0] + wd.size[0], z0: p[2], z1: p[2] + wd.size[1] }); } }
  for (const r of words) assert.ok(r.x0 >= -w / 2 - 1e-6 && r.x1 <= w / 2 + 1e-6 && r.z0 >= -h / 2 - 1e-6 && r.z1 <= h / 2 + 1e-6, JSON.stringify(r));
});

test('extent includes boxes, notes and blocks, and a scene sized to it keeps everything in the picture', () => {
  const q = sequence(spec);
  const [w, h] = q.extent();
  const s = new Scene({ view: 'front', size: [Math.ceil(w * 40) + 16, Math.ceil(h * 40) + 16], padding: 8 });
  s.add(q);
  const f = s.frame();
  assert.ok(f.fit.s > 39.5 && f.fit.s < 40.5, `scale ${f.fit.s}`);
  assert.ok(w > naive(q), 'wider than the routes alone');
});

test('a sequence with a self-message, a note and two blocks draws clean and without overlaps, wide and narrow', () => {
  for (const narrow of [false, true]) {
    const q = sequence(spec, { narrow });
    assert.deepEqual(q.problems(), [], narrow ? 'narrow' : 'wide');
    assert.equal(q.check(), q);
  }
});

test('narrow fits 358 px with text of 12 px or more, and the same description draws both', () => {
  const wide = sequence(spec), narrow = sequence(spec, { narrow: true });
  assert.ok(wide.extent()[0] * 40 + 16 > 358, 'the wide one is wider than a phone');
  assert.ok(narrow.extent()[0] * 40 + 16 <= 358, `${narrow.extent()[0] * 40 + 16} px`);
  const sizes: number[] = [];
  const walk = (n: any) => { if (n instanceof Words) sizes.push(n.fs * 40); n.children?.forEach(walk); };
  walk(narrow);
  assert.ok(sizes.length > 10 && Math.min(...sizes) >= 12);
  // wrapped words took more rows
  assert.ok(narrow.extent()[1] > wide.extent()[1]);
  // the boxes of a narrow diagram take two rows when one is too wide for 358 px
  const tops = new Set([...narrow.nodes.values()].map((n) => Math.round((n.props.pos as number[])[2] * 100)));
  assert.equal(tops.size, 2);
});

test('a narrow diagram that cannot fit is reported, not shrunk', () => {
  const q = sequence({ participants: ['a_participant_with_a_very_long_name_indeed_that_is_longer_than_a_phone_is_wide', 'b'], messages: [{ from: 'a_participant_with_a_very_long_name_indeed_that_is_longer_than_a_phone_is_wide', to: 'b', label: 'x' }] }, { narrow: true });
  assert.ok(q.problems().some((p) => /px wide, and a narrow diagram has 358 px/.test(p)));
  assert.throws(() => q.check(), /narrow diagram/);
});

test('opt, loop and alt blocks are drawn with their condition in brackets', () => {
  const s = new Scene({ view: 'front', size: [700, 700] });
  s.add(sequence({
    participants: ['a', 'b'],
    messages: [
      { loop: 'each item', messages: [{ from: 'a', to: 'b', label: 'ask' }, { opt: 'if slow', messages: [{ from: 'b', to: 'a', label: 'wait', reply: true }] }] },
      { alt: 'yes', messages: [{ from: 'a', to: 'b', label: 'go' }], otherwise: { messages: [{ from: 'b', to: 'a', label: 'stop', reply: true }] } },
    ],
  }));
  const svg = s.svg();
  for (const w of ['loop', '[each item]', 'opt', '[if slow]', 'alt', '[yes]', '[else]']) assert.ok(svg.includes(`>${w}<`), w);
});

test('a call is solid with a filled head, a reply dashed with an open one', () => {
  const q = sequence({ participants: ['a', 'b'], messages: [{ from: 'a', to: 'b', label: 'call' }, { from: 'b', to: 'a', label: 'back', reply: true }] });
  const s = new Scene({ view: 'front', size: [400, 200] });
  s.add(q);
  const svg = s.svg();
  assert.match(svg, /stroke-dasharray:5 4/);
  assert.equal(q.messages.length, 2);
});

test('a block cannot refer to a missing participant, and the same spec gives the same picture', () => {
  assert.throws(() => sequence({ participants: ['a'], messages: [{ opt: 'x', messages: [{ from: 'a', to: 'zz' }] }] }), /no participant "zz"/);
  const draw = () => { const s = new Scene({ view: 'front', size: [700, 700] }); s.add(sequence(spec)); return s.svg(); };
  assert.equal(draw(), draw());
});
