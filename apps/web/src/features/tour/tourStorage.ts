// "Has this user seen the welcome tour?", stored per account in localStorage.
// This module is the only place that knows where the flag lives, so it can be
// swapped for a backend field later without touching the tour UI. The flag is
// not a credential, so localStorage is fine here (tokens never go there).

const STORAGE_PREFIX = "osb_tour_seen:";

// Fallback for browsers where localStorage is unavailable (private mode,
// blocked site data): the tour still dismisses for the rest of the session.
const seenInMemory = new Set<string>();
const listeners = new Set<() => void>();

export function hasSeenTour(userId: string): boolean {
  if (seenInMemory.has(userId)) return true;
  try {
    return localStorage.getItem(STORAGE_PREFIX + userId) === "1";
  } catch {
    return false;
  }
}

export function markTourSeen(userId: string): void {
  seenInMemory.add(userId);
  try {
    localStorage.setItem(STORAGE_PREFIX + userId, "1");
  } catch {
    // The in-memory flag above still applies.
  }
  listeners.forEach((listener) => listener());
}

/** Subscription for `useSyncExternalStore`. */
export function subscribeTourSeen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper: forgets every flag, in memory and in storage. */
export function resetTourSeenForTests(): void {
  seenInMemory.clear();
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(STORAGE_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing stored, nothing to clear.
  }
}
