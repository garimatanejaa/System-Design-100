import index from "../../../public/data/index.json";
import { ProblemView } from "../../../components/ProblemView";

// Static export: only ids present in index.json are generated; others 404 on the host.
export const dynamicParams = false;

export function generateStaticParams() {
  return (index as { id: string }[]).map(({ id }) => ({ id }));
}

export default async function ProblemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProblemView id={id} />;
}
