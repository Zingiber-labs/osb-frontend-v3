import { describe, expect, it } from "vitest";
import { createInitialState, reduce } from "./reduce";
import { at } from "./testUtils";

describe("reduce: sync and reset", () => {
  it("sync changes nothing and emits no action", () => {
    const live = reduce(createInitialState({ stat: "pts", target: 5 }), { kind: "tipoff", at: at({ home: 4, away: 2 }) }).state;
    const { state, actions } = reduce(live, { kind: "sync" });
    expect(state).toBe(live);
    expect(actions).toEqual([]);
    expect(state.clock).toEqual(at({ home: 4, away: 2 }));
  });

  it("reset returns the initial state with the same mission, keeping the mission config", () => {
    let r = reduce(createInitialState({ stat: "blk", target: 2 }), { kind: "tipoff", at: at() });
    r = reduce(r.state, { kind: "score", side: "theirs", points: 3, byMyPlayer: false, at: at({ away: 3 }) });
    r = reduce(r.state, { kind: "block", side: "mine", byMyPlayer: true, at: at({ away: 3 }) });
    expect(r.state.hull).toBe(94);
    expect(r.state.myPlayerStats.blk).toBe(1);

    const { state, actions } = reduce(r.state, { kind: "reset" });
    expect(state).toEqual(createInitialState({ stat: "blk", target: 2 }));
    expect(state.mission).toEqual({ stat: "blk", target: 2, met: false });
    expect(actions).toEqual([]);
  });

  it("reset works even after a final, unlike every other event", () => {
    let r = reduce(createInitialState({ stat: "pts", target: 1 }), { kind: "tipoff", at: at() });
    r = reduce(r.state, { kind: "final", at: at({ period: 4, secondsLeft: 0 }) });
    expect(r.state.status).toBe("lost");

    const ignored = reduce(r.state, { kind: "score", side: "mine", points: 2, byMyPlayer: true, at: at() });
    expect(ignored.state).toBe(r.state);

    const { state } = reduce(r.state, { kind: "reset" });
    expect(state.status).toBe("pending");
    expect(state.clock).toEqual({ period: 1, secondsLeft: 720, home: 0, away: 0 });
  });
});
