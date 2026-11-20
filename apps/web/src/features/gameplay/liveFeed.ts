import { clockOf, createPlayMapper, type Feed, type GameEvent, type GameHeader, type PlayMapper, type RecordedPlay } from "@osb/gameplay";

export const SOCKET_EVENTS = {
  subscribe: "subscribeToGamePlays",
  unsubscribe: "unsubscribeFromGamePlays",
  gameInfo: "gameInfo",
  play: "gamePlay",
  gameError: "gameError",
  syncComplete: "gameSyncComplete",
  reset: "gameReset",
  feedStatus: "gameFeedStatus",
} as const;

/** Header wait before the feed gives up and reports a timeout. */
export const HEADER_TIMEOUT_MS = 15000;

export type LiveFeedErrorReason = "timeout" | "disconnected" | "player-not-in-game" | "server";
export type LiveFeedError = { reason: LiveFeedErrorReason; message: string };

/** The server's own feed health while the provider is down; `null` once anything flows again. */
export type LiveFeedStatus = { status: string; message: string; retryInMs: number };

/**
 * The slice of a socket.io client the feed needs; tests pass a fake. Besides the contract events the feed listens to
 * "connect", "connect_error" (transient, ignored) and "reconnect_failed" (terminal). socket.io emits the last one on
 * its manager, so the host's adapter must route it there.
 */
export type SocketLike = {
  connected: boolean;
  emit(event: string, payload?: unknown): void;
  on(event: string, cb: (payload: any) => void): void;
  off(event: string, cb: (payload: any) => void): void;
};

export type LiveFeed = Feed & {
  onGame(cb: (game: GameHeader) => void): () => void;
  lastOrder(): number;
  onError(cb: (err: LiveFeedError) => void): () => void;
  onStatus(cb: (status: LiveFeedStatus | null) => void): () => void;
};

type Marker = "sync" | "reset";
/** What can arrive before the header: plays and markers, kept in arrival order. */
type Incoming = { play: RecordedPlay } | { marker: Marker };

const DEFAULT_STATUS_MESSAGE = "The live feed is temporarily unavailable.";

/**
 * Feed over the backend's play-by-play socket. Transport only: translation to GameEvent
 * is the package's play mapper, the same one the replay feed uses.
 */
