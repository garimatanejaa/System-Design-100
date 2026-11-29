"use client";
import { useId, useState } from "react";
import type { Design, DesignColumn } from "../../lib/data";
import "./design.css";

const BADGE: Record<NonNullable<DesignColumn["key"]>, string> = { pk: "PK", fk: "FK", unique: "UQ", index: "IDX" };
const SEC = "sec-label";

function EnumChip({ e, uid }: { e: Design["schema"]["enums"][number]; uid: string }) {
  const [open, setOpen] = useState(false);
  const id = `${uid}-enum`;
  return (
    <li className="enum-chip">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className="enum-btn"
      >
        <span>{e.name} <span className="enum-used">· {e.usedBy}</span></span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <dl id={id} className="enum-values">
          {e.values.map((v) => (
            <div key={v.name} className="flex flex-wrap gap-x-3">
              <dt className="font-mono font-bold text-[var(--link)]">{v.name}</dt>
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
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {tables.map((t) => (
          <article key={t.name} aria-label={`Table ${t.name}`} className="table-card">
            <header className="table-head">
              <h3 className="font-mono text-base font-bold">{t.name}</h3>
              <p className="table-purpose">{t.purpose}</p>
            </header>
            <ul>
              {t.columns.map((c) => (
                <li key={c.name} className="col-row">
                  <span className="flex flex-wrap items-center gap-2">
                    {c.key ? <span className={`key-badge key-${c.key}`}>{BADGE[c.key]}</span> : null}
                    <span className="font-mono font-semibold">{c.name}</span>
                    <span className="col-type font-mono">{c.type}</span>
                  </span>
                  {c.note ? <span className="col-note">{c.note}</span> : null}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {relations.length > 0 ? (
        <div>
          <h3 className={SEC}>Relations</h3>
          <ul className="flex flex-wrap gap-2">
            {relations.map((r, i) => (
              <li key={i} className="rel-chip">
                <span className="font-mono font-bold">{r.from}</span> {r.kind} <span className="font-mono font-bold">{r.to}</span>: {r.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {enums.length > 0 ? (
        <div>
          <h3 className={SEC}>Enums</h3>
          <ul className="space-y-2">
            {enums.map((e, i) => <EnumChip key={e.name} e={e} uid={`${base}-${i}`} />)}
          </ul>
        </div>
      ) : null}
      {storageNote ? (
        <aside role="note" className="storage-note">
          <strong>Storage: </strong>{storageNote}
        </aside>
      ) : null}
    </div>
  );
}
