"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GripHorizontal, GripVertical } from "lucide-react";

interface ResizableReadingSplitProps {
  passage: React.ReactNode;
  questions: React.ReactNode;
}

const DESKTOP_STORAGE_KEY = "ielts.reading.split.desktop.v1";
const MOBILE_STORAGE_KEY = "ielts.reading.split.mobile.v1";
const DEFAULT_DESKTOP_RATIO = 58;
const DEFAULT_MOBILE_RATIO = 50;

export function ResizableReadingSplit({
  passage,
  questions,
}: ResizableReadingSplitProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isDesktop, setIsDesktop] = useState(true);
  const [desktopRatio, setDesktopRatio] = useState(DEFAULT_DESKTOP_RATIO);
  const [mobileRatio, setMobileRatio] = useState(DEFAULT_MOBILE_RATIO);
  const [dragging, setDragging] = useState(false);

  // Track breakpoint (lg = 1024px)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Hydrate saved ratios
  useEffect(() => {
    try {
      const savedDesktop = Number(localStorage.getItem(DESKTOP_STORAGE_KEY));
      if (Number.isFinite(savedDesktop) && savedDesktop >= 30 && savedDesktop <= 75) {
        setDesktopRatio(savedDesktop);
      }
      const savedMobile = Number(localStorage.getItem(MOBILE_STORAGE_KEY));
      if (Number.isFinite(savedMobile) && savedMobile >= 20 && savedMobile <= 80) {
        setMobileRatio(savedMobile);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistRatio = useCallback((desktop: boolean, next: number) => {
    try {
      localStorage.setItem(
        desktop ? DESKTOP_STORAGE_KEY : MOBILE_STORAGE_KEY,
        String(Math.round(next))
      );
    } catch {
      // ignore
    }
  }, []);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (isDesktop) {
        if (rect.width <= 0) return;
        const pct = ((clientX - rect.left) / rect.width) * 100;
        const clamped = Math.max(30, Math.min(75, pct));
        setDesktopRatio(clamped);
        persistRatio(true, clamped);
      } else {
        if (rect.height <= 0) return;
        const pct = ((clientY - rect.top) / rect.height) * 100;
        const clamped = Math.max(20, Math.min(80, pct));
        setMobileRatio(clamped);
        persistRatio(false, clamped);
      }
    },
    [isDesktop, persistRatio]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Do not start dragging if user tapped one of the quick preset buttons
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.preventDefault();
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setDragging(false);
  };

  const applyMobilePreset = (pct: number) => {
    setMobileRatio(pct);
    persistRatio(false, pct);
  };

  const activeRatio = isDesktop ? desktopRatio : mobileRatio;

  return (
    <div
      ref={containerRef}
      className={`flex flex-col overflow-hidden h-[calc(100dvh-7.5rem)] min-h-[460px] lg:h-[calc(100vh-10rem)] lg:min-h-[540px] lg:flex-row ${
        dragging ? "select-none" : ""
      }`}
    >
      {/* Top (mobile) / Left (desktop) Pane: Reading Passage */}
      <div
        style={
          isDesktop
            ? { width: `${activeRatio}%`, height: "100%" }
            : { height: `${activeRatio}%`, width: "100%" }
        }
        className="min-h-0 min-w-0 shrink-0"
      >
        {passage}
      </div>

      {/* Draggable Splitter Handle */}
      {isDesktop ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Kéo để thay đổi kích thước khung bài đọc và câu hỏi"
          title="Kéo sang trái/phải để đổi tỷ lệ (nhấp đúp để đặt lại)"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => {
            setDesktopRatio(DEFAULT_DESKTOP_RATIO);
            persistRatio(true, DEFAULT_DESKTOP_RATIO);
          }}
          className="group flex w-4 shrink-0 cursor-col-resize touch-none select-none items-center justify-center"
        >
          <div
            className={`flex h-14 w-2.5 items-center justify-center rounded-full transition ${
              dragging
                ? "bg-indigo-600 text-white shadow"
                : "bg-slate-200/90 text-slate-500 group-hover:bg-indigo-500 group-hover:text-white"
            }`}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </div>
        </div>
      ) : (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Kéo lên hoặc xuống để thay đổi kích thước khung bài đọc và câu hỏi"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => applyMobilePreset(DEFAULT_MOBILE_RATIO)}
          className={`my-1.5 flex shrink-0 cursor-row-resize touch-none select-none items-center justify-between gap-2 rounded-xl border px-3 py-1.5 transition ${
            dragging
              ? "border-indigo-400 bg-indigo-50 shadow-sm"
              : "border-slate-200 bg-slate-100/90 active:bg-indigo-50"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <GripHorizontal
              className={`h-4 w-4 ${
                dragging ? "text-indigo-600" : "text-slate-400"
              }`}
            />
            <span>Kéo để chia tỷ lệ</span>
          </div>

          <div className="flex items-center gap-1">
            {[
              { label: "Bài đọc", pct: 72 },
              { label: "50/50", pct: 50 },
              { label: "Câu hỏi", pct: 28 },
            ].map((preset) => {
              const isActive = Math.abs(mobileRatio - preset.pct) <= 4;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyMobilePreset(preset.pct)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    isActive
                      ? "bg-indigo-600 text-white"
                      : "bg-white text-slate-600 hover:bg-slate-200/70"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom (mobile) / Right (desktop) Pane: Questions */}
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-0.5">
        {questions}
      </div>
    </div>
  );
}
