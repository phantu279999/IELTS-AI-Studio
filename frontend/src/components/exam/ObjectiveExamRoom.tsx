"use client";
import {storeDraft,syncDraft,recover} from "@/lib/drafts";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import {
  getSessionDetail,
  getTest,
  saveSessionAnswers,
  submitSession,
} from "@/lib/api";
import type {
  ExamSession,
  SectionGradeResult,
  TestDetail,
} from "@/types/ielts";
import { ExamHeader, type SaveState } from "@/components/exam/ExamHeader";
import { QuestionList } from "@/components/exam/QuestionList";
import { AudioPlayer } from "@/components/exam/AudioPlayer";
import { ListeningExamWorkspace } from "@/components/exam/ListeningExamWorkspace";
import { ObjectiveResultsView } from "@/components/exam/ObjectiveResultsView";
import { ReadingPassageAnnotator } from "@/components/exam/ReadingPassageAnnotator";
import { ResizableReadingSplit } from "@/components/exam/ResizableReadingSplit";

interface ObjectiveExamRoomProps {
  sessionId: string;
  skill: "reading" | "listening";
}

function isSectionGradeResult(val: unknown): val is SectionGradeResult {
  return (
    typeof val === "object" &&
    val !== null &&
    "raw_score" in val &&
    "details" in val
  );
}

export function ObjectiveExamRoom({
  sessionId,
  skill,
}: ObjectiveExamRoomProps) {
  const [session, setSession] = useState<ExamSession | null>(null);
  const [test, setTest] = useState<TestDetail | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SectionGradeResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestAnswersRef = useRef<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setResult(null);
      setAnswers({});
      latestAnswersRef.current = {};
      try {
        const detail = await getSessionDetail(sessionId);
        if (!active) return;

        const restored=recover(detail.session);
        setSession(detail.session);
        if(restored)setSaveState("error");
        setAnswers(detail.session.answers || {});
        latestAnswersRef.current = detail.session.answers || {};

        let loadedTest = detail.test;
        const existingResult =
          detail.result || detail.scoring_run?.result_payload || null;

        if (existingResult && isSectionGradeResult(existingResult)) {
          setResult(existingResult);
          if (detail.session.test_id) {
            try {
              loadedTest = await getTest(detail.session.test_id, true);
            } catch {
              // keep detail.test
            }
          }
        }
        setTest(loadedTest);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load exam session."
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [sessionId]);

  const flushSave = useCallback(
    async (nextAnswers: Record<string, string>) => {
      setSaveState("saving");
      try {
        await syncDraft(sessionId, { answers: nextAnswers });
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    },
    [sessionId]
  );

  useEffect(()=>{
    if(!session||session.is_locked||saveState!=="error")return;
    const retry=()=>{if(navigator.onLine)void flushSave(latestAnswersRef.current)};
    const t=setInterval(retry,4000);
    window.addEventListener("online",retry);
    return ()=>{clearInterval(t);window.removeEventListener("online",retry)};
  },[saveState,session,flushSave]);

  const handleAnswerChange = (questionId: string, value: string) => {
    if (session?.is_locked) return;
    const updated = { ...answers, [questionId]: value };
    setAnswers(updated);
    latestAnswersRef.current = updated;
    storeDraft(sessionId,{answers:updated});
    setSaveState("saving");

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void flushSave(latestAnswersRef.current);
    }, 650);
  };

  const handleSubmit = async () => {
    if (!session || session.is_locked || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);

    try {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      await syncDraft(sessionId, {
        answers: latestAnswersRef.current,
      });

      const res = await submitSession(sessionId);
      setSession(res.session);

      const gradePayload =
        res.result || res.scoring_run?.result_payload || null;
      if (gradePayload && isSectionGradeResult(gradePayload)) {
        setResult(gradePayload);
      }

      if (res.test) {
        setTest(res.test);
      } else if (res.session.test_id) {
        try {
          const fullTest = await getTest(res.session.test_id, true);
          setTest(fullTest);
        } catch {
          // keep current test
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit exam session."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <span>Loading {skill} exam room...</span>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          Unable to load session
        </h2>
        <p className="mt-1 text-sm text-slate-600">{error}</p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Link>
      </div>
    );
  }

  if (!session || !test) return null;

  if (skill === "listening" && !result) {
    return (
      <ListeningExamWorkspace
        sessionId={sessionId}
        session={session}
        test={test}
        answers={answers}
        saveState={saveState}
        error={error}
        isSubmitting={isSubmitting}
        onAnswerChange={handleAnswerChange}
        onSubmit={() => void handleSubmit()}
      />
    );
  }

  return (
    <div className="space-y-2.5 sm:space-y-5">
      <ExamHeader
        title={test.title}
        subtitle={`${skill === "reading" ? "Academic Reading" : "Listening"} • ${
          test.questions?.length ?? test.question_count ?? 0
        } Questions`}
        durationMinutes={test.duration_minutes || (skill === "reading" ? 60 : 30)}
        startedAt={session.started_at} deadline={session.deadline} serverNow={session.server_now} mode={session.mode}
        saveState={saveState}
        isLocked={session.is_locked || Boolean(result)}
        isSubmitting={isSubmitting}
        submitLabel="Submit Test"
        onSubmit={() => void handleSubmit()}
      />

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {session.mode==="learn"&&!result&&<details className="paper"><summary>Gợi ý theo câu</summary>{test.questions?.map(q=><details key={q.id}><summary>Câu {q.question_number}</summary>{q.explanation_vi||q.explanation_en||q.accepted_answers?.join(", ")}</details>)}</details>}
      {result ? (
        <ObjectiveResultsView
          testTitle={test.title}
          result={result}
          questions={test.questions}
          passage={test.passage_content} audioUrl={test.audio_url}
          transcript={test.transcript}
        />
      ) : skill === "reading" ? (
        /* Resizable Split-screen Reading Layout (Vertical on Mobile, Horizontal on Desktop) */
        <ResizableReadingSplit
          passage={
            <ReadingPassageAnnotator
              sessionId={sessionId}
              title={test.passage_title || test.title}
              content={test.passage_content || "No passage content provided."}
              readOnly={session.is_locked}
            />
          }
          questions={
            <QuestionList
              sessionId={sessionId}
              questions={test.questions || []}
              answers={answers}
              disabled={session.is_locked}
              onChange={handleAnswerChange}
            />
          }
        />
      ) : (
        /* Listening Layout: Audio Player + Questions */
        <div className="mx-auto max-w-4xl space-y-6">
          <AudioPlayer audioUrl={test.audio_url} transcript={test.transcript} />
          <QuestionList
            sessionId={sessionId}
            questions={test.questions || []}
            answers={answers}
            disabled={session.is_locked}
            onChange={handleAnswerChange}
          />
        </div>
      )}
    </div>
  );
}
