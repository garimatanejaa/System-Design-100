import index from "../public/data/index.json";
import { ProblemList } from "../components/ProblemList";
import type { IndexEntry } from "../lib/data";

export default function Home() {
  return <ProblemList entries={index as IndexEntry[]} />;
}
