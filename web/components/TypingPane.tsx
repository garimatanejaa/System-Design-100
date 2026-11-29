"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Problem } from "../lib/data";
import { matchProgress } from "../lib/typing";
import { addHistory, storage } from "../lib/storage";
import { ThinkItThrough } from "./ThinkItThrough";
import { prefersReducedMotion } from "../lib/motion";

export type TypingHooks = {
  /** Called for every typed character (including ones later deleted). */
  onKeystroke?: (correct: boolean) => void;
  /** Called once per completion of the snippet. */
  onComplete?: () => void;
  /** Called when the user presses Restart. */
  onRestart?: () => void;
  /** Hide the built-in Prev/Next snippet navigation. */
  hideNav?: boolean;
};

export const TAB_KEY = "archetype:tabIndents";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Highlighted ghost code with one span per code point (data-s = UTF-16 offset
 * into snippet.code). Shiki html stays the source of truth: its text nodes are
 * split into char spans in place, so token colours are inherited untouched.
 * If the html text does not equal the code, fall back to plain char spans.
 */
export function buildGhost(code: string, html: string): string {
  let offset = 0;
  const wrap = (text: string) => {
    let out = "";
    for (const ch of text) {
      out += `<span data-s="${offset}">${esc(ch)}</span>`;
      offset += ch.length;
    }
    return out;
  };
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (doc.body.textContent === code) {
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
      for (const n of nodes) {
        const t = doc.createElement("template");
        t.innerHTML = wrap(n.data);
        n.replaceWith(t.content);
      }
      return doc.body.innerHTML;
    }
  }
  offset = 0;
  return `<pre class="shiki"><code>${wrap(code)}</code></pre>`;
}

/** Target offsets: matched = fully correct prefix; wrongEnd = end of wrongly typed chars. */
function coverage(code: string, value: string, tabIndents: boolean) {
  const full = matchProgress(code, value, { tabIndents });
  if (full.ok) return { matched: full.typed, wrongEnd: full.typed, full };
  let lo = 0;
  let hi = value.length; // largest prefix length that is still ok
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (matchProgress(code, value.slice(0, mid), { tabIndents }).ok) lo = mid;
    else hi = mid - 1;
  }
  const matched = matchProgress(code, value.slice(0, lo), { tabIndents }).typed;
  return { matched, wrongEnd: matched + (value.length - lo), full };
}

export function TypingPane({ problem, snippetIndex = 0, ...hooks }: { problem: Problem; snippetIndex?: number } & TypingHooks) {
  const [idx, setIdx] = useState(snippetIndex);
  if (problem.snippets.length === 0) return <p>No Java snippets for this question yet.</p>;
  const i = Math.min(Math.max(idx, 0), problem.snippets.length - 1);
  return <SnippetTyper key={problem.snippets[i].id} problem={problem} index={i} onNav={setIdx} {...hooks} />;
}

