import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Timeline, Camera, Group, box, ground, label, hud, fadeIn, fadeOut, typeOn, tween, renderStill, type HudAnchor } from '../src/all.ts';

/** x, y, anchor and text of every hud in the markup */
const huds = (svg: string) => [...svg.matchAll(/<text class="cn-t cn-hud[^>]*? x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]*)<\/text>/g)].map((m) => ({ x: +m[1], y: +m[2], anchor: m[3], text: m[4] }));

test('each anchor puts the text where the size and pad say', () => {
  // size 10: the baseline of a top anchor is 0.75 of a line below the pad, the middle is 0.35 below the centre
  const want: Record<HudAnchor, [number, number, string]> = {
    'top-left': [10, 17.5, 'start'], top: [160, 17.5, 'middle'], 'top-right': [310, 17.5, 'end'],
    left: [10, 103.5, 'start'], center: [160, 103.5, 'middle'], right: [310, 103.5, 'end'],
    'bottom-left': [10, 190, 'start'], bottom: [160, 190, 'middle'], 'bottom-right': [310, 190, 'end'],
  };
  for (const [anchor, [x, y, ta]] of Object.entries(want)) {
    const s = new Scene({ size: [320, 200] });
    s.add(hud('hi', { anchor: anchor as HudAnchor, pad: 10, size: 10 }));
    assert.deepEqual(huds(s.svg()), [{ x, y, anchor: ta, text: 'hi' }], anchor);
  }
});

test('dx and dy nudge the text; the default anchor is the top left', () => {
  const s = new Scene({ size: [100, 50] });
  s.add(hud('a', { pad: 4, size: 8, dx: 2, dy: -1 }));
  assert.deepEqual(huds(s.svg()), [{ x: 6, y: 9, anchor: 'start', text: 'a' }]);
});

test('the camera, zoom, padding and the scene around it do not move a hud', () => {
  const at = (view: ConstructorParameters<typeof Scene>[0], more = false, padding?: number) => {
    const s = new Scene({ ...view, padding });
    s.add(ground(), box({ at: [0, 0, 0], size: 1.5 }));
    if (more) s.add(box({ at: [5, 5, 0], size: 4 }), label('far', [9, 9, 9]));
    s.add(hud('cap', { anchor: 'bottom-right', pad: 6 }));
    return s;
  };
  const base = huds(at({ view: 'iso' }).svg());
  assert.equal(base.length, 1);
  for (const v of ['front', 'side', 'top'] as const) assert.deepEqual(huds(at({ view: v }).svg()), base, v);
  assert.deepEqual(huds(at({ view: 'iso' }, true).svg()), base);
  assert.deepEqual(huds(at({ view: 'iso' }, false, 40).svg()), base, 'pad counts from the frame edge, not the padded area');
  const s = at({ view: 'iso' });
  s.camera.set('zoom', 3);
  s.camera.set('yaw', 70);
  assert.deepEqual(huds(s.svg()), base);
  const p = at({ view: Camera.perspective({ position: [6, -8, 5], target: [0, 0, 0], fov: 50 }) });
  assert.deepEqual(huds(p.svg()), base);
});

test('a hud is drawn after every sorted item, whatever the layers', () => {
  const s = new Scene();
  const h = s.add(hud('top', { role: 'accent' }));
  s.add(ground(), box({ at: [0, 0, 0], size: 1 }), label('near', [0, 0, 2]));
  s.add(box({ at: [1, 1, 0], size: 1, layer: 99 }));
  const frame = s.frame();
  assert.equal(frame.items[frame.items.length - 1].key, h.id);
  assert.equal(frame.items.filter((i) => i.key === h.id).length, 1);
  const svg = s.svg();
  assert.ok(svg.lastIndexOf('cn-hud') > svg.lastIndexOf('<path'));
  assert.equal((svg.match(/<svg/g) ?? []).length, 1, 'same svg, not a second element');
  assert.match(svg, /class="cn-t cn-hud cn-r-accent"/);
});

test('huds keep the order they were added in, and do not change the framing', () => {
  const a = new Scene(), b = new Scene();
  for (const s of [a, b]) s.add(ground(), box({ at: [0, 0, 0], size: 2 }));
  b.add(hud('one'), hud('two', { anchor: 'top-right' }));
  assert.deepEqual(huds(b.svg()).map((h) => h.text), ['one', 'two']);
  assert.deepEqual(b.frame().fit, a.frame().fit);
  assert.deepEqual(b.bounds(), a.bounds());
  const only = new Scene();
  only.add(hud('alone'));
  assert.equal(huds(only.svg()).length, 1);
});

test('fadeIn: transparent at the start, partly in the middle, solid at the end', () => {
  const s = new Scene();
  const h = s.add(hud('caption'));
  const tl = new Timeline();
  tl.play(fadeIn(h, 1));
  assert.equal(huds(renderStill(s, tl, 0)).length, 0, 'fully transparent draws nothing');
  const mid = renderStill(s, tl, 0.5);
  assert.match(mid, /cn-hud[^>]*style="opacity:0\.\d+"/);
  const end = renderStill(s, tl);
  assert.equal(huds(end)[0].text, 'caption');
  assert.ok(!/cn-hud[^>]*opacity/.test(end), 'solid at the end');
});

test('fadeOut and tween on opacity reach the hud', () => {
  const s = new Scene();
  const h = s.add(hud('bye'));
  const tl = new Timeline();
  tl.play(tween(h, { opacity: 0.4 }, { duration: 1 }));
  tl.play(fadeOut(h, 1));
  assert.match(renderStill(s, tl, 1), /opacity:0\.4/);
  assert.equal(huds(renderStill(s, tl)).length, 0);
});

test('typeOn reveals the text letter by letter', () => {
  const s = new Scene();
  const h = s.add(hud('impact → delay', { anchor: 'bottom' }));
  const tl = new Timeline();
  tl.play(typeOn(h, 2));
  assert.equal(huds(renderStill(s, tl, 0)).length, 0, 'nothing typed yet');
  const mid = huds(renderStill(s, tl, 1))[0];
  assert.equal(mid.text, 'impact ', 'half of 14 characters');
  assert.equal(mid.anchor, 'middle');
  assert.equal(huds(renderStill(s, tl))[0].text, 'impact → delay');
});

test('renderStill shows the hud in its final state, and with no timeline as it is', () => {
  const s = new Scene({ title: 'A box' });
  const h = s.add(hud('done', { decorative: true }));
  s.add(box({ at: [0, 0, 0], size: 1 }));
  const tl = new Timeline();
  tl.play(fadeIn(h, 1));
  tl.play(typeOn(h, 1));
  const still = renderStill(s, tl);
  assert.equal(huds(still.replace(' aria-hidden="true"', ''))[0].text, 'done');
  const bare = new Scene();
  bare.add(hud('x'));
  assert.equal(huds(renderStill(bare)).length, 1);
});

test('a region leaves the hud where it was and unclipped', () => {
  const make = (region?: { x: number; y: number; w: number; h: number }) => {
    const s = new Scene({ size: [320, 200], region });
    s.add(ground(), box({ at: [0, 0, 0], size: 1.5 }));
    s.add(hud('corner', { anchor: 'top-left', pad: 4 }), hud('foot', { anchor: 'bottom-right', pad: 4 }));
    return s;
  };
  const plain = make(), reserved = make({ x: 0, y: 0, w: 200, h: 200 });
  assert.notDeepEqual(plain.frame().fit, reserved.frame().fit, 'the region does move the scene');
  assert.deepEqual(huds(reserved.svg()), huds(plain.svg()));
  const [first, second] = huds(reserved.svg());
  assert.equal(first.x, 4);
  assert.equal(second.x, 316, 'still inside the frame, out in the reserved area');
  assert.ok(!reserved.svg().includes('clip'));
});

test('decorative hides the text from screen readers; the default matches label', () => {
  const s = new Scene({ title: 'Figure' });
  s.add(hud('plain'), hud('deco', { decorative: true }), label('lab', [0, 0, 0]));
  const svg = s.svg();
  assert.match(svg, /<text class="cn-t cn-hud cn-r-ink" x="[\d.]+" y="[\d.]+" text-anchor="start">plain<\/text>/);
  assert.match(svg, /<text class="cn-t cn-hud cn-r-ink" aria-hidden="true" x="[\d.]+" y="[\d.]+" text-anchor="start">deco<\/text>/);
  assert.ok(!/<text class="cn-t cn-r-ink"[^>]*aria-hidden/.test(svg), 'label is not hidden either');
});

test('text is escaped, and size and role are passed through', () => {
  const s = new Scene();
  s.add(hud('a < b & "c"', { role: 'warm', size: 12 }));
  assert.match(s.svg(), /class="cn-t cn-hud cn-r-warm" style="font-size:12px"[^>]*>a &lt; b &amp; &quot;c&quot;<\/text>/);
});

test('a hud inside a faded group fades with it, and a changed text redraws', () => {
  const s = new Scene();
  const g = s.add(new Group({ opacity: 0.5 }));
  const h = g.add(hud('first'));
  assert.match(s.svg(), /opacity:0\.5/);
  h.text = 'second';
  assert.equal(huds(s.svg())[0].text, 'second');
});
