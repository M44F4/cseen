import { Face, Group, Path, type Point } from '../core/nodes.ts';

/** The end of a line. `open` is a plain arrow, `solid` a filled one, `inherit` a hollow triangle, `compose` a filled diamond and `aggregate` a hollow one. */
export type LineHead = 'none' | 'open' | 'solid' | 'inherit' | 'compose' | 'aggregate';

/* length along the line and half width, in world units of a diagram (40 px) */
const SIZE: Record<LineHead, [number, number]> = { none: [0, 0], open: [0.24, 0.12], solid: [0.24, 0.11], inherit: [0.32, 0.18], compose: [0.42, 0.12], aggregate: [0.42, 0.12] };

/** A line end drawn in the diagram's own units, so it grows and shrinks with the boxes. It lies on the page (x, z). */
export class HeadMark extends Group {
  kind: LineHead;
  private shape?: Path | Face;
  constructor(kind: LineHead, role: string) {
    super();
    this.kind = kind;
    if (kind === 'open') this.shape = this.add(new Path([], { role }));
    else if (kind !== 'none') this.shape = this.add(new Face([], { role, fill: kind === 'solid' || kind === 'compose' ? 1 : 0, shade: false }));
  }
  /** puts the tip at `tip`, pointing away from `from`, and returns where the line itself should stop */
  aim(tip: [number, number], from: [number, number]): [number, number] {
    const [len, half] = SIZE[this.kind], dx = tip[0] - from[0], dz = tip[1] - from[1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    const p = (back: number, side: number): Point => [tip[0] - ux * back - uz * side, 0, tip[1] - uz * back + ux * side];
    if (this.shape) this.shape.pts = this.kind === 'compose' || this.kind === 'aggregate' ? [p(0, 0), p(len / 2, half), p(len, 0), p(len / 2, -half)] : [p(len, half), p(0, 0), p(len, -half)];
    const cut = this.kind === 'open' ? 0 : len;
    return [tip[0] - ux * cut, tip[1] - uz * cut];
  }
}
