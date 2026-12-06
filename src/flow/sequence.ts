import { Face, Group, Path, type NodeOpts, type Point } from '../core/nodes.ts';
import { NARROW, UNIT, collisions, textWidth, wrap, type Placed, type Px } from '../draw/overlap.ts';
import { DiagramEdge, DiagramNode, Words, CW, LH, sizeOf, widest, wordH } from './flow.ts';
import type { P2 } from './layout.ts';

/** One message of a sequence diagram: an arrow from one participant to another. */
export interface SequenceMessage {
  /** the id of the participant it leaves */
  from: string;
  /** the id of the participant it reaches. The same as `from` draws a loop back to itself. */
  to: string;
  /** a few words on the arrow */
  label?: string;
  /** a reply is drawn dashed, as the answer to an earlier call */
  reply?: boolean;
  /** colour role of this arrow */
  role?: string;
}

/** A note on a sequence diagram, in the list of messages where it happens. */
export interface SequenceNote {
  /** what the note says; `\n` breaks a line */
  note: string;
  /** the participant it sits on, or two, to stretch across them */
  over: string | [string, string];
}

/**
 * Messages that happen under a condition, drawn in a frame with the condition in square brackets. `opt` may happen,
 * `loop` repeats, and `alt` happens instead of what is in `otherwise`. A block can hold other blocks.
 */
export type SequenceBlock = {
  /** the messages inside the frame */
  messages: SequenceStep[];
} & (
  | { /** when this happens */ opt: string }
  | { /** what it repeats for */ loop: string }
  | { /** when the first part happens */ alt: string; /** the other part. `when` is `else` unless you say otherwise. */ otherwise?: { when?: string; messages: SequenceStep[] } }
);

/** Anything that can happen in a sequence diagram. */
export type SequenceStep = SequenceMessage | SequenceNote | SequenceBlock;

/** What a sequence diagram shows. */
export interface SequenceSpec {
  /** the columns from left to right: an id, or `{ id, label }` when the box should say something else. `href` makes the box a link. */
  participants: (string | { id: string; label?: string; href?: string })[];
  /** the messages in time order, from the top down, with notes and blocks among them */
  messages: SequenceStep[];
}

/** Options of `sequence`. */
export interface SequenceOpts extends NodeOpts {
  /** colour role of everything that does not set its own */
  role?: string;
  /** draw it for a phone: at most 358 px wide with text of at least 12 px. Labels wrap, and the boxes at the top take two rows if they must. */
  narrow?: boolean;
}

/* the page distances of a sequence diagram, in world units */
const ROW = 0.9, LOOP = [0.7, 0.5], HEAD_GAP = 0.3, NOTE_PAD = 0.4, BLOCK_HEAD = 0.45, W = NARROW / UNIT;

/** the width a label needs on the page, the same as the label of an edge */
const labelW = (t: string) => widest(t) * CW + 0.3;

interface Column { id: string; label: string; href?: string }
interface Block { op: string; when: string; top: number; bottom: number; level: number; rows: Row[]; other?: { z: number; when: string } }
interface Row { z: number; a: number; b: number; m?: SequenceMessage; n?: SequenceNote; text?: string; box?: [number, number]; left?: boolean }

/**
 * Lifelines for a phone: the positions, the wrapped names and which boxes drop to a second row. Names wrap as little as
 * possible. When nothing fits, the tightest arrangement comes back and the overlap check reports it.
 */
function squeeze(parts: Column[], room: number): { x: number[]; labels: string[]; low: boolean[] } {
  let last: { x: number[]; labels: string[]; low: boolean[] } | undefined;
  for (const two of [false, true]) for (const max of [20, 16, 13, 10, 8]) {
    const labels = parts.map((p) => wrap(p.label, max).join('\n')), w = labels.map((l) => sizeOf(l, 'box')[0]), low = parts.map((_, i) => two && i % 2 === 1);
    const x: number[] = [];
    w.forEach((wi, i) => {
      x[i] = wi / 2;
      // boxes in a row clear each other, and the line under a box of the first row clears the boxes of the second
      for (let j = 0; j < i; j++) x[i] = Math.max(x[i], x[j] + (low[i] === low[j] ? (wi + w[j]) / 2 + 0.2 : (low[i] ? wi : w[j]) / 2 + 0.2), x[i - 1] + 0.9);
    });
    const wide = Math.max(0, ...x.map((v, i) => v + w[i] / 2)), spare = room - wide;
    last = { x: x.map((v, i) => v + (spare > 0 && x.length > 1 ? (spare * i) / (x.length - 1) : 0)), labels, low };
    if (spare >= 0) return last;
  }
  return last!;
}

