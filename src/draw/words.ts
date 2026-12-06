import type { NodeOpts } from '../core/nodes.ts';
import { SvgPlane, colourOf, esc, BG, K } from './svgplane.ts';

/* text is drawn on a plane, so it grows and shrinks with the diagram and always fits its box */
/** the font size of diagram text in world units (12 px at 40 px per unit), the width of a monospace character and the height of a line */
export const FS = 0.3, CW = FS * 0.6, LH = FS * 1.25;
/** the lines of a text */
export const lines = (t: string) => t.split('\n');
/** the number of characters in the longest line */
export const widest = (t: string) => Math.max(1, ...lines(t).map((l) => l.length));

/** Options of `Words`. */
export interface WordsOpts extends NodeOpts {
  /** colour role of the text */
  role?: string;
  /** a background behind the text, so it can sit on a line */
  back?: boolean;
  /** `middle` (default) centres each line, `start` aligns them to the left edge of the plane */
  align?: 'middle' | 'start';
  /** the font size in world units. Defaults to `FS` (12 px at 40 px per unit). */
  size?: number;
}

/** Text on a plane, with an optional background so it can sit on a line. The plane is `size` world units wide and high, and the text is centred in it. */
export class Words extends SvgPlane {
  text: string;
  tone: string;
  back: boolean;
  align: 'middle' | 'start';
  fs: number;
  constructor(text: string, size: [number, number], o: WordsOpts = {}) {
    super({ ...o, size }, size);
    this.text = text;
    this.tone = o.role ?? 'ink';
    this.back = !!o.back;
    this.align = o.align ?? 'middle';
    this.fs = o.size ?? FS;
  }
  draw(W: number, H: number): string {
    const ls = lines(this.text), fs = this.fs * K, lh = fs * 1.25, y0 = H / 2 - ((ls.length - 1) * lh) / 2 + fs * 0.34, x = this.align === 'start' ? 0 : W / 2;
    const bg = this.back ? `<rect x="0" y="0" width="${W}" height="${H}" rx="${H * 0.25}" fill="${BG}" fill-opacity="0.9"/>` : '';
    return bg + ls.map((l, i) => `<text x="${x}" y="${y0 + i * lh}" text-anchor="${this.align === 'start' ? 'start' : 'middle'}" font-size="${fs}" fill="${colourOf(this.tone)}">${esc(l)}</text>`).join('');
  }
}
