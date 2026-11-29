"use client";
import Link from "next/link";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { readStreak, readXp, weekActivity } from "../lib/progress";

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function PracticePulse({ done, total, href }: { done: number; total: number; href: string }) {
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState(0);
  const [week, setWeek] = useState<boolean[]>(() => Array(7).fill(false));
  useEffect(() => {
    setXp(readXp());
    setStreak(readStreak().count);
    setWeek(weekActivity(new Date()));
  }, []);
  const going = streak > 0;
  return (
    <section className="pulse" aria-label="Practice pulse">
      <div className="pulse-body">
        <div className="pulse-top">
          <span>Practice pulse</span>
          <span className="pulse-spark" aria-hidden="true"><Sparkles size={15} /></span>
        </div>
        <h3>{going ? "Keep it going." : "A fresh start."}</h3>
        <p>{going ? "One more question today keeps your streak alive." : "Your next session is one good question away."}</p>
        <div className="pulse-stats">
          <div className="pulse-stat">
            <div className="pulse-big">{xp}<span className="pulse-unit">XP</span></div>
            <div className="pulse-cap">earned so far</div>
          </div>
          <div className="pulse-stat">
            <div className="pulse-big">{streak}<span className="pulse-unit">{streak === 1 ? "day" : "days"}</span></div>
            <div className="pulse-cap">current streak</div>
          </div>
        </div>
        <ol className="week" aria-label="This week">
          {DAYS.map((d, i) => (
            <li key={i} className="week-day" style={{ listStyle: "none" }}>
              <span aria-hidden="true">{d}</span>
              <span className={`week-sq${week[i] ? " is-on" : ""}`} role="img" aria-label={`${DAY_NAMES[i]}: ${week[i] ? "practised" : "no activity"}`}>
                {week[i] ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : null}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <Link href={href} className="pulse-foot">
        <span>{done} of {total} questions complete</span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}
