"use client";

import { useParams } from "next/navigation";
import { ObjectiveExamRoom } from "@/components/exam/ObjectiveExamRoom";

export default function ListeningExamPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;

  if (!sessionId) return null;

  return (
    <div className="mx-auto max-w-7xl">
      <ObjectiveExamRoom sessionId={sessionId} skill="listening" />
    </div>
  );
}
