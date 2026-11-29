"use client";
import { useCallback, useEffect, useState } from "react";
import { loadIndex, type IndexEntry } from "../lib/data";
import { ProblemList } from "./ProblemList";
import { LoadError } from "./ProblemView";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; entries: IndexEntry[] };

function HomeSkeleton() {
  return (
    <div className="home" aria-busy="true" aria-label="Loading questions">
      <div className="skeleton" style={{ height: 120 }} />
      <ul className="q-list" style={{ marginTop: 24 }}>
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i}>
            <div className="skeleton" style={{ height: 88 }} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HomeView() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    loadIndex()
      .then((entries) => live && setState({ status: "ready", entries }))
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [attempt]);

  if (state.status === "loading") return <HomeSkeleton />;
  if (state.status === "error") return <LoadError what="the question library" onRetry={retry} />;
  return <ProblemList entries={state.entries} />;
}
