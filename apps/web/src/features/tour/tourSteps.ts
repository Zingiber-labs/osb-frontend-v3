/**
 * Elements the tour can point at. Each id matches a `data-tour="<id>"`
 * attribute on the home screen or in the navbar. The home screen renders a
 * desktop tree and a mobile tree, so most ids appear twice in the DOM; the
 * tour only uses the copy that is visible at the current screen size.
 */
export type TourTargetId =
  | "hangar"
  | "balances"
  | "store"
  | "inventory"
  | "events"
  | "leaderboard"
  | "profile";

export type TourStep = {
  id: string;
  /**
   * Elements to spotlight together. Empty means a centered card. A step whose
   * targets are all hidden at this screen size also falls back to a centered
   * card.
   */
  targets: TourTargetId[];
  title: string;
  body: string;
};

/** `{name}` in a title is replaced with the player's name. */
export const TOUR_STEPS: ReadonlyArray<TourStep> = [
  {
    id: "welcome",
    targets: [],
    title: "Welcome aboard, {name}!",
    body: "I'm your flight guide. Give me a minute and I'll show you how the game works.",
  },
  {
    id: "hangar",
    targets: ["hangar"],
    title: "Start in the Hangar",
    body: "Accept a mission, then pick a real NBA player who plays today. If they hit the mission's stat line in the real game, you win.",
  },
  {
    id: "balances",
    targets: ["balances"],
    title: "Your rewards",
    body: "Won missions pay out XP, coins and gems. XP moves you up the ranking.",
  },
  {
    id: "store",
    targets: ["store", "inventory"],
    title: "Gear up",
    body: "Pick up new gear in the Store. Everything you buy shows up in your Inventory.",
  },
  {
    id: "events",
    targets: ["events", "leaderboard"],
    title: "Events and ranking",
    body: "Join events for extra rewards, and check the leaderboard to see where you stand.",
  },
  {
    id: "profile",
    targets: ["profile"],
    title: "Your profile",
    body: "Your mission history, rewards and Locker Room collection live here.",
  },
  {
    id: "ready",
    targets: [],
    title: "You're cleared for launch",
    body: "Come back every day for your login reward. You can replay this tour from the footer at any time.",
  },
];
