"use client";

import { Gamepad2 } from "lucide-react";
import { useEffect, useState } from "react";
import { formatElapsedGameTime, useGameActivityIcon } from "../../lib/game-activity";
import type { GameActivity } from "../../lib/types";

interface GameActivityBadgeProps {
  activity: GameActivity;
  variant?: "compact" | "card";
}

export function GameActivityBadge({ activity, variant = "compact" }: GameActivityBadgeProps) {
  const iconSrc = useGameActivityIcon(activity.gameId);
  const [elapsed, setElapsed] = useState(() => formatElapsedGameTime(activity.startedAt));

  useEffect(() => {
    if (variant !== "card") return;
    setElapsed(formatElapsedGameTime(activity.startedAt));
    const timer = window.setInterval(() => {
      setElapsed(formatElapsedGameTime(activity.startedAt));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [activity.startedAt, variant]);

  if (variant === "card") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.035] p-2.5">
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-inset ring-white/[0.08]">
          {iconSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={iconSrc} alt="" className="h-full w-full object-cover" />
          ) : (
            <Gamepad2 aria-hidden="true" className="h-5 w-5 text-emerald-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            Playing a game
          </p>
          <p dir="auto" className="truncate text-[13px] font-semibold text-zinc-100">
            {activity.gameName}
          </p>
          {elapsed && (
            <p className="truncate text-[11px] font-medium tabular-nums text-emerald-400">
              {elapsed} elapsed
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-[11px] text-zinc-400">
      {iconSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={iconSrc}
          alt=""
          className="h-3.5 w-3.5 shrink-0 rounded-[4px] object-cover"
        />
      ) : (
        <Gamepad2 aria-hidden="true" className="h-3 w-3 shrink-0 text-emerald-400" />
      )}
      <span dir="auto" className="truncate">
        Playing <span className="font-medium text-zinc-300">{activity.gameName}</span>
      </span>
    </span>
  );
}
