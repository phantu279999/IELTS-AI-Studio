"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Eraser,
  Eye,
  EyeOff,
  Languages,
  Loader2,
  MessageSquarePlus,
  Sparkles,
  StickyNote,
  Trash2,
  Underline,
  X,
} from "lucide-react";
import type { QuestionItem } from "@/types/ielts";
import { useAuth } from "@/contexts/AuthContext";
import { decks, failure, type Entry } from "@/lib/decks";
import { SaveSelection } from "@/components/vocab/Capture";
import { Listen, useVoice } from "@/components/vocab/Speech";
import {
  applyActionToAnnotations,
  coalesceAnnotations,
  COLOR_KEYS,
  COLOR_META,
  getOffsetInParagraph,
  type PassageAnnotation,
  type RangeAction,
} from "@/components/exam/ReadingPassageAnnotator";

interface QuestionListProps {
  sessionId?: string;
  questions: QuestionItem[];
  answers: Record<string, string>;
  disabled?: boolean;
  onChange: (questionId: string, value: string) => void;
}

interface SelectionDraft {
  ranges: Array<{ paraIndex: number; start: number; end: number }>;
  text: string;
  rect: { top: number; left: number };
}

interface ActivePopover {
  annotation: PassageAnnotation;
  rect: { top: number; left: number };
}

const TFNG_OPTIONS = ["TRUE", "FALSE", "NOT GIVEN"];
const STORAGE_PREFIX = "ielts.questions.annotations.v1.";

function formatWordLimitHint(q: QuestionItem): string | null {
  if (q.max_words && q.max_numbers) {
    return `Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""} AND/OR ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""}.`;
  }
  if (q.max_words) {
    return `Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""}.`;
  }
  if (q.max_numbers) {
    return `Write NO MORE THAN ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""}.`;
  }
  return null;
}

