"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { getSpeakingSession } from "@/lib/api";
import type { SpeakingSessionDetailResponse } from "@/types/ielts";
import { MicCheckPanel } from "@/components/speaking/MicCheckPanel";
import { SpeakingExamRoom } from "@/components/speaking/SpeakingExamRoom";
import { SpeakingResultsView } from "@/components/speaking/SpeakingResultsView";

type SpeakingStep = "mic_check" | "exam" | "results";

export default function SpeakingExamPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;

  const [detail, setDetail] = useState<SpeakingSessionDetailResponse | null>(
    null
  );
  const [step, setStep] = useState<SpeakingStep>("mic_check");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await getSpeakingSession(sessionId);
        if (!active) return;
        setDetail(res);

        const status = res.session.status;
        if (
          res.result ||
          status === "COMPLETED" ||
          status === "MANUAL_REVIEW"
        ) {
          setStep("results");
        } else if (
          status === "SUBMITTED" ||
          status === "PREPROCESSING" ||
          status === "SCORING" ||
          status === "QUALITY_CHECK" ||
          res.answers.length > 0
        ) {
          setStep("exam");
        } else {
          setStep("mic_check");
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load Speaking session."
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [sessionId]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-slate-700" />
        <span>Loading Speaking Mock Test Room...</span>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          Unable to load Speaking session
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {error || "Session not found."}
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if(detail.session.status==="FAILED"||detail.session.status==="NEEDS_RETRY"){
    return <section className="paper"><p>{detail.answers.length?"Chưa có kết quả chấm. Vui lòng kiểm tra lại lịch sử sau.":"Phiên thi đã đóng và chưa có bản ghi nào được lưu."}</p><Link className="soft" href="/">Về thư viện</Link></section>
  }
  if (step === "results" && detail.result) {
    return (
      <SpeakingResultsView
        testTitle={detail.speaking_test.title}
        result={detail.result}
      />
    );
  }

  if (step === "mic_check") {
    return (
      <MicCheckPanel
        sessionId={sessionId}
        testTitle={detail.speaking_test.title}
        instructions={detail.speaking_test.instructions}
        onContinue={() => setStep("exam")}
      />
    );
  }

  return (
    <SpeakingExamRoom
      sessionId={sessionId}
      speakingTest={detail.speaking_test}
      initialAnswers={detail.answers}
      initialStatus={detail.session.status}
      onCompleted={(completedDetail) => {
        setDetail(completedDetail);
        if (completedDetail.result) {
          setStep("results");
        }
      }}
    />
  );
}
