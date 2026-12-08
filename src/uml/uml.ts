import { Face, Group, LinkArea, Path, type NodeOpts, type Point } from '../core/nodes.ts';
import type { V3 } from '../core/math.ts';
import { HeadMark, type LineHead } from '../draw/heads.ts';
import { NARROW, UNIT, collisions, crosses, overlap, textWidth, wrap, type Placed, type PlacedBox, type PlacedSegment, type PlacedText, type Px, type Rect } from '../draw/overlap.ts';
import { Words } from '../draw/words.ts';

/** The kind of UML diagram. It names the frame (`uc Library`) and decides the defaults: `uc` use cases, `class`, `state` machines and `act` activities. */
export type UmlKind = 'uc' | 'class' | 'state' | 'act';

/** The look of every kind of node, and what it needs to say. All of them take `href`, `role` and `fill`. */
interface Common {
  /** makes the node a link to this address: one Tab stop, named after what it says. Unsafe addresses such as `javascript:` are refused. */
  href?: string;
  /** colour role (`ink`, `faint`, `accent`, `s1` to `s8`) or a role you define in CSS */
  role?: string;
}
/** A person or system outside the one drawn: a stick figure with its name below. */
export interface ActorNode extends Common {
  /** the name under the figure; `\n` breaks a line */
  actor: string;
}
/** A thing the system does for an actor: an ellipse. */
export interface UseCaseNode extends Common {
  /** what it says inside the ellipse; `\n` breaks a line */
  useCase: string;
}
/** A class in three compartments: name, attributes, operations. Write members as UML does: `+ name : Type [0..1]`, `- hidden`, `+ run(x : Type) : Result`. */
export interface ClassNode extends Common {
  /** the name of the class */
  class: string;
  /** shown in guillemets above the name, such as `interface`, `enumeration` or `dataclass` */
  stereotype?: string;
  /** the attributes, one per line, in the first compartment */
  attrs?: string[];
  /** the operations, one per line, in the second compartment */
  ops?: string[];
}
/** A state of a state machine: a rounded box. */
export interface StateNode extends Common {
  /** the name of the state */
  state: string;
}
/** An action of an activity diagram: a rounded box. */
export interface ActionNode extends Common {
  /** what it does */
  action: string;
}
/** A choice in an activity or state diagram: a diamond. Put the conditions on the lines that leave it, as `[guards]`. */
export interface DecisionNode extends Common {
  /** marks the node as a decision */
  decision: true;
}
/** The black dot where an activity or state machine starts. */
export interface StartNode extends Common {
  /** marks the node as the start */
  start: true;
}
/** The bull's eye where it ends. */
export interface EndNode extends Common {
  /** marks the node as the end */
  end: true;
}
/** A plain box with words in it, for anything else. */
export interface BoxNode extends Common {
  /** what it says; `\n` breaks a line */
  box: string;
}
/** Anything that can be a node of a UML diagram. */
export type UmlNodeSpec = ActorNode | UseCaseNode | ClassNode | StateNode | ActionNode | DecisionNode | StartNode | EndNode | BoxNode;

/** A line between two nodes. */
export interface UmlEdge {
  /** the key of the node it leaves */
  from: string;
  /** the key of the node it reaches, where the head is */
  to: string;
  /**
   * The end of the line at `to`: `none`, `open` (a plain arrow), `solid`, `inherit` (hollow triangle), `compose` (filled
   * diamond) or `aggregate` (hollow diamond). Left out, it follows UML: `none` between an actor and a use case, a hollow
   * triangle on a dashed line towards an `interface`, and `open` otherwise. A diamond belongs at the whole's end, so
   * put the whole in `to`.
   */
  head?: LineHead;
  /** draw it dashed. Left out, a label in guillemets (`«include»`, `«create»`) makes it dashed, as UML does for dependencies. */
  dash?: boolean;
  /** words on the line. On a line that leaves a decision, `[` and `]` are added if missing. */
  label?: string;
  /** a multiplicity at each end, `[at from, at to]`, such as `['1', '0..*']` */
  ends?: [string?, string?];
  /** colour role of the line and its head (`ink` by default, or `accent`, `s1` to `s8`, or a role you define in CSS) */
  role?: string;
}

/** A frame drawn around some of the nodes, with its title in the corner: the boundary of a system, or a composite state. */
export interface UmlFrame {
  /** the name in the corner */
  title: string;
  /** the keys of the nodes it holds */
  around: string[];
}

/** Everything a UML diagram shows, described once. `wide` and `narrow` only say where things go. */
export interface UmlSpec {
  /** the kind of diagram, which starts the title tab and sets the defaults */
  kind: UmlKind;
  /** the name in the title tab of the outer frame. Leave it out for a diagram with no outer frame. */
  name?: string;
  /** the nodes by key */
  nodes: Record<string, UmlNodeSpec>;
  /** the lines, drawn in this order */
  edges?: UmlEdge[];
  /** frames around groups of nodes */
  frames?: UmlFrame[];
  /** swimlanes: one name per column of the wide grid. On a phone, where there are no columns, each node says its lane. */
  lanes?: string[];
  /**
   * Where the nodes go for a wide screen: one string per row, with a key for each cell, separated by spaces. A key that
   * repeats over neighbouring cells makes the node span them, and `.` is an empty cell.
   */
  wide: string[];
  /** The same for a phone. Without it the nodes stack in one column in the order of `nodes`. */
  narrow?: string[];
}

/** Options of `uml`. */
export interface UmlOpts extends NodeOpts {
  /** draw the narrow grid: at most 358 px wide, text of 12 px, and boxes that wrap their words */
  narrow?: boolean;
}

/* sizes are worked out in pixels and placed in world units at 40 pixels to the unit, like a diagram */
const U = UNIT, FONT = 12, LINE = 15, TOP = 34, MARGIN = 14, FRAME_PAD = 18, FRAME_TITLE = 26, REACH = 7.2;
const point = (x: number, y: number, top = 0): V3 => [x / U, 0, -(y + top) / U];
const MARKS = '+-#~';

