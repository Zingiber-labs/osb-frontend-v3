import type { GameEvent, GameHeader, RecordedPlay } from "@osb/gameplay";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLiveFeed, SOCKET_EVENTS, type SocketLike } from "./liveFeed";

const header: GameHeader = {
  id: "g1",
  date: "2026-01-01",
  home: { id: "H", name: "Home", abbreviation: "HOM", players: [{ id: "h1", name: "Home One" }] },
  away: { id: "A", name: "Away", abbreviation: "AWY", players: [{ id: "a1", name: "Away One" }] },
};

const play = (order: number, extra: Partial<RecordedPlay> = {}): RecordedPlay => ({
  order, period: 1, clockSeconds: 700 - order, homeScore: 0, awayScore: 0, kind: "score", points: 2, teamId: "H", playerIds: ["h1"], ...extra,
});

function fakeSocket(connected = true) {
  const handlers = new Map<string, Set<(p: any) => void>>();
  const emitted: Array<[string, unknown]> = [];
  const socket: SocketLike = {
    connected,
    emit: (e, p) => { emitted.push([e, p]); },
    on: (e, cb) => { (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(cb); },
    off: (e, cb) => { handlers.get(e)?.delete(cb); },
  };
  const fire = (e: string, p: unknown) => { for (const cb of handlers.get(e) ?? []) cb(p); };
  return { socket, emitted, fire };
}

describe("createLiveFeed", () => {
  it("subscribes on start with fromOrder 0 and publishes the game header", () => {
    const { socket, emitted, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const onGame = vi.fn();
    feed.onGame(onGame);
    feed.start();
    expect(emitted).toContainEqual([SOCKET_EVENTS.subscribe, { gameId: 1, fromOrder: 0 }]);
    fire(SOCKET_EVENTS.gameInfo, header);
    expect(onGame).toHaveBeenCalledWith(header);
  });

  it("emits tipoff once before the first play, then mapped events", () => {
    const { socket, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    fire(SOCKET_EVENTS.gameInfo, header);
    fire(SOCKET_EVENTS.play, play(1));
    fire(SOCKET_EVENTS.play, play(2, { teamId: "A", playerIds: ["a1"] }));
    expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "score"]);
    expect(events[1]).toMatchObject({ side: "mine", byMyPlayer: true });
    expect(events[2]).toMatchObject({ side: "theirs", byMyPlayer: false });
  });

  it("buffers plays that arrive before the header", () => {
    const { socket, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    fire(SOCKET_EVENTS.play, play(1));
    expect(events).toHaveLength(0);
    fire(SOCKET_EVENTS.gameInfo, header);
    expect(events.map((e) => e.kind)).toEqual(["tipoff", "score"]);
  });

  it("drops plays it has already applied and rebuilds from order 0 on reconnect", () => {
    const { socket, emitted, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    fire(SOCKET_EVENTS.gameInfo, header);
    fire(SOCKET_EVENTS.play, play(1));
    fire(SOCKET_EVENTS.play, play(1));
    fire(SOCKET_EVENTS.play, play(2));
    expect(events.filter((e) => e.kind === "score")).toHaveLength(2);
    expect(feed.lastOrder()).toBe(2);
    fire("connect", undefined);
    expect(events.at(-1)).toMatchObject({ kind: "reset" });
    expect(feed.lastOrder()).toBe(0);
    expect(emitted.at(-1)).toEqual([SOCKET_EVENTS.subscribe, { gameId: 1, fromOrder: 0 }]);
  });

  it("pause holds delivery and step releases one event", () => {
    const { socket, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    fire(SOCKET_EVENTS.gameInfo, header);
    feed.pause();
    fire(SOCKET_EVENTS.play, play(1));
    fire(SOCKET_EVENTS.play, play(2));
    expect(events).toHaveLength(0);
    feed.step();
    expect(events.map((e) => e.kind)).toEqual(["tipoff"]);
    feed.start();
    expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "score"]);
  });

  it("stop unsubscribes and removes handlers", () => {
    const { socket, emitted, fire } = fakeSocket();
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    fire(SOCKET_EVENTS.gameInfo, header);
    feed.stop();
    expect(emitted).toContainEqual([SOCKET_EVENTS.unsubscribe, { gameId: 1 }]);
    fire(SOCKET_EVENTS.play, play(1));
    expect(events).toHaveLength(0);
  });

  it("on a not-yet-connected socket subscribes once from the connect handler", () => {
    const { socket, emitted, fire } = fakeSocket(false);
    const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
    const events: GameEvent[] = [];
    feed.onEvent((e) => events.push(e));
    feed.start();
    expect(emitted).toEqual([]);
    fire("connect", undefined);
    expect(emitted).toEqual([[SOCKET_EVENTS.subscribe, { gameId: 1, fromOrder: 0 }]]);
    fire(SOCKET_EVENTS.gameInfo, header);
    fire(SOCKET_EVENTS.play, play(1));
    fire(SOCKET_EVENTS.play, play(2));
    fire("connect", undefined);
    expect(events.at(-1)).toMatchObject({ kind: "reset" });
    expect(emitted.at(-1)).toEqual([SOCKET_EVENTS.subscribe, { gameId: 1, fromOrder: 0 }]);
  });

  it("rejects a non-positive-integer game id", () => {
    const { socket } = fakeSocket();
    expect(() => createLiveFeed(socket, { gameId: "g1", playerId: "h1" })).toThrow('LiveFeed: gameId must be a positive integer, got "g1"');
    expect(() => createLiveFeed(socket, { gameId: "", playerId: "h1" })).toThrow("positive integer");
    expect(() => createLiveFeed(socket, { gameId: "1.5", playerId: "h1" })).toThrow("positive integer");
  });

  describe("sync and reset", () => {
    it("publishes sync after the history that preceded gameSyncComplete", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const events: GameEvent[] = [];
      feed.onEvent((e) => events.push(e));
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.play, play(2));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      fire(SOCKET_EVENTS.play, play(3));
      expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "score", "sync", "score"]);
    });

    it("keeps the marker in order when it arrives before the header", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const events: GameEvent[] = [];
      feed.onEvent((e) => events.push(e));
      feed.start();
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      fire(SOCKET_EVENTS.play, play(2));
      expect(events).toHaveLength(0);
      fire(SOCKET_EVENTS.gameInfo, header);
      expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "sync", "score"]);
    });

    it("reset publishes a reset, accepts order 1 again and re-emits a tipoff", () => {
      const { socket, emitted, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const events: GameEvent[] = [];
      feed.onEvent((e) => events.push(e));
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.play, play(2));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      expect(feed.lastOrder()).toBe(2);

      fire(SOCKET_EVENTS.reset, { gameId: 1 });
      expect(feed.lastOrder()).toBe(0);
      fire(SOCKET_EVENTS.play, play(1, { teamId: "A", playerIds: ["a1"] }));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "score", "sync", "reset", "tipoff", "score", "sync"]);
      expect(events[6]).toMatchObject({ side: "theirs" });

      fire("connect", undefined);
      expect(emitted.at(-1)).toEqual([SOCKET_EVENTS.subscribe, { gameId: 1, fromOrder: 0 }]);
      expect(events.filter((e) => e.kind === "reset")).toHaveLength(2);
    });

    it("a reconnect rebuilds from the replayed history and clears a lingering retrying status on gameSyncComplete", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const events: GameEvent[] = [];
      feed.onEvent((e) => events.push(e));
      const onStatus = vi.fn();
      feed.onStatus(onStatus);
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.play, play(2));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      const before = events.length;
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 5000, message: "down" });
      expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: "retrying" }));
      fire("connect", undefined);
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.play, play(2));
      fire(SOCKET_EVENTS.syncComplete, { gameId: 1 });
      expect(events.slice(before).map((e) => e.kind)).toEqual(["reset", "tipoff", "score", "score", "sync"]);
      expect(onStatus).toHaveBeenLastCalledWith(null);
    });

    it("a reset before the header is buffered with the plays", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const events: GameEvent[] = [];
      feed.onEvent((e) => events.push(e));
      feed.start();
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.reset, { gameId: 1 });
      fire(SOCKET_EVENTS.play, play(1));
      fire(SOCKET_EVENTS.gameInfo, header);
      expect(events.map((e) => e.kind)).toEqual(["tipoff", "score", "reset", "tipoff", "score"]);
    });
  });

  describe("feed status", () => {
    afterEach(() => vi.useRealTimers());

    it("publishes a retrying status and clears it on the next play", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const onStatus = vi.fn();
      feed.onStatus(onStatus);
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", lastSyncedAt: null, retryInMs: 10000, message: "The live feed is temporarily unavailable. Retrying." });
      expect(onStatus).toHaveBeenLastCalledWith({ status: "retrying", message: "The live feed is temporarily unavailable. Retrying.", retryInMs: 10000 });
      fire(SOCKET_EVENTS.play, play(1));
      expect(onStatus).toHaveBeenLastCalledWith(null);
    });

    it("gameInfo clears an active retrying status", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const onStatus = vi.fn();
      feed.onStatus(onStatus);
      feed.start();
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 5000, message: "down" });
      expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: "retrying" }));
      fire(SOCKET_EVENTS.gameInfo, header);
      expect(onStatus).toHaveBeenLastCalledWith(null);
    });

    it("treats any non-retrying status as cleared, and replays the current status to a late subscriber", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      feed.start();
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 5000, message: "down" });
      const late = vi.fn();
      feed.onStatus(late);
      expect(late).toHaveBeenCalledWith({ status: "retrying", message: "down", retryInMs: 5000 });
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "live" });
      expect(late).toHaveBeenLastCalledWith(null);
      expect(late).toHaveBeenCalledTimes(2);
    });

    it("a retrying status before the header pushes the header timeout back by retryInMs", () => {
      vi.useFakeTimers();
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1", headerTimeoutMs: 1000 });
      const onError = vi.fn();
      feed.onError(onError);
      feed.start();
      vi.advanceTimersByTime(900);
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 10000, message: "down" });
      vi.advanceTimersByTime(10999);
      expect(onError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ reason: "timeout" }));
    });

    it("a status after the header or after stop does not arm a timer", () => {
      vi.useFakeTimers();
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1", headerTimeoutMs: 1000 });
      const onError = vi.fn();
      feed.onError(onError);
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 100, message: "down" });
      feed.stop();
      fire(SOCKET_EVENTS.feedStatus, { gameId: 1, status: "retrying", retryInMs: 100, message: "down" });
      vi.advanceTimersByTime(60000);
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe("errors", () => {
    afterEach(() => vi.useRealTimers());

    it("reports a server gameError", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const onError = vi.fn();
      feed.onError(onError);
      feed.start();
      fire(SOCKET_EVENTS.gameError, { gameId: 1, message: "Unknown game 1" });
      expect(onError).toHaveBeenCalledWith({ reason: "server", message: "Unknown game 1" });
    });

    it("treats connect_error as transient and reconnect_failed as terminal", () => {
      const { socket, fire } = fakeSocket(false);
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const onError = vi.fn();
      feed.onError(onError);
      feed.start();
      fire("connect_error", new Error("xhr poll error"));
      expect(onError).not.toHaveBeenCalled();
      fire("reconnect_failed", undefined);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ reason: "disconnected" }));
    });

    it("reports a player who is not in the game and publishes no header", () => {
      const { socket, fire } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "zz" });
      const onError = vi.fn();
      const onGame = vi.fn();
      feed.onError(onError);
      feed.onGame(onGame);
      feed.start();
      fire(SOCKET_EVENTS.gameInfo, header);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ reason: "player-not-in-game", message: expect.any(String) }));
      expect(onError.mock.calls[0][0].message.length).toBeGreaterThan(0);
      expect(onGame).not.toHaveBeenCalled();
    });

    it("times out when no header arrives", () => {
      vi.useFakeTimers();
      const { socket } = fakeSocket();
      const feed = createLiveFeed(socket, { gameId: "1", playerId: "h1", headerTimeoutMs: 1000 });
      const onError = vi.fn();
      feed.onError(onError);
      feed.start();
      vi.advanceTimersByTime(999);
      expect(onError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ reason: "timeout" }));
    });

    it("defaults the header timeout to 15 s and clears it when the header arrives or on stop", () => {
      vi.useFakeTimers();
      const { socket, fire } = fakeSocket();
      const a = createLiveFeed(socket, { gameId: "1", playerId: "h1" });
      const onErrorA = vi.fn();
      a.onError(onErrorA);
      a.start();
      vi.advanceTimersByTime(14999);
      fire(SOCKET_EVENTS.gameInfo, header);
      vi.advanceTimersByTime(60000);
      expect(onErrorA).not.toHaveBeenCalled();

      const b = createLiveFeed(fakeSocket().socket, { gameId: "1", playerId: "h1" });
      const onErrorB = vi.fn();
      b.onError(onErrorB);
      b.start();
      b.stop();
      vi.advanceTimersByTime(60000);
      expect(onErrorB).not.toHaveBeenCalled();
    });
  });
});
