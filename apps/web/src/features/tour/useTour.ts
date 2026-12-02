"use client";

import { createContext, useContext } from "react";

export type TourContextValue = {
  /** True while the tour is on screen. Other popups should wait for it. */
  isActive: boolean;
  /** Replays the tour from the first step, going to the home screen first. */
  start: () => void;
};

export const TourContext = createContext<TourContextValue | undefined>(undefined);

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error("useTour must be used within TourProvider");
  }
  return ctx;
}