function SnippetTyper({
  problem, index, onNav, onKeystroke, onComplete, onRestart, hideNav,
}: { problem: Problem; index: number; onNav: (i: number) => void } & TypingHooks) {
  const hooksRef = useRef({ onKeystroke, onComplete, onRestart });
  hooksRef.current = { onKeystroke, onComplete, onRestart };
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!shaking) return;
    const t = setTimeout(() => setShaking(false), 400);
    return () => clearTimeout(t);
  }, [shaking]);
  const snippet = problem.snippets[index];
  const taRef = useRef<HTMLTextAreaElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const recorded = useRef(false);
  const [value, setValue] = useState("");
  const [tabIndents, setTabIndents] = useState(() => storage.get<boolean>(TAB_KEY, true) !== false);
  const [focused, setFocused] = useState(false);

  const ghost = useMemo(() => buildGhost(snippet.code, snippet.html), [snippet]);
  const { matched, wrongEnd, full } = useMemo(
    () => coverage(snippet.code, value, tabIndents),
    [snippet, value, tabIndents],
  );

  useLayoutEffect(() => {
    const spans = ghostRef.current?.querySelectorAll<HTMLElement>("span[data-s]");
    spans?.forEach((el) => {
      const s = Number(el.dataset.s);
      el.className = s < matched ? "tp-m" : s < wrongEnd ? "tp-w" : s === wrongEnd && focused ? "tp-p tp-caret" : "tp-p";
    });
  }, [ghost, matched, wrongEnd, focused]);

  useEffect(() => {
    if (full.complete && !recorded.current) {
      recorded.current = true;
      addHistory({ at: Date.now(), kind: "typing", problemId: problem.id, refId: snippet.id, result: "exact" });
      hooksRef.current.onComplete?.();
    }
  }, [full.complete, problem.id, snippet.id]);

  /**
   * Whitespace leniency. Leading indentation is auto-filled and never typed:
   *  - Enter that matches the target appends the next line's indent;
   *  - the first typed key of a snippet whose first line is indented prepends that indent;
   *  - Space/Tab typed while the caret sits at the start of a line's content (next target char is
   *    not whitespace) is silently dropped;
   *  - Backspace over an auto-filled indent removes the whole indent run plus its newline.
   * Auto-filled and ignored characters never reach onKeystroke, so accuracy/WPM only see real keys.
   */
  const tryChange = useCallback(
    (next: string) => {
      const code = snippet.code;
      const sync = (v: string) => {
        if (taRef.current && taRef.current.value !== v) taRef.current.value = v;
      };
      if (next.length < value.length) {
        const nl = value.lastIndexOf("\n");
        const tail = value.slice(nl + 1);
        if (value.length - next.length === 1 && value.startsWith(next) && tail.length > 0 && /^[ \t]+$/.test(tail)) {
          const v = nl < 0 ? "" : value.slice(0, nl);
          setValue(v);
          sync(v);
          return;
        }
        setValue(next);
        return;
      }
      if (next.length === value.length || !next.startsWith(value)) {
        setValue(next);
        return;
      }
      let cur = value;
      let anyWrong = false;
      for (const c of next.slice(value.length)) {
        const isOk = matchProgress(code, cur, { tabIndents }).ok;
        if (isOk && cur === "") cur = /^[ \t]*/.exec(code)![0];
        const pos = matchProgress(code, cur, { tabIndents }).typed;
        const lineStart = /^[ \t]*$/.test(cur.slice(cur.lastIndexOf("\n") + 1));
        const nextCh = code[pos];
        if (isOk && (c === " " || c === "\t") && lineStart && nextCh !== undefined && nextCh !== " " && nextCh !== "\t" && nextCh !== "\n") continue;
        const cand = cur + c;
        if (coverage(code, cand, tabIndents).wrongEnd > code.length) continue; // over-length
        const ok = matchProgress(code, cand, { tabIndents }).ok;
        hooksRef.current.onKeystroke?.(ok);
        if (!ok) anyWrong = true;
        cur = cand;
        if (ok && c === "\n") {
          const at = matchProgress(code, cur, { tabIndents }).typed;
          cur += /^[ \t]*/.exec(code.slice(at))![0];
        }
      }
      if (anyWrong && !prefersReducedMotion()) setShaking(true);
      setValue(cur);
      sync(cur);
    },
    [snippet, tabIndents, value],
  );

  const restart = () => {
    recorded.current = false;
    hooksRef.current.onRestart?.();
    setValue("");
    taRef.current?.focus();
  };

  const status = full.ok ? (full.complete ? "match · exact" : "match") : `mismatch (line ${full.firstMismatchLine})`;
  const prompts = Object.keys(problem.thinkItThrough ?? {});
  const btn = "rounded bg-[var(--ctp-surface0)] px-3 py-1 text-sm focus-visible:outline-2 focus-visible:outline-[var(--ctp-blue)] disabled:opacity-40";

  return (
    <section aria-label="Typing practice">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{snippet.label}</h2>
        {hideNav ? null : <div className="flex items-center gap-2">
          <button className={btn} disabled={index === 0} onClick={() => onNav(index - 1)}>Prev</button>
          <span className="text-xs text-[var(--ctp-subtext)]">{index + 1} / {problem.snippets.length}</span>
          <button className={btn} disabled={index === problem.snippets.length - 1} onClick={() => onNav(index + 1)}>Next</button>
        </div>}
      </div>
      <div
        className={`relative rounded ${focused ? "outline-2 outline-[var(--ctp-blue)]" : ""} ${shaking ? "anim-shake shake" : ""}`}
        onClick={() => taRef.current?.focus()}
        data-testid="code-area"
      >
        <div ref={ghostRef} className="typing-ghost" dangerouslySetInnerHTML={{ __html: ghost }} />
        <textarea
          ref={taRef}
          aria-label="Type the snippet here"
          className="absolute inset-0 h-full w-full resize-none opacity-0"
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => tryChange(e.target.value)}
          onPaste={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()}
          onSelect={(e) => {
            // Typing is append-only (plus Backspace): keep the real caret at the end, matching the ghost caret.
            const t = e.currentTarget;
            const n = t.value.length;
            if (t.selectionStart !== n || t.selectionEnd !== n) t.setSelectionRange(n, n);
          }}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Delete"].includes(e.key)) {
              e.preventDefault();
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.blur();
            // Tab is captured only when "Tab indents" is on. When off it is deliberately NOT
            // intercepted so keyboard users can move focus out of the textarea (accessibility).
            } else if (e.key === "Tab" && tabIndents && !e.shiftKey) {
              e.preventDefault();
              tryChange(value + "\t");
            }
          }}
        />
        {!focused && value === "" && (
          <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-[var(--ctp-subtext)]">Click the code to type</p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <span role="status" aria-live="polite">{full.typed} / {full.total} — {status}</span>
        <button className={btn} onClick={restart}>Restart</button>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={tabIndents}
            onChange={(e) => {
              setTabIndents(e.target.checked);
              storage.set(TAB_KEY, e.target.checked);
            }}
          />
          Tab indents
        </label>
        <span className="text-xs text-[var(--ctp-subtext)]">Esc to leave the editor</span>
      </div>
      <ThinkItThrough prompts={prompts} storageKey={`archetype:notes:${problem.id}:${snippet.id}`} />
      <p className="mt-4 text-xs text-[var(--ctp-subtext)]">Source: Playbook Q{problem.n} · {problem.playbookSection}</p>
    </section>
  );
}
