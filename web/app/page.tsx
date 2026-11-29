import index from "../public/data/index.json";
import { ProblemList } from "../components/ProblemList";
import { visibleEntries, type IndexEntry } from "../lib/data";

export default function Home() {
  return <ProblemList entries={visibleEntries(index as IndexEntry[])} />;
}