/**
 * Participants as boxes along the top, each with a dashed lifeline below it, and messages as arrows between the lifelines
 * in the order they happen, time flowing down. The spacing is worked out from the labels, so none of them overlap. Every
 * part is a scene node: trace a message on with `draw`, fade a participant with `opacity`, ride a message with a `pulse`.
 *
 * @example
 * const s = new Scene({ view: 'front', size: [360, 260] });
 * const q = s.add(sequence({
 *   participants: ['browser', 'api', 'db'],
 *   messages: [
 *     { from: 'browser', to: 'api', label: 'GET /user' },
 *     { from: 'api', to: 'db', label: 'select' },
 *     { from: 'db', to: 'api', label: 'row', reply: true },
 *     { from: 'api', to: 'api', label: 'render' },
 *     { from: 'api', to: 'browser', label: '200', reply: true },
 *   ],
 * }));
 */
export class Sequence extends Group {
  /** the participant boxes by id */
  nodes = new Map<string, DiagramNode>();
  /** the dashed line under each participant, by id */
  lifelines = new Map<string, DiagramEdge>();
  /** the arrows in the order they happen, from the top down */
  messages: DiagramEdge[] = [];
  /** the note boxes in the order they appear */
  notes: DiagramNode[] = [];
  private placed: Placed = { area: { x0: 0, y0: 0, x1: 0, y1: 0 }, boxes: [], texts: [], segments: [], borders: [] };
  private narrow: boolean;
  constructor(spec: SequenceSpec, o: SequenceOpts = {}) {
    super(o);
    const narrow = (this.narrow = !!o.narrow);
    const role = o.role ?? 'ink', parts = spec.participants.map((p): Column => (typeof p === 'string' ? { id: p, label: p } : { ...p, label: p.label ?? p.id }));
    const col = new Map(parts.map((p, i) => [p.id, i]));
    for (const [i, p] of parts.entries()) if (col.get(p.id) !== i) throw new Error(`cseen: two participants are called "${p.id}"`);
    const at = (id: string) => { const i = col.get(id); if (i === undefined) throw new Error(`cseen: the sequence has no participant "${id}"`); return i; };
    const span = (n: SequenceNote) => (Array.isArray(n.over) ? n.over : [n.over, n.over]).map(at).sort((p, q) => p - q);
    const tight = narrow ? squeeze(parts, W) : undefined;
    const heads = parts.map((p, i) => new DiagramNode(tight?.labels[i] ?? p.label, { role, href: p.href }));
    const rowH = [false, true].map((low) => Math.max(0, ...heads.filter((_, i) => !!tight?.low[i] === low).map((h) => h.box[1])));
    const headZ = heads.map((_, i) => (tight?.low[i] ? -rowH[0] - 0.2 - rowH[1] / 2 : -rowH[0] / 2)), headH = rowH[0] + (rowH[1] ? rowH[1] + 0.2 : 0);
    const x = tight?.x ?? this.spread(heads, spec.messages, at, span);

    // time flows down: z is measured from the top of the boxes
    const rows: Row[] = [], blocks: Block[] = [];
    let z = -headH;
    const run = (steps: SequenceStep[]): number => {
      let level = 0;
      for (const m of steps) {
        if ('note' in m) {
          const [a, b] = span(m);
          const text = narrow ? wrap(m.note, Math.max(12, Math.floor((x[b] - x[a]) / CW))).join('\n') : m.note;
          const bx = sizeOf(text, 'box'), w = Math.max(bx[0], x[b] - x[a] + (a === b ? 0 : NOTE_PAD));
          z -= 0.5 + bx[1] / 2;
          rows.push({ z, a, b, n: m, text, box: [w, bx[1]] });
          z -= bx[1] / 2;
        } else if ('from' in m) {
          const a = at(m.from), b = at(m.to), row: Row = { z, a, b, m, text: m.label };
          if (narrow && m.label) {
            if (a === b) {
              // the words go on the side with more room
              const right = W - x[a] - LOOP[0] - 0.1, left = x[a] - LOOP[0] - 0.1;
              row.left = left > right;
              row.text = wrap(m.label, Math.floor((Math.max(left, right) - 0.3) / CW)).join('\n');
            } else row.text = wrap(m.label, Math.max(8, Math.floor((Math.abs(x[b] - x[a]) - 0.3) / CW))).join('\n');
          }
          const extra = row.text ? wordH(row.text) - wordH('') : 0;
          z -= ROW + (a === b ? extra / 2 : extra);
          row.z = z;
          rows.push(row);
          if (a === b) z -= LOOP[1] + extra / 2;
        } else {
          const op = 'opt' in m ? 'opt' : 'loop' in m ? 'loop' : 'alt', block: Block = { op, when: 'opt' in m ? m.opt : 'loop' in m ? m.loop : m.alt, top: z - 0.4, bottom: 0, level: 0, rows: [] };
          const from = rows.length;
          blocks.push(block);
          z = block.top - BLOCK_HEAD;
          block.level = run(m.messages);
          if ('alt' in m && m.otherwise) {
            block.other = { z: z - 0.3, when: m.otherwise.when ?? 'else' };
            z = block.other.z - BLOCK_HEAD;
            block.level = Math.max(block.level, run(m.otherwise.messages));
          }
          block.bottom = z -= 0.3;
          block.rows = rows.slice(from);
          level = Math.max(level, block.level + 1);
        }
      }
      return level;
    };
    run(spec.messages);
    const bottom = z - 0.6;

    /** left and right of everything a row draws */
    const reach = (r: Row): [number, number] => {
      if (r.n) { const c = (x[r.a] + x[r.b]) / 2; return [c - r.box![0] / 2, c + r.box![0] / 2]; }
      const w = r.text ? labelW(r.text) : 0;
      if (r.a === r.b) return r.left ? [x[r.a] - LOOP[0] - 0.1 - w, x[r.a]] : [x[r.a], x[r.a] + LOOP[0] + 0.1 + w];
      const c = this.centre(x[r.a], x[r.b], w), [p, q] = [x[r.a], x[r.b]].sort((m, n) => m - n);
      return [Math.min(p, c - w / 2), Math.max(q, c + w / 2)];
    };
    const frames = blocks.map((b) => {
      const pad = 0.25 + 0.15 * b.level, ends = b.rows.map(reach), need = Math.max(labelW(`[${b.when}]`), b.other ? labelW(`[${b.other.when}]`) : 0) + labelW(b.op) + 0.4;
      let x0 = Math.min(...ends.map((e) => e[0])) - pad, x1 = Math.max(x0 + need, ...ends.map((e) => e[1] + pad));
      if (narrow) { x0 = Math.max(0, x1 > W ? Math.min(x0, W - need) : x0); x1 = Math.min(W, x1); }
      return { ...b, x0, x1 };
    });
    // the whole picture is centred on the origin
    const edges = [...heads.flatMap((h, i) => [x[i] - h.box[0] / 2, x[i] + h.box[0] / 2]), ...rows.flatMap(reach), ...frames.flatMap((f) => [f.x0, f.x1])];
    const lo = Math.min(...edges, Infinity), hi = Math.max(...edges, -Infinity), cx = edges.length ? (lo + hi) / 2 : 0, cz = bottom / 2;
    const X = (v: number) => v - cx, Z = (v: number) => v - cz;
    const px = (a: number, b: number): Px => [(a - lo) * UNIT, -b * UNIT];
    const box = (c: number, v: number, w: number, h: number, name: string) => {
      const [x0, y0] = px(c - w / 2, v + h / 2), id = this.placed.boxes.length + 1;
      this.placed.boxes.push({ x0, y0, x1: x0 + w * UNIT, y1: y0 + h * UNIT, id, name });
      return id;
    };
    /** records the lines of a text centred on a point */
    const say = (text: string, c: number, v: number, o: { box?: number; line?: number }) => {
      const ls = text.split('\n');
      ls.forEach((s, i) => { const [mx, my] = px(c, v + ((ls.length - 1) / 2 - i) * LH), w = textWidth(s); this.placed.texts.push({ x0: mx - w / 2, x1: mx + w / 2, y0: my - 7.2, y1: my + 7.2, s, ...o }); });
    };
    /** the places where a background hides the lifelines behind it */
    const hidden: { x0: number; x1: number; top: number; bottom: number }[] = [];
    this.placed.area = { x0: 0, y0: 0, x1: (hi - lo) * UNIT, y1: -bottom * UNIT };

    frames.forEach((f) => this.frame(f, X, Z, role, (text, c, v, w) => { say(text, c, v, {}); hidden.push({ x0: c - w / 2, x1: c + w / 2, top: v + 0.2, bottom: v - 0.2 }); }, (a, b) => this.placed.borders.push([px(a[0], a[1]), px(b[0], b[1])])));
    parts.forEach((p, i) => {
      this.nodes.set(p.id, this.add(heads[i]));
      heads[i].set('pos', [X(x[i]), 0, Z(headZ[i])]);
      say(heads[i].label, x[i], headZ[i], { box: box(x[i], headZ[i], ...heads[i].box, p.label) });
      const line = new DiagramEdge(p.id, p.id, { role: 'faint', arrow: false, dash: '3 4' });
      line.setRoute([[X(x[i]), Z(headZ[i] - heads[i].box[1] / 2)], [X(x[i]), Z(bottom)]]);
      this.lifelines.set(p.id, this.add(line));
    });
    rows.forEach((r, k) => {
      if (r.n) {
        const c = (x[r.a] + x[r.b]) / 2, n = this.add(new DiagramNode(r.text!, { role: 'accent', fill: 0.1, min: r.box }));
        n.set('pos', [X(c), 0, Z(r.z)]);
        this.notes.push(n);
        say(r.text!, c, r.z, { box: box(c, r.z, ...n.box, r.n.note) });
        hidden.push({ x0: c - n.box[0] / 2, x1: c + n.box[0] / 2, top: r.z + n.box[1] / 2, bottom: r.z - n.box[1] / 2 });
        return;
      }
      // a call is a solid line with a filled head, a reply a dashed line with an open one
      const m = r.m!, e = new DiagramEdge(m.from, m.to, { role: m.role ?? role, label: r.text, dash: m.reply ? '5 4' : undefined, head: m.reply ? 'open' : 'solid' });
      const w = r.text ? labelW(r.text) : 0, h = wordH(r.text ?? ''), side = r.left ? -1 : 1;
      const route: P2[] = r.a === r.b ? [[x[r.a], r.z], [x[r.a] + LOOP[0] * side, r.z], [x[r.a] + LOOP[0] * side, r.z - LOOP[1]], [x[r.a], r.z - LOOP[1]]] : [[x[r.a], r.z], [x[r.b], r.z]];
      // the words sit beside a loop, and just above any other arrow
      const word: P2 = r.a === r.b ? [x[r.a] + (LOOP[0] + 0.1 + w / 2) * side, r.z - LOOP[1] / 2] : [this.centre(x[r.a], x[r.b], w), r.z + 0.05 + h / 2];
      e.labelAt = () => [X(word[0]), Z(word[1])];
      e.setRoute(route.map(([a, b]): P2 => [X(a), Z(b)]));
      for (let i = 1; i < route.length; i++) this.placed.segments.push({ a: px(...route[i - 1]), b: px(...route[i]), line: k + 1 });
      if (r.text) {
        say(r.text, word[0], word[1], { line: k + 1 });
        hidden.push({ x0: word[0] - w / 2, x1: word[0] + w / 2, top: word[1] + h / 2, bottom: word[1] - h / 2 });
      }
      this.messages.push(this.add(e));
    });
    // a lifeline counts only where it can be seen
    parts.forEach((_, i) => {
      let from = headZ[i] - heads[i].box[1] / 2;
      for (const g of hidden.filter((g) => g.x0 < x[i] && g.x1 > x[i]).sort((a, b) => b.top - a.top)) {
        if (g.top < from) this.placed.segments.push({ a: px(x[i], from), b: px(x[i], g.top), line: -i - 1 });
        from = Math.min(from, g.bottom);
      }
      this.placed.segments.push({ a: px(x[i], from), b: px(x[i], bottom), line: -i - 1 });
    });
  }

