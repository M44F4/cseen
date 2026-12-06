import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, box, hud, safeHref, LinkArea } from '../src/index.ts';
import { diagram, sequence } from '../src/flow/index.ts';
import { uml } from '../src/uml/index.ts';

const linked = (title?: string) => {
  const s = new Scene({ view: 'front', size: [400, 240], title });
  const d = s.add(diagram({ direction: 'right' }));
  d.node('a', 'start here', { href: '/a' });
  d.node('b', 'then here', { shape: 'diamond', href: 'https://example.com/b?x=1&y=2' });
  d.node('c', 'no link');
  d.edge('a', 'b');
  d.edge('b', 'c');
  return s;
};
const count = (svg: string, re: RegExp) => (svg.match(re) ?? []).length;

test('a linked node is one link, however many pieces it is drawn as', () => {
  const svg = linked('Flow').svg();
  // a node is a face plus a plane of words, sorted into different places by depth: the link must not be repeated
  assert.equal(count(svg, /<a /g), 2);
  assert.equal(count(svg, /href="\/a"/g), 1);
});

test('each link has a readable name and a focus outline', () => {
  const svg = linked('Flow').svg();
  assert.match(svg, /<a class="cn-link" href="\/a" aria-label="start here">/);
  assert.match(svg, /aria-label="then here"/);
  assert.match(svg, /pointer-events="all"/);
});

test('links come after the drawing and in the order the nodes were added, which is the Tab order', () => {
  const svg = linked('Flow').svg();
  assert.equal(svg.slice(svg.indexOf('<a ')).replace(/<a [^>]*>.*?<\/a>/g, ''), '</svg>', 'nothing is drawn after the first link: every <a> is above the picture');
  assert.ok(svg.indexOf('href="/a"') < svg.indexOf('href="https://example.com'));
});

test('a picture with links is a labelled group with only its drawing hidden; one without keeps its markup', () => {
  const withLinks = linked('Flow').svg();
  assert.match(withLinks, /role="group" aria-label="Flow"/);
  assert.match(withLinks, /<g aria-hidden="true">/);
  assert.doesNotMatch(withLinks, /^<svg[^>]*role="img"/);

  const s = new Scene({ view: 'front', title: 'Plain' });
  s.add(box());
  assert.match(s.svg(), /^<svg [^>]*role="img" aria-label="Plain">/);
  assert.doesNotMatch(s.svg(), /<a |role="group"|cn-link/);
  const t = new Scene({ view: 'front' });
  t.add(box());
  assert.match(t.svg(), /aria-hidden="true">/);

  // the plain diagram of the same nodes is byte for byte what it was
  const plain = new Scene({ view: 'front', size: [400, 240], title: 'Flow' });
  const d = plain.add(diagram({ direction: 'right' }));
  d.node('a', 'start here'); d.node('b', 'then here', { shape: 'diamond' }); d.node('c', 'no link');
  d.edge('a', 'b'); d.edge('b', 'c');
  assert.doesNotMatch(plain.svg(), /<a |role="group"/);
});

test('the address is escaped, and the one in the attribute cannot break out of it', () => {
  const svg = linked().svg();
  assert.match(svg, /href="https:\/\/example.com\/b\?x=1&amp;y=2"/);
  const s = new Scene({ view: 'front' });
  const d = s.add(diagram());
  d.node('q', 'quote', { href: '/x?a="><script>alert(1)</script>' });
  assert.doesNotMatch(s.svg(), /<script>/);
  assert.match(s.svg(), /href="\/x\?a=&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
});

test('unsafe addresses are refused, however they are written', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,<b>', 'vbscript:x', 'file:///etc/passwd', 'blob:https://x/y']) {
    assert.throws(() => safeHref(bad), /refused the link/, JSON.stringify(bad));
    assert.throws(() => diagram().node('a', 'x', { href: bad }), /refused the link/, JSON.stringify(bad));
  }
  for (const ok of ['/docs', 'docs/page', '#top', '?q=1', 'https://example.com', 'http://example.com/a', 'mailto:a@b.c', 'tel:+123']) assert.equal(safeHref(ok), ok);
});

test('sequence participants, and uml nodes, can be links', () => {
  const q = new Scene({ view: 'front', size: [400, 300], title: 'Calls' });
  q.add(sequence({ participants: [{ id: 'a', label: 'client', href: '/client' }, 'b'], messages: [{ from: 'a', to: 'b', label: 'hi' }] }));
  assert.equal(count(q.svg(), /<a /g), 1);
  assert.match(q.svg(), /aria-label="client"/);

  const u = new Scene({ view: 'front', size: [400, 200], title: 'States' });
  u.add(uml({ kind: 'state', nodes: { a: { state: 'closed', href: '/closed' }, b: { actor: 'User', href: '/user' }, c: { class: 'Cls', href: '/cls' }, d: { start: true } }, wide: ['a b c d'] }));
  assert.equal(count(u.svg(), /<a /g), 3);
  assert.match(u.svg(), /aria-label="Cls"/);
  assert.throws(() => uml({ kind: 'state', nodes: { a: { state: 'x', href: 'javascript:alert(1)' } }, wide: ['a'] }), /refused the link/);
});

test('a link that is faded out is not in the frame, and the frame lists the links', () => {
  const s = linked('Flow');
  assert.equal(s.frame().links.length, 2);
  const a = s.root.children[0] as any;
  a.nodes.get('a').set('opacity', 0);
  assert.equal(s.frame().links.length, 1);
});

test('a link area outside the picture is a node like any other', () => {
  const l = new LinkArea([[0, 0, 0], [1, 0, 0], [1, 0, 1]], '/x', '  two\n words ');
  const out: any[] = [];
  l.collect(out);
  assert.equal(out[0].kind, 'link');
  assert.equal(out[0].text, 'two words');
});

test('a hud caption stays readable when the same picture has links', () => {
  const s = linked('Flow');
  s.add(hud('step 1 of 3', { anchor: 'bottom-left' }));
  s.add(hud('corner', { anchor: 'top-right', decorative: true }));
  const svg = s.svg();
  const hidden = svg.slice(svg.indexOf('<g aria-hidden="true">'), svg.indexOf('</g><text'));
  assert.ok(!hidden.includes('step 1 of 3'), 'the caption is outside the hidden group');
  assert.match(svg, /<text class="cn-t cn-hud cn-r-ink"[^>]*>step 1 of 3<\/text>/);
  assert.match(svg, /cn-hud[^>]*aria-hidden="true"[^>]*>corner/);
});
