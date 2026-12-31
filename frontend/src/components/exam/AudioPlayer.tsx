"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw, Square, Volume2, VolumeX } from "lucide-react";
import { API_BASE_URL } from "@/lib/api";

export function resolveAudioUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  try {
    const apiOrigin = new URL(API_BASE_URL).origin;
    return `${apiOrigin}${url.startsWith("/") ? url : `/${url}`}`;
  } catch {
    return url;
  }
}

interface AudioPlayerProps {
  audioUrl?: string | null;
  transcript?: string | null;
}

const SPEEDS = [0.75, 1, 1.25] as const;

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function AudioPlayer({ audioUrl, transcript }: AudioPlayerProps) {
  const resolvedAudioUrl = useMemo(() => resolveAudioUrl(audioUrl), [audioUrl]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [skipStep, setSkipStep] = useState<5 | 10>(5);
  const [audioError, setAudioError] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const hasSpeechSynthesis =
    typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || audioError) return;
    try {
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        el.playbackRate = speed;
        await el.play();
        setIsPlaying(true);
      }
    } catch {
      setAudioError(true);
      setIsPlaying(false);
    }
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  const handleSeek = (val: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = val;
    setCurrentTime(val);
  };

  const handleSkip = (deltaSeconds: number) => {
    if (!audioRef.current || audioError) return;
    const el = audioRef.current;
    const maxDur =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const rawNext = (el.currentTime || 0) + deltaSeconds;
    const clamped =
      maxDur > 0 ? Math.max(0, Math.min(maxDur, rawNext)) : Math.max(0, rawNext);
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const toggleReadAloud = () => {
    if (!hasSpeechSynthesis) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const text =
      transcript ||
      "Welcome to the IELTS Listening practice recording. Please answer the questions below carefully.";
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-GB";
    utterance.rate = speed;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {resolvedAudioUrl && (
        <audio
          ref={audioRef}
          src={resolvedAudioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration || 0);
            setAudioError(false);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => setIsPlaying(false)}
          onError={() => {
            setAudioError(true);
            setIsPlaying(false);
          }}
        />
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!resolvedAudioUrl || audioError}
            onClick={() => void togglePlay()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            aria-label={isPlaying ? "Pause audio" : "Play audio"}
          >
            {isPlaying ? (
              <Pause className="h-5 w-5" />
            ) : (
              <Play className="ml-0.5 h-5 w-5" />
            )}
          </button>

          <div>
            <p className="text-sm font-semibold text-slate-900">
              Listening Audio Track
            </p>
            <p className="text-xs text-slate-500">
              {audioError || !resolvedAudioUrl
                ? "Direct audio unavailable — use Read Transcript Aloud below"
                : `${formatTime(currentTime)} / ${formatTime(duration)}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Skip -5s/+5s or -10s/+10s */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              disabled={!resolvedAudioUrl || audioError}
              onClick={() => handleSkip(-skipStep)}
              title={`Tua lùi ${skipStep} giây`}
              className="inline-flex items-center gap-0.5 rounded-md bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RotateCcw className="h-3 w-3" />
              <span>-{skipStep}s</span>
            </button>
            <button
              type="button"
              disabled={!resolvedAudioUrl || audioError}
              onClick={() => handleSkip(skipStep)}
              title={`Tua nhanh ${skipStep} giây`}
              className="inline-flex items-center gap-0.5 rounded-md bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>+{skipStep}s</span>
              <RotateCw className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setSkipStep((s) => (s === 5 ? 10 : 5))}
              title="Đổi bước tua giữa 5 giây và 10 giây"
              className="rounded-md px-2 py-1 font-mono text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
            >
              {skipStep}s
            </button>
          </div>

          {/* Speed selector */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => handleSpeedChange(s)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  speed === s
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          {/* Web Speech API Fallback */}
          <button
            type="button"
            disabled={!hasSpeechSynthesis}
            onClick={toggleReadAloud}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              isSpeaking
                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isSpeaking ? (
              <>
                <Square className="h-3.5 w-3.5" />
                <span>Stop Reading</span>
              </>
            ) : (
              <>
                {hasSpeechSynthesis ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>Read Transcript Aloud</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Progress Scrubber */}
      <div className="mt-4 flex items-center gap-3">
        <span className="w-10 font-mono text-xs text-slate-500">
          {formatTime(currentTime)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.5}
          value={currentTime}
          disabled={!resolvedAudioUrl || audioError || duration === 0}
          onChange={(e) => handleSeek(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Audio progress"
        />
        <span className="w-10 text-right font-mono text-xs text-slate-500">
          {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}