/** a node after it has been given a size, before it has a place */
interface Item {
  key: string;
  spec: UmlNodeSpec;
  type: 'actor' | 'usecase' | 'class' | 'state' | 'action' | 'decision' | 'start' | 'end' | 'box';
  /** text lines, drawn centred (a class draws its own) */
  text: string[];
  name: string;
  w: number;
  h: number;
  /** cells it holds: first and last column, first and last row */
  c0: number; c1: number; r0: number; r1: number;
  x: number; y: number;
  id: number;
}

/** The node that was drawn for a key: its shape, size and place, in pixels from the top left of the diagram. */
export class UmlNode extends Group {
  /** what it says */
  name: string;
  /** its box in pixels from the top left of the diagram area */
  rect: Rect;
  constructor(name: string, rect: Rect) { super(); this.name = name; this.rect = rect; }
}

/**
 * A UML diagram: use cases, classes, states or activities, with the notation UML uses. Describe it once as a `UmlSpec`;
 * it is drawn wide or narrow from the same description. Everything is placed on a grid, lines are routed around the
 * boxes, and `problems()` lists whatever still sits on something else.
 *
 * @example
 * const s = new Scene({ view: 'front', size: [360, 240] });
 * const d = s.add(new Uml({
 *   kind: 'class',
 *   nodes: { shape: { class: 'Shape', stereotype: 'interface', ops: ['+ area() : float'] }, circle: { class: 'Circle', attrs: ['+ r : float'] } },
 *   edges: [{ from: 'circle', to: 'shape' }],
 *   wide: ['shape', 'circle'],
 * }));
 * d.check();
 */
export class Uml extends Group {
  /** the nodes by key */
  nodes = new Map<string, UmlNode>();
  /** the lines, in the order of the spec */
  lines: Path[] = [];
  private placed: Placed = { area: { x0: 0, y0: 0, x1: 0, y1: 0 }, boxes: [], texts: [], segments: [], borders: [] };
  private extra: string[] = [];
  private top = 0;
  private narrow: boolean;
  private spec: UmlSpec;
  constructor(spec: UmlSpec, o: UmlOpts = {}) {
    super(o);
    this.spec = spec;
    this.narrow = !!o.narrow;
    // a screen gets room by widening the gaps, a phone by wrapping, then by taller gaps and wider side margins
    if (this.narrow) {
      let best: { found: number; tall: number; side: number } | undefined;
      search: for (const side of [0, 36, 72]) for (const tall of [1, 1.4, 1.8]) {
        this.clear();
        this.build(1, tall, side);
        // any layout that fits a phone beats one that does not
        const found = this.problems().length + (this.placed.area.x1 > NARROW + 0.5 ? 1000 : 0);
        if (!found) { best = undefined; break search; }
        if (!best || found < best.found) best = { found, tall, side };
      }
      if (best) { this.clear(); this.build(1, best.tall, best.side); }
    } else for (let scale = 1; scale <= 2.6; scale += 0.4) {
      this.clear();
      this.build(scale);
      if (!this.problems().length) break;
    }
  }

  /** the size of the whole diagram on the page, width and height in world units, outer frame and every label included */
  extent(): [number, number] {
    const { area } = this.placed;
    return [(area.x1 - area.x0) / U, (area.y1 - area.y0 + this.top) / U];
  }
  /** every box, label or line that sits on another, every text wider than its box or leaving the diagram, and, for a narrow diagram, a width over 358 px. Empty when the diagram is clean. */
  problems(): string[] {
    const found = [...this.extra, ...collisions(this.placed)];
    if (this.narrow && this.placed.area.x1 > NARROW + 0.5) found.unshift(`${Math.ceil(this.placed.area.x1) + 16} px wide, and a narrow diagram has 358 px`);
    const name = `${this.spec.kind} ${this.spec.name ?? ''}`.trim();
    return [...new Set(found)].map((m) => `${name}: ${m}`);
  }
  /** throws when there are `problems`, otherwise returns the diagram */
  check(): this {
    const found = this.problems();
    if (found.length) throw new Error(`cseen: ${found.join('\n')}`);
    return this;
  }

  private clear() {
    for (const c of [...this.children]) this.remove(c);
    this.nodes.clear();
    this.lines = [];
    this.placed = { area: { x0: 0, y0: 0, x1: 0, y1: 0 }, boxes: [], texts: [], segments: [], borders: [] };
    this.extra = [];
  }

  /* ------------------------------------------------------------ drawing helpers */

