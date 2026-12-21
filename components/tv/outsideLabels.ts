/**
 * Stage 10: player labels around a TV table sit OUTSIDE the table, so they never cover
 * cards, dice or chips, and they do not cover each other.
 *
 * Each label has a rim point (where its seat meets the table's edge, on screen) and the
 * table's centre on screen. The label goes out from the centre through the rim point,
 * just far enough that its box clears the rim (a box's reach in a direction is
 * |dx|·half-width + |dy|·half-height). Overlapping labels are then pushed apart along
 * the axis that needs the smaller move, pushed back outside the rim if that moved them
 * in, and kept inside the stage (`bounds`: margins kept free, for a title or a status).
 *
 * Sizes are layout sizes (`offsetWidth`), the same frame as `clientWidth` of the stage:
 * the TV's FitBox scales everything together (stage 6.5).
 */
export interface Pt {
  x: number;
  y: number;
}

export interface OutsideItem {
  id: string;
  rim: Pt;
  w: number;
  h: number;
}

export interface OutsideBounds {
  top?: number;
  bottom?: number;
  side?: number;
  gap?: number;
  /**
   * Stage 11: room for a label that grows (a seat in turn is scaled up to ~1.1): each label
   * is laid out this much bigger than measured, so a grown one is never cut at the edge.
   */
  grow?: number;
}

/** Centre point of each label (stage pixels). */
export function layoutOutside(
  items: OutsideItem[],
  center: Pt,
  width: number,
  height: number,
  bounds: OutsideBounds = {},
): Record<string, Pt> {
  const gap = bounds.gap ?? 8;
  const top = bounds.top ?? 0;
  const bottom = bounds.bottom ?? 0;
  const side = bounds.side ?? 0;
  const boxes = items.map((it) => {
    let dx = it.rim.x - center.x;
    let dy = it.rim.y - center.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const hw = it.w / 2;
    const hh = it.h / 2;
    const reach = Math.abs(dx) * hw + Math.abs(dy) * hh + gap;
    return {
      id: it.id,
      hw,
      hh,
      dx,
      dy,
      reach,
      rim: it.rim,
      x: it.rim.x + dx * reach,
      y: it.rim.y + dy * reach,
    };
  });
  type Box = (typeof boxes)[number];
  const clamp = (b: Box) => {
    b.x = Math.min(Math.max(b.x, side + b.hw), Math.max(side + b.hw, width - side - b.hw));
    b.y = Math.min(Math.max(b.y, top + b.hh), Math.max(top + b.hh, height - bottom - b.hh));
  };
  const outside = (b: Box) => {
    const s = (b.x - b.rim.x) * b.dx + (b.y - b.rim.y) * b.dy;
    if (s < b.reach) {
      b.x += b.dx * (b.reach - s);
      b.y += b.dy * (b.reach - s);
    }
  };
  boxes.forEach(clamp);
  for (let round = 0; round < 10; round++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ox = a.hw + b.hw + 4 - Math.abs(a.x - b.x);
        const oy = a.hh + b.hh + 4 - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) {
          const s = Math.sign(a.x - b.x) || (a.dx >= b.dx ? 1 : -1);
          a.x += (s * ox) / 2;
          b.x -= (s * ox) / 2;
        } else {
          const s = Math.sign(a.y - b.y) || (a.dy >= b.dy ? 1 : -1);
          a.y += (s * oy) / 2;
          b.y -= (s * oy) / 2;
        }
      }
    boxes.forEach((b) => {
      outside(b);
      clamp(b);
    });
    if (!moved) break;
  }
  return Object.fromEntries(boxes.map((b) => [b.id, { x: b.x, y: b.y }]));
}

/** Measure the labels, lay them out and move them (`translate`, top-left at 0,0). */
export function placeOutside(
  labels: { id: string; el: HTMLElement; rim: Pt }[],
  center: Pt,
  width: number,
  height: number,
  bounds?: OutsideBounds,
): void {
  const grow = bounds?.grow ?? 1;
  const items = labels.map((l) => ({
    id: l.id,
    rim: l.rim,
    w: l.el.offsetWidth * grow,
    h: l.el.offsetHeight * grow,
  }));
  const at = layoutOutside(items, center, width, height, bounds);
  for (const l of labels) {
    const p = at[l.id];
    if (!p) continue;
    // The `translate` property, not `transform`: a label in turn grows with `scale`, and
    // the browser applies `scale` around the box's own centre only when the placement is
    // a `translate` (with `transform` the scale also stretched the move: a seat on the
    // right edge jumped ~8% further out and was cut).
    l.el.style.transform = '';
    l.el.style.translate = `calc(${p.x}px - 50%) calc(${p.y}px - 50%)`;
  }
}
