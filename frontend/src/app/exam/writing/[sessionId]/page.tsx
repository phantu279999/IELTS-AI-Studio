"use client";
import {storeDraft,syncDraft,recover} from "@/lib/drafts";
import {Revision} from "@/components/study/Revision";
import {ChartGallery} from "@/components/ChartGallery";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Loader2,
} from "lucide-react";
import {
  getSessionDetail,
  saveSessionAnswers,
  submitSession,
} from "@/lib/api";
import type {
  ExamSession,
  TestDetail,
  WritingScoringOutput,
} from "@/types/ielts";
import { ExamHeader, type SaveState } from "@/components/exam/ExamHeader";
import { WritingResultsView } from "@/components/exam/WritingResultsView";

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
}

function isWritingScoringOutput(val: unknown): val is WritingScoringOutput {
  return (
    typeof val === "object" &&
    val !== null &&
    "overall_band" in val &&
    ("task1" in val || "task2" in val)
  );
}

export default function WritingExamPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = Array.isArray(params.sessionId)
    ? params.sessionId[0]
    : params.sessionId;

  const [session, setSession] = useState<ExamSession | null>(null);
  const [test, setTest] = useState<TestDetail | null>(null);
  const [activeTask, setActiveTask] = useState<1 | 2>(1);
  const [task1Text, setTask1Text] = useState("");
  const [task2Text, setTask2Text] = useState("");
  const [result, setResult] = useState<WritingScoringOutput | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestTextRef = useRef({ task1: "", task2: "" });

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const detail = await getSessionDetail(sessionId);
        if (!active) return;

        const restored=recover(detail.session);
        setSession(detail.session);
        if(restored)setSaveState("error");
        setTest(detail.test);

        const t1 = detail.session.writing_task1_text || "";
        const t2 = detail.session.writing_task2_text || "";
        setTask1Text(t1);
        setTask2Text(t2);
        latestTextRef.current = { task1: t1, task2: t2 };

        const existingResult =
          detail.result || detail.scoring_run?.result_payload || null;
        if (existingResult && isWritingScoringOutput(existingResult)) {
          setResult(existingResult);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load writing exam session."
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
    async (t1: string, t2: string) => {
      if (!sessionId) return;
      setSaveState("saving");
      try {
        await syncDraft(sessionId, {
          writing_task1_text: t1,
          writing_task2_text: t2,
        });
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    },
    [sessionId]
  );

  useEffect(()=>{
    if(!session||session.is_locked||saveState!=="error")return;
    const retry=()=>{if(navigator.onLine)void flushSave(latestTextRef.current.task1,latestTextRef.current.task2)};
    const t=setInterval(retry,4000);
    window.addEventListener("online",retry);
    return ()=>{clearInterval(t);window.removeEventListener("online",retry)};
  },[saveState,session,flushSave]);

  const handleTextChange = (task: 1 | 2, value: string) => {
    if (session?.is_locked) return;
    const nextT1 = task === 1 ? value : task1Text;
    const nextT2 = task === 2 ? value : task2Text;
    if (task === 1) setTask1Text(value);
    else setTask2Text(value);

    latestTextRef.current = { task1: nextT1, task2: nextT2 };
    storeDraft(sessionId,{writing_task1_text:nextT1,writing_task2_text:nextT2});
    setSaveState("saving");

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void flushSave(latestTextRef.current.task1, latestTextRef.current.task2);
    }, 750);
  };

  const handleSubmit = async () => {
    if (!sessionId || !session || session.is_locked || isSubmitting) return;
    if (!latestTextRef.current.task1.trim() && !latestTextRef.current.task2.trim()) {
      setError("Hãy viết ít nhất một bài trước khi nộp.");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      await syncDraft(sessionId, {
        writing_task1_text: latestTextRef.current.task1,
        writing_task2_text: latestTextRef.current.task2,
      });

      const res = await submitSession(sessionId);
      setSession(res.session);

      const scoringPayload =
        res.result || res.scoring_run?.result_payload || null;
      if (scoringPayload && isWritingScoringOutput(scoringPayload)) {
        setResult(scoringPayload);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit writing exam."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <span>Đang mở phòng thi…</span>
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

  const figures=test.task1_charts?.length?test.task1_charts:test.task1_chart_url?[test.task1_chart_url]:[];
  const task1Min = test.task1_min_words || 150;
  const task2Min = test.task2_min_words || 250;
  const task1Words = countWords(task1Text);
  const task2Words = countWords(task2Text);

  const currentWords = activeTask === 1 ? task1Words : task2Words;
  const currentMin = activeTask === 1 ? task1Min : task2Min;
  const currentPrompt =
    activeTask === 1 ? test.task1_prompt : test.task2_prompt;
  const currentText = activeTask === 1 ? task1Text : task2Text;
  const metMinWords = currentWords >= currentMin;

  return (
    <div className="space-y-6">
      {!result && <ExamHeader
        title={test.title}
        subtitle="Writing • Task 1 (150+ từ) & Task 2 (250+ từ)"
        durationMinutes={test.duration_minutes || 60}
        startedAt={session.started_at} deadline={session.deadline} serverNow={session.server_now} mode={session.mode}
        saveState={saveState}
        isLocked={session.is_locked || Boolean(result)}
        isSubmitting={isSubmitting}
        submitLabel="Nộp và khóa bài"
        onSubmit={() => void handleSubmit()}
      />}
      {session.is_locked && !result && <div className="paper" role="status">{session.status==="FAILED" ? (!task1Text.trim()&&!task2Text.trim()?"Phiên đã đóng và chưa có bài viết nào được lưu.":"Chưa chấm được bài. Hãy liên hệ quản trị viên.") : "Đã lưu bài. Hệ thống đang chờ kết quả chấm."} <button className="soft" onClick={()=>location.reload()}>Cập nhật</button></div>}

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {result ? (
        <> <WritingResultsView
          figures={figures} kind={test.task1_chart_type} external={!!test.task1_chart_url} sessionId={sessionId} testTitle={test.title}
          questions={[test.task1_prompt || "",test.task2_prompt || ""]}
          result={result}
          task1Essay={task1Text}
          task2Essay={task2Text}
        />{[result.task1,result.task2].map((t,i)=>t&&<details className="paper" key={i}><summary className="cursor-pointer font-bold text-indigo-800">Viết lại và so sánh · Task {i+1}</summary><Revision sid={sessionId} task={t} original={i?task2Text:task1Text} mock={!!result.evidence?.simulation||result.model_version.startsWith("mock")}/></details>)}</>
      ) : (
        <div className="space-y-5">
          {/* Task Switcher Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setActiveTask(1)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                  activeTask === 1
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span>Task 1</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    activeTask === 1
                      ? "bg-white/20 text-white"
                      : task1Words >= task1Min
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {task1Words}/{task1Min}w
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTask(2)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                  activeTask === 2
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span>Task 2</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    activeTask === 2
                      ? "bg-white/20 text-white"
                      : task2Words >= task2Min
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {task2Words}/{task2Min}w
                </span>
              </button>
            </div>

            {/* Realtime Word Counter Pill */}
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold ${
                metMinWords
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {metMinWords && <CheckCircle2 className="h-4 w-4" />}
              <span>
                {currentWords} / {currentMin} từ
              </span>
              <span className="text-xs font-normal">
                {metMinWords ? "(Đủ số từ)" : "(Tối thiểu)"}
              </span>
            </div>
          </div>

          {/* Split Prompt + Editor */}
          <div className="grid gap-6 lg:grid-cols-12">
            <aside className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-700">
                <FileText className="h-3.5 w-3.5" />
                <span>Đề bài · Task {activeTask}</span>
              </div>
              <p className="mt-4 whitespace-pre-line font-serif text-[15px] leading-8 text-slate-800">
                {currentPrompt ||
                  `Write your response for IELTS Academic Writing Task ${activeTask}.`}
              </p>
              {activeTask===1 && <ChartGallery images={figures} kind={test.task1_chart_type}/>}
              <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">
                  Gợi ý làm bài
                </p>
                <ul className="mt-1.5 space-y-1">
                  <li>
                    • Độ dài tối thiểu <strong>{currentMin} từ</strong>
                  </li>
                  <li>
                    • Thời gian gợi ý{" "}
                    <strong>
                      {activeTask === 1 ? "20 phút" : "40 phút"}
                    </strong>
                  </li>
                  <li>
                    • Trọng số{" "}
                    <strong>
                      {activeTask === 1
                        ? "1/3 điểm Writing"
                        : "2/3 điểm Writing"}
                    </strong>
                  </li>
                </ul>
              </div>
            </aside>

            <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <label
                  htmlFor="writing-editor"
                  className="text-sm font-semibold text-slate-900"
                >
                  Bài viết · Task {activeTask}
                </label>
                <span className="text-xs text-slate-500">
                  Tự động lưu
                </span>
              </div>
              <textarea
                id="writing-editor"
                rows={18}
                value={currentText}
                disabled={session.is_locked || isSubmitting}
                onChange={(e) => handleTextChange(activeTask, e.target.value)}
                placeholder={`Viết bài Task ${activeTask} tại đây…`}
                className="w-full flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50/40 p-4 font-serif text-[16px] leading-8 text-slate-900 placeholder:font-sans placeholder:text-slate-400 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