export function createLiveFeed(socket: SocketLike, opts: { gameId: string; playerId: string; headerTimeoutMs?: number }): LiveFeed {
  const headerTimeoutMs = opts.headerTimeoutMs ?? HEADER_TIMEOUT_MS;
  const gameId = Number(opts.gameId);
  if (!Number.isSafeInteger(gameId) || gameId <= 0) throw new Error(`LiveFeed: gameId must be a positive integer, got "${opts.gameId}"`);
  const eventListeners = new Set<(e: GameEvent) => void>();
  const gameListeners = new Set<(g: GameHeader) => void>();
  const errorListeners = new Set<(err: LiveFeedError) => void>();
  const statusListeners = new Set<(s: LiveFeedStatus | null) => void>();

  let mapper: PlayMapper | null = null;
  let game: GameHeader | null = null;
  let status: LiveFeedStatus | null = null;
  let last = 0;
  let tipped = false;
  let running = false;
  const pending: Incoming[] = [];
  const ready: GameEvent[] = [];

  let headerTimer: ReturnType<typeof setTimeout> | undefined;
  const clearHeaderTimer = () => {
    clearTimeout(headerTimer);
    headerTimer = undefined;
  };
  const armHeaderTimer = (ms: number) => {
    clearHeaderTimer();
    headerTimer = setTimeout(() => {
      headerTimer = undefined;
      fail({ reason: "timeout", message: "The live game feed did not answer in time." });
    }, ms);
  };

  const fail = (err: LiveFeedError) => {
    clearHeaderTimer();
    for (const l of errorListeners) l(err);
  };

  const setStatus = (next: LiveFeedStatus | null) => {
    if (next === null && status === null) return;
    status = next;
    for (const l of statusListeners) l(next);
  };

  const publish = (e: GameEvent) => {
    for (const l of eventListeners) l(e);
  };

  const translate = (play: RecordedPlay) => {
    if (!mapper) return;
    if (play.order <= last) return;
    last = play.order;
    if (!tipped) {
      tipped = true;
      ready.push({ kind: "tipoff", at: clockOf(play) });
    }
    const e = mapper.toEvent(play);
    if (e) ready.push(e);
  };

  const applyMarker = (marker: Marker) => {
    if (marker === "reset") {
      // The corrected history starts at order 1 again and deserves a fresh tipoff.
      last = 0;
      tipped = false;
    }
    ready.push({ kind: marker });
  };

  const apply = (item: Incoming) => {
    if ("play" in item) translate(item.play);
    else applyMarker(item.marker);
  };

  const drain = () => {
    while (running && ready.length > 0) publish(ready.shift()!);
  };

  const onGameInfo = (g: GameHeader) => {
    clearHeaderTimer();
    setStatus(null);
    try {
      mapper = createPlayMapper(g, opts.playerId);
    } catch (err) {
      fail({ reason: "player-not-in-game", message: err instanceof Error ? err.message : String(err) });
      return;
    }
    game = g;
    for (const l of gameListeners) l(g);
    for (const item of pending.splice(0)) apply(item);
    drain();
  };

  const onIncoming = (item: Incoming) => {
    if (!mapper) {
      pending.push(item);
      return;
    }
    apply(item);
    drain();
  };
  const onPlay = (p: RecordedPlay) => {
    setStatus(null);
    onIncoming({ play: p });
  };
  // The server answered with history or a correction: any "reconnecting" notice is stale.
  const onSyncComplete = () => {
    setStatus(null);
    onIncoming({ marker: "sync" });
  };
  const onReset = () => {
    setStatus(null);
    onIncoming({ marker: "reset" });
  };

  const onFeedStatus = (p: { status?: unknown; message?: unknown; retryInMs?: unknown } | undefined) => {
    if (p?.status !== "retrying") {
      setStatus(null);
      return;
    }
    const next: LiveFeedStatus = {
      status: "retrying",
      message: typeof p.message === "string" && p.message ? p.message : DEFAULT_STATUS_MESSAGE,
      retryInMs: typeof p.retryInMs === "number" && p.retryInMs > 0 ? p.retryInMs : 0,
    };
    setStatus(next);
    // The server is alive and retrying: give it its own retry window on top of ours before calling it a timeout.
    if (headerTimer !== undefined) armHeaderTimer(next.retryInMs + headerTimeoutMs);
  };

  let subscribed = false;
  const subscribe = () => {
    subscribed = true;
    socket.emit(SOCKET_EVENTS.subscribe, { gameId, fromOrder: last });
  };
  const onConnect = () => {
    // A reconnect is treated like joining mid-game: the backend replays the header, the whole history and
    // gameSyncComplete, and the scene rebuilds silently. So the counters restart (via a reset marker, in arrival
    // order) and the subscription asks from order 0.
    if (subscribed) onIncoming({ marker: "reset" });
    subscribe();
  };
  const onGameError = (p: { gameId: number; message: string }) => fail({ reason: "server", message: p?.message ?? "The game feed reported an error." });
  // connect_error fires on every failed attempt while socket.io keeps retrying; only reconnect_failed is final.
  const onConnectError = () => {};
  const onReconnectFailed = () => fail({ reason: "disconnected", message: "Could not reconnect to the live game feed." });

  let attached = false;
  const attach = () => {
    if (attached) return;
    attached = true;
    socket.on(SOCKET_EVENTS.gameInfo, onGameInfo);
    socket.on(SOCKET_EVENTS.play, onPlay);
    socket.on(SOCKET_EVENTS.syncComplete, onSyncComplete);
    socket.on(SOCKET_EVENTS.reset, onReset);
    socket.on(SOCKET_EVENTS.feedStatus, onFeedStatus);
    socket.on("connect", onConnect);
    socket.on(SOCKET_EVENTS.gameError, onGameError);
    socket.on("connect_error", onConnectError);
    socket.on("reconnect_failed", onReconnectFailed);
  };
  const detach = () => {
    if (!attached) return;
    attached = false;
    socket.off(SOCKET_EVENTS.gameInfo, onGameInfo);
    socket.off(SOCKET_EVENTS.play, onPlay);
    socket.off(SOCKET_EVENTS.syncComplete, onSyncComplete);
    socket.off(SOCKET_EVENTS.reset, onReset);
    socket.off(SOCKET_EVENTS.feedStatus, onFeedStatus);
    socket.off("connect", onConnect);
    socket.off(SOCKET_EVENTS.gameError, onGameError);
    socket.off("connect_error", onConnectError);
    socket.off("reconnect_failed", onReconnectFailed);
  };

  return {
    start() {
      running = true;
      attach();
      if (!game && headerTimer === undefined) armHeaderTimer(headerTimeoutMs);
      // A not-yet-connected socket subscribes from the connect handler; emitting here too would double-subscribe.
      if (!subscribed && socket.connected) subscribe();
      drain();
    },
    pause() {
      running = false;
    },
    step() {
      const e = ready.shift();
      if (e) publish(e);
    },
    // Unsubscribes, detaches, and discards buffered events. `start()` afterwards resubscribes from the last applied order (a reconnect, by contrast, rebuilds from order 0),
    // so events translated but not yet delivered are lost; hosts that only want to hold delivery use `pause()`.
    stop() {
      running = false;
      clearHeaderTimer();
      detach();
      if (subscribed) {
        subscribed = false;
        socket.emit(SOCKET_EVENTS.unsubscribe, { gameId });
      }
      pending.length = 0;
      ready.length = 0;
    },
    onEvent(cb) {
      eventListeners.add(cb);
      return () => {
        eventListeners.delete(cb);
      };
    },
    onGame(cb) {
      gameListeners.add(cb);
      if (game) cb(game);
      return () => {
        gameListeners.delete(cb);
      };
    },
    onError(cb) {
      errorListeners.add(cb);
      return () => {
        errorListeners.delete(cb);
      };
    },
    onStatus(cb) {
      statusListeners.add(cb);
      if (status) cb(status);
      return () => {
        statusListeners.delete(cb);
      };
    },
    lastOrder: () => last,
  };
}
