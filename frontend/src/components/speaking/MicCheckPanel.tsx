"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Square,
  Volume2,
} from "lucide-react";
import { checkSpeakingMic } from "@/lib/api";
import type { AudioQualityMetrics } from "@/types/ielts";

interface MicCheckPanelProps {
  sessionId: string;
  testTitle: string;
  instructions?: string;
  onContinue: () => void;
}

const SAMPLE_SENTENCE =
  "Good morning. Today I am taking an IELTS Speaking practice test to evaluate my fluency, vocabulary, grammar, and pronunciation.";

export function MicCheckPanel({
  sessionId,
  testTitle,
  instructions,
  onContinue,
}: MicCheckPanelProps) {
  const [micReady, setMicReady] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [volumePct, setVolumePct] = useState(0);
  const [liveDb, setLiveDb] = useState(-60);
  const [isClipping, setIsClipping] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [quality, setQuality] = useState<AudioQualityMetrics | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  useEffect(() => {
    return () => {
      if (clipUrl) URL.revokeObjectURL(clipUrl);
    };
  }, [clipUrl]);

  const enableMicrophone = async () => {
    setMicError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setMicError(
        "Your browser does not support microphone capture (getUserMedia)."
      );
      return;
    }

    try {
      cleanupMedia();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const data = new Float32Array(analyser.fftSize);

      const tick = () => {
        analyser.getFloatTimeDomainData(data);
        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const v = Math.abs(data[i]);
          sumSq += v * v;
          if (v > peak) peak = v;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const db = rms > 0.00001 ? Math.max(-60, 20 * Math.log10(rms)) : -60;
        const pct = Math.min(100, Math.max(0, Math.round(((db + 60) / 60) * 100)));

        setLiveDb(Math.round(db));
        setVolumePct(pct);
        setIsClipping(peak >= 0.98);

        rafRef.current = requestAnimationFrame(tick);
      };

      tick();
      setMicReady(true);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? err.message
          : "Microphone access was denied. Please allow microphone permissions."
      );
      setMicReady(false);
    }
  };

  const startTestRecording = () => {
    if (!streamRef.current) return;
    setApiError(null);
    setQuality(null);
    if (clipUrl) {
      URL.revokeObjectURL(clipUrl);
      setClipUrl(null);
    }

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";

    const recorder = mimeType
      ? new MediaRecorder(streamRef.current, { mimeType })
      : new MediaRecorder(streamRef.current);

    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onstop = async () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      const blob = new Blob(chunksRef.current, {
        type: recorder.mimeType || "audio/webm",
      });
      const url = URL.createObjectURL(blob);
      setClipUrl(url);

      setChecking(true);
      try {
        const res = await checkSpeakingMic(sessionId, blob, "mic-check.webm");
        setQuality(res);
      } catch (err) {
        setApiError(
          err instanceof Error
            ? err.message
            : "Server mic quality check failed."
        );
      } finally {
        setChecking(false);
      }
    };

    recorderRef.current = recorder;
    recorder.start(250);
    setRecordSeconds(0);
    setIsRecording(true);
    timerRef.current = setInterval(() => {
      setRecordSeconds((prev) => prev + 1);
    }, 1000);
  };

  const stopTestRecording = () => {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    }
  };

  const handleProceed = () => {
    cleanupMedia();
    onContinue();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              <Mic className="h-3.5 w-3.5" />
              Step 1 — Pre-Test Microphone Check
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {testTitle}
            </h1>
            {instructions && (
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {instructions}
              </p>
            )}
          </div>
        </div>

        {/* Mic Activation + Live Meter */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                  micReady
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-200 text-slate-600"
                }`}
              >
                {micReady ? (
                  <Mic className="h-5 w-5" />
                ) : (
                  <MicOff className="h-5 w-5" />
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {micReady ? "Microphone Active" : "Enable Your Microphone"}
                </p>
                <p className="text-xs text-slate-500">
                  {micReady
                    ? `Live input level: ${liveDb} dBFS`
                    : "Grant browser microphone access to test your audio quality."}
                </p>
              </div>
            </div>

            {!micReady ? (
              <button
                type="button"
                onClick={() => void enableMicrophone()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                <Mic className="h-4 w-4" />
                <span>Enable Microphone</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {isClipping && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Clipping Detected
                  </span>
                )}
                <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">
                  {liveDb} dB
                </span>
              </div>
            )}
          </div>

          {micReady && (
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                <span>Realtime Volume Meter</span>
                <span>{volumePct}%</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-75 ${
                    isClipping
                      ? "bg-rose-500"
                      : volumePct > 75
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  }`}
                  style={{ width: `${volumePct}%` }}
                />
              </div>
            </div>
          )}

          {micError && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{micError}</span>
            </div>
          )}
        </div>

        {/* Sample Sentence & Test Recording */}
        <div className="mt-6 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Read this sentence aloud to test your mic
            </p>
            <p className="mt-2 font-serif text-base italic leading-relaxed text-slate-800">
              &ldquo;{SAMPLE_SENTENCE}&rdquo;
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isRecording ? (
              <button
                type="button"
                disabled={!micReady || checking}
                onClick={startTestRecording}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Mic className="h-4 w-4" />
                <span>Record Test Clip</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopTestRecording}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
              >
                <Square className="h-4 w-4 fill-current" />
                <span>Stop Recording ({recordSeconds}s)</span>
              </button>
            )}

            {checking && (
              <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing audio quality...
              </span>
            )}
          </div>

          {clipUrl && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Volume2 className="h-4 w-4" />
                <span>Playback Your Test Clip</span>
              </div>
              <audio controls src={clipUrl} className="w-full" />
            </div>
          )}

          {apiError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              {apiError}
            </div>
          )}

          {quality && (
            <div
              className={`rounded-xl border p-4 ${
                quality.is_acceptable && !quality.insufficient_audio_quality
                  ? "border-emerald-200 bg-emerald-50"
                  : "border-amber-200 bg-amber-50"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {quality.is_acceptable && !quality.insufficient_audio_quality ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                )}
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-slate-900">
                    {quality.is_acceptable && !quality.insufficient_audio_quality
                      ? "Audio quality looks good!"
                      : "Audio quality warning — pronunciation scoring may be affected"}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 sm:grid-cols-4">
                    <div>
                      <span className="text-slate-500">Duration:</span>{" "}
                      <strong>{quality.duration_sec.toFixed(1)}s</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">SNR:</span>{" "}
                      <strong>{quality.snr_db.toFixed(1)} dB</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Speech:</span>{" "}
                      <strong>{Math.round(quality.speech_ratio * 100)}%</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Clipping:</span>{" "}
                      <strong>
                        {(quality.clipping_ratio * 100).toFixed(1)}%
                      </strong>
                    </div>
                  </div>
                  {quality.warnings.length > 0 && (
                    <ul className="list-disc pl-4 text-xs text-amber-900">
                      {quality.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Action */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
          <p className="text-xs text-slate-500">
            During the test, the AI Examiner will read each question aloud. No
            scores are shown until you complete all parts.
          </p>
          <button
            type="button"
            onClick={handleProceed}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
          >
            <span>Enter Speaking Exam Room</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
