"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, Volume2 } from "lucide-react";
import { resolveMediaUrl } from "@/lib/api";
import type {
  PronunciationIssue,
  SpeakingEvidenceItem,
  WordTimestamp,
} from "@/types/ielts";

export interface SeekRequest {
  ms: number;
  nonce: number;
}

interface InteractiveTranscriptPlayerProps {
  audioUrl: string;
  words: WordTimestamp[];
  punctuatedTranscript: string;
  strengths: SpeakingEvidenceItem[];
  improvements: SpeakingEvidenceItem[];
  pronunciationIssues: PronunciationIssue[];
  seekRequest?: SeekRequest | null;
}

function formatMs(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function InteractiveTranscriptPlayer({
  audioUrl,
  words,
  punctuatedTranscript,
  strengths,
  improvements,
  pronunciationIssues,
  seekRequest,
}: InteractiveTranscriptPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [selectedNote, setSelectedNote] = useState<{
    title: string;
    detail: string;
    tone: "strength" | "pronunciation" | "improvement";
    timeMs: number;
  } | null>(null);

  const resolvedUrl = useMemo(() => resolveMediaUrl(audioUrl), [audioUrl]);

  const seekAndPlay = (ms: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, ms / 1000);
    setCurrentMs(ms);
    el.play()
      .then(() => setIsPlaying(true))
      .catch(() => {});
  };

  useEffect(() => {
    if (!seekRequest) return;
    seekAndPlay(seekRequest.ms);
  }, [seekRequest]);

  // Reset playback state when switching questions
  useEffect(() => {
    setIsPlaying(false);
    setCurrentMs(0);
    setDurationMs(0);
    setSelectedNote(null);
  }, [audioUrl]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    }
  };

  const classifyWord = (w: WordTimestamp) => {
    const pron = pronunciationIssues.find(
      (p) => w.start_ms < p.end_ms && w.end_ms > p.start_ms
    );
    if (pron) {
      return {
        kind: "pronunciation" as const,
        title: `Pronunciation: "${pron.word}" (${pron.expected_ipa})`,
        detail: `${pron.observed_issue} — ${pron.suggestion_vi}`,
      };
    }

    const imp = improvements.find(
      (i) => w.start_ms < i.end_ms && w.end_ms > i.start_ms
    );
    if (imp) {
      return {
        kind: "improvement" as const,
        title: `Improvement (${imp.criterion.replace(/_/g, " ")})`,
        detail: imp.explanation_vi,
      };
    }

    const str = strengths.find(
      (s) => w.start_ms < s.end_ms && w.end_ms > s.start_ms
    );
    if (str) {
      return {
        kind: "strength" as const,
        title: `Strength (${str.criterion.replace(/_/g, " ")})`,
        detail: str.explanation_vi,
      };
    }

    return { kind: "normal" as const, title: "", detail: "" };
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {/* Audio Controls */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        {resolvedUrl && (
          <audio
            ref={audioRef}
            src={resolvedUrl}
            preload="metadata"
            onLoadedMetadata={(e) =>
              setDurationMs((e.currentTarget.duration || 0) * 1000)
            }
            onTimeUpdate={(e) =>
              setCurrentMs(Math.round(e.currentTarget.currentTime * 1000))
            }
            onEnded={() => setIsPlaying(false)}
          />
        )}

        <button
          type="button"
          disabled={!resolvedUrl}
          onClick={togglePlay}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={isPlaying ? "Pause recording" : "Play recording"}
        >
          {isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="ml-0.5 h-4 w-4" />
          )}
        </button>

        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <span className="w-10 font-mono text-xs text-slate-600">
            {formatMs(currentMs)}
          </span>
          <input
            type="range"
            min={0}
            max={durationMs || 1000}
            step={100}
            value={Math.min(currentMs, durationMs || 1000)}
            disabled={!resolvedUrl || durationMs === 0}
            onChange={(e) => {
              const nextMs = Number(e.target.value);
              if (audioRef.current) {
                audioRef.current.currentTime = nextMs / 1000;
              }
              setCurrentMs(nextMs);
            }}
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-200 accent-slate-900 disabled:opacity-50"
            aria-label="Recording playback scrubber"
          />
          <span className="w-10 text-right font-mono text-xs text-slate-600">
            {formatMs(durationMs)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Strength
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Grammar / Lexical
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            Pronunciation
          </span>
        </div>
      </div>

      {/* Interactive Word-Level Transcript */}
      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider">
            <Volume2 className="h-3.5 w-3.5" />
            Interactive Transcript (Click any word to jump audio)
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 font-serif text-[15px] leading-8 text-slate-800">
          {words && words.length > 0 ? (
            <div className="flex flex-wrap gap-x-1 gap-y-1">
              {words.map((w, idx) => {
                const isActive =
                  currentMs >= w.start_ms && currentMs <= w.end_ms;
                const info = classifyWord(w);

                let style =
                  "hover:bg-slate-200/70 text-slate-800 border-b border-transparent";
                if (info.kind === "strength") {
                  style =
                    "bg-emerald-100/90 text-emerald-950 border-b-2 border-emerald-400 hover:bg-emerald-200";
                } else if (info.kind === "pronunciation") {
                  style =
                    "bg-rose-100/90 text-rose-950 border-b-2 border-rose-400 hover:bg-rose-200";
                } else if (info.kind === "improvement") {
                  style =
                    "bg-amber-100/90 text-amber-950 border-b-2 border-amber-400 hover:bg-amber-200";
                }

                return (
                  <button
                    key={`${w.start_ms}-${idx}`}
                    type="button"
                    onClick={() => {
                      seekAndPlay(w.start_ms);
                      if (info.kind !== "normal") {
                        setSelectedNote({
                          title: info.title,
                          detail: info.detail,
                          tone: info.kind,
                          timeMs: w.start_ms,
                        });
                      }
                    }}
                    className={`rounded px-1 py-0.5 transition ${style} ${
                      isActive ? "ring-2 ring-slate-900" : ""
                    }`}
                    title={`${formatMs(w.start_ms)} • confidence ${Math.round(
                      w.confidence * 100
                    )}%`}
                  >
                    {w.word}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="whitespace-pre-line">
              {punctuatedTranscript || "No transcript available."}
            </p>
          )}
        </div>
      </div>

      {/* Inline note for clicked highlighted word */}
      {selectedNote && (
        <div
          className={`rounded-xl border p-3.5 text-xs ${
            selectedNote.tone === "strength"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : selectedNote.tone === "pronunciation"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{selectedNote.title}</span>
            <span className="font-mono opacity-75">
              @ {formatMs(selectedNote.timeMs)}
            </span>
          </div>
          <p className="mt-1 leading-relaxed">{selectedNote.detail}</p>
        </div>
      )}
    </div>
  );
}
