"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getSpeakingSession,
  submitSpeakingSession,
  uploadSpeakingAnswer,
} from "@/lib/api";
import type {
  SpeakingAnswerRecord,
  SpeakingDisconnectEvent,
  SpeakingQuestion,
  SpeakingSessionDetailResponse,
  SpeakingTestDetail,
} from "@/types/ielts";

interface SpeakingExamRoomProps {
  sessionId: string;
  speakingTest: SpeakingTestDetail;
  initialAnswers: SpeakingAnswerRecord[];
  initialStatus: string;
  onCompleted: (detail: SpeakingSessionDetailResponse) => void;
}

type QuestionPhase = "ready" | "prep" | "recording" | "uploading" | "uploaded";

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function SpeakingExamRoom({
  sessionId,
  speakingTest,
  initialAnswers,
  initialStatus,
  onCompleted,
}: SpeakingExamRoomProps) {
  const orderedQuestions = useMemo(() => {
    return [...speakingTest.questions].sort((a, b) => {
      if (a.part !== b.part) return a.part - b.part;
      return a.order_index - b.order_index;
    });
  }, [speakingTest.questions]);

  const [answeredIds, setAnsweredIds] = useState<Set<string>>(
    () => new Set(initialAnswers.map((a) => a.question_id))
  );

  const [currentIdx, setCurrentIdx] = useState<number>(() => {
    const firstUnanswered = orderedQuestions.findIndex(
      (q) => !initialAnswers.some((a) => a.question_id === q.id)
    );
    return firstUnanswered >= 0 ? firstUnanswered : 0;
  });

  const [phase, setPhase] = useState<QuestionPhase>("ready");
  const [prepRemaining, setPrepRemaining] = useState(0);
  const [speakingElapsed, setSpeakingElapsed] = useState(0);
  const [replayCount, setReplayCount] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isExaminerSpeaking, setIsExaminerSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isProcessingSubmit, setIsProcessingSubmit] = useState(
    initialStatus === "SUBMITTED" ||
      initialStatus === "PREPROCESSING" ||
      initialStatus === "SCORING" ||
      initialStatus === "QUALITY_CHECK"
  );
  const [processingStatus, setProcessingStatus] = useState<string>(
    initialStatus || "PREPROCESSING"
  );

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speakTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startedAtRef = useRef<string | null>(null);
  const prepStartedMsRef = useRef<number | null>(null);
  const prepDurationSecRef = useRef<number>(0);
  const speakStartMsRef = useRef<number>(0);
  const replayCountRef = useRef<number>(0);
  const disconnectEventsRef = useRef<SpeakingDisconnectEvent[]>([]);

  const currentQuestion: SpeakingQuestion | undefined =
    orderedQuestions[currentIdx];

  const clearTimers = useCallback(() => {
    if (prepTimerRef.current) {
      clearInterval(prepTimerRef.current);
      prepTimerRef.current = null;
    }
    if (speakTimerRef.current) {
      clearInterval(speakTimerRef.current);
      speakTimerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  // Track browser offline/online events into disconnect_events
  useEffect(() => {
    const onOffline = () => {
      disconnectEventsRef.current.push({
        type: "offline",
        timestamp: new Date().toISOString(),
      });
    };
    const onOnline = () => {
      disconnectEventsRef.current.push({
        type: "online",
        timestamp: new Date().toISOString(),
      });
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopStream();
    };
  }, [clearTimers, stopStream]);

  // Poll backend when in processing state
  useEffect(() => {
    if (!isProcessingSubmit) return;

    const poll = async () => {
      try {
        const detail = await getSpeakingSession(sessionId);
        setProcessingStatus(detail.session.status);
        if (
          detail.session.status === "COMPLETED" ||
          detail.session.status === "MANUAL_REVIEW" ||
          detail.result
        ) {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          onCompleted(detail);
        } else if (detail.session.status === "FAILED") {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setIsProcessingSubmit(false);
          setError("Speaking evaluation failed. Please try again.");
        }
      } catch {
        // transient network error while polling; keep trying
      }
    };

    void poll();
    pollTimerRef.current = setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [isProcessingSubmit, onCompleted, sessionId]);

  const speakPrompt = useCallback(
    (q: SpeakingQuestion, isReplay = false) => {
      if (isReplay) {
        replayCountRef.current += 1;
        setReplayCount(replayCountRef.current);
      }
      if (
        isMuted ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        return;
      }
      window.speechSynthesis.cancel();
      const spokenText =
        q.part === 2 && q.cue_card_title
          ? `${q.prompt_text}. ${q.cue_card_title}. You should say: ${q.cue_card_bullets.join(", ")}. You have one minute to prepare.`
          : q.prompt_text;

      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.lang = "en-GB";
      utterance.rate = 0.96;
      utterance.onstart = () => setIsExaminerSpeaking(true);
      utterance.onend = () => setIsExaminerSpeaking(false);
      utterance.onerror = () => setIsExaminerSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [isMuted]
  );

  const stopRecording = useCallback(() => {
    if (speakTimerRef.current) {
      clearInterval(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (!currentQuestion) return;
    setError(null);

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setIsExaminerSpeaking(false);
    }

    // If coming out of prep, capture actual prep duration
    if (prepTimerRef.current) {
      clearInterval(prepTimerRef.current);
      prepTimerRef.current = null;
    }
    if (prepStartedMsRef.current !== null) {
      prepDurationSecRef.current = Number(
        ((Date.now() - prepStartedMsRef.current) / 1000).toFixed(1)
      );
      prepStartedMsRef.current = null;
    }

    try {
      let stream = streamRef.current;
      if (!stream || stream.getAudioTracks().every((t) => t.readyState === "ended")) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
      }

      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onmute = () => {
          disconnectEventsRef.current.push({
            type: "track_muted",
            timestamp: new Date().toISOString(),
          });
        };
        audioTrack.onended = () => {
          disconnectEventsRef.current.push({
            type: "track_ended",
            timestamp: new Date().toISOString(),
          });
        };
      }

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      const qSnapshot = currentQuestion;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (speakTimerRef.current) {
          clearInterval(speakTimerRef.current);
          speakTimerRef.current = null;
        }
        const endedAt = new Date().toISOString();
        const elapsedSec = Math.max(
          0.5,
          Number(((Date.now() - speakStartMsRef.current) / 1000).toFixed(1))
        );
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        setPhase("uploading");
        try {
          await uploadSpeakingAnswer(sessionId, {
            file: blob,
            filename: `part${qSnapshot.part}-q${qSnapshot.order_index}.webm`,
            question_id: qSnapshot.id,
            part: qSnapshot.part,
            started_at: startedAtRef.current,
            ended_at: endedAt,
            prep_duration_sec: prepDurationSecRef.current,
            speaking_duration_sec: elapsedSec,
            replay_count: replayCountRef.current,
            disconnect_events: disconnectEventsRef.current,
          });
          setAnsweredIds((prev) => new Set(prev).add(qSnapshot.id));
          setPhase("uploaded");
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to upload audio answer. Please try recording again."
          );
          setPhase("ready");
        }
      };

      startedAtRef.current = new Date().toISOString();
      speakStartMsRef.current = Date.now();
      recorderRef.current = recorder;
      recorder.start(250);
      setSpeakingElapsed(0);
      setPhase("recording");

      const maxSec = qSnapshot.max_speaking_seconds || (qSnapshot.part === 2 ? 120 : 45);
      speakTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - speakStartMsRef.current) / 1000);
        setSpeakingElapsed(secs);
        if (secs >= maxSec) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not access microphone for recording."
      );
      setPhase("ready");
    }
  }, [currentQuestion, sessionId, stopRecording]);

  // Initialize each question when currentIdx changes
  useEffect(() => {
    if (!currentQuestion || isProcessingSubmit) return;
    clearTimers();
    setError(null);
    setSpeakingElapsed(0);
    replayCountRef.current = 0;
    setReplayCount(0);
    prepDurationSecRef.current = 0;
    prepStartedMsRef.current = null;
    disconnectEventsRef.current = [];

    const alreadyAnswered = answeredIds.has(currentQuestion.id);
    if (alreadyAnswered) {
      setPhase("uploaded");
      return;
    }

    speakPrompt(currentQuestion, false);

    if (currentQuestion.prep_seconds > 0) {
      setPhase("prep");
      setPrepRemaining(currentQuestion.prep_seconds);
      prepStartedMsRef.current = Date.now();
      prepTimerRef.current = setInterval(() => {
        setPrepRemaining((prev) => {
          if (prev <= 1) {
            if (prepTimerRef.current) {
              clearInterval(prepTimerRef.current);
              prepTimerRef.current = null;
            }
            void startRecording();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      setPhase("ready");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx, isProcessingSubmit]);

  const handleFinishAndSubmit = async () => {
    setError(null);
    clearTimers();
    stopStream();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    setIsProcessingSubmit(true);
    setProcessingStatus("PREPROCESSING");
    try {
      const res = await submitSpeakingSession(sessionId, false);
      setProcessingStatus(res.session.status);
      if (
        res.session.status === "COMPLETED" ||
        res.session.status === "MANUAL_REVIEW" ||
        res.result
      ) {
        onCompleted(res);
      }
    } catch (err) {
      setIsProcessingSubmit(false);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to submit speaking session."
      );
    }
  };

  if (isProcessingSubmit) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <Loader2 className="mx-auto h-10 w-10 animate-spin text-rose-600" />
        <h2 className="mt-4 text-xl font-bold text-slate-900">
          Evaluating Your Speaking Performance
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Running audio quality verification, speech-to-text alignment, fluency
          metrics, pronunciation assessment, and 4-criteria rubric scoring...
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700">
          <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
          <span>Pipeline Stage: {processingStatus.replace(/_/g, " ")}</span>
        </div>
      </div>
    );
  }

  if (!currentQuestion) return null;

  const isLastQuestion = currentIdx === orderedQuestions.length - 1;
  const maxSpeakSec =
    currentQuestion.max_speaking_seconds ||
    (currentQuestion.part === 2 ? 120 : 45);
  const progressPct = Math.round(
    (answeredIds.size / Math.max(1, orderedQuestions.length)) * 100
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Part 1 / 2 / 3 Stepper */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {([1, 2, 3] as const).map((partNum) => {
              const partQs = orderedQuestions.filter((q) => q.part === partNum);
              const doneInPart = partQs.filter((q) =>
                answeredIds.has(q.id)
              ).length;
              const isActive = currentQuestion.part === partNum;
              return (
                <div
                  key={partNum}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? "border-slate-900 bg-slate-900 text-white"
                      : doneInPart === partQs.length && partQs.length > 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  }`}
                >
                  <span>Part {partNum}</span>
                  <span className="opacity-75">
                    {doneInPart}/{partQs.length}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-3 text-xs font-medium text-slate-500">
            <span>
              Question {currentIdx + 1} of {orderedQuestions.length}
            </span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-rose-600 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* AI Interviewer Panel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-full ${
                isExaminerSpeaking
                  ? "bg-rose-100 text-rose-700 ring-4 ring-rose-50"
                  : "bg-slate-900 text-white"
              }`}
            >
              <Volume2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                AI IELTS Examiner — Part {currentQuestion.part}
                {currentQuestion.is_follow_up ? " (Follow-up)" : ""}
              </p>
              <p className="text-xs text-slate-500">
                {isExaminerSpeaking
                  ? "Reading question aloud..."
                  : "Exam mode active (scores hidden until completion)"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => speakPrompt(currentQuestion, true)}
              disabled={phase === "recording" || phase === "uploading"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Replay ({replayCount})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsMuted((prev) => {
                  const next = !prev;
                  if (
                    next &&
                    typeof window !== "undefined" &&
                    "speechSynthesis" in window
                  ) {
                    window.speechSynthesis.cancel();
                    setIsExaminerSpeaking(false);
                  }
                  return next;
                });
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title={isMuted ? "Unmute Examiner" : "Mute Examiner"}
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-600" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Question Prompt */}
        <div className="mt-5 space-y-4">
          <p className="text-lg font-semibold leading-relaxed text-slate-900">
            {currentQuestion.prompt_text}
          </p>

          {/* Part 2 Cue Card */}
          {currentQuestion.part === 2 &&
            (currentQuestion.cue_card_title ||
              currentQuestion.cue_card_bullets.length > 0) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                  Part 2 Cue Card
                </p>
                {currentQuestion.cue_card_title && (
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">
                    {currentQuestion.cue_card_title}
                  </h3>
                )}
                {currentQuestion.cue_card_bullets.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-medium text-slate-600">
                      You should say:
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-800">
                      {currentQuestion.cue_card_bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
        </div>

        {/* Interactive Recording Controls */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5">
          {phase === "prep" && (
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-100 font-mono text-base font-bold text-amber-800">
                  {formatClock(prepRemaining)}
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Preparation Time (1 Minute)
                  </p>
                  <p className="text-xs text-slate-600">
                    Organize your ideas. Recording will start automatically when
                    the timer ends.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void startRecording()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700"
              >
                <SkipForward className="h-4 w-4" />
                <span>Skip Prep &amp; Start Speaking</span>
              </button>
            </div>
          )}

          {phase === "ready" && (
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Ready to Record Your Answer
                </p>
                <p className="text-xs text-slate-500">
                  Max speaking time: {formatClock(maxSpeakSec)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void startRecording()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700"
              >
                <Mic className="h-4 w-4" />
                <span>Start Recording</span>
              </button>
            </div>
          )}

          {phase === "recording" && (
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div className="flex items-center gap-3">
                <span className="flex h-3.5 w-3.5 animate-pulse rounded-full bg-rose-600" />
                <div>
                  <p className="text-sm font-semibold text-rose-700">
                    Recording in Progress...
                  </p>
                  <p className="inline-flex items-center gap-1 font-mono text-xs text-slate-600">
                    <Clock className="h-3.5 w-3.5" />
                    {formatClock(speakingElapsed)} / {formatClock(maxSpeakSec)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
              >
                <Square className="h-4 w-4 fill-current" />
                <span>Stop &amp; Save Answer</span>
              </button>
            </div>
          )}

          {phase === "uploading" && (
            <div className="flex items-center justify-center gap-2.5 py-2 text-sm font-medium text-slate-700">
              <Loader2 className="h-4 w-4 animate-spin text-rose-600" />
              <span>Uploading audio answer...</span>
            </div>
          )}

          {phase === "uploaded" && (
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <div className="flex items-center gap-2.5 text-emerald-700">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">
                    Answer Recorded &amp; Saved
                  </p>
                  <p className="text-xs text-emerald-700/80">
                    Proceed to the next question or finish when ready.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!isLastQuestion ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => i + 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
                  >
                    <span>Next Question</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleFinishAndSubmit()}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700"
                  >
                    <Send className="h-4 w-4" />
                    <span>Finish &amp; Submit Speaking Test</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer escape hatch if user wants to submit after answering at least 1 question */}
        {answeredIds.size > 0 && !isLastQuestion && phase !== "recording" && phase !== "uploading" && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => void handleFinishAndSubmit()}
              className="text-xs font-medium text-slate-500 underline hover:text-slate-800"
            >
              Finish early &amp; submit ({answeredIds.size}/{orderedQuestions.length} recorded)
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
