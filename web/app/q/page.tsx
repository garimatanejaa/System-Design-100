"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LessonSkeleton, ProblemView } from "../../components/ProblemView";

function QuestionPage() {
  const params = useSearchParams();
  return <ProblemView id={params.get("id") || null} conceptId={params.get("c") || null} />;
}

export default function Page() {
  return (
    <Suspense fallback={<LessonSkeleton />}>
      <QuestionPage />
    </Suspense>
  );
}
