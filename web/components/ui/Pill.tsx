import type { ReactNode } from "react";

export function Pill({ icon, label, tone = "neutral" }: { icon?: ReactNode; label: string; tone?: "neutral" | "fire" | "xp" }) {
  return (
    <span className={`pill pill-${tone}`}>
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{label}</span>
    </span>
  );
}
