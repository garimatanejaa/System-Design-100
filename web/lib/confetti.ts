import { prefersReducedMotion } from "./motion";

export type BurstKind = "snippet" | "step" | "question";

const COUNTS: Record<BurstKind, number> = { snippet: 30, step: 80, question: 180 };

/** Fire-and-forget celebration. No-op under reduced motion, without a DOM, or if the import fails. */
export function burst(kind: BurstKind): void {
  if (typeof document === "undefined" || prefersReducedMotion()) return;
  void import("canvas-confetti")
    .then((m) => {
      m.default({
        particleCount: COUNTS[kind],
        spread: kind === "snippet" ? 50 : 80,
        startVelocity: 35,
        ticks: 90,
        origin: { y: 0.7 },
        colors: ["#58cc02", "#1cb0f6", "#ffc800", "#ff4b4b"],
        disableForReducedMotion: true,
      });
    })
    .catch(() => {});
}
