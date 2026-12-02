import { describe, expect, it } from "vitest";
import {
  CARD_MAX_WIDTH,
  EDGE,
  GAP,
  SPOT_PADDING,
  cardPosition,
  unionBox,
} from "./tourGeometry";

describe("unionBox", () => {
  it("returns null when there is nothing to point at", () => {
    expect(unionBox([])).toBeNull();
  });

  it("covers every box", () => {
    expect(
      unionBox([
        { top: 10, left: 20, width: 100, height: 50 },
        { top: 80, left: 5, width: 40, height: 30 },
      ]),
    ).toEqual({ top: 10, left: 5, width: 115, height: 100 });
  });
});

describe("cardPosition", () => {
  const vw = 1440;
  const vh = 900;

  it("goes below the target when there is room", () => {
    const pos = cardPosition({ top: 100, left: 600, width: 200, height: 80 }, vw, vh);
    expect(pos.top).toBe(100 + 80 + SPOT_PADDING + GAP);
    expect(pos.bottom).toBeUndefined();
  });

  it("goes above the target when the space below is too small", () => {
    const pos = cardPosition({ top: 700, left: 600, width: 200, height: 150 }, vw, vh);
    expect(pos.bottom).toBe(vh - (700 - SPOT_PADDING) + GAP);
    expect(pos.top).toBeUndefined();
  });

  it("goes beside a target that fills the screen height", () => {
    const pos = cardPosition({ top: 150, left: 100, width: 300, height: 600 }, vw, vh);
    expect(pos.left).toBe(100 + 300 + SPOT_PADDING + GAP);
  });

  it("keeps the card inside the screen horizontally", () => {
    const pos = cardPosition({ top: 100, left: 1400, width: 30, height: 30 }, vw, vh);
    expect(pos.left).toBe(vw - CARD_MAX_WIDTH - EDGE);
  });

  it("shrinks to the screen and pins to an edge on a phone with a tall target", () => {
    const phone = cardPosition({ top: 120, left: 16, width: 358, height: 420 }, 390, 700);
    expect(phone.width).toBe(390 - EDGE * 2);
    // The target sits in the upper half, so the card takes the bottom edge.
    expect(phone.bottom).toBe(EDGE);
  });
});
