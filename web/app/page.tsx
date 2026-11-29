import index from "../public/data/index.json";
import { ProblemList } from "../components/ProblemList";
import { RecentPractice } from "../components/RecentPractice";
import type { IndexEntry } from "../lib/data";

export default function Home() {
  return (
    <>
      <div className="mx-auto max-w-3xl px-4 pt-6">
        <RecentPractice />
      </div>
      <ProblemList entries={index as IndexEntry[]} />
    </>
  );
}
