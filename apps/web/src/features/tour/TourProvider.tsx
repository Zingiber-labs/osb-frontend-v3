"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useSession } from "@/hooks/useSession";

import { TourOverlay } from "./TourOverlay";
import { TOUR_STEPS } from "./tourSteps";
import { hasSeenTour, markTourSeen, subscribeTourSeen } from "./tourStorage";
import { TourContext } from "./useTour";

// The tour points at the home screen, so it only ever runs there.
const TOUR_ROUTE = "/";
const AFTER_TOUR_ROUTE = "/missions";

export function TourProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [replaying, setReplaying] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  const userId = session?.id ?? null;

  // The server snapshot is "seen" so nothing tour-related is rendered before
  // the browser has had a chance to read the stored flag.
  const seen = useSyncExternalStore(
    subscribeTourSeen,
    () => (userId ? hasSeenTour(userId) : true),
    () => true,
  );

  const isActive =
    userId !== null && pathname === TOUR_ROUTE && (!seen || replaying);

  const start = useCallback(() => {
    setStepIndex(0);
    setReplaying(true);
    if (pathname !== TOUR_ROUTE) router.push(TOUR_ROUTE);
  }, [pathname, router]);

  // Finishing and skipping both count as "seen".
  const end = useCallback(() => {
    if (userId) markTourSeen(userId);
    setReplaying(false);
    setStepIndex(0);
  }, [userId]);

  const finish = useCallback(() => {
    end();
    router.push(AFTER_TOUR_ROUTE);
  }, [end, router]);

  const value = useMemo(() => ({ isActive, start }), [isActive, start]);

  // Guests have no username; the overlay falls back to "pilot".
  const playerName = session?.type === "guest" ? null : session?.username;

  return (
    <TourContext.Provider value={value}>
      {children}
      {isActive && (
        <TourOverlay
          steps={TOUR_STEPS}
          stepIndex={stepIndex}
          playerName={playerName}
          onStepChange={setStepIndex}
          onClose={end}
          onFinish={finish}
        />
      )}
    </TourContext.Provider>
  );
}