export function QuestionList({
  sessionId,
  questions,
  answers,
  disabled = false,
  onChange,
}: QuestionListProps) {
  const sorted = useMemo(
    () => [...questions].sort((a, b) => a.question_number - b.question_number),
    [questions]
  );

  const answeredCount = sorted.filter((q) => {
    const qKey = q.question_id || q.id;
    return (answers[qKey] ?? "").trim().length > 0;
  }).length;

  const storageKey = sessionId ? `${STORAGE_PREFIX}${sessionId}` : null;
  const { user } = useAuth();
  const { voice } = useVoice();

  const [annotations, setAnnotations] = useState<PassageAnnotation[]>([]);
  const [showMarks, setShowMarks] = useState(true);
  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(
    null
  );
  const [activePopover, setActivePopover] = useState<ActivePopover | null>(
    null
  );
  const [noteInputOpen, setNoteInputOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [lookupState, setLookupState] = useState<{
    text: string;
    context: string;
    loading: boolean;
    aiLoading: boolean;
    error: string | null;
    entry: (Entry & { source?: string }) | null;
  } | null>(null);
  const [flashcardDraft, setFlashcardDraft] = useState<{
    entry: Entry;
    context: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    hydratedRef.current = false;
    if (!storageKey) {
      setAnnotations([]);
      hydratedRef.current = true;
      return;
    }
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setAnnotations(parsed);
      } else {
        setAnnotations([]);
      }
    } catch {
      setAnnotations([]);
    }
    setSelectionDraft(null);
    setActivePopover(null);
    hydratedRef.current = true;
  }, [storageKey]);

  useEffect(() => {
    if (!hydratedRef.current || !storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(annotations));
    } catch {
      // ignore quota errors
    }
  }, [annotations, storageKey]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest("[data-q-popover='true']")) return;
      if (el.closest("[data-q-ann-id]")) return;
      setActivePopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectionDraft(null);
        setActivePopover(null);
        setNoteInputOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const applySelectionAction = useCallback(
    (action: RangeAction) => {
      if (!selectionDraft || selectionDraft.ranges.length === 0) return;
      const next = applyActionToAnnotations(
        annotations,
        selectionDraft.ranges,
        action
      );
      setAnnotations(next);
      window.getSelection()?.removeAllRanges();
      setSelectionDraft(null);
      setNoteInputOpen(false);
      setNoteText("");
    },
    [annotations, selectionDraft]
  );

  const capturePromptSelection = useCallback(() => {
    if (disabled) return;
    const sel = window.getSelection();
    const root = containerRef.current;
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !root) {
      setSelectionDraft(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;

    const selectedText = sel.toString().trim();
    if (!selectedText) {
      setSelectionDraft(null);
      return;
    }

    const promptEls = Array.from(
      root.querySelectorAll<HTMLElement>("[data-q-prompt-index]")
    );
    const extracted: Array<{ paraIndex: number; start: number; end: number }> =
      [];

    for (const pEl of promptEls) {
      if (!range.intersectsNode(pEl)) continue;
      const qIdx = Number(pEl.dataset.qPromptIndex);
      const promptLen = (sorted[qIdx]?.prompt || "").length;
      if (promptLen === 0) continue;

      const startInPrompt = pEl.contains(range.startContainer)
        ? getOffsetInParagraph(pEl, range.startContainer, range.startOffset)
        : 0;
      const endInPrompt = pEl.contains(range.endContainer)
        ? getOffsetInParagraph(pEl, range.endContainer, range.endOffset)
        : promptLen;

      const clampedStart = Math.max(0, Math.min(promptLen, startInPrompt));
      const clampedEnd = Math.max(0, Math.min(promptLen, endInPrompt));
      if (clampedEnd > clampedStart) {
        extracted.push({
          paraIndex: qIdx,
          start: clampedStart,
          end: clampedEnd,
        });
      }
    }

    if (extracted.length === 0) {
      setSelectionDraft(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const left = Math.max(
      145,
      Math.min(window.innerWidth - 165, rect.left + rect.width / 2)
    );
    const top = Math.max(70, rect.top - 10);

    setActivePopover(null);
    setNoteInputOpen(false);
    setNoteText("");
    setSelectionDraft({
      ranges: extracted,
      text: selectedText,
      rect: { top, left },
    });
  }, [disabled, sorted]);

  const runLookup = useCallback(async (rawText: string, context: string) => {
    const cleaned = rawText.trim().slice(0, 1000);
    if (!cleaned) return;
    setSelectionDraft(null);
    setActivePopover(null);
    setNoteInputOpen(false);
    window.getSelection()?.removeAllRanges();
    setLookupState({
      text: cleaned,
      context,
      loading: true,
      aiLoading: false,
      error: null,
      entry: null,
    });
    try {
      const res = await decks.lookup(cleaned, context);
      setLookupState((prev) =>
        prev && prev.text === cleaned
          ? { ...prev, loading: false, entry: res }
          : prev
      );
    } catch (err) {
      setLookupState((prev) =>
        prev && prev.text === cleaned
          ? { ...prev, loading: false, error: failure(err) }
          : prev
      );
    }
  }, []);

  const runAiContextLookup = useCallback(async () => {
    if (!lookupState || !user) return;
    const word = lookupState.text.slice(0, 128);
    setLookupState((prev) =>
      prev ? { ...prev, aiLoading: true, error: null } : null
    );
    try {
      const res = await decks.generate([word], true, lookupState.context);
      const info = res.entries[0];
      setLookupState((prev) => {
        if (!prev) return null;
        if (!info) {
          return {
            ...prev,
            aiLoading: false,
            error: "AI chưa trả về dữ liệu cho cụm từ này.",
          };
        }
        return {
          ...prev,
          aiLoading: false,
          entry: { ...(prev.entry || { word }), ...info, source: "ai" },
        };
      });
    } catch (err) {
      setLookupState((prev) =>
        prev ? { ...prev, aiLoading: false, error: failure(err) } : null
      );
    }
  }, [lookupState, user]);

  const openFlashcardSave = useCallback((entry: Entry, context: string) => {
    const trimmedWord = entry.word.trim().slice(0, 128);
    if (!trimmedWord) return;
    setSelectionDraft(null);
    setActivePopover(null);
    window.getSelection()?.removeAllRanges();
    setFlashcardDraft({
      entry: { ...entry, word: trimmedWord },
      context,
    });
  }, []);

  const handleAnnotationClick = (
    ann: PassageAnnotation,
    e: React.MouseEvent<HTMLElement>
  ) => {
    if (disabled) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    e.stopPropagation();

    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(
      145,
      Math.min(window.innerWidth - 165, rect.left + rect.width / 2)
    );
    const top = Math.max(70, rect.top - 10);

    setSelectionDraft(null);
    setNoteInputOpen(false);
    setNoteText(ann.note || "");
    setActivePopover({ annotation: ann, rect: { top, left } });
  };

  const updateSingleAnnotation = (
    id: string,
    patch: Partial<PassageAnnotation>
  ) => {
    const next = coalesceAnnotations(
      annotations.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );
    setAnnotations(next);
    const updated = next.find((a) => a.id === id);
    if (updated) {
      setActivePopover((prev) =>
        prev ? { ...prev, annotation: updated } : null
      );
    } else {
      setActivePopover(null);
    }
  };

  const removeSingleAnnotation = (id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (activePopover?.annotation.id === id) setActivePopover(null);
  };

  const renderAnnotatedPrompt = (promptText: string, qIdx: number) => {
    if (!showMarks) return promptText;
    const promptAnns = annotations
      .filter((a) => a.paraIndex === qIdx)
      .sort((a, b) => a.start - b.start);
    if (promptAnns.length === 0) return promptText;

    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    for (const ann of promptAnns) {
      const start = Math.max(cursor, Math.min(promptText.length, ann.start));
      const end = Math.max(start, Math.min(promptText.length, ann.end));
      if (start > cursor) {
        nodes.push(promptText.slice(cursor, start));
      }
      if (end > start) {
        const bgClass = ann.color ? COLOR_META[ann.color].markClass : "";
        const underlineClass = ann.underline
          ? "underline decoration-indigo-600 decoration-2 underline-offset-4"
          : "";
        nodes.push(
          <mark
            key={ann.id}
            data-q-ann-id={ann.id}
            title={
              ann.note
                ? `Ghi chú: ${ann.note}`
                : "Nhấn để chỉnh sửa hoặc xóa đánh dấu"
            }
            onClick={(e) => handleAnnotationClick(ann, e)}
            className={`cursor-pointer rounded-[3px] px-0.5 transition ${bgClass} ${underlineClass} ${
              !ann.color ? "bg-transparent text-inherit" : ""
            }`}
          >
            {promptText.slice(start, end)}
            {ann.note && (
              <span
                data-ignore-offset="true"
                className="ml-0.5 inline-flex select-none align-super text-indigo-700"
                aria-label="Có ghi chú"
              >
                <StickyNote className="inline h-3 w-3" />
              </span>
            )}
          </mark>
        );
      }
      cursor = end;
    }

    if (cursor < promptText.length) {
      nodes.push(promptText.slice(cursor));
    }
    return nodes;
  };

  return (
    <div ref={containerRef} className="space-y-4">
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Questions ({answeredCount} / {sorted.length} answered)
          </span>
          <div className="flex items-center gap-2">
            {annotations.length > 0 && (
              <>
                <button
                  type="button"
                  title={
                    showMarks
                      ? "Ẩn tạm đánh dấu câu hỏi"
                      : "Hiện lại đánh dấu câu hỏi"
                  }
                  onClick={() => setShowMarks((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                >
                  {showMarks ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                  <span>{annotations.length}</span>
                </button>
                {!disabled && (
                  <button
                    type="button"
                    title="Xóa tất cả đánh dấu trong câu hỏi"
                    onClick={() => {
                      setAnnotations([]);
                      setActivePopover(null);
                    }}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
            <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{
                  width:
                    sorted.length > 0
                      ? `${Math.round((answeredCount / sorted.length) * 100)}%`
                      : "0%",
                }}
              />
            </div>
          </div>
        </div>
        {!disabled && (
          <p className="text-[11px] font-normal text-slate-400">
            Bôi đen tiêu đề câu hỏi để tô màu, gạch chân keyword, tra từ hoặc lưu
            Flashcard.
          </p>
        )}
      </div>

      {/* Inline Dictionary & Translation Panel for Questions */}
      {lookupState && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-sm shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  <Languages className="h-3 w-3" />
                  Tra từ &amp; Dịch
                </span>
                {lookupState.entry?.ipa && (
                  <span className="font-mono text-xs text-slate-600">
                    {lookupState.entry.ipa}
                  </span>
                )}
                {lookupState.entry?.part_of_speech && (
                  <span className="rounded bg-white px-1.5 py-0.5 text-[11px] italic text-slate-600">
                    {lookupState.entry.part_of_speech}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900 break-words">
                  {lookupState.text}
                </p>
                {lookupState.text.length <= 200 && (
                  <Listen text={lookupState.text} voice={voice} label="Nghe" />
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Đóng khung tra từ"
              onClick={() => setLookupState(null)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {lookupState.loading ? (
            <div className="mt-2 flex items-center gap-2 text-xs text-indigo-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Đang tra từ và dịch...</span>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              {lookupState.error && (
                <p className="text-xs text-rose-700">{lookupState.error}</p>
              )}
              {lookupState.entry?.meaning_vi && (
                <p className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-900">
                  {lookupState.entry.meaning_vi}
                </p>
              )}
              {lookupState.entry?.definition && (
                <p className="text-xs leading-relaxed text-slate-700">
                  <strong className="text-slate-800">Định nghĩa:</strong>{" "}
                  {lookupState.entry.definition}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {user && (
                  <>
                    <button
                      type="button"
                      disabled={lookupState.aiLoading}
                      onClick={() => void runAiContextLookup()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {lookupState.aiLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>AI tra theo ngữ cảnh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openFlashcardSave(
                          lookupState.entry || { word: lookupState.text },
                          lookupState.context
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>Lưu thành Flashcard</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {sorted.map((q, qIdx) => {
        const qKey = q.question_id || q.id;
        const currentValue = answers[qKey] ?? "";
        const hint = q.instruction || formatWordLimitHint(q);

        return (
          <div
            key={qKey}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300"
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold transition ${
                  currentValue.trim().length > 0
                    ? "bg-indigo-600 text-white"
                    : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                }`}
              >
                {q.question_number}
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    data-q-prompt-index={qIdx}
                    onMouseUp={capturePromptSelection}
                    onTouchEnd={capturePromptSelection}
                    className="select-text text-sm font-medium leading-relaxed text-slate-900"
                  >
                    {renderAnnotatedPrompt(q.prompt, qIdx)}
                  </p>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {q.question_type.replace("_", " ")}
                  </span>
                </div>

                {hint && (
                  <p className="text-xs font-medium text-amber-700">{hint}</p>
                )}

                {q.question_type === "tfng" ? (
                  <div className="flex flex-wrap gap-2">
                    {TFNG_OPTIONS.map((opt) => {
                      const selected =
                        currentValue.toUpperCase() === opt.toUpperCase();
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={disabled}
                          onClick={() => onChange(qKey, opt)}
                          className={`rounded-lg border px-3.5 py-2 text-xs font-semibold tracking-wide transition ${
                            selected
                              ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                              : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40"
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : q.question_type === "mcq" &&
                  q.options &&
                  q.options.length > 0 ? (
                  <div className="space-y-2">
                    {q.options.map((opt, idx) => {
                      const prefixMatch = opt
                        .trim()
                        .match(/^([A-Z])\s*[.):]\s*/i);
                      const letter = prefixMatch
                        ? prefixMatch[1].toUpperCase()
                        : String.fromCharCode(65 + idx);
                      const isMatch =
                        currentValue.toUpperCase() === letter ||
                        currentValue === opt;
                      return (
                        <label
                          key={opt}
                          className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition ${
                            isMatch
                              ? "border-indigo-600 bg-indigo-50/60 font-medium text-indigo-950"
                              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/70"
                          } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          <input
                            type="radio"
                            name={`q-${qKey}`}
                            value={letter}
                            checked={isMatch}
                            disabled={disabled}
                            onChange={() => onChange(qKey, letter)}
                            className="h-4 w-4 accent-indigo-600"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <input
                      type="text"
                      value={currentValue}
                      disabled={disabled}
                      onChange={(e) => onChange(qKey, e.target.value)}
                      placeholder="Type your answer..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* Floating Selection Popover for Question Prompts */}
      {selectionDraft && !disabled && (
        <div
          data-q-popover="true"
          style={{
            position: "fixed",
            top: selectionDraft.rect.top,
            left: selectionDraft.rect.left,
            transform: "translate(-50%, -100%)",
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="z-50 rounded-xl border border-slate-200 bg-slate-900 p-2 text-white shadow-xl"
        >
          <div className="flex items-center gap-1">
            {COLOR_KEYS.map((color) => (
              <button
                key={color}
                type="button"
                title={COLOR_META[color].label}
                onClick={() => applySelectionAction({ type: "color", color })}
                className="flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-white/15"
              >
                <span
                  className={`h-4 w-4 rounded-full border ${COLOR_META[color].swatch}`}
                />
              </button>
            ))}

            <span className="mx-0.5 h-4 w-px bg-white/20" />

            <button
              type="button"
              title="Gạch chân"
              onClick={() => applySelectionAction({ type: "underline" })}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-100 transition hover:bg-white/15"
            >
              <Underline className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Thêm ghi chú"
              onClick={() => setNoteInputOpen((v) => !v)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                noteInputOpen
                  ? "bg-indigo-500 text-white"
                  : "text-slate-100 hover:bg-white/15"
              }`}
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Xóa đánh dấu vùng chọn"
              onClick={() => applySelectionAction({ type: "clear" })}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-300 transition hover:bg-rose-500/20"
            >
              <Eraser className="h-4 w-4" />
            </button>

            <span className="mx-0.5 h-4 w-px bg-white/20" />

            <button
              type="button"
              title="Tra từ & Dịch"
              onClick={() => {
                const first = selectionDraft.ranges[0];
                const ctx = first ? sorted[first.paraIndex]?.prompt || "" : "";
                void runLookup(selectionDraft.text, ctx);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-sky-200 transition hover:bg-white/15"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>Dịch</span>
            </button>

            {user && (
              <button
                type="button"
                title="Lưu thành Flashcard"
                onClick={() => {
                  const first = selectionDraft.ranges[0];
                  const ctx = first
                    ? sorted[first.paraIndex]?.prompt || ""
                    : "";
                  openFlashcardSave({ word: selectionDraft.text }, ctx);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-emerald-200 transition hover:bg-white/15"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Flashcard</span>
              </button>
            )}
          </div>

          {noteInputOpen && (
            <form
              className="mt-2 flex items-center gap-1.5 border-t border-white/15 pt-2"
              onMouseDown={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteText.trim()) return;
                applySelectionAction({
                  type: "note",
                  note: noteText.trim(),
                  defaultColor: "yellow",
                });
              }}
            >
              <input
                type="text"
                autoFocus
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Ghi chú keyword..."
                className="w-52 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Lưu
              </button>
            </form>
          )}
        </div>
      )}

      {/* Floating Edit Popover for Existing Highlight on Question Prompt */}
      {activePopover && !disabled && (
        <div
          data-q-popover="true"
          style={{
            position: "fixed",
            top: activePopover.rect.top,
            left: activePopover.rect.left,
            transform: "translate(-50%, -100%)",
          }}
          className="z-50 min-w-[230px] rounded-xl border border-slate-200 bg-slate-900 p-2.5 text-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              {COLOR_KEYS.map((color) => (
                <button
                  key={color}
                  type="button"
                  title={COLOR_META[color].label}
                  onClick={() =>
                    updateSingleAnnotation(activePopover.annotation.id, {
                      color:
                        activePopover.annotation.color === color ? null : color,
                    })
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                    activePopover.annotation.color === color
                      ? "bg-white/25 ring-1 ring-white"
                      : "hover:bg-white/15"
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full border ${COLOR_META[color].swatch}`}
                  />
                </button>
              ))}

              <span className="mx-0.5 h-4 w-px bg-white/20" />

              <button
                type="button"
                title="Bật / Tắt gạch chân"
                onClick={() =>
                  updateSingleAnnotation(activePopover.annotation.id, {
                    underline: !activePopover.annotation.underline,
                  })
                }
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  activePopover.annotation.underline
                    ? "bg-indigo-500 text-white"
                    : "text-slate-100 hover:bg-white/15"
                }`}
              >
                <Underline className="h-4 w-4" />
              </button>

              <button
                type="button"
                title="Sửa ghi chú"
                onClick={() => setNoteInputOpen((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  noteInputOpen || activePopover.annotation.note
                    ? "bg-indigo-500/80 text-white"
                    : "text-slate-100 hover:bg-white/15"
                }`}
              >
                <StickyNote className="h-4 w-4" />
              </button>

              <button
                type="button"
                title="Tra từ & Dịch đoạn này"
                onClick={() => {
                  const ann = activePopover.annotation;
                  const full = sorted[ann.paraIndex]?.prompt || "";
                  const text = full.slice(ann.start, ann.end);
                  void runLookup(text, full);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-sky-200 transition hover:bg-white/15"
              >
                <Languages className="h-4 w-4" />
              </button>

              {user && (
                <button
                  type="button"
                  title="Lưu thành Flashcard"
                  onClick={() => {
                    const ann = activePopover.annotation;
                    const full = sorted[ann.paraIndex]?.prompt || "";
                    const text = full.slice(ann.start, ann.end);
                    openFlashcardSave({ word: text, note: ann.note }, full);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-emerald-200 transition hover:bg-white/15"
                >
                  <BookmarkPlus className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              title="Xóa đánh dấu này"
              onClick={() =>
                removeSingleAnnotation(activePopover.annotation.id)
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-300 transition hover:bg-rose-500/20"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {activePopover.annotation.note && !noteInputOpen && (
            <p className="mt-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-slate-200">
              {activePopover.annotation.note}
            </p>
          )}

          {noteInputOpen && (
            <form
              className="mt-2 flex items-center gap-1.5 border-t border-white/15 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                updateSingleAnnotation(activePopover.annotation.id, {
                  note: noteText.trim() || undefined,
                });
                setNoteInputOpen(false);
              }}
            >
              <input
                type="text"
                autoFocus
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Nhập ghi chú..."
                className="w-48 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Lưu
              </button>
            </form>
          )}
        </div>
      )}

      {/* Save to Flashcard Dialog */}
      {flashcardDraft && (
        <SaveSelection
          entry={flashcardDraft.entry}
          context={flashcardDraft.context}
          close={() => setFlashcardDraft(null)}
        />
      )}
    </div>
  );
}