  private words(text: string, cx: number, cy: number, o: { role?: string; back?: boolean; align?: 'start' | 'middle'; layer?: number; width?: number } = {}) {
    const ls = text.split('\n'), w = o.width ?? Math.max(...ls.map((l) => textWidth(l, FONT))), h = ls.length * LINE;
    const x = o.align === 'start' ? cx : cx - w / 2;
    this.add(new Words(text, [w / U, h / U], { role: o.role, back: o.back, align: o.align, at: point(x, cy + h / 2, this.top), layer: o.layer ?? 2 }));
    return { w, h };
  }
  /** records the lines of a text for the overlap check, with the left edge `x0` and the middle of its first line at `y` */
  private note(text: string, x0: number, y: number, o: { box?: number; line?: number; mask?: boolean } = {}) {
    text.split('\n').forEach((s, i) => {
      const w = textWidth(s, FONT), yy = y + i * LINE;
      this.placed.texts.push({ x0, x1: x0 + w, y0: yy - REACH, y1: yy + REACH, s, ...o });
    });
  }
  private shape(pts: [number, number][], role: string, fill: number, layer = 0) {
    this.add(new Face(pts.map(([x, y]) => point(x, y, this.top)), { role, fill, shade: false, width: 1.1, layer }));
  }
  private stroke(pts: [number, number][], role = 'ink', o: { dash?: string; layer?: number; closed?: boolean; width?: number } = {}) {
    return this.add(new Path(pts.map(([x, y]) => point(x, y, this.top)), { role, width: o.width ?? 1.1, dash: o.dash, closed: o.closed, layer: o.layer ?? -1 }));
  }
  private oval(cx: number, cy: number, rx: number, ry: number, role: string, fill: number, layer = 0) {
    this.shape(Array.from({ length: 56 }, (_, i): [number, number] => [cx + rx * Math.cos((i / 56) * 2 * Math.PI), cy + ry * Math.sin((i / 56) * 2 * Math.PI)]), role, fill, layer);
  }
  private rounded(x: number, y: number, w: number, h: number, r: number, role: string, fill: number) {
    const c: [number, number, number][] = [[x + w - r, y + h - r, 0], [x + r, y + h - r, 90], [x + r, y + r, 180], [x + w - r, y + r, 270]];
    this.shape(c.flatMap(([cx, cy, a0]) => Array.from({ length: 7 }, (_, i): [number, number] => { const a = ((a0 + i * 15) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; })), role, fill);
  }

  /* ------------------------------------------------------------ sizes */

  /** gives a node its size. `room` is the width a narrow diagram can give it. */
  private size(key: string, spec: UmlNodeSpec, room: number, lane?: string): Item {
    const wrapTo = (t: string, pad: number, grow = 1) => (this.narrow ? wrap(t, Math.max(6, Math.floor((room - pad) / grow / (FONT * 0.62)))) : t.split('\n'));
    const base = { key, spec, c0: 0, c1: 0, r0: 0, r1: 0, x: 0, y: 0, id: 0 };
    const widest = (ls: string[]) => Math.max(0, ...ls.map((l) => textWidth(l, FONT)));
    if ('actor' in spec) { const text = this.narrow ? wrap(spec.actor, 12) : spec.actor.split('\n'); return { ...base, type: 'actor', text, name: spec.actor, w: Math.max(28, ...text.map((l) => textWidth(l, FONT))), h: 54 + Math.max(1, text.length) * 14 + 10 }; }
    if ('useCase' in spec) {
      const text = wrapTo(spec.useCase, 28, 1.3), rx = Math.max(60, (widest(text) / 2) * 1.3 + 14), ry = 22 + (text.length - 1) * 8;
      return { ...base, type: 'usecase', text, name: spec.useCase, w: 2 * rx, h: 2 * ry };
    }
    if ('class' in spec) {
      const attrs = spec.attrs ?? [], ops = spec.ops ?? [], head = spec.stereotype ? 44 : 30, part = (n: number) => (n ? n * LINE + 10 : 12);
      const w = Math.max(96, 16 + widest([spec.class, spec.stereotype ? `«${spec.stereotype}»` : '', ...attrs, ...ops]));
      return { ...base, type: 'class', text: [], name: spec.class, w, h: head + part(attrs.length) + part(ops.length) };
    }
    if ('state' in spec || 'action' in spec || 'box' in spec) {
      const s = 'state' in spec ? spec.state : 'action' in spec ? spec.action : spec.box, text = [...(lane ? [`(${lane})`] : []), ...wrapTo(s, 32)];
      return { ...base, type: 'state' in spec ? 'state' : 'action' in spec ? 'action' : 'box', text, name: s, w: Math.max(72, widest(text) + 32), h: Math.max(44, text.length * LINE + 22) };
    }
    if ('decision' in spec) return { ...base, type: 'decision', text: [], name: 'decision', w: 32, h: 24 };
    if ('start' in spec) return { ...base, type: 'start', text: [], name: 'start', w: 14, h: 14 };
    return { ...base, type: 'end', text: [], name: 'end', w: 18, h: 18 };
  }

  /* ------------------------------------------------------------ the build */

  private build(scale: number, tall = 1, side = 0) {
    const { spec } = this, narrow = this.narrow;
    const keys = Object.keys(spec.nodes);
    const rows = (narrow ? (spec.narrow ?? keys) : spec.wide).map((r) => r.trim().split(/\s+/));
    const cols = Math.max(1, ...rows.map((r) => r.length));
    if (!narrow && (spec.wide.length === 0)) throw new Error('cseen: a UML diagram needs a `wide` grid');
    this.top = spec.name ? TOP : 0;
    const framed = !!spec.frames?.length, lanes = !narrow && spec.lanes?.length ? spec.lanes : undefined;
    const gx = Math.max((narrow ? 26 : 64) * scale, framed ? FRAME_PAD * 2 + 8 : 0), gy = Math.max((narrow ? 34 : 44) * scale * tall, framed ? FRAME_PAD * 2 + FRAME_TITLE : 0);
    const mx = lanes ? gx / 2 : MARGIN + side + (framed ? FRAME_PAD : 0), my = MARGIN + (framed ? FRAME_PAD + FRAME_TITLE - 8 : 0) + (lanes ? 36 : 0), myb = MARGIN + (framed ? FRAME_PAD : 0);

    // where each key sits in the grid
    const cells = new Map<string, { c0: number; c1: number; r0: number; r1: number }>();
    rows.forEach((r, ri) => r.forEach((k, ci) => {
      if (k === '.') return;
      if (!(k in spec.nodes)) throw new Error(`cseen: the grid has "${k}", which is not a node`);
      const c = cells.get(k);
      if (!c) cells.set(k, { c0: ci, c1: ci, r0: ri, r1: ri });
      else { c.c0 = Math.min(c.c0, ci); c.c1 = Math.max(c.c1, ci); c.r0 = Math.min(c.r0, ri); c.r1 = Math.max(c.r1, ri); }
    }));
    for (const k of keys) {
      const c = cells.get(k);
      if (!c) throw new Error(`cseen: the node "${k}" is not in the ${narrow ? 'narrow' : 'wide'} grid`);
      for (let r = c.r0; r <= c.r1; r++) for (let q = c.c0; q <= c.c1; q++) if (rows[r][q] !== k) throw new Error(`cseen: "${k}" does not fill a rectangle of the grid`);
    }
    // on a phone the lanes are gone: an action names its lane when it differs from the one before it
    const lane = (k: string) => spec.lanes?.[Math.max(0, ...spec.wide.map((r) => r.trim().split(/\s+/).indexOf(k)))];
    const order = [...cells.keys()].sort((p, q) => cells.get(p)!.r0 - cells.get(q)!.r0 || cells.get(p)!.c0 - cells.get(q)!.c0);
    const lead = new Map<string, string>();
    if (narrow && spec.lanes) order.reduce<string | undefined>((before, k) => { const l = lane(k); if (!('action' in spec.nodes[k])) return before; if (l && l !== before) lead.set(k, l); return l ?? before; }, undefined);

    const nR = rows.length, edges = (spec.edges ?? []).map((e) => this.edgeOf(e));
    for (const e of edges) if (!(e.from in spec.nodes) || !(e.to in spec.nodes)) throw new Error(`cseen: the edge "${e.from}" to "${e.to}" names a node that does not exist`);
    // On a phone, nodes wrap. Start with none, then narrow the widest column that can wrap until the diagram fits.
    const caps = Array<number>(cols).fill(Infinity);
    let items = new Map<string, Item>(), colW: number[] = [], rowH: number[] = [], gapX: number[] = [], gapY: number[] = [];
    for (let pass = 0; ; pass++) {
      items = new Map(keys.map((k, i) => [k, { ...this.size(k, spec.nodes[k], caps[cells.get(k)!.c0], lead.get(k)), ...cells.get(k)!, id: i + 1 }]));
      colW = Array<number>(cols).fill(0); rowH = Array<number>(nR).fill(0);
      gapX = Array<number>(Math.max(0, cols - 1)).fill(gx); gapY = Array<number>(Math.max(0, nR - 1)).fill(gy);
      // a node that spans cells shares its size among them
      for (const it of [...items.values()].sort((p, q) => (p.c1 - p.c0) - (q.c1 - q.c0))) {
        let have = 0;
        for (let c = it.c0; c <= it.c1; c++) have += colW[c] + (c < it.c1 ? gapX[c] : 0);
        if (have < it.w) for (let c = it.c0; c <= it.c1; c++) colW[c] += (it.w - have) / (it.c1 - it.c0 + 1);
        have = 0;
        for (let r = it.r0; r <= it.r1; r++) have += rowH[r] + (r < it.r1 ? gapY[r] : 0);
        if (have < it.h) for (let r = it.r0; r <= it.r1; r++) rowH[r] += (it.h - have) / (it.r1 - it.r0 + 1);
      }
      // words on a line between neighbours in a row need the gap to hold them, with a multiplicity at each end
      for (const e of edges) {
        const a = items.get(e.from)!, b = items.get(e.to)!, [l, r] = a.c1 < b.c0 ? [a.c1, b.c0] : b.c1 < a.c0 ? [b.c1, a.c0] : [0, 0];
        if (r - l === 1 && a.r0 <= b.r1 && b.r0 <= a.r1 && e.label) gapX[l] = Math.max(gapX[l], textWidth(e.label, FONT) + (e.ends ? 40 : 0) + 24);
        // multiplicities at both ends of a short upright line would sit on each other
        const [u, v] = a.r1 < b.r0 ? [a.r1, b.r0] : b.r1 < a.r0 ? [b.r1, a.r0] : [0, 0];
        if (v - u === 1 && e.ends && e.ends[0] && e.ends[1]) gapY[u] = Math.max(gapY[u], 64);
      }
      // two labelled lines between nodes of one column put a label on each side; a phone has no room, so there they go on the line
      for (const e of narrow ? [] : edges) {
        const a = items.get(e.from)!, b = items.get(e.to)!;
        if (!e.label || a.c0 !== b.c0 || a.c1 !== b.c1 || a.c0 !== a.c1) continue;
        const f = edges.find((f) => f !== e && f.label && ((f.from === e.to && f.to === e.from) || (f.from === e.from && f.to === e.to)));
        if (!f) continue;
        colW[a.c0] = Math.max(colW[a.c0], Math.min(a.w, b.w) + textWidth(e.label, FONT) + textWidth(f.label!, FONT) + 28);
      }
      const total = colW.reduce((p, q) => p + q, 0) + gapX.reduce((p, q) => p + q, 0) + 2 * mx;
      if (!narrow || total <= NARROW || pass > 24) break;
      const wraps = colW.map((w, c) => ([...items.values()].some((it) => it.c0 === it.c1 && it.c0 === c && it.type !== 'class' && it.type !== 'actor' && it.w > 80) ? w : 0));
      const c = wraps.indexOf(Math.max(...wraps));
      if (wraps[c] === 0) break;
      caps[c] = Math.max(80, colW[c] - (total - NARROW));
    }
    const list = [...items.values()];
    const colX: number[] = [], rowY: number[] = [];
    colW.forEach((w, c) => { colX[c] = c ? colX[c - 1] + colW[c - 1] + gapX[c - 1] : mx; });
    rowH.forEach((h, r) => { rowY[r] = r ? rowY[r - 1] + rowH[r - 1] + gapY[r - 1] : my; });
    const W = colX[cols - 1] + colW[cols - 1] + mx, H = rowY[nR - 1] + rowH[nR - 1] + myb;
    this.placed.area = { x0: 0, y0: 0, x1: W, y1: H };

    for (const it of list) {
      const x0 = colX[it.c0], x1 = colX[it.c1] + colW[it.c1], y0 = rowY[it.r0], y1 = rowY[it.r1] + rowH[it.r1];
      const h = it.type === 'actor' ? 54 : it.h;
      it.x = (x0 + x1) / 2 - it.w / 2;
      it.y = it.type === 'actor' ? y0 + (y1 - y0 - (54 + it.text.length * 14 + 10)) / 2 : (y0 + y1) / 2 - h / 2;
      it.h = h;
    }

    // the outer frame and its tab
    const name = `${spec.kind} ${spec.name ?? ''}`.trim();
    if (spec.name) {
      const tw = textWidth(name, FONT) + 20;
      if (tw + 10 > W) this.extra.push(`the title "${name}" is wider than the diagram`);
      this.stroke([[0, -TOP], [W, -TOP], [W, H], [0, H]], 'ink', { closed: true, layer: -3, width: 1 });
      this.stroke([[0, -TOP + 22], [tw, -TOP + 22], [tw + 10, -TOP + 12], [tw + 10, -TOP]], 'ink', { layer: -3, width: 1 });
      this.words(name, 10, -TOP + 11, { align: 'start', layer: 3, width: textWidth(name, FONT) });
    }
    if (lanes) this.lanes(lanes, colX, colW, gapX, W, H);

    // the nodes
    for (const it of list) this.draw(it);
    const obstacles: Rect[] = this.placed.boxes.map((b) => b);
    for (const it of list) if (it.type === 'actor') obstacles.push(this.actorTitle(it));

    // frames: a rectangle round the nodes they hold, and nothing else may be inside it
    const framed_: { keys: Set<string>; r: Rect }[] = [];
    for (const f of spec.frames ?? []) {
      const held = f.around.map((k) => { const it = items.get(k); if (!it) throw new Error(`cseen: the frame "${f.title}" holds "${k}", which is not a node`); return it; });
      const r: Rect = { x0: Math.min(...held.map((i) => i.x)) - FRAME_PAD, y0: Math.min(...held.map((i) => i.y)) - FRAME_PAD - FRAME_TITLE + 8, x1: Math.max(...held.map((i) => i.x + i.w)) + FRAME_PAD, y1: Math.max(...held.map((i) => i.y + (i.type === 'actor' ? 54 + i.text.length * 14 + 10 : i.h))) + FRAME_PAD };
      framed_.push({ keys: new Set(f.around), r });
      this.stroke([[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], 'ink', { closed: true, layer: -3, width: 1 });
      this.words(f.title, r.x0 + 10, r.y0 + 14, { align: 'start', role: 'faint', layer: 3, width: textWidth(f.title, FONT) });
      this.note(f.title, r.x0 + 10, r.y0 + 14);
      if (r.x0 < 0 || r.y0 < 0 || r.x1 > W || r.y1 > H) this.extra.push(`the frame "${f.title}" leaves the diagram`);
      for (const it of list) if (!f.around.includes(it.key) && overlap(r, { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h })) this.extra.push(`box "${it.name}" is inside the frame "${f.title}", which does not hold it`);
    }

    // the lines
    // a line between two nodes of a frame stays inside it, so the frame gets channels of its own, just in from its sides
    const inner = framed_.flatMap(({ r }) => [[r.x0 + FRAME_PAD / 2, r.x1 - FRAME_PAD / 2, r.y1 - FRAME_PAD / 2] as const]);
    const grid = { xs: [...colX.flatMap((x, c) => [x + colW[c] / 2, x - (c ? gapX[c - 1] / 2 : mx / 2)]), W - mx / 2, ...inner.flatMap((q) => [q[0], q[1]])], ys: [...rowY.flatMap((y, r) => [y + rowH[r] / 2, y - (r ? gapY[r - 1] / 2 : my / 2)]), H - myb / 2, ...inner.map((q) => q[2])] };
    const router = new Router(grid, W, H);
    router.borders = this.placed.borders.map(([p]) => p[0]);
    // the sides of a frame are not channels, but words must not sit on them
    for (const { r } of framed_) this.placed.borders.push([[r.x0, r.y0], [r.x1, r.y0]], [[r.x1, r.y0], [r.x1, r.y1]], [[r.x0, r.y1], [r.x1, r.y1]], [[r.x0, r.y0], [r.x0, r.y1]]);
    // every line is routed before any words are placed, so a word never lands where a later line will run
    const routes = edges.map((e, k) => this.route(e, k + 1, items, router, obstacles, framed_.find((f) => f.keys.has(e.from) && f.keys.has(e.to))?.r));
    edges.forEach((e, k) => this.line(e, k + 1, routes[k]));
  }

  /** the defaults of UML for a line: its head and whether it is dashed */
  private edgeOf(e: UmlEdge): UmlEdge & { head: LineHead; dash: boolean } {
    const a = this.spec.nodes[e.from], b = this.spec.nodes[e.to];
    const actorUse = !!a && !!b && (('actor' in a && 'useCase' in b) || ('useCase' in a && 'actor' in b)), keyword = !!e.label && /^«/.test(e.label);
    let label = e.label;
    if (label && a && 'decision' in a && !/^[[«]/.test(label)) label = `[${label}]`;
    const toInterface = !!b && 'class' in b && b.stereotype === 'interface' && !!a && 'class' in a && !e.label;
    return { ...e, label, head: e.head ?? (toInterface ? 'inherit' : actorUse ? 'none' : 'open'), dash: e.dash ?? (keyword || (toInterface && !e.head)) };
  }

  private actorTitle(it: Item): Rect {
    const w = Math.max(...it.text.map((l) => textWidth(l, FONT)));
    return { x0: it.x + it.w / 2 - w / 2, x1: it.x + it.w / 2 + w / 2, y0: it.y + 54, y1: it.y + 54 + it.text.length * 14 + 10 };
  }

  private lanes(names: string[], colX: number[], colW: number[], gapX: number[], W: number, H: number) {
    names.forEach((n, i) => {
      const x0 = i ? colX[i] - gapX[i - 1] / 2 : 0, x1 = i < names.length - 1 ? colX[i] + colW[i] + gapX[i] / 2 : W;
      this.stroke([[x0, 0], [x1, 0], [x1, H], [x0, H]], 'ink', { closed: true, layer: -3, width: 1 });
      this.stroke([[x0, 30], [x1, 30]], 'ink', { layer: -3, width: 1 });
      this.words(n, (x0 + x1) / 2, 15, { layer: 3 });
      this.note(n, (x0 + x1) / 2 - textWidth(n, FONT) / 2, 15);
      if (i) this.placed.borders.push([[x0, 0], [x0, H]]);
    });
  }

  /* ------------------------------------------------------------ one node */

  private draw(it: Item) {
    const { x, y, w, h } = it, cx = x + w / 2, cy = y + h / 2, role = it.spec.role ?? 'ink';
    const accent = it.spec.role === 'accent';
    const group = new UmlNode(it.name, { x0: x, y0: y, x1: x + w, y1: y + h });
    this.nodes.set(it.key, this.add(group));
    const text = it.text;
    const claim = (rx: number, ry: number, rw: number, rh: number): PlacedBox => {
      const b = { x0: rx, y0: ry, x1: rx + rw, y1: ry + rh, id: it.id, name: it.name };
      this.placed.boxes.push(b);
      return b;
    };
    const centred = (ls: string[], tx: number, ty: number) => {
      this.words(ls.join('\n'), tx, ty, { role: undefined, width: Math.max(...ls.map((l) => textWidth(l, FONT))) });
      this.note(ls.join('\n'), tx - Math.max(...ls.map((l) => textWidth(l, FONT))) / 2, ty - ((ls.length - 1) * LINE) / 2, { box: it.id });
    };
    let outline: [number, number][] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    switch (it.type) {
      case 'actor': {
        claim(cx - 14, y, 28, 54);
        this.oval(cx, y + 8, 8, 8, role, 0.04, 1);
        for (const seg of [[[cx, y + 16], [cx, y + 38]], [[cx - 14, y + 24], [cx + 14, y + 24]], [[cx - 11, y + 54], [cx, y + 38], [cx + 11, y + 54]]] as [number, number][][]) this.stroke(seg, role, { layer: 1, width: 1.2 });
        it.text.forEach((l, i) => {
          const wl = textWidth(l, FONT);
          this.words(l, cx, y + 54 + 13 + i * 14, { width: wl });
          this.note(l, cx - wl / 2, y + 54 + 13 + i * 14);
        });
        outline = [[cx - 14, y], [cx + 14, y], [cx + 14, y + 54 + it.text.length * 14 + 10], [cx - 14, y + 54 + it.text.length * 14 + 10]];
        break;
      }
      case 'usecase': claim(x, y, w, h); this.oval(cx, cy, w / 2, h / 2, role, accent ? 0.14 : 0.04); centred(text, cx, cy); break;
      case 'state': case 'action': claim(x, y, w, h); this.rounded(x, y, w, h, it.type === 'state' ? 10 : 14, role, accent ? 0.14 : 0.05); centred(text, cx, cy); break;
      case 'box': claim(x, y, w, h); this.shape(outline, role, accent ? 0.14 : 0.04); centred(text, cx, cy); break;
      case 'decision': claim(x, y, w, h); this.shape([[cx, y], [x + w, cy], [cx, y + h], [x, cy]], 'accent', 0.16); outline = [[cx, y], [x + w, cy], [cx, y + h], [x, cy]]; break;
      case 'start': claim(x, y, w, h); this.oval(cx, cy, 7, 7, role, 1); break;
      case 'end':
        claim(x, y, w, h);
        this.oval(cx, cy, 9, 9, role, 0);
        this.oval(cx, cy, 5, 5, role, 1, 1);
        break;
      case 'class': {
        const s = it.spec as ClassNode, attrs = s.attrs ?? [], ops = s.ops ?? [], head = s.stereotype ? 44 : 30, part = (n: number) => (n ? n * LINE + 10 : 12);
        claim(x, y, w, h);
        this.shape(outline, role, 0.04);
        const own = (t: string, tx: number, ty: number, tone?: string, align: 'start' | 'middle' = 'middle') => {
          const wl = textWidth(t, FONT);
          this.words(t, tx, ty, { role: tone, align, width: wl });
          this.note(t, align === 'start' ? tx : tx - wl / 2, ty, { box: it.id });
        };
        if (s.stereotype) own(`«${s.stereotype}»`, cx, y + 14, 'faint');
        own(s.class, cx, y + head - 14, 'accent');
        let top = y + head;
        for (const members of [attrs, ops]) {
          this.stroke([[x, top], [x + w, top]], role, { layer: 1, width: 1 });
          members.forEach((m, i) => own(m, x + 8, top + 12 + i * LINE, undefined, 'start'));
          top += part(members.length);
        }
        break;
      }
    }
    if (it.spec.href) group.add(new LinkArea(outline.map(([px, py]) => [px / U, 0, -(py + this.top) / U]), it.spec.href, it.type === 'actor' || it.type === 'usecase' || it.type === 'class' ? it.name : it.text.join(' ') || it.name));
  }

  /* ------------------------------------------------------------ one line */

  private route(e: UmlEdge, id: number, items: Map<string, Item>, router: Router, obstacles: Rect[], within?: Rect): Px[] {
    const a = items.get(e.from)!, b = items.get(e.to)!;
    const rect = (i: Item): Rect => (i.type === 'actor' ? { x0: i.x + i.w / 2 - 14, x1: i.x + i.w / 2 + 14, y0: i.y, y1: i.y + 54 } : { x0: i.x, y0: i.y, x1: i.x + i.w, y1: i.y + i.h });
    const mine = new Set(this.placed.boxes.filter((x) => x.id === a.id || x.id === b.id)), ra = rect(a), rb = rect(b), others = obstacles.filter((o) => !mine.has(o as PlacedBox));
    let pts: Px[] | undefined, straight = false;
    if (this.spec.kind === 'uc') {
      // an actor's line leaves from an arm and enters the use case at its tip that faces the actor; two use cases meet at the sides that face each other
      const mid = (r: Rect): Px => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], [ma, mb] = [mid(ra), mid(rb)];
      const sideways = (r: Rect, q: Rect) => a.type === 'actor' || b.type === 'actor' || r.x1 <= q.x0 || q.x1 <= r.x0;
      const tip = (i: Item, r: Rect, q: Rect, towards: Px): Px => (i.type !== 'usecase' ? this.edgePoint(i, r, towards) : sideways(r, q) ? [towards[0] > mid(r)[0] ? r.x1 : r.x0, mid(r)[1]] : [mid(r)[0], towards[1] > mid(r)[1] ? r.y1 : r.y0]);
      const start: Px = a.type === 'actor' ? [mb[0] > ma[0] ? ra.x1 : ra.x0, ra.y0 + 24] : tip(a, ra, rb, mb), end = tip(b, rb, ra, a.type === 'actor' ? start : ma);
      if (!others.some((o) => crosses(start, end, o, 3)) && Math.hypot(end[0] - start[0], end[1] - start[1]) > 4) { pts = [start, end]; straight = true; }
    }
    pts ??= router.route(ra, rb, a, b, others, this.placed.segments, within);
    const segs: PlacedSegment[] = pts.slice(1).map((q, i) => ({ a: pts![i], b: q, line: id, joins: straight ? [a.id, b.id] : undefined }));
    this.placed.segments.push(...segs);
    return pts;
  }

  private line(e: UmlEdge & { head: LineHead; dash: boolean }, id: number, pts: Px[]) {
    // the head replaces the last stretch of the line
    const toW = (p: Px): [number, number] => [p[0] / U, -(p[1] + this.top) / U];
    const mark = new HeadMark(e.head, e.role ?? 'ink');
    const last = pts[pts.length - 1], prev = pts[pts.length - 2], cut = mark.aim(toW(last), toW(prev));
    const drawn = [...pts.slice(0, -1).map(toW), cut];
    this.lines.push(this.add(new Path(drawn.map(([px, pz]): Point => [px, 0, pz]), { role: e.role ?? 'ink', width: 1.1, dash: e.dash ? '5 4' : undefined, layer: -1 })));
    this.add(mark);
    if (e.label) this.label(e.label, pts, id);
    if (e.ends) {
      const [from, to] = e.ends;
      if (from) this.endWord(from, pts[0], pts[1], id, 'none');
      if (to) this.endWord(to, last, prev, id, e.head);
    }
  }

  /** where a straight line from the middle of a node towards `toward` leaves its outline */
  private edgePoint(i: Item, r: Rect, toward: Px): Px {
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, dx = toward[0] - cx, dy = toward[1] - cy;
    if (i.type === 'usecase') { const t = 1 / Math.hypot(dx / ((r.x1 - r.x0) / 2), dy / ((r.y1 - r.y0) / 2) || 1); return [cx + dx * t, cy + dy * t]; }
    const t = Math.min(dx ? (r.x1 - r.x0) / 2 / Math.abs(dx) : Infinity, dy ? (r.y1 - r.y0) / 2 / Math.abs(dy) : Infinity);
    return [cx + dx * t, cy + dy * t];
  }

  /** puts words on a line where nothing else is: above a flat stretch, beside an upright one, trying other places if the first is taken */
  private label(text: string, pts: Px[], id: number) {
    const w = textWidth(text, FONT), spots: { x: number; y: number; mask: boolean }[] = [];
    const legs = pts.slice(1).map((q, i) => ({ a: pts[i], b: q, len: Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) })).sort((p, q) => q.len - p.len);
    for (const { a, b } of legs) for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      if (Math.abs(b[1] - a[1]) < 1) spots.push({ x, y: y - 10, mask: false }, { x, y: y + 11, mask: false });
      else if (Math.abs(b[0] - a[0]) < 1) spots.push({ x: x + w / 2 + 7, y, mask: false }, { x: x - w / 2 - 7, y, mask: false });
      else spots.push({ x, y, mask: true });
    }
    const onLine: typeof spots = [];
    for (const { a, b } of legs) if (Math.abs(b[1] - a[1]) < 1 || Math.abs(b[0] - a[0]) < 1) for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) onLine.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, mask: true });
    const rectOf = (s: { x: number; y: number }): PlacedText => ({ x0: s.x - w / 2, x1: s.x + w / 2, y0: s.y - REACH, y1: s.y + REACH, s: text, line: id });
    const taken = (s: { x: number; y: number; mask: boolean }) => {
      const r = rectOf(s), { area } = this.placed;
      return r.x0 < area.x0 || r.x1 > area.x1 || r.y0 < area.y0 || r.y1 > area.y1
        || this.placed.boxes.some((b) => overlap(r, b)) || this.placed.texts.some((t) => overlap(r, t))
        || this.placed.borders.some(([p, q]) => crosses(p, q, r, 1))
        || (!s.mask && this.placed.segments.some((g) => g.line !== id && crosses(g.a, g.b, r, 1)));
    };
    // of the free spots, the one with the least line around it, so a word is not mistaken for the words of the line next to it
    const crowd = (s: { x: number; y: number }) => this.placed.segments.filter((g) => g.line !== id && crosses(g.a, g.b, rectOf(s), -14)).length;
    // then the one furthest from the lines of others, so a word clearly belongs to its own line
    const apart = (s: { x: number; y: number }) => Math.min(40, ...this.placed.segments.filter((g) => g.line !== id).map((g) => {
      const x = Math.max(Math.min(g.a[0], g.b[0]), Math.min(s.x, Math.max(g.a[0], g.b[0]))), y = Math.max(Math.min(g.a[1], g.b[1]), Math.min(s.y, Math.max(g.a[1], g.b[1])));
      return Math.hypot(s.x - x, s.y - y);
    }));
    const score = (s: { x: number; y: number }) => crowd(s) * 100 - apart(s);
    // a patch on the line hides no other line and neither end of its own
    const ends = [pts[0], pts[pts.length - 1]];
    const hides = (s: { x: number; y: number }) => {
      const r = rectOf(s);
      return this.placed.segments.some((g) => g.line !== id && crosses(g.a, g.b, r, -2)) || ends.some(([x, y]) => x > r.x0 - 18 && x < r.x1 + 18 && y > r.y0 - 18 && y < r.y1 + 18);
    };
    let free = spots.filter((s) => !taken(s));
    if (!free.length) free = onLine.filter((s) => !taken(s) && !hides(s));
    const spot = free.length ? free.reduce((best, s) => (score(s) < score(best) ? s : best)) : spots[0];
    const r = rectOf(spot);
    this.placed.texts.push({ ...r, mask: spot.mask });
    this.words(text, spot.x, spot.y, { role: 'faint', back: spot.mask, width: w, layer: 3 });
  }

  /** a multiplicity at the end of a line, beside it */
  private endWord(text: string, at: Px, next: Px, id: number, head: LineHead) {
    const dx = next[0] - at[0], dy = next[1] - at[1], w = textWidth(text, FONT), gap = head === 'none' ? 10 : 18;
    const flat = Math.abs(dx) >= Math.abs(dy);
    const x = flat ? at[0] + Math.sign(dx) * (gap + w / 2) : at[0] + 10 + w / 2, y = flat ? at[1] - 10 : at[1] + Math.sign(dy) * gap;
    this.placed.texts.push({ x0: x - w / 2, x1: x + w / 2, y0: y - REACH, y1: y + REACH, s: text, line: id });
    this.words(text, x, y, { role: 'faint', width: w, layer: 3 });
  }
}

