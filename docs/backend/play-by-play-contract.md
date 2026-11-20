# Play-by-play socket contract (gameplay screen)

The web client's gameplay screen consumes one game's plays over the existing socket.io server.
All ids are the backend's numeric game and player ids, sent as strings where the type says so.

## Client → server

`subscribeToGamePlays` `{ gameId: number, fromOrder: number }`
- Server replies with one `gameInfo`, then every play with `order > fromOrder` in order, then live plays as they happen.
- Sent again after a reconnect with `fromOrder: 0`: the client rebuilds silently from the replayed history and animates only the plays after `gameSyncComplete`.

`unsubscribeFromGamePlays` `{ gameId: number }`

## Server → client

`gameInfo` (once per subscribe)
```json
{ "id": "21718083", "date": "2026-11-12T00:00:00Z",
  "home": { "id": "2", "name": "Boston Celtics", "abbreviation": "BOS", "players": [{ "id": "1091465698", "name": "Dillon Mitchell" }] },
  "away": { "id": "14", "name": "Los Angeles Lakers", "abbreviation": "LAL", "players": [] } }
```
`players` lists everyone who may appear in `playerIds` (active rosters are enough), and MUST include every player id the client can subscribe with (any player the hangar lets the user pick for this game). A missing id makes the client show "This player is not part of this game."

`gameError` (instead of `gameInfo`)
```json
{ "gameId": 21718083, "code": "FEED_UNAVAILABLE", "message": "The live feed is busy. Please try again shortly." }
```
- Sent instead of `gameInfo` when the game is unknown, the subscribed player is not on either roster, or the server cannot serve the feed. `code` is optional and ignored by the client.
- `message` is shown to the user as is, so keep it short and human-readable.
- If neither `gameInfo` nor `gameError` arrives within 15 s of subscribing, the client gives up and shows "We could not reach the live game feed."

`gamePlay` (one per play)
```json
{ "order": 42, "period": 1, "clockSeconds": 611, "homeScore": 12, "awayScore": 9,
  "kind": "score", "points": 3, "teamId": "2", "playerIds": ["1091465698"] }
```
- `order`: integer starting at 1, strictly increasing within a game; the client dedupes by it. It subscribes with `fromOrder: 0` on join and on every reconnect (a reconnect is treated like joining mid-game).
- `period`: 1-4, 5+ overtime. `clockSeconds`: seconds left in the period.
- `kind`: `score | block | steal | turnover | period | final | other`. `points` (1, 2, 3) only for `score`.
- `period` plays mark the start of a period; `final` is the last play and carries the final score.
- `other` plays are ignored by the client but keep the clock honest; sending them is optional.
- A `gameReset` that arrives after the client has shown the final result is ignored by the client; corrections after the final are the backend's to grade.

`gameSyncComplete` (once per subscribe, after the history)
```json
{ "gameId": 21718083 }
```
- Marks the end of the plays the client missed (on join, on reconnect, which replays the header and the whole history from order 1, or after a reset). The client applies everything before it to its state without animations and animates every play after it once, in order.
- If the history already contains the `final` play, the client shows the result as soon as it receives this event.

`gameReset` (rare)
```json
{ "gameId": 21718083 }
```
- The provider corrected the game. The client drops its state and `order` counter, then rebuilds from the plays that follow, which start at `order` 1 and end with another `gameSyncComplete`.
- No play from the old history may follow `gameReset`: the client zeroes its `order` counter on reset, so a stale high-order play would make it drop the corrected history.

`gameFeedStatus` (while the provider feed is unavailable)
```json
{ "gameId": 21718083, "status": "retrying", "lastSyncedAt": null, "retryInMs": 10000, "message": "The live feed is temporarily unavailable. Retrying." }
```
- Sent instead of plays while the server retries the provider (backoff grows: 10 s, 20 s, 40 s). The client shows the status and keeps the scene; it extends its header wait by `retryInMs` when the status arrives before `gameInfo`.
- Any status other than `retrying`, or any `gameInfo`, `gamePlay`, `gameSyncComplete` or `gameReset`, clears it on the client.

## Grading (`POST /missions/process-game`)
- Live mode only, and only after `gameInfo` arrives; replay mode never posts.
- The client polls every 5 s with the stats its engine has counted from the plays (points, blocks, steals; rebounds and assists are sent as 0), with `isGameFinished: false`.
- At the buzzer (the `final` play) it posts once more with `isGameFinished: true` and the final stats.
- It stops polling when a response is a verdict: `missionsCompleted: true` with `processedMissions > 0` (or `done: true` / `status: "completed"`), or, for the post sent with `isGameFinished: true`, any `missionsCompleted` value.
- The final post may arrive after the mission was already completed by an earlier poll; it must be idempotent (no double rewards, no error that undoes the earlier result).
