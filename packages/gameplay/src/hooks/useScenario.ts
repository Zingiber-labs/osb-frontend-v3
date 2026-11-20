import { useEffect, useRef, useState } from "react";
import { createInitialState, reduce } from "../engine/reduce";
import type { MissionConfig, ScenarioState } from "../engine/types";
import type { Feed } from "../feeds/types";
import type { RendererPort } from "../renderer/RendererPort";

/**
 * The only bridge between feed, engine and renderer.
 * Folds every feed event through `reduce`, pushes state to the renderer on every event and actions only once the
 * feed has synced (history is never animated), and exposes the current state to React.
 */
export function useScenario(feed: Feed | null, mission: MissionConfig, renderer: RendererPort | null): ScenarioState {
  const [state, setState] = useState<ScenarioState>(() => createInitialState(mission));
  const stateRef = useRef(state);
  const rendererRef = useRef(renderer);

  useEffect(() => {
    rendererRef.current = renderer;
  }, [renderer]);

  useEffect(() => {
    const initial = createInitialState(mission);
    stateRef.current = initial;
    setState(initial);
    if (!feed) return;
    // Everything before the feed's first `sync` (and after a `reset`) is history: fold it into state, never animate it.
    let synced = false;
    return feed.onEvent((event) => {
      const { state: next, actions } = reduce(stateRef.current, event);
      stateRef.current = next;
      if (event.kind === "reset") {
        synced = false;
        rendererRef.current?.reset();
      } else if (event.kind === "sync") {
        synced = true;
      } else if (synced && actions.length > 0) {
        rendererRef.current?.enqueue(actions);
      }
      rendererRef.current?.syncState(next);
      setState(next);
    });
    // mission is compared by value so a new object with the same config does not reset the run
  }, [feed, mission.stat, mission.target]);

  return state;
}