  /** the size of the whole diagram on the page, width and height in world units, labels included */
  extent(): [number, number] {
    const { area } = this.placed;
    return [(area.x1 - area.x0) / UNIT, (area.y1 - area.y0) / UNIT];
  }
  /** every label, box or line that sits on another, and whether a narrow diagram is too wide. Empty when the diagram is clean. */
  problems(): string[] {
    const w = Math.ceil(this.placed.area.x1), out = collisions(this.placed);
    if (this.narrow && this.placed.area.x1 > NARROW + 0.5) out.unshift(`${w + 16} px wide, and a narrow diagram has 358 px`);
    return out;
  }
  /** throws when there are `problems`, otherwise returns the diagram */
  check(): this {
    const found = this.problems();
    if (found.length) throw new Error(`cseen: ${found.join('\n')}`);
    return this;
  }

  /** the middle of the words on an arrow. On a phone they may be longer than the arrow, and stay inside the picture. */
  private centre(a: number, b: number, w: number) {
    const c = (a + b) / 2;
    return this.narrow ? Math.max(w / 2, Math.min(W - w / 2, c)) : c;
  }

  /** the frame around a block: its operator in a tab at the top left and the condition next to it */
  private frame(f: Block & { x0: number; x1: number }, X: (v: number) => number, Z: (v: number) => number, role: string, text: (s: string, c: number, v: number, w: number) => void, border: (a: P2, b: P2) => void) {
    const P = (a: number, b: number): Point => [X(a), 0, Z(b)], tab = labelW(f.op) + 0.1, h = 0.4;
    this.add(new Path([P(f.x0, f.top), P(f.x1, f.top), P(f.x1, f.bottom), P(f.x0, f.bottom)], { closed: true, role, width: 1 }));
    this.add(new Face([P(f.x0, f.top), P(f.x0 + tab, f.top), P(f.x0 + tab, f.top - h * 0.6), P(f.x0 + tab - 0.15, f.top - h), P(f.x0, f.top - h)], { role, fill: 0, shade: false, width: 1, layer: 1 }));
    border([f.x0, f.top], [f.x0, f.bottom]);
    border([f.x1, f.top], [f.x1, f.bottom]);
    const put = (s: string, left: number, v: number, back: boolean) => {
      const w = labelW(s);
      this.add(new Words(s, [w, 0.4], { role, back, at: [X(left), 0, Z(v) - 0.2], layer: 3 }));
      text(s, left + w / 2, v, w);
    };
    put(f.op, f.x0, f.top - h / 2, false);
    put(`[${f.when}]`, f.x0 + tab + 0.1, f.top - h / 2 - 0.03, true);
    if (f.other) {
      this.add(new Path([P(f.x0, f.other.z), P(f.x1, f.other.z)], { role, width: 1, dash: '5 4' }));
      put(`[${f.other.when}]`, f.x0 + tab + 0.1, f.other.z - h / 2 - 0.03, true);
    }
  }

