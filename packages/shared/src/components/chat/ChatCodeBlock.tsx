"use client";

import { Fragment, useEffect, useState } from "react";
import type { HighlighterCore, LanguageRegistration, ThemedToken } from "shiki/core";
import { AnimatedIconButton } from "@siq/shared/components/ui/AnimatedIcon";
import { CheckIcon, CopyIcon } from "@siq/shared/components/ui/animated-icons";
import { playSound } from "@siq/shared/lib/sounds";

type LangLoader = () => Promise<{ default: LanguageRegistration[] }>;

// Only lazy-load the most common languages using Shiki's JS regex engine
// (avoids bundling the full Shiki web grammar suite & Oniguruma WASM).
const COMMON_LANGS: Record<string, { id: string; load: LangLoader }> = {
  ts: { id: "typescript", load: () => import("shiki/langs/typescript.mjs") },
  typescript: { id: "typescript", load: () => import("shiki/langs/typescript.mjs") },
  tsx: { id: "tsx", load: () => import("shiki/langs/tsx.mjs") },
  js: { id: "javascript", load: () => import("shiki/langs/javascript.mjs") },
  javascript: { id: "javascript", load: () => import("shiki/langs/javascript.mjs") },
  jsx: { id: "jsx", load: () => import("shiki/langs/jsx.mjs") },
  py: { id: "python", load: () => import("shiki/langs/python.mjs") },
  python: { id: "python", load: () => import("shiki/langs/python.mjs") },
  rs: { id: "rust", load: () => import("shiki/langs/rust.mjs") },
  rust: { id: "rust", load: () => import("shiki/langs/rust.mjs") },
  json: { id: "json", load: () => import("shiki/langs/json.mjs") },
  html: { id: "html", load: () => import("shiki/langs/html.mjs") },
  css: { id: "css", load: () => import("shiki/langs/css.mjs") },
  sh: { id: "bash", load: () => import("shiki/langs/bash.mjs") },
  bash: { id: "bash", load: () => import("shiki/langs/bash.mjs") },
  shell: { id: "shellscript", load: () => import("shiki/langs/shellscript.mjs") },
  shellscript: { id: "shellscript", load: () => import("shiki/langs/shellscript.mjs") },
  sql: { id: "sql", load: () => import("shiki/langs/sql.mjs") },
  yml: { id: "yaml", load: () => import("shiki/langs/yaml.mjs") },
  yaml: { id: "yaml", load: () => import("shiki/langs/yaml.mjs") },
  go: { id: "go", load: () => import("shiki/langs/go.mjs") },
  c: { id: "c", load: () => import("shiki/langs/c.mjs") },
  cpp: { id: "cpp", load: () => import("shiki/langs/cpp.mjs") },
  cs: { id: "csharp", load: () => import("shiki/langs/csharp.mjs") },
  csharp: { id: "csharp", load: () => import("shiki/langs/csharp.mjs") },
  java: { id: "java", load: () => import("shiki/langs/java.mjs") },
  md: { id: "markdown", load: () => import("shiki/langs/markdown.mjs") },
  markdown: { id: "markdown", load: () => import("shiki/langs/markdown.mjs") },
  toml: { id: "toml", load: () => import("shiki/langs/toml.mjs") },
  xml: { id: "xml", load: () => import("shiki/langs/xml.mjs") },
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();

function getHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("shiki/themes/github-dark-default.mjs"),
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }, theme]) =>
    createHighlighterCore({
      themes: [theme.default],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })
  );
  return highlighterPromise;
}

export function ChatCodeBlock({ code, language, filename, lineNumbers = false }: {
  code: string;
  language: string;
  filename: string;
  lineNumbers?: boolean;
}) {
  const [highlight, setHighlight] = useState<{ code: string; language: string; lines: ThemedToken[][] } | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (!language || !code) return;
    const entry = COMMON_LANGS[language.toLowerCase()];
    if (!entry) return;
    let active = true;
    async function highlightCode() {
      try {
        const highlighter = await getHighlighter();
        if (!loadedLangs.has(entry.id)) {
          const mod = await entry.load();
          await highlighter.loadLanguage(mod.default);
          loadedLangs.add(entry.id);
        }
        if (!active) return;
        const lines = highlighter.codeToTokensBase(code, {
          lang: entry.id,
          theme: "github-dark-default",
        });
        if (active) setHighlight({ code, language, lines });
      } catch {
        // Plain text is rendered while the highlighter is unavailable.
      }
    }
    void highlightCode();
    return () => { active = false; };
  }, [code, language]);

  useEffect(() => {
    if (copyStatus === "idle") return;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      playSound("copy");
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  const lines = highlight?.code === code && highlight.language === language ? highlight.lines : null;
  return (
    <div dir="ltr" className="my-1.5 min-w-0 overflow-hidden rounded-xl border border-white/[0.1] bg-[#0d0f13] text-left">
      <div className="flex min-h-9 items-center gap-2 border-b border-white/[0.08] bg-[#17191e] px-2.5">
        <span className="max-w-[60%] shrink-0 truncate rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
          {language || "text"}
        </span>
        {filename && <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400" title={filename}>{filename}</span>}
        <AnimatedIconButton
          icon={copyStatus === "copied" ? CheckIcon : CopyIcon}
          iconSize={14}
          title="Copy code"
          aria-label="Copy code"
          onClick={() => void copyCode()}
          className="ml-auto inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.05]"
        >
          <span aria-live="polite">{copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : "Copy"}</span>
        </AnimatedIconButton>
      </div>
      <pre tabIndex={0} className="max-h-80 overflow-auto p-3 font-mono text-xs leading-5 whitespace-pre text-zinc-200 focus-visible:outline-emerald-400">
        <code>
          {(lines ?? code.split(/\r?\n/)).map((line, index) => (
            <Fragment key={index}>
              {index > 0 && "\n"}
              {lineNumbers && <span aria-hidden="true" className="mr-3 inline-block w-[2ch] text-right text-zinc-500 select-none">{index + 1}</span>}
              {typeof line === "string" ? line : line.map((token, tokenIndex) => (
                <span key={tokenIndex} style={{ color: token.color }}>{token.content}</span>
              ))}
            </Fragment>
          ))}
        </code>
      </pre>
    </div>
  );
}
