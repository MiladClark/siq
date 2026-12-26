"use client";

import dynamic from "next/dynamic";

// The public home page shares this route but doesn't need the voice and chat clients.
export const Workspace = dynamic(() =>
  import("@siq/shared/components/workspace/WorkspaceShell").then(module => module.WorkspaceShell)
);
