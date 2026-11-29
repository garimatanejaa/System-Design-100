"use client";
import { useState } from "react";
import { storage } from "../lib/storage";

/** Collapsible prompts + a notes draft persisted on this device (never throws if storage is unavailable). */
export function ThinkItThrough({ prompts, storageKey }: { prompts: string[]; storageKey: string }) {
  const [text, setText] = useState(() => {
    const v = storage.get<unknown>(storageKey, "");
    return typeof v === "string" ? v : "";
  });
  return (
    <details className="mt-4 rounded border border-[var(--ctp-surface1)] p-3">
      <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-[var(--ctp-blue)]">
        Think it through
      </summary>
      {prompts.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {prompts.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <textarea
        aria-label="Notes"
        className="mt-3 h-28 w-full rounded border border-[var(--ctp-surface1)] bg-[var(--ctp-mantle)] p-2 text-sm"
        placeholder="Explain it, or sketch the change…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          storage.set(storageKey, e.target.value);
        }}
      />
      <p className="mt-1 text-xs text-[var(--ctp-subtext)]">Notes saved on this device.</p>
    </details>
  );
}
