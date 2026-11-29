"use client";
import { useId, useState } from "react";
import type { Design, DesignColumn } from "../../lib/data";
import "./design.css";

const BADGE: Record<NonNullable<DesignColumn["key"]>, string> = { pk: "PK", fk: "FK", unique: "UQ", index: "IDX" };

function EnumChip({ e, uid }: { e: Design["schema"]["enums"][number]; uid: string }) {
  const [open, setOpen] = useState(false);
  const id = `${uid}-enum`;
  return (
    <li className="rounded-xl border-2 border-[var(--ctp-surface1)] bg-[var(--ctp-surface0)]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left font-bold"
      >
        <span>{e.name} <span className="font-normal text-[var(--ctp-subtext)]">· {e.usedBy}</span></span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <dl id={id} className="space-y-1 px-3 pb-3">
          {e.values.map((v) => (
            <div key={v.name} className="flex flex-wrap gap-x-3">
              <dt className="font-mono font-bold text-[var(--pd-blue-text)]">{v.name}</dt>
              <dd>{v.meaning}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}

export function SchemaStep({ design }: { design: Design }) {
  const { tables, relations, enums, storageNote } = design.schema;
  const base = useId();
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        {tables.map((t) => (
          <article key={t.name} aria-label={`Table ${t.name}`} className="rounded-2xl border-2 border-[var(--ctp-surface1)] bg-[var(--pd-card)] p-3">
            <h3 className="font-mono text-base font-extrabold">{t.name}</h3>
            <p className="mb-2 text-sm text-[var(--ctp-subtext)]">{t.purpose}</p>
            <ul className="space-y-1">
              {t.columns.map((c) => (
                <li key={c.name} className="text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    {c.key ? (
                      <span className="rounded-md border border-[var(--pd-blue-text)] px-1.5 text-xs font-extrabold text-[var(--pd-blue-text)]">{BADGE[c.key]}</span>
                    ) : null}
                    <span className="font-mono font-bold">{c.name}</span>
                    <span className="font-mono text-[var(--ctp-subtext)]">{c.type}</span>
                  </span>
                  {c.note ? <span className="block pl-1 text-[var(--ctp-subtext)]">{c.note}</span> : null}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {relations.length > 0 ? (
        <div>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Relations</h3>
          <ul className="flex flex-wrap gap-2">
            {relations.map((r, i) => (
              <li key={i} className="rounded-full border-2 border-[var(--ctp-surface1)] px-3 py-1 text-sm">
                <span className="font-mono font-bold">{r.from}</span> {r.kind} <span className="font-mono font-bold">{r.to}</span>: {r.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {enums.length > 0 ? (
        <div>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[var(--ctp-subtext)]">Enums</h3>
          <ul className="space-y-2">
            {enums.map((e, i) => <EnumChip key={e.name} e={e} uid={`${base}-${i}`} />)}
          </ul>
        </div>
      ) : null}
      {storageNote ? (
        <aside role="note" className="rounded-xl border-2 border-[var(--pd-yellow-text)] p-3">
          <strong className="text-[var(--pd-yellow-text)]">Storage: </strong>{storageNote}
        </aside>
      ) : null}
    </div>
  );
}