/**
 * Finds a path of right angles between two boxes that goes through no other box. It searches the crossings of channel
 * lines (the middles of the gaps and of the cells, and the ports) and charges for each turn, for crossing a line already
 * drawn and for running along one.
 */
class Router {
  private grid: { xs: number[]; ys: number[] };
  private W: number;
  private H: number;
  constructor(grid: { xs: number[]; ys: number[] }, W: number, H: number) { this.grid = grid; this.W = W; this.H = H; }
  private used = new Map<string, number>();
  /** x of the lane borders: running along one hides the line in it */
  borders: number[] = [];

  /** the ports of a box: the middle of each side, and a quarter of the way along when the shape allows it */
  private ports(r: Rect, node: Item) {
    const out: { p: Px; out: Px; cost: number }[] = [], w = r.x1 - r.x0, h = r.y1 - r.y0;
    const fr = node.type === 'class' || node.type === 'box' || node.type === 'state' || node.type === 'action' ? [0.5, 0.25, 0.75] : [0.5];
    const arm = node.type === 'actor';
    for (const f of fr) {
      const cost = f === 0.5 ? 0 : 8;
      out.push({ p: [r.x0 + w * f, r.y0], out: [0, -1], cost }, { p: [r.x0 + w * f, r.y1], out: [0, 1], cost });
      out.push({ p: [r.x0, r.y0 + (arm ? 24 : h * f)], out: [-1, 0], cost }, { p: [r.x1, r.y0 + (arm ? 24 : h * f)], out: [1, 0], cost });
    }
    return out.map((q) => ({ ...q, cost: q.cost + 6 * (this.used.get(`${q.p}`) ?? 0) }));
  }

