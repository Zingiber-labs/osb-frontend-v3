import { fireEvent, render, screen } from "@testing-library/react";
import type { ImgHTMLAttributes } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/lib/auth/schemas";

const nav = { pathname: "/", push: vi.fn() };
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={typeof src === "string" ? src : ""} alt={alt} />
  ),
}));

const session: { current: User | null } = { current: null };
vi.mock("@/hooks/useSession", () => ({
  useSession: () => ({ data: session.current, isLoading: false }),
}));

import { TourProvider } from "./TourProvider";
import { useTour } from "./useTour";
import { TOUR_STEPS } from "./tourSteps";
import { hasSeenTour, markTourSeen, resetTourSeenForTests } from "./tourStorage";

const player: User = { id: "u1", username: "Ada", type: "user" };

function Probe() {
  const { isActive, start } = useTour();
  return (
    <button type="button" onClick={start}>
      {isActive ? "tour-active" : "tour-idle"}
    </button>
  );
}

function renderTour() {
  return render(
    <TourProvider>
      <Probe />
    </TourProvider>,
  );
}

const overlay = () => screen.queryByTestId("tour-overlay");

describe("TourProvider", () => {
  beforeEach(() => {
    resetTourSeenForTests();
    nav.pathname = "/";
    nav.push.mockReset();
    session.current = player;
  });

  it("starts on the home screen for a player who has not seen it", () => {
    renderTour();
    expect(overlay()).toBeInTheDocument();
    expect(screen.getByText("Welcome aboard, Ada!")).toBeInTheDocument();
    expect(screen.getByText("tour-active")).toBeInTheDocument();
  });

  it("greets a guest as pilot", () => {
    session.current = { id: "g1", username: "guest_8841", type: "guest" };
    renderTour();
    expect(screen.getByText("Welcome aboard, pilot!")).toBeInTheDocument();
  });

  it("stays away once the player has seen it", () => {
    markTourSeen("u1");
    renderTour();
    expect(overlay()).not.toBeInTheDocument();
    expect(screen.getByText("tour-idle")).toBeInTheDocument();
  });

  it("does not run away from the home screen", () => {
    nav.pathname = "/store";
    renderTour();
    expect(overlay()).not.toBeInTheDocument();
  });

  it("does not run without a session", () => {
    session.current = null;
    renderTour();
    expect(overlay()).not.toBeInTheDocument();
  });

  it("marks the tour seen and closes when skipped", () => {
    renderTour();
    fireEvent.click(screen.getByRole("button", { name: /skip tour/i }));
    expect(overlay()).not.toBeInTheDocument();
    expect(hasSeenTour("u1")).toBe(true);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    renderTour();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(overlay()).not.toBeInTheDocument();
    expect(hasSeenTour("u1")).toBe(true);
  });

  it("walks forward and back through the steps", async () => {
    renderTour();
    // A step that points at something shows its card after the first measurement.
    fireEvent.click(screen.getByRole("button", { name: /show me around/i }));
    expect(await screen.findByText(TOUR_STEPS[1].title)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(await screen.findByText(TOUR_STEPS[2].title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /previous step/i }));
    expect(await screen.findByText(TOUR_STEPS[1].title)).toBeInTheDocument();
  });

  it("sends the player to the Hangar from the last step", () => {
    renderTour();
    for (let i = 1; i < TOUR_STEPS.length; i += 1) {
      fireEvent.keyDown(document, { key: "ArrowRight" });
    }
    // The last step is a centered card, so it renders without waiting.
    fireEvent.click(screen.getByRole("button", { name: /go to the hangar/i }));
    expect(nav.push).toHaveBeenCalledWith("/missions");
    expect(hasSeenTour("u1")).toBe(true);
    expect(overlay()).not.toBeInTheDocument();
  });

  it("replays from the first step on request", () => {
    markTourSeen("u1");
    renderTour();
    fireEvent.click(screen.getByText("tour-idle"));
    expect(overlay()).toBeInTheDocument();
    expect(screen.getByText("Welcome aboard, Ada!")).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("goes to the home screen first when replayed from another page", () => {
    markTourSeen("u1");
    nav.pathname = "/store";
    renderTour();
    fireEvent.click(screen.getByText("tour-idle"));
    expect(nav.push).toHaveBeenCalledWith("/");
  });
});
