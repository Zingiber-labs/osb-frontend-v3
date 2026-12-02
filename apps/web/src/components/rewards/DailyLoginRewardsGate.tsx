"use client";

import { useSession } from "@/hooks/useSession";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import {
  DailyLoginRewardsModal,
  type DailyReward,
} from "@/components/rewards/DailyLoginRewardsModal";
import {
  RewardClaimedToast,
  type ClaimedRewardItem,
} from "@/components/rewards/RewardClaimedToast";

import {
  useClaimReward,
  useEventsForDailyLogin,
} from "@/hooks/events-daily-login/useDailyLoginEvent";
import { useProfileData } from "@/hooks/profile/useProfile";
import { useDailyLoginRewardsGate } from "@/hooks/rewards/useDailyLoginRewardsGate";
import { useTour } from "@/features/tour/useTour";
import { EventsResponseItem, EventStep } from "@/types/event";

function mapStepsToDailyRewards(steps: EventStep[]): DailyReward[] {
  return (steps ?? [])
    .slice()
    .sort((a, b) => a.step - b.step)
    .map((s) => {
      const currencyReward = (s.rewards ?? []).find(
        (r) => r.type === "CURRENCY",
      );
      const amount = Number(currencyReward?.amount ?? 0);

      const claimed = s.status === "CLAIMED" || s.status === "COMPLETED";

      return {
        day: s.step,
        amount,
        claimed,
        status: s.status,
        rewards: s.rewards as any,
      };
    });
}

function getActiveDayFromSteps(steps: EventStep[]): number | null {
  const firstAvailable = (steps ?? [])
    .slice()
    .sort((a, b) => a.step - b.step)
    .find((s) => s.status === "AVAILABLE");

  return firstAvailable?.step ?? null;
}

function getSubtitle(steps: EventStep[]) {
  const hasAvailable = (steps ?? []).some(
    (step) => step.status === "AVAILABLE",
  );
  return hasAvailable ? "Tap a reward to claim it!" : "Rewards claimed!";
}

export default function DailyLoginRewardsGate() {
  const { data: session, isLoading: isSessionLoading } = useSession();
  const { data: profile } = useProfileData();
  const queryClient = useQueryClient();
  const { isActive: isTourActive } = useTour();
  const [currentEventIndex, setCurrentEventIndex] = useState(0);

  const { open, setOpen } = useDailyLoginRewardsGate({
    hasUnclaimedDailyReward: profile?.hasUnclaimedDailyReward,
  });

  const { data: eventsData, isLoading, isError } = useEventsForDailyLogin();
  const { mutate: claimMutation, isPending: isClaimLoading } = useClaimReward();

  const [claimedToast, setClaimedToast] = useState<{
    open: boolean;
    rewards: ClaimedRewardItem[];
  }>({ open: false, rewards: [] });

  const events = useMemo<EventsResponseItem[]>(() => {
    const raw = (eventsData ?? []) as EventsResponseItem[];

    return raw.filter(
      (e) =>
        e?.type === "DAILY_LOGIN" &&
        Array.isArray(e?.steps) &&
        e.steps.length > 0,
    );
  }, [eventsData]);

  useEffect(() => {
    if (open) {
      setCurrentEventIndex(0);
    }
  }, [open]);

  const currentEvent = events[currentEventIndex];

  const rewards = useMemo(() => {
    if (!currentEvent) return [];
    return mapStepsToDailyRewards(currentEvent.steps ?? []);
  }, [currentEvent]);

  const activeDay = useMemo(() => {
    if (!currentEvent) return null;
    return getActiveDayFromSteps(currentEvent.steps ?? []);
  }, [currentEvent]);

  const subtitle = useMemo(() => {
    if (!currentEvent) return "";
    return getSubtitle(currentEvent.steps ?? []);
  }, [currentEvent]);

  const handleRewardClick = async (day: number) => {
    if (!currentEvent) return;

    const stepObj = (currentEvent.steps ?? []).find(
      (step: EventStep) => step.step === day,
    );
    if (!stepObj) return;

    try {
      claimMutation({ eventId: currentEvent.id, step: day });
    } catch (err: any) {
      console.warn("Claim failed:", err);
    } finally {
      setClaimedToast({
        open: true,
        rewards: (stepObj.rewards ?? []) as ClaimedRewardItem[],
      });
    }
  };

  const handleNextOrClose = () => {
    const isLastEvent = currentEventIndex >= events.length - 1;

    if (isLastEvent) {
      setOpen(false);
      return;
    }

    setCurrentEventIndex((prev) => prev + 1);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      handleNextOrClose();
      return;
    }

    setOpen(true);
  };

  if (isSessionLoading) return null;

  // The welcome tour goes first; the rewards open once it is finished or skipped.
  const canShowModal =
    open &&
    !isTourActive &&
    !isLoading &&
    !isError &&
    events.length > 0 &&
    !!currentEvent;

  return (
    <>
      {canShowModal && (
        <DailyLoginRewardsModal
          key={currentEvent.id}
          open={open}
          onOpenChange={handleOpenChange}
          title={currentEvent.name?.toUpperCase() || "DAILY LOGIN REWARDS"}
          subtitle={subtitle}
          rewards={rewards}
          currentEvent={currentEvent}
          activeDay={activeDay}
          isLastEvent={currentEventIndex >= events.length - 1}
          onRewardClick={handleRewardClick}
          onViewEvent={handleNextOrClose}
          isClaimLoading={isClaimLoading}
        />
      )}
      <RewardClaimedToast
        open={claimedToast.open}
        rewards={claimedToast.rewards}
        onClose={() => setClaimedToast((prev) => ({ ...prev, open: false }))}
      />
    </>
  );
}
