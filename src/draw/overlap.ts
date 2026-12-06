// Finds labels, boxes and lines that sit on each other. Shared by the packs that place things on a page.

/** A point on the page in pixels: x to the right, y down. */
export type Px = [number, number];
/** A rectangle on the page in pixels. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** A shape that nothing else may touch, with the name used in messages. */
export interface PlacedBox extends Rect { id: number; name: string }
/** A line of text: the box it belongs to or the line it names, if any. `mask` means it has a background that hides the lines behind it. */
export interface PlacedText extends Rect { s: string; box?: number; line?: number; mask?: boolean }
/** One straight piece of line number `line`. `joins` are the boxes the line is attached to, which it may touch. */
export interface PlacedSegment { a: Px; b: Px; line: number; joins?: number[] }
/** Everything on a page. `area` is the space it may use. */
export interface Placed { area: Rect; boxes: PlacedBox[]; texts: PlacedText[]; segments: PlacedSegment[]; borders: [Px, Px][] }

/** pixels per world unit of a diagram, so text of 0.3 units comes out at 12 px */
export const UNIT = 40;
/** the widest a narrow diagram may be, so that it fits a 358 px column with 8 px of padding on each side */
export const NARROW = 342;
/** width of a monospace character, as a share of the font size, with a little room for fonts wider than most */
const CHAR = 0.62;
/** the width of a text in pixels */
export const textWidth = (s: string, size = 12) => s.length * size * CHAR;

/** whether two rectangles overlap by more than `slack` pixels */
export const overlap = (a: Rect, b: Rect, slack = 1) => a.x0 < b.x1 - slack && b.x0 < a.x1 - slack && a.y0 < b.y1 - slack && b.y0 < a.y1 - slack;

/** whether a straight line passes through a rectangle made `shrink` pixels smaller on each side */
export function crosses(a: Px, b: Px, r: Rect, shrink = 2): boolean {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[a[0], b[0] - a[0], r.x0 + shrink, r.x1 - shrink], [a[1], b[1] - a[1], r.y0 + shrink, r.y1 - shrink]]) {
    if (lo >= hi) return false;
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1 - 1e-9;
}

/** Every collision on a page, in words. Empty when the page is clean. */
export function collisions({ area, boxes, texts, segments, borders }: Placed): string[] {
  const out: string[] = [];
  boxes.forEach((b, i) => {
    if (b.x0 < area.x0 - 1 || b.x1 > area.x1 + 1 || b.y0 < area.y0 - 1 || b.y1 > area.y1 + 1) out.push(`box "${b.name}" leaves the diagram`);
    for (const c of boxes.slice(i + 1)) if (overlap(b, c)) out.push(`box "${b.name}" over box "${c.name}"`);
  });
  texts.forEach((t, i) => {
    if (t.x0 < area.x0 || t.x1 > area.x1 || t.y0 < area.y0 || t.y1 > area.y1) out.push(`label "${t.s}" leaves the diagram`);
    for (const u of texts.slice(i + 1)) if (overlap(t, u)) out.push(`label "${t.s}" over label "${u.s}"`);
    for (const b of boxes) {
      if (t.box === b.id) { if (t.x0 < b.x0 - 1 || t.x1 > b.x1 + 1) out.push(`"${t.s}" is wider than its box`); }
      else if (overlap(t, b)) out.push(`label "${t.s}" over box "${b.name}"`);
    }
    if (t.mask) return;
    if (t.box === undefined && segments.some((s) => s.line !== t.line && crosses(s.a, s.b, t, 1))) out.push(`a line crosses label "${t.s}"`);
    if (borders.some(([a, b]) => crosses(a, b, t, 1))) out.push(`a column border crosses label "${t.s}"`);
  });
  for (const s of segments) for (const b of boxes) if (!s.joins?.includes(b.id) && crosses(s.a, s.b, b, 3)) out.push(`a line crosses box "${b.name}" (${s.a.map(Math.round)} to ${s.b.map(Math.round)})`);
  return out;
}

/** Breaks a text into lines of at most `max` characters, between words. Line breaks already in it stay, and a longer word keeps its own line. */
export function wrap(text: string, max: number): string[] {
  return text.split('\n').flatMap((para) => {
    const out: string[] = [];
    for (const word of para.split(' ')) {
      const last = out[out.length - 1];
      if (last !== undefined && last.length + 1 + word.length <= max) out[out.length - 1] = `${last} ${word}`;
      else out.push(word);
    }
    return out;
  });
}
