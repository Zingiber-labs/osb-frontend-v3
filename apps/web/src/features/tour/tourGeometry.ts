import type { CSSProperties } from "react";

/** A rectangle in viewport coordinates. */
export type Box = { top: number; left: number; width: number; height: number };

// Breathing room between the target and the spotlight edge.
export const SPOT_PADDING = 8;
// Gap between the spotlight and the card.
export const GAP = 14;
export const EDGE = 16;
export const CARD_MAX_WIDTH = 380;
// The card's real height varies with the copy; this estimate only decides
// which side of the target has room for it.
export const CARD_HEIGHT_ESTIMATE = 300;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Smallest box containing every given box, or null when there are none. */
export function unionBox(boxes: ReadonlyArray<Box>): Box | null {
  if (boxes.length === 0) return null;
  const top = Math.min(...boxes.map((b) => b.top));
  const left = Math.min(...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  return { top, left, width: right - left, height: bottom - top };
}

/**
 * Places the card next to the spotlight. Positions are expressed with `top`
 * or `bottom` so the card's real height never has to be measured.
 */
export function cardPosition(box: Box, vw: number, vh: number): CSSProperties {
  const width = Math.min(CARD_MAX_WIDTH, vw - EDGE * 2);
  const needed = CARD_HEIGHT_ESTIMATE + GAP + EDGE;
  const spotTop = box.top - SPOT_PADDING;
  const spotBottom = box.top + box.height + SPOT_PADDING;
  const spotLeft = box.left - SPOT_PADDING;
  const spotRight = box.left + box.width + SPOT_PADDING;
  const centeredLeft = clamp(
    box.left + box.width / 2 - width / 2,
    EDGE,
    vw - width - EDGE,
  );
  const sideTop = clamp(spotTop, EDGE, vh - CARD_HEIGHT_ESTIMATE - EDGE);

  if (vh - spotBottom >= needed) {
    return { width, left: centeredLeft, top: spotBottom + GAP };
  }
  if (spotTop >= needed) {
    return { width, left: centeredLeft, bottom: vh - spotTop + GAP };
  }
  if (vw - spotRight >= width + GAP + EDGE) {
    return { width, left: spotRight + GAP, top: sideTop };
  }
  if (spotLeft >= width + GAP + EDGE) {
    return { width, left: spotLeft - GAP - width, top: sideTop };
  }
  // No side has room (small screens with a tall target): pin the card to
  // whichever edge of the screen covers less of the target.
  const targetInUpperHalf = box.top + box.height / 2 < vh / 2;
  return targetInUpperHalf
    ? { width, left: centeredLeft, bottom: EDGE }
    : { width, left: centeredLeft, top: EDGE };
}
