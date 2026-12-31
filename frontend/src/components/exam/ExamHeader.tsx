"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CloudUpload,
  Loader2,
  Lock,
  Send,
} from "lucide-react";

export type SaveState = "idle" | "saving" | "saved" | "error";

interface ExamHeaderProps {
  deadline?:string|null; serverNow?:string; mode?:string;
  title: string;
  subtitle?: string;
  durationMinutes: number;
  startedAt?: string | null;
  saveState: SaveState;
  isLocked: boolean;
  isSubmitting: boolean;
  submitLabel?: string;
  onSubmit: () => void;
}

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function ExamHeader({
  title,
  subtitle,
  durationMinutes,
  startedAt,deadline,serverNow,mode,
  saveState,
  isLocked,
  isSubmitting,
  submitLabel = "Submit Test",
  onSubmit,
}: ExamHeaderProps) {
  const [remainingSeconds,setRemainingSeconds]=useState(durationMinutes*60);
  useEffect(()=>{
    if(isLocked||!deadline)return;
    const base=performance.now();
    const total=Date.parse(deadline)-(serverNow?Date.parse(serverNow):Date.now());
    const tick=()=>setRemainingSeconds(Math.max(0,Math.ceil((total-(performance.now()-base))/1000)));
    tick();
    const timer=setInterval(tick,500);
    return ()=>clearInterval(timer);
  },[deadline,serverNow,isLocked]);
  const expired=!isLocked&&!!deadline&&remainingSeconds===0;
  useEffect(()=>{
    if(!expired)return;
    const t=setInterval(()=>{if(navigator.onLine)location.reload()},6000);
    return ()=>clearInterval(t);
  },[expired]);
  if(expired)return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-50"><section className="paper text-center"><h2 className="text-2xl font-bold">Đã hết giờ</h2><p>Máy chủ đang nộp bản đã lưu trước hạn. Kết nối mạng để xem kết quả.</p><button className="action mt-3" onClick={()=>location.reload()}>Xem kết quả</button></section></div>;
  const isLowTime = !!deadline && !isLocked && remainingSeconds <= 300;

  return (
    <div className="sticky top-0 z-30 -mx-4 border-b border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:-mx-6 sm:px-6 sm:py-3 lg:-mx-8 lg:px-8">
      {saveState==="error"&&!isLocked&&<p role="alert" className="mb-1 text-center text-xs text-amber-800">Chưa đồng bộ. Đang thử lưu lại khi có mạng.</p>}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <Link
            href="/"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 sm:h-9 sm:w-9"
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-lg">
              {title}
            </h1>
            {subtitle && (
              <p className="hidden truncate text-xs text-slate-500 sm:block">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          {/* Auto-save indicator */}
          {!isLocked && (
            <div className="hidden items-center gap-1.5 text-xs font-medium sm:flex">
              {saveState === "saving" && (
                <span className="inline-flex items-center gap-1.5 text-blue-600">
                  <CloudUpload className="h-3.5 w-3.5 animate-pulse" />
                  Đang lưu…
                </span>
              )}
              {saveState === "saved" && (
                <span className="inline-flex items-center gap-1.5 text-emerald-600">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã lưu
                </span>
              )}
              {saveState === "error" && (
                <span className="text-rose-600">Chưa lưu được bài</span>
              )}
            </div>
          )}

          {/* Countdown Timer */}
          <div
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-semibold sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-sm ${
              isLocked
                ? "border-slate-200 bg-slate-100 text-slate-600"
                : isLowTime
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : "border-slate-200 bg-slate-50 text-slate-800"
            }`}
          >
            {isLocked ? (
              <>
                <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>Đã khóa</span>
              </>
            ) : (
              <>
                <Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>{deadline?formatTimer(remainingSeconds):mode==="learn"?"Học":"Tự luyện"}</span>
              </>
            )}
          </div>

          {!isLocked && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60 sm:gap-2 sm:rounded-xl sm:px-4 sm:py-2 sm:text-sm"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline">Đang chấm…</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  <span className="sm:hidden">Nộp</span>
                  <span className="hidden sm:inline">{submitLabel}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
