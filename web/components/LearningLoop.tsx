import { BookOpen, Brain, Code, Database, Network } from "lucide-react";

const STEPS = [
  { name: "Learn", desc: "Requirements & trade-offs", Icon: BookOpen },
  { name: "Schema", desc: "Tables, keys & relations", Icon: Database },
  { name: "Design", desc: "Architecture & request flows", Icon: Network },
  { name: "Type it", desc: "Verified Java solutions", Icon: Code },
  { name: "Recall", desc: "Concept cards", Icon: Brain },
];

export function LearningLoop() {
  return (
    <section aria-label="The learning loop">
      <div className="loop-head">
        <div>
          <div className="eyebrow">The learning loop</div>
          <h3>One question, five passes</h3>
        </div>
        <span className="loop-book" aria-hidden="true"><BookOpen size={18} /></span>
      </div>
      <ol className="loop">
        {STEPS.map(({ name, desc, Icon }) => (
          <li key={name}>
            <span className="loop-icon" aria-hidden="true"><Icon size={16} /></span>
            <span>
              <span className="loop-name">{name}</span>
              <span className="loop-desc">{desc}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
