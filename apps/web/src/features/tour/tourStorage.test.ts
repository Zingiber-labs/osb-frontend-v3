import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasSeenTour,
  markTourSeen,
  resetTourSeenForTests,
  subscribeTourSeen,
} from "./tourStorage";

describe("tourStorage", () => {
  beforeEach(resetTourSeenForTests);
  afterEach(() => vi.restoreAllMocks());

  it("reports a user as unseen until marked", () => {
    expect(hasSeenTour("u1")).toBe(false);
    markTourSeen("u1");
    expect(hasSeenTour("u1")).toBe(true);
  });

  it("keeps the flag separate per user", () => {
    markTourSeen("u1");
    expect(hasSeenTour("u2")).toBe(false);
  });

  it("persists the flag in localStorage", () => {
    markTourSeen("u1");
    expect(localStorage.getItem("osb_tour_seen:u1")).toBe("1");
  });

  it("notifies subscribers when a user is marked, until they unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTourSeen(listener);
    markTourSeen("u1");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    markTourSeen("u2");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("still dismisses for the session when localStorage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(hasSeenTour("u1")).toBe(false);
    markTourSeen("u1");
    expect(hasSeenTour("u1")).toBe(true);
  });
});
