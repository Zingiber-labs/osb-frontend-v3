import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi, type Mock } from "vitest";
import { at } from "../engine/testUtils";
import { createTestFeed } from "../feeds/testFeed";
import type { RendererPort } from "../renderer/RendererPort";
import { useScenario } from "./useScenario";

type MockRenderer = RendererPort & {
  enqueue: Mock<RendererPort["enqueue"]>;
  syncState: Mock<RendererPort["syncState"]>;
  reset: Mock<RendererPort["reset"]>;
};

function mockRenderer(): MockRenderer {
  return {
    enqueue: vi.fn<RendererPort["enqueue"]>(),
    syncState: vi.fn<RendererPort["syncState"]>(),
    reset: vi.fn<RendererPort["reset"]>(),
    whenIdle: () => Promise.resolve(),
  };
}

const mission = { stat: "pts" as const, target: 5 };

describe("useScenario", () => {
  it("returns the initial state before any event", () => {
    const { result } = renderHook(() => useScenario(null, mission, null));
    expect(result.current.hull).toBe(100);
    expect(result.current.status).toBe("pending");
  });

  it("reduces feed events, forwards actions and state to the renderer once synced", () => {
    const feed = createTestFeed();
    const renderer = mockRenderer();
    const { result } = renderHook(() => useScenario(feed, mission, renderer));

    act(() => feed.emit({ kind: "sync" }));
    act(() => feed.emit({ kind: "score", side: "theirs", points: 3, byMyPlayer: false, at: at({ away: 3 }) }));

    expect(result.current.hull).toBe(94);
    expect(renderer.enqueue).toHaveBeenCalledWith([{ type: "hit", points: 3, absorbed: false }]);
    expect(renderer.syncState).toHaveBeenLastCalledWith(expect.objectContaining({ hull: 94 }));
  });

  it("folds history into state without animating it until the feed syncs", () => {
    const feed = createTestFeed();
    const renderer = mockRenderer();
    const { result } = renderHook(() => useScenario(feed, mission, renderer));

    act(() => {
      feed.emit({ kind: "tipoff", at: at() });
      feed.emit({ kind: "score", side: "theirs", points: 3, byMyPlayer: false, at: at({ away: 3 }) });
      feed.emit({ kind: "score", side: "mine", points: 2, byMyPlayer: true, at: at({ home: 2, away: 3 }) });
    });
    expect(result.current.hull).toBe(94);
    expect(result.current.myPlayerStats.pts).toBe(2);
    expect(renderer.enqueue).not.toHaveBeenCalled();
    expect(renderer.syncState).toHaveBeenCalledTimes(3);

    act(() => feed.emit({ kind: "sync" }));
    expect(renderer.enqueue).not.toHaveBeenCalled();
    expect(renderer.syncState).toHaveBeenCalledTimes(4);

    act(() => feed.emit({ kind: "score", side: "mine", points: 3, byMyPlayer: true, at: at({ home: 5, away: 3 }) }));
    expect(renderer.enqueue).toHaveBeenCalledWith([{ type: "fire", size: "cruiser", charged: true }, { type: "objectiveComplete" }]);
  });

  it("a final in history ends the run at sync time with no terminal animation", () => {
    const feed = createTestFeed();
    const renderer = mockRenderer();
    const { result } = renderHook(() => useScenario(feed, mission, renderer));

    act(() => {
      feed.emit({ kind: "tipoff", at: at() });
      feed.emit({ kind: "final", at: at({ period: 4, secondsLeft: 0 }) });
      feed.emit({ kind: "sync" });
    });
    expect(result.current.status).toBe("lost");
    expect(renderer.enqueue).not.toHaveBeenCalled();
  });

  it("reset restores the initial state, clears the renderer and mutes again until the next sync", () => {
    const feed = createTestFeed();
    const renderer = mockRenderer();
    const { result } = renderHook(() => useScenario(feed, mission, renderer));

    act(() => {
      feed.emit({ kind: "sync" });
      feed.emit({ kind: "tipoff", at: at() });
      feed.emit({ kind: "score", side: "theirs", points: 2, byMyPlayer: false, at: at({ away: 2 }) });
    });
    expect(result.current.hull).toBe(96);
    expect(renderer.enqueue).toHaveBeenCalledTimes(1);

    act(() => feed.emit({ kind: "reset" }));
    expect(result.current.hull).toBe(100);
    expect(result.current.status).toBe("pending");
    expect(renderer.reset).toHaveBeenCalledTimes(1);
    expect(renderer.syncState).toHaveBeenLastCalledWith(expect.objectContaining({ hull: 100 }));

    act(() => {
      feed.emit({ kind: "tipoff", at: at() });
      feed.emit({ kind: "score", side: "theirs", points: 1, byMyPlayer: false, at: at({ away: 1 }) });
    });
    expect(result.current.hull).toBe(98);
    expect(renderer.enqueue).toHaveBeenCalledTimes(1);

    act(() => {
      feed.emit({ kind: "sync" });
      feed.emit({ kind: "score", side: "theirs", points: 1, byMyPlayer: false, at: at({ away: 2 }) });
    });
    expect(renderer.enqueue).toHaveBeenCalledTimes(2);
  });

  it("works without a renderer and picks one up later", () => {
    const feed = createTestFeed();
    const renderer = mockRenderer();
    const { result, rerender } = renderHook(({ r }) => useScenario(feed, mission, r), { initialProps: { r: null as RendererPort | null } });

    act(() => feed.emit({ kind: "sync" }));
    act(() => feed.emit({ kind: "score", side: "mine", points: 2, byMyPlayer: true, at: at() }));
    expect(result.current.myPlayerStats.pts).toBe(2);

    rerender({ r: renderer });
    act(() => feed.emit({ kind: "score", side: "mine", points: 3, byMyPlayer: true, at: at() }));
    expect(renderer.enqueue).toHaveBeenCalledWith([{ type: "fire", size: "cruiser", charged: true }, { type: "objectiveComplete" }]);
  });

  it("resets when the feed changes, unsubscribes from the old one, and waits for the new feed's sync", () => {
    const first = createTestFeed();
    const second = createTestFeed();
    const renderer = mockRenderer();
    const { result, rerender } = renderHook(({ f }) => useScenario(f, mission, renderer), { initialProps: { f: first } });

    act(() => first.emit({ kind: "sync" }));
    act(() => first.emit({ kind: "score", side: "theirs", points: 2, byMyPlayer: false, at: at() }));
    expect(result.current.hull).toBe(96);
    expect(renderer.enqueue).toHaveBeenCalledTimes(1);

    rerender({ f: second });
    expect(result.current.hull).toBe(100);

    act(() => first.emit({ kind: "score", side: "theirs", points: 2, byMyPlayer: false, at: at() }));
    expect(result.current.hull).toBe(100);

    act(() => second.emit({ kind: "score", side: "theirs", points: 1, byMyPlayer: false, at: at() }));
    expect(result.current.hull).toBe(98);
    expect(renderer.enqueue).toHaveBeenCalledTimes(1);

    act(() => second.emit({ kind: "sync" }));
    act(() => second.emit({ kind: "score", side: "theirs", points: 1, byMyPlayer: false, at: at() }));
    expect(renderer.enqueue).toHaveBeenCalledTimes(2);
  });
});
