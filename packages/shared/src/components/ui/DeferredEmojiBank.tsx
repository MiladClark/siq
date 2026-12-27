"use client";

import { lazy } from "react";

// Keep the emoji data and its search index outside the workspace and call chunks.
export const DeferredEmojiBank = lazy(() => import("./EmojiBank").then(m => ({ default: m.EmojiBank })));