  /** a path that keeps `clear` pixels from every other box, or, failing that, as close as 3 */
  route(ra: Rect, rb: Rect, a: Item, b: Item, others: Rect[], laid: PlacedSegment[], within?: Rect): Px[] {
    return this.find(ra, rb, a, b, others, laid, 9, within) ?? this.find(ra, rb, a, b, others, laid, -3, within) ?? [[ra.x1, (ra.y0 + ra.y1) / 2], [rb.x0, (rb.y0 + rb.y1) / 2]]; // nothing clears the boxes: draw it straight and let the check say so
  }

  private find(ra: Rect, rb: Rect, a: Item, b: Item, others: Rect[], laid: PlacedSegment[], clear: number, within?: Rect): Px[] | undefined {
    const src = this.ports(ra, a), dst = this.ports(rb, b);
    const xs = [...new Set([...this.grid.xs, 8, this.W - 8, ...src.concat(dst).map((q) => q.p[0])].map((v) => Math.round(v * 2) / 2))].sort((p, q) => p - q);
    const ys = [...new Set([...this.grid.ys, 8, this.H - 8, ...src.concat(dst).map((q) => q.p[1])].map((v) => Math.round(v * 2) / 2))].sort((p, q) => p - q);
    const xi = new Map(xs.map((v, i) => [v, i])), yi = new Map(ys.map((v, i) => [v, i]));
    const at = (p: Px): [number, number] => [xi.get(Math.round(p[0] * 2) / 2)!, yi.get(Math.round(p[1] * 2) / 2)!];
    const dirs: Px[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const goal = new Map<string, number>();
    for (const q of dst) { const [i, j] = at(q.p); goal.set(`${i},${j},${dirs.findIndex((d) => d[0] === -q.out[0] && d[1] === -q.out[1])}`, q.cost); }
    const outside = (q: Px) => !!within && (q[0] < within.x0 + 3 || q[0] > within.x1 - 3 || q[1] < within.y0 + 3 || q[1] > within.y1 - 3);
    const blocked = (p: Px, q: Px) => outside(p) || outside(q) || others.some((o) => crosses(p, q, o, -clear)) || [ra, rb].some((o) => crosses(p, q, o, 3));
    const dist = new Map<string, number>(), prev = new Map<string, string>(), open: [number, string][] = [];
    const push = (k: string, c: number, from?: string) => { if (c < (dist.get(k) ?? Infinity)) { dist.set(k, c); if (from) prev.set(k, from); open.push([c, k]); } };
    for (const q of src) { const [i, j] = at(q.p); push(`${i},${j},${dirs.findIndex((d) => d[0] === q.out[0] && d[1] === q.out[1])}`, q.cost); }
    let best: string | undefined, bestCost = Infinity;
    while (open.length) {
      open.sort((p, q) => q[0] - p[0]);
      const [c, k] = open.pop()!;
      if (c > (dist.get(k) ?? Infinity)) continue;
      if (c >= bestCost) break;
      const [i, j, d] = k.split(',').map(Number);
      if (goal.has(k) && c + goal.get(k)! < bestCost) { best = k; bestCost = c + goal.get(k)!; }
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (d + 2) % 4) continue;
        const ni = i + dirs[nd][0], nj = j + dirs[nd][1];
        if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
        const p: Px = [xs[i], ys[j]], q: Px = [xs[ni], ys[nj]];
        if (blocked(p, q)) continue;
        let cost = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + (nd === d ? 0 : 26);
        if (nd % 2 === 1 && this.borders.some((bx) => Math.abs(bx - p[0]) < 4)) cost += 90;
        for (const s of laid) {
          const flatS = Math.abs(s.a[1] - s.b[1]) < 0.5, flatQ = Math.abs(q[1] - p[1]) < 0.5;
          if (flatS === flatQ) { if (flatS ? Math.abs(s.a[1] - p[1]) < 0.5 && Math.min(s.a[0], s.b[0]) < Math.max(p[0], q[0]) - 1 && Math.max(s.a[0], s.b[0]) > Math.min(p[0], q[0]) + 1 : Math.abs(s.a[0] - p[0]) < 0.5 && Math.min(s.a[1], s.b[1]) < Math.max(p[1], q[1]) - 1 && Math.max(s.a[1], s.b[1]) > Math.min(p[1], q[1]) + 1) cost += 70; }
          else if (crosses(s.a, s.b, { x0: Math.min(p[0], q[0]) - 1, x1: Math.max(p[0], q[0]) + 1, y0: Math.min(p[1], q[1]) - 1, y1: Math.max(p[1], q[1]) + 1 }, 0)) cost += 34;
        }
        push(`${ni},${nj},${nd}`, c + cost, k);
      }
    }
    if (!best) return undefined;
    const path: Px[] = [];
    for (let k: string | undefined = best; k; k = prev.get(k)) { const [i, j] = k.split(',').map(Number); path.push([xs[i], ys[j]]); }
    path.reverse();
    // drop the points where the line goes straight on
    const out = path.filter((p, i) => !i || i === path.length - 1 || !((path[i - 1][0] === p[0] && p[0] === path[i + 1][0]) || (path[i - 1][1] === p[1] && p[1] === path[i + 1][1])));
    for (const q of [out[0], out[out.length - 1]]) this.used.set(`${q}`, (this.used.get(`${q}`) ?? 0) + 1);
    return out;
  }
}
