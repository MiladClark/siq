"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { PublicUser } from "@siq/shared/lib/types";

// A member button is 48px high, with 2px between rows.
const STEP = 50;
const OVERSCAN = 6;
const THRESHOLD = 48;

type RowProps = {
  style?: CSSProperties;
  "aria-posinset": number;
  "aria-setsize": number;
};

export function MemberList({ members, children, precedingCount = 0 }: {
  members: PublicUser[];
  children: (member: PublicUser, index: number, row: RowProps) => ReactNode;
  precedingCount?: number;
}) {
  const list = useRef<HTMLUListElement>(null);
  const count = members.length;
  const windowed = count > THRESHOLD;
  const [range, setRange] = useState({ start: 0, end: 24 });

  useLayoutEffect(() => {
    const element = list.current;
    const viewport = element?.closest("[data-member-scroll]");
    if (!windowed || !element || !viewport) return;
    const measure = () => {
      const top = viewport.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const start = Math.max(0, Math.floor(top / STEP) - OVERSCAN);
      const end = Math.min(count, Math.ceil((top + viewport.clientHeight) / STEP) + OVERSCAN);
      setRange(prev => prev.start === start && prev.end === end ? prev : { start, end });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    viewport.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", measure);
    };
  }, [count, windowed, precedingCount]);

  function row(index: number) {
    return children(members[index], index, {
      "aria-posinset": index + 1,
      "aria-setsize": count,
      style: windowed ? { position: "absolute", insetInline: 0, top: index * STEP } : undefined,
    });
  }

  if (!windowed) return <ul ref={list} className="space-y-0.5">{members.map((_, i) => row(i))}</ul>;

  // Keep both ends reachable when tabbing into a group from either direction.
  const visible = [row(0)];
  for (let i = Math.max(1, range.start); i < Math.min(count - 1, range.end); i++) {
    visible.push(row(i));
  }
  visible.push(row(count - 1));
  return (
    <ul ref={list} className="relative [&>li>button]:h-[48px]" style={{ height: count * STEP - 2 }}>
      {visible}
    </ul>
  );
}