  /** the lifelines of a wide diagram: neighbours stand far enough apart for their boxes and for every label between them */
  private spread(heads: DiagramNode[], steps: SequenceStep[], at: (id: string) => number, span: (n: SequenceNote) => number[]): number[] {
    const gap = heads.slice(1).map((h, i) => (heads[i].box[0] + h.box[0]) / 2 + HEAD_GAP);
    const need: { a: number; b: number; w: number }[] = [];
    const visit = (list: SequenceStep[]) => {
      for (const m of list) {
        if ('note' in m) {
          const [a, b] = span(m);
          if (a !== b) need.push({ a, b, w: labelW(m.note) + NOTE_PAD });
        } else if ('from' in m) {
          const a = at(m.from), b = at(m.to);
          if (a === b) { if (a < gap.length) gap[a] = Math.max(gap[a], LOOP[0] + 0.3 + (m.label ? labelW(m.label) : 0) + 0.1); }
          else if (m.label) need.push({ a: Math.min(a, b), b: Math.max(a, b), w: labelW(m.label) + 0.5 });
        } else { visit(m.messages); if ('alt' in m && m.otherwise) visit(m.otherwise.messages); }
      }
    };
    visit(steps);
    // short spans first: widening a gap only ever helps the spans that contain it
    for (const { a, b, w } of need.sort((x, y) => x.b - x.a - (y.b - y.a) || x.a - y.a || x.b - y.b)) {
      let have = 0;
      for (let k = a; k < b; k++) have += gap[k];
      if (have < w) for (let k = a; k < b; k++) gap[k] += (w - have) / (b - a);
    }
    const x: number[] = [];
    heads.forEach((_, i) => { x[i] = i ? x[i - 1] + gap[i - 1] : 0; });
    return x;
  }
}

/**
 * A sequence diagram: who talks to whom, in order. See `Sequence`.
 *
 * @example
 * const s = new Scene({ view: 'front', size: [320, 220] });
 * s.add(sequence({
 *   participants: ['client', 'server'],
 *   messages: [{ from: 'client', to: 'server', label: 'hello' }, { note: 'checks the token', over: 'server' }, { from: 'server', to: 'client', label: 'ok', reply: true }],
 * }));
 */
export const sequence = (spec: SequenceSpec, o: SequenceOpts = {}) => new Sequence(spec, o);
