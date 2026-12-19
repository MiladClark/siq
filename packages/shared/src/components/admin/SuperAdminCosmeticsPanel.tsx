"use client";

import { apiFetch, mediaUrl } from "@/lib/client-api";
import {
  Check,
  Image as ImageIcon,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import {
  BUILTIN_AVATAR_DECORATIONS,
  BUILTIN_NAMEPLATE_PRESETS,
  BUILTIN_PROFILE_EFFECTS,
  useUiAnimationsEnabled,
  type BankCosmeticItem,
} from "@siq/shared/lib/profile-style";

type SlotKind = "nameplate" | "avatarDecoration" | "profileEffect";

const SLOT_META: ReadonlyArray<{
  id: SlotKind;
  label: string;
  hint: string;
  icon: typeof Sparkles;
}> = [
  {
    id: "nameplate",
    label: "Nameplates",
    hint: "280×64 strip behind member rows & Profile Dock",
    icon: ImageIcon,
  },
  {
    id: "avatarDecoration",
    label: "Avatar Frames",
    hint: "160×160 transparent frame orbiting avatars",
    icon: Sparkles,
  },
  {
    id: "profileEffect",
    label: "Profile Effects",
    hint: "360×480 overlay shown when a profile card opens",
    icon: Wand2,
  },
];

function formatKb(bytes: number): string {
  if (!(bytes > 0)) return "—";
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function SuperAdminCosmeticsPanel({
  onToast,
}: {
  onToast: (tone: "success" | "error", text: string) => void;
}) {
  const confirm = useConfirm();
  const animationsOn = useUiAnimationsEnabled();

  const [items, setItems] = useState<BankCosmeticItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterSlot, setFilterSlot] = useState<"all" | SlotKind>("all");
  const [previewMode, setPreviewMode] = useState<"animated" | "static">("animated");

  // Upload form
  const [slot, setSlot] = useState<SlotKind>("nameplate");
  const [label, setLabel] = useState("");
  const [palette, setPalette] = useState("#10b981");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Inline rename
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editPalette, setEditPalette] = useState("#10b981");

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/siqadmin/cosmetics", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: BankCosmeticItem[] };
      if (Array.isArray(data.items)) setItems(data.items);
    } catch {
      onToast("error", "Could not load global cosmetic bank.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const counts = useMemo(() => {
    const c = { nameplate: 0, avatarDecoration: 0, profileEffect: 0 };
    for (const item of items) c[item.slot] = (c[item.slot] ?? 0) + 1;
    return c;
  }, [items]);

  const visibleItems = useMemo(
    () => (filterSlot === "all" ? items : items.filter((i) => i.slot === filterSlot)),
    [items, filterSlot]
  );

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) {
      onToast("error", "Please enter a name for the cosmetic item.");
      return;
    }
    if (!file) {
      onToast("error", "Choose a GIF, WebP, PNG, MP4, or WebM file.");
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("slot", slot);
      fd.append("label", cleanLabel);
      fd.append("palette", palette);
      fd.append("file", file);

      const res = await apiFetch("/api/siqadmin/cosmetics", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        item?: BankCosmeticItem;
        error?: string;
        compressed?: boolean;
      };
      if (!res.ok || !data.item) {
        throw new Error(data.error || "Upload failed.");
      }

      setItems((prev) => [data.item!, ...prev]);
      setLabel("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      onToast(
        "success",
        data.compressed
          ? `"${data.item.label}" compressed to Animated WebP + static frame & published globally.`
          : `"${data.item.label}" published to the global SIQ cosmetic bank.`
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEdit = async (item: BankCosmeticItem) => {
    const clean = editLabel.trim();
    if (!clean) return;
    try {
      const res = await apiFetch(`/api/siqadmin/cosmetics/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: clean, palette: editPalette }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: BankCosmeticItem;
        error?: string;
      };
      if (!res.ok || !data.item) throw new Error(data.error || "Update failed.");
      setItems((prev) => prev.map((x) => (x.id === item.id ? data.item! : x)));
      setEditingId(null);
      onToast("success", `Updated "${data.item.label}".`);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Could not update item.");
    }
  };

  const handleDelete = async (item: BankCosmeticItem) => {
    const ok = await confirm({
      title: "Delete cosmetic item?",
      message: `Remove "${item.label}" from the global bank? Users currently wearing it will stop seeing it.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await apiFetch(`/api/siqadmin/cosmetics/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Delete failed.");
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      onToast("success", `Removed "${item.label}" from bank.`);
    } catch {
      onToast("error", "Could not delete item.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
            Global Asset Bank
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-100">
            Cosmetics Bank
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Only Super Admins can publish cosmetics here. Every server and user can equip them from
            Settings → Profile Style (users cannot upload custom cosmetics).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadItems()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-white/[0.06] px-3.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Bank
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        {SLOT_META.map((s) => {
          const Icon = s.icon;
          const builtinCount =
            s.id === "nameplate"
              ? BUILTIN_NAMEPLATE_PRESETS.length
              : s.id === "avatarDecoration"
                ? BUILTIN_AVATAR_DECORATIONS.length
                : BUILTIN_PROFILE_EFFECTS.length;
          return (
            <div
              key={s.id}
              className="rounded-xl bg-[var(--siq-raised)] p-4 ring-1 ring-inset ring-white/[0.06]"
            >
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="font-medium">{s.label}</span>
                <Icon className="size-4 text-emerald-400" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold tabular-nums text-zinc-100">
                  {counts[s.id]}
                </span>
                <span className="text-[11px] text-zinc-500">
                  uploaded · +{builtinCount} built-in
                </span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-500">{s.hint}</p>
            </div>
          );
        })}
      </div>

      {/* Add to Global Bank Form */}
      <form
        onSubmit={handleUpload}
        className="space-y-4 rounded-xl bg-[var(--siq-raised)] p-5 ring-1 ring-inset ring-white/[0.07]"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Publish New Cosmetic to Global Bank
            </h2>
            <p className="text-[11.5px] text-zinc-500">
              GIF, WebP, PNG, or short WebM/MP4 (max 6 MB) — auto-compressed via ffmpeg to Animated WebP + 1-frame static preview.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[170px_1fr_72px_auto]">
          <select
            value={slot}
            onChange={(e) => setSlot(e.target.value as SlotKind)}
            className="h-9 rounded-lg bg-[var(--siq-sunken)] px-3 text-xs font-medium text-zinc-100 outline-none ring-1 ring-inset ring-white/[0.08] focus:ring-emerald-500"
          >
            <option value="nameplate" className="bg-zinc-900">Nameplate</option>
            <option value="avatarDecoration" className="bg-zinc-900">Avatar Frame</option>
            <option value="profileEffect" className="bg-zinc-900">Profile Effect</option>
          </select>

          <input
            type="text"
            value={label}
            maxLength={48}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Name (e.g. Cyber Dragon, Galaxy Swirl...)"
            className="h-9 rounded-lg bg-[var(--siq-sunken)] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none ring-1 ring-inset ring-white/[0.08] focus:ring-emerald-500"
          />

          <input
            type="color"
            value={palette}
            onChange={(e) => setPalette(e.target.value)}
            title="Accent palette tint"
            className="h-9 w-full cursor-pointer rounded-lg bg-[var(--siq-sunken)] p-1 ring-1 ring-inset ring-white/[0.08]"
          />

          <input
            ref={fileRef}
            type="file"
            accept="image/*,.gif,.webp,.png,.mp4,.webm"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              setFile(picked);
              if (picked && !label.trim()) {
                setLabel(
                  picked.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 48)
                );
              }
            }}
          />

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.12]"
          >
            <Upload className="size-3.5" />
            {file ? file.name.slice(0, 18) : "Choose File"}
          </button>
        </div>

        <div className="flex items-center justify-end gap-2">
          {file && (
            <span className="mr-auto text-[11px] text-zinc-400">
              Selected: <strong className="text-zinc-200">{file.name}</strong> ({formatKb(file.size)})
            </span>
          )}
          <button
            type="submit"
            disabled={uploading || !file}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-3.5" />
            {uploading ? "Compressing & Publishing..." : "Publish to Bank"}
          </button>
        </div>
      </form>

      {/* Filter + Preview Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-[var(--siq-sunken)] p-1">
          {(
            [
              ["all", `All (${items.length})`],
              ["nameplate", `Nameplates (${counts.nameplate})`],
              ["avatarDecoration", `Frames (${counts.avatarDecoration})`],
              ["profileEffect", `Effects (${counts.profileEffect})`],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilterSlot(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                filterSlot === id
                  ? "bg-white/[0.1] text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {text}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPreviewMode((m) => (m === "animated" ? "static" : "animated"))}
          className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.1]"
        >
          Preview: {previewMode === "animated" && animationsOn ? "Animated" : "Static frame"}
        </button>
      </div>

      {/* Items Grid */}
      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Loading bank items...</div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-xl bg-[var(--siq-raised)] py-12 text-center text-xs text-zinc-500 ring-1 ring-inset ring-white/[0.06]">
          No uploaded items in this category yet. Publish one above to make it available across all servers.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleItems.map((item) => {
            const isEditing = editingId === item.id;
            const imgSrc =
              previewMode === "animated" && animationsOn
                ? mediaUrl(item.url)
                : mediaUrl(item.staticUrl || item.url);

            return (
              <div
                key={item.id}
                className="overflow-hidden rounded-xl bg-[var(--siq-raised)] ring-1 ring-inset ring-white/[0.07]"
              >
                <div className="relative flex h-24 items-center justify-center bg-[var(--siq-sunken)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imgSrc}
                    alt={item.label}
                    className={`h-full w-full ${
                      item.slot === "avatarDecoration" ? "object-contain p-2" : "object-cover"
                    }`}
                  />
                  <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-200">
                    {item.slot === "avatarDecoration"
                      ? "Frame"
                      : item.slot === "profileEffect"
                        ? "Effect"
                        : "Nameplate"}
                  </span>
                  <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                    {formatKb(item.sizeBytes)}
                  </span>
                </div>

                <div className="space-y-2 p-3">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editLabel}
                        maxLength={48}
                        onChange={(e) => setEditLabel(e.target.value)}
                        className="h-7 min-w-0 flex-1 rounded bg-[var(--siq-sunken)] px-2 text-xs text-zinc-100 outline-none ring-1 ring-inset ring-emerald-500/60"
                      />
                      <input
                        type="color"
                        value={editPalette}
                        onChange={(e) => setEditPalette(e.target.value)}
                        className="h-7 w-7 shrink-0 cursor-pointer rounded bg-[var(--siq-sunken)] p-0.5"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(item)}
                        className="grid size-7 place-items-center rounded bg-emerald-500 text-white hover:bg-emerald-400"
                      >
                        <Check className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="grid size-7 place-items-center rounded bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {item.palette && (
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: item.palette }}
                          />
                        )}
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {item.label}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditLabel(item.label);
                            setEditPalette(item.palette ?? "#10b981");
                          }}
                          title="Rename"
                          className="grid size-6 place-items-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                        >
                          <Pencil className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          title="Delete"
                          className="grid size-6 place-items-center rounded text-rose-400 hover:bg-rose-500/20 hover:text-rose-200"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
