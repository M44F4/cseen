import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Timeline, Camera, HudPlane, box, ground, hudPlane, fadeIn, tween, renderStill, type HudAnchor } from '../src/all.ts';

/** x, y, width and height of every hud drawing in the markup */
const boxes = (svg: string) => [...svg.matchAll(/<svg class="cn-hud"[^>]*? x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/g)].map((m) => [+m[1], +m[2], +m[3], +m[4]]);
const rect = (W: number, H: number) => `<rect width="${W}" height="${H}"/>`;

test('each anchor puts the whole box inside the pad', () => {
  const want: Record<HudAnchor, [number, number]> = {
    'top-left': [10, 10], top: [130, 10], 'top-right': [250, 10],
    left: [10, 80], center: [130, 80], right: [250, 80],
    'bottom-left': [10, 150], bottom: [130, 150], 'bottom-right': [250, 150],
  };
  for (const [anchor, [x, y]] of Object.entries(want)) {
    const s = new Scene({ size: [320, 200] });
    s.add(hudPlane(rect, { anchor: anchor as HudAnchor, pad: 10, size: [60, 40] }));
    assert.deepEqual(boxes(s.svg()), [[x, y, 60, 40]], anchor);
  }
});

test('draw gets the size; dx and dy nudge', () => {
  const s = new Scene({ size: [100, 100] });
  let got: number[] = [];
  s.add(hudPlane((W, H) => { got = [W, H]; return ''; }, { size: [30, 20], pad: 4, dx: 2, dy: -1 }));
  s.svg();
  assert.deepEqual(got, [30, 20]);
  assert.deepEqual(boxes(s.svg()), [[6, 3, 30, 20]]);
});

test('camera, zoom and the scene do not move it; it is drawn last', () => {
  const make = (view: ConstructorParameters<typeof Scene>[0], more = false) => {
    const s = new Scene(view);
    s.add(ground(), box({ at: [0, 0, 0], size: 1.5 }));
    if (more) s.add(box({ at: [6, 6, 0], size: 4, layer: 99 }));
    const h = s.add(hudPlane(rect, { anchor: 'bottom-right' }));
    return { s, h };
  };
  const base = boxes(make({ view: 'iso' }).s.svg());
  assert.equal(base.length, 1);
  assert.deepEqual(boxes(make({ view: 'top' }, true).s.svg()), base);
  const { s, h } = make({ view: 'iso' });
  s.camera.set('zoom', 3);
  assert.deepEqual(boxes(s.svg()), base);
  const f = s.frame();
  assert.equal(f.items[f.items.length - 1].key, h.id);
  assert.deepEqual(boxes(make({ view: Camera.perspective({ position: [6, -8, 5], target: [0, 0, 0], fov: 50 }) }).s.svg()), base);
});

test('SVG source is nested and sanitised', () => {
  const s = new Scene();
  s.add(hudPlane('<svg viewBox="0 0 10 10"><circle r="4" cx="5" cy="5"/><script>x()</script></svg>', { size: [20, 20] }));
  const svg = s.svg();
  assert.match(svg, /viewBox="0 0 10 10"[^>]*><circle/);
  assert.ok(!svg.includes('<script'));
});

test('opacity animates, and zero draws nothing', () => {
  const s = new Scene();
  const h = s.add(hudPlane(rect));
  const tl = new Timeline();
  tl.play(fadeIn(h, 1));
  assert.equal(boxes(renderStill(s, tl, 0)).length, 0);
  assert.match(renderStill(s, tl, 0.5), /<svg class="cn-hud" style="opacity:0\.\d+"/);
  assert.ok(!/class="cn-hud"[^>]*opacity/.test(renderStill(s, tl)));
});

class Bar extends HudPlane {
  constructor() { super('', { size: [100, 10], anchor: 'bottom' }); this.props.t = 0; }
  draw(W: number, H: number) { return `<rect width="${(this.props.t as number) * W}" height="${H}"/>`; }
}

test('a subclass is redrawn from its props, in stills and in a mount-style frame loop', () => {
  const s = new Scene();
  const b = s.add(new Bar());
  const tl = new Timeline();
  tl.play(tween(b, { t: 1 }, { duration: 2 }));
  assert.match(renderStill(s, tl, 1), /<rect width="50" height="10"\/>/);
  assert.match(renderStill(s, tl), /<rect width="100" height="10"\/>/);
  // the same node drawn again after the prop changes: same key, new html
  b.props.t = 0.25;
  const k1 = s.frame().items.find((i) => i.key === b.id)!;
  b.props.t = 0.75;
  const k2 = s.frame().items.find((i) => i.key === b.id)!;
  assert.match(k1.html, /width="25"/);
  assert.match(k2.html, /width="75"/);
});
