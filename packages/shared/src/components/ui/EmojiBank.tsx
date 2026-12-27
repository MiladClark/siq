import { useState, useRef, useLayoutEffect, useMemo, memo } from "react";
import {
  Search,
  Clock3,
  Smile,
  Hand,
  PawPrint,
  Apple,
  Car,
  Gamepad2,
  Lightbulb,
  Heart,
  Flag,
  Component,
  ArrowLeft,
  X,
} from "lucide-react";
import data from "./emoji-bank.json";

type Skin = [string, number | number[]];
type Entry = { char: string; label: string; skins: Skin[] };
type Emoji = Entry & { group: number; words: string };
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* optional history */
  }
}
const groups: [number, string, typeof Clock3][] = [
  [-1, "Recent", Clock3],
  [0, "Smileys & emotion", Smile],
  [1, "People & body", Hand],
  [3, "Animals & nature", PawPrint],
  [4, "Food & drink", Apple],
  [5, "Travel & places", Car],
  [6, "Activities", Gamepad2],
  [7, "Objects", Lightbulb],
  [8, "Symbols", Heart],
  [9, "Flags", Flag],
  [2, "Components", Component],
];
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c_\-:]/g, " ")
    .replace(/\ufe0f/g, "")
    .trim();
const byChar = new Map<string, Emoji>(),
  index = (data as [string, string, number, string, Skin[]][]).map(([char, label, group, tags, skins]) => {
    const row = { char, label, group, skins, words: normalize([char, label, tags].join(" ")) };
    byChar.set(char, row);
    for (const [alt] of skins) byChar.set(alt, { ...row, char: alt });
    return row;
  });
export const isBankEmoji = (value: string) => byChar.has(value);
const initial = [
  "😂",
  "❤️",
  "🔥",
  "👏",
  "🎉",
  "😎",
  "💯",
  "👀",
  "👍",
  "✨",
  "🎵",
  "🤣",
  "💀",
  "🥲",
  "😍",
  "🎮",
  "😅",
  "👌",
];
function recentItems() {
  try {
    return [
      ...new Set([...JSON.parse(localStorage.getItem("siq-studio-recent-emoji") || "[]"), ...initial]),
    ]
      .filter((x) => byChar.has(x))
      .slice(0, 40);
  } catch {
    return initial;
  }
}
const toneChars = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"];
function variant(row: Entry, tone: number) {
  return tone
    ? row.skins.find(([, n]) => (Array.isArray(n) ? n.every((x) => x === tone) : n === tone))?.[0] ||
        row.char
    : row.char;
}
export const EmojiBank = memo(function EmojiBank({
  value,
  set,
  inline = false,
}: {
  value?: string;
  set: (char: string) => void;
  inline?: boolean;
}) {
  const [group, select] = useState(-1),
    [recent, remember] = useState(recentItems),
    [q, search] = useState(""),
    [tone, change] = useState(() => {
      try {
        const index = Number(localStorage.getItem("siq-studio-tone"));
        return toneChars[index] ? index : 0;
      } catch {
        return 0;
      }
    }),
    [detail, show] = useState<true | Entry | null>(null);
  const grid = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null);
  const results = useMemo<Entry[]>(() => {
    if (detail)
      return detail === true
        ? toneChars.map((char, i) => ({ char, label: i ? "Skin tone " + i : "Default tone", skins: [] }))
        : [
            detail,
            ...detail.skins.map(([char], i) => ({ char, label: detail.label + " " + (i + 1), skins: [] })),
          ];
    const query = normalize(q);
    if (query) {
      const exact = byChar.get(q.trim());
      if (exact) return [exact];
      const terms = query.split(/\s+/);
      return index
        .filter((t) => terms.every((x) => t.words.includes(x)))
        .sort((a, b) => Number(b.label.startsWith(query)) - Number(a.label.startsWith(query)));
    }
    return group === -1 ? recent.map((v) => byChar.get(v)!) : index.filter((t) => t.group === group);
  }, [q, group, recent, detail]);
  useLayoutEffect(() => {
    if (grid.current) grid.current.scrollTop = 0;
  }, [q, group, detail]);
  function choose(char: string, i: number) {
    if (detail === true) {
      change(i);
      save("siq-studio-tone", String(i));
      show(null);
      return;
    }
    const updated = [char, ...recentItems().filter((x) => x !== char)].slice(0, 40);
    save("siq-studio-recent-emoji", JSON.stringify(updated));
    remember(updated);
    set(char);
    show(null);
  }
  function arrows(ev: React.KeyboardEvent) {
    if (!(ev.target instanceof Element) || !grid.current) return;
    const btn = ev.target.closest("button"),
      items = Array.from(grid.current.querySelectorAll("button"));
    if (!items.length || !btn) return;
    const cols = getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
    const delta = (
      { ArrowDown: cols, ArrowUp: -cols, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>
    )[ev.key];
    if (!delta) return;
    ev.preventDefault();
    items[items.indexOf(btn) + delta]?.focus();
  }
  return (
    <div
      className={"charBank " + (inline ? "inlineBank emojiList" : "")}
      onKeyDown={(ev) => {
        if (ev.key === "Escape" && (q || detail)) {
          ev.preventDefault();
          ev.stopPropagation();
          show(null);
          search("");
        }
      }}
    >
      <div className="charSearch">
        <Search />
        <input
          autoFocus={!inline}
          placeholder="Find emoji"
          aria-label="Find emoji"
          dir="auto"
          ref={field}
          value={q}
          onChange={(ev) => {
            search(ev.target.value);
            show(null);
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" || ev.key === "ArrowDown") {
              ev.preventDefault();
              const first = grid.current?.querySelector("button");
              if (ev.key === "Enter") first?.click();
              else first?.focus();
            }
          }}
        />
        {q && (
          <button
            type="button"
            aria-label="Clear emoji search"
            onClick={() => {
              search("");
              field.current?.focus();
            }}
          >
            <X />
          </button>
        )}
        <button
          type="button"
          className="toneChoice"
          title="Skin tone"
          aria-label="Skin tone"
          onClick={() => show(detail === true ? null : true)}
        >
          {toneChars[tone]}
        </button>
      </div>
      <div className="charNav">
        {groups.map(([id, n, I]) => (
          <button
            type="button"
            key={n}
            title={n}
            aria-label={n}
            aria-pressed={group === id && !q && !detail}
            onClick={() => {
              select(id);
              search("");
              show(null);
            }}
          >
            <I />
          </button>
        ))}
      </div>
      <div className="charLabel">
        {detail && (
          <button type="button" aria-label="Back to emoji" onClick={() => show(null)}>
            <ArrowLeft />
          </button>
        )}
        {detail === true
          ? "Skin tone"
          : detail
            ? detail.label
            : q
              ? "Results"
              : groups.find((x) => x[0] === group)?.[1]}
        <span>{results.length}</span>
      </div>
      <div className="charGrid" ref={grid} onKeyDown={arrows}>
        {!results.length && <small>No emoji found</small>}
        {results.map((row, i) => {
          const char = detail || (!q && group === -1) || byChar.has(q) ? row.char : variant(row, tone),
            more = !detail && !!row.skins.length;
          return (
            <button
              type="button"
              key={char + i}
              title={row.label + (more ? " · Right-click for variants" : "")}
              aria-label={row.label}
              aria-pressed={detail === true ? i === tone : char === value}
              data-more={more}
              onContextMenu={(ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (more) show(row);
              }}
              onClick={(ev) => {
                if (ev.shiftKey && more) show(row);
                else choose(char, i);
              }}
            >
              {char}
            </button>
          );
        })}
      </div>
    </div>
  );
});
