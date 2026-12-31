"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  BookmarkPlus,
  Eraser,
  Eye,
  EyeOff,
  Highlighter,
  Languages,
  ListFilter,
  Loader2,
  MessageSquarePlus,
  MousePointer2,
  Redo2,
  Sparkles,
  StickyNote,
  Trash2,
  Underline,
  Undo2,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { decks, failure, type Entry } from "@/lib/decks";
import { SaveSelection } from "@/components/vocab/Capture";
import { Listen, useVoice } from "@/components/vocab/Speech";

export type HighlightColor = "yellow" | "green" | "blue" | "pink";
export type BrushMode = "select" | HighlightColor | "underline" | "eraser";

export interface PassageAnnotation {
  id: string;
  paraIndex: number;
  start: number;
  end: number;
  color?: HighlightColor | null;
  underline?: boolean;
  note?: string;
}

interface ReadingPassageAnnotatorProps {
  sessionId: string;
  title: string;
  content: string;
  readOnly?: boolean;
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

export const COLOR_META: Record<
  HighlightColor,
  {
    label: string;
    swatch: string;
    markClass: string;
    pillClass: string;
    shortcut: string;
  }
> = {
  yellow: {
    label: "Vàng (Keyword)",
    swatch: "bg-amber-300 border-amber-400",
    markClass: "bg-amber-200/85 text-slate-900",
    pillClass: "bg-amber-100 text-amber-900 border-amber-300",
    shortcut: "1",
  },
  green: {
    label: "Xanh lá (Ý chính)",
    swatch: "bg-emerald-300 border-emerald-400",
    markClass: "bg-emerald-200/80 text-slate-900",
    pillClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    shortcut: "2",
  },
  blue: {
    label: "Xanh dương (Số liệu / Tên)",
    swatch: "bg-sky-300 border-sky-400",
    markClass: "bg-sky-200/80 text-slate-900",
    pillClass: "bg-sky-100 text-sky-900 border-sky-300",
    shortcut: "3",
  },
  pink: {
    label: "Hồng (Lưu ý / Bẫy)",
    swatch: "bg-rose-300 border-rose-400",
    markClass: "bg-rose-200/80 text-slate-900",
    pillClass: "bg-rose-100 text-rose-900 border-rose-300",
    shortcut: "4",
  },
};

export const COLOR_KEYS: HighlightColor[] = ["yellow", "green", "blue", "pink"];
const STORAGE_PREFIX = "ielts.reading.annotations.v1.";

function makeId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getOffsetInParagraph(
  pEl: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number {
  const testRange = document.createRange();
  testRange.setStart(pEl, 0);
  testRange.setEnd(targetNode, targetOffset);

  const walker = document.createTreeWalker(pEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    const parentEl = current.parentElement;
    if (parentEl && parentEl.closest("[data-ignore-offset='true']")) {
      current = walker.nextNode();
      continue;
    }
    const textNode = current as Text;
    if (textNode === targetNode) {
      total += targetOffset;
      break;
    }
    const cmpStart = testRange.comparePoint(textNode, 0);
    if (cmpStart > 0) {
      break;
    }
    const cmpEnd = testRange.comparePoint(textNode, textNode.data.length);
    if (cmpEnd <= 0) {
      total += textNode.data.length;
    } else {
      break;
    }
    current = walker.nextNode();
  }
  return total;
}

export function coalesceAnnotations(
  list: PassageAnnotation[]
): PassageAnnotation[] {
  const sorted = [...list]
    .filter(
      (a) =>
        a.end > a.start &&
        (Boolean(a.color) || Boolean(a.underline) || Boolean(a.note?.trim()))
    )
    .sort((a, b) =>
      a.paraIndex !== b.paraIndex ? a.paraIndex - b.paraIndex : a.start - b.start
    );

  const merged: PassageAnnotation[] = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.paraIndex === item.paraIndex &&
      prev.end === item.start &&
      (prev.color ?? null) === (item.color ?? null) &&
      Boolean(prev.underline) === Boolean(item.underline) &&
      (prev.note || "") === (item.note || "") &&
      !prev.note
    ) {
      merged[merged.length - 1] = { ...prev, end: item.end };
    } else {
      merged.push(item);
    }
  }
  return merged;
}

export type RangeAction =
  | { type: "color"; color: HighlightColor }
  | { type: "underline" }
  | { type: "note"; note: string; defaultColor?: HighlightColor }
  | { type: "clear" };

export function applyActionToAnnotations(
  existing: PassageAnnotation[],
  ranges: Array<{ paraIndex: number; start: number; end: number }>,
  action: RangeAction
): PassageAnnotation[] {
  let current = [...existing];

  // For toggle underline: check if every selected sub-range is already underlined
  let shouldEnableUnderline = true;
  if (action.type === "underline") {
    let totalLen = 0;
    let underlinedLen = 0;
    for (const r of ranges) {
      totalLen += Math.max(0, r.end - r.start);
      for (const a of current) {
        if (a.paraIndex !== r.paraIndex || !a.underline) continue;
        const ovStart = Math.max(a.start, r.start);
        const ovEnd = Math.min(a.end, r.end);
        if (ovEnd > ovStart) underlinedLen += ovEnd - ovStart;
      }
    }
    shouldEnableUnderline = !(totalLen > 0 && underlinedLen >= totalLen);
  }

  for (const r of ranges) {
    const { paraIndex, start: selStart, end: selEnd } = r;
    if (selEnd <= selStart) continue;

    const others = current.filter((a) => a.paraIndex !== paraIndex);
    const paraAnns = current
      .filter((a) => a.paraIndex === paraIndex)
      .sort((a, b) => a.start - b.start);

    const nextPara: PassageAnnotation[] = [];
    const cutPoints = new Set<number>([selStart, selEnd]);

    for (const a of paraAnns) {
      if (a.end <= selStart || a.start >= selEnd) {
        nextPara.push(a);
        continue;
      }
      if (a.start < selStart) {
        nextPara.push({ ...a, id: makeId(), end: selStart });
      }
      if (a.end > selEnd) {
        nextPara.push({ ...a, id: makeId(), start: selEnd });
      }
      const ovStart = Math.max(a.start, selStart);
      const ovEnd = Math.min(a.end, selEnd);
      if (ovEnd > ovStart) {
        cutPoints.add(ovStart);
        cutPoints.add(ovEnd);
      }
    }

    if (action.type !== "clear") {
      const sortedPoints = Array.from(cutPoints).sort((a, b) => a - b);
      for (let i = 0; i < sortedPoints.length - 1; i++) {
        const segStart = sortedPoints[i];
        const segEnd = sortedPoints[i + 1];
        if (segEnd <= segStart) continue;

        const base = paraAnns.find(
          (a) => a.start <= segStart && a.end >= segEnd
        );

        let nextColor: HighlightColor | null = base?.color ?? null;
        let nextUnderline = Boolean(base?.underline);
        let nextNote = base?.note || "";

        if (action.type === "color") {
          nextColor = action.color;
        } else if (action.type === "underline") {
          nextUnderline = shouldEnableUnderline;
        } else if (action.type === "note") {
          nextNote = action.note.trim();
          if (nextNote && !nextColor && !nextUnderline) {
            nextColor = action.defaultColor || "yellow";
          }
        }

        if (nextColor || nextUnderline || nextNote) {
          nextPara.push({
            id: makeId(),
            paraIndex,
            start: segStart,
            end: segEnd,
            color: nextColor,
            underline: nextUnderline,
            note: nextNote || undefined,
          });
        }
      }
    }

    current = [...others, ...nextPara];
  }

  return coalesceAnnotations(current);
}

export function ReadingPassageAnnotator({
  sessionId,
  title,
  content,
  readOnly = false,
}: ReadingPassageAnnotatorProps) {
  const paragraphs = useMemo(
    () =>
      (content || "No passage content provided.")
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean),
    [content]
  );

  const storageKey = `${STORAGE_PREFIX}${sessionId}`;

  const [annotations, setAnnotations] = useState<PassageAnnotation[]>([]);
  const [undoStack, setUndoStack] = useState<PassageAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<PassageAnnotation[][]>([]);
  const [brushMode, setBrushMode] = useState<BrushMode>("select");
  const [showMarks, setShowMarks] = useState(true);
  const [showDrawer, setShowDrawer] = useState(false);
  const [filterType, setFilterType] = useState<
    "all" | HighlightColor | "underline" | "note"
  >("all");
  const [flashId, setFlashId] = useState<string | null>(null);

  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(
    null
  );
  const [activePopover, setActivePopover] = useState<ActivePopover | null>(
    null
  );
  const [noteInputOpen, setNoteInputOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Dictionary lookup / translation & Flashcard modal state
  const { user } = useAuth();
  const { voice } = useVoice();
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

  const extractContextForRange = useCallback(
    (paraIndex: number, start: number, end: number): string => {
      const para = paragraphs[paraIndex] || "";
      const ctxStart = Math.max(0, start - 140);
      const ctxEnd = Math.min(para.length, end + 140);
      return para.slice(ctxStart, ctxEnd).trim();
    },
    [paragraphs]
  );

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

  const openFlashcardSave = useCallback(
    (entry: Entry, context: string) => {
      const trimmedWord = entry.word.trim().slice(0, 128);
      if (!trimmedWord) return;
      setSelectionDraft(null);
      setActivePopover(null);
      window.getSelection()?.removeAllRanges();
      setFlashcardDraft({
        entry: { ...entry, word: trimmedWord },
        context,
      });
    },
    []
  );

  // Load saved annotations for this session
  useEffect(() => {
    hydratedRef.current = false;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setAnnotations(parsed);
        }
      } else {
        setAnnotations([]);
      }
    } catch {
      setAnnotations([]);
    }
    setUndoStack([]);
    setRedoStack([]);
    setSelectionDraft(null);
    setActivePopover(null);
    hydratedRef.current = true;
  }, [storageKey]);

  // Persist annotations
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(annotations));
    } catch {
      // ignore quota errors
    }
  }, [annotations, storageKey]);

  const commitAnnotations = useCallback((next: PassageAnnotation[]) => {
    setAnnotations((prev) => {
      setUndoStack((u) => [...u.slice(-29), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const previous = prevUndo[prevUndo.length - 1];
      setAnnotations((curr) => {
        setRedoStack((r) => [...r.slice(-29), curr]);
        return previous;
      });
      return prevUndo.slice(0, -1);
    });
    setActivePopover(null);
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const next = prevRedo[prevRedo.length - 1];
      setAnnotations((curr) => {
        setUndoStack((u) => [...u.slice(-29), curr]);
        return next;
      });
      return prevRedo.slice(0, -1);
    });
    setActivePopover(null);
  }, []);

  const applySelectionAction = useCallback(
    (action: RangeAction, draftOverride?: SelectionDraft | null) => {
      const target = draftOverride ?? selectionDraft;
      if (!target || target.ranges.length === 0) return;
      const next = applyActionToAnnotations(annotations, target.ranges, action);
      commitAnnotations(next);
      window.getSelection()?.removeAllRanges();
      setSelectionDraft(null);
      setNoteInputOpen(false);
      setNoteText("");
    },
    [annotations, commitAnnotations, selectionDraft]
  );

  // Extract selection ranges inside containerRef
  const captureSelection = useCallback(() => {
    if (readOnly) return;
    const sel = window.getSelection();
    const root = containerRef.current;
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !root) {
      setSelectionDraft(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) {
      return;
    }

    const selectedText = sel.toString().trim();
    if (!selectedText) {
      setSelectionDraft(null);
      return;
    }

    const paraEls = Array.from(
      root.querySelectorAll<HTMLElement>("[data-para-index]")
    );
    const extracted: Array<{ paraIndex: number; start: number; end: number }> =
      [];

    for (const pEl of paraEls) {
      if (!range.intersectsNode(pEl)) continue;
      const paraIndex = Number(pEl.dataset.paraIndex);
      const paraLen = paragraphs[paraIndex]?.length ?? 0;
      if (paraLen === 0) continue;

      const startInPara = pEl.contains(range.startContainer)
        ? getOffsetInParagraph(pEl, range.startContainer, range.startOffset)
        : 0;
      const endInPara = pEl.contains(range.endContainer)
        ? getOffsetInParagraph(pEl, range.endContainer, range.endOffset)
        : paraLen;

      const clampedStart = Math.max(0, Math.min(paraLen, startInPara));
      const clampedEnd = Math.max(0, Math.min(paraLen, endInPara));
      if (clampedEnd > clampedStart) {
        extracted.push({ paraIndex, start: clampedStart, end: clampedEnd });
      }
    }

    if (extracted.length === 0) {
      setSelectionDraft(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const left = Math.max(
      140,
      Math.min(window.innerWidth - 160, rect.left + rect.width / 2)
    );
    const top = Math.max(70, rect.top - 10);

    const draft: SelectionDraft = {
      ranges: extracted,
      text: selectedText,
      rect: { top, left },
    };

    // Brush mode applies immediately!
    if (brushMode !== "select") {
      setActivePopover(null);
      if (brushMode === "underline") {
        applySelectionAction({ type: "underline" }, draft);
      } else if (brushMode === "eraser") {
        applySelectionAction({ type: "clear" }, draft);
      } else {
        applySelectionAction({ type: "color", color: brushMode }, draft);
      }
      return;
    }

    setActivePopover(null);
    setNoteInputOpen(false);
    setNoteText("");
    setSelectionDraft(draft);
  }, [applySelectionAction, brushMode, paragraphs, readOnly]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Y and 1-4 / U / N when text selected
  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && !inInput) {
        if (e.key.toLowerCase() === "z" && !e.shiftKey) {
          if (undoStack.length > 0) {
            e.preventDefault();
            handleUndo();
          }
          return;
        }
        if (
          e.key.toLowerCase() === "y" ||
          (e.key.toLowerCase() === "z" && e.shiftKey)
        ) {
          if (redoStack.length > 0) {
            e.preventDefault();
            handleRedo();
          }
          return;
        }
      }

      if (e.key === "Escape") {
        setSelectionDraft(null);
        setActivePopover(null);
        setNoteInputOpen(false);
        return;
      }

      if (inInput || !selectionDraft) return;

      if (e.key === "1") {
        e.preventDefault();
        applySelectionAction({ type: "color", color: "yellow" });
      } else if (e.key === "2") {
        e.preventDefault();
        applySelectionAction({ type: "color", color: "green" });
      } else if (e.key === "3") {
        e.preventDefault();
        applySelectionAction({ type: "color", color: "blue" });
      } else if (e.key === "4") {
        e.preventDefault();
        applySelectionAction({ type: "color", color: "pink" });
      } else if (e.key.toLowerCase() === "u") {
        e.preventDefault();
        applySelectionAction({ type: "underline" });
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setNoteInputOpen(true);
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        const first = selectionDraft.ranges[0];
        const ctx = first
          ? extractContextForRange(first.paraIndex, first.start, first.end)
          : "";
        void runLookup(selectionDraft.text, ctx);
      } else if (e.key.toLowerCase() === "f" && user) {
        e.preventDefault();
        const first = selectionDraft.ranges[0];
        const ctx = first
          ? extractContextForRange(first.paraIndex, first.start, first.end)
          : "";
        openFlashcardSave({ word: selectionDraft.text }, ctx);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    applySelectionAction,
    extractContextForRange,
    handleRedo,
    handleUndo,
    openFlashcardSave,
    readOnly,
    redoStack.length,
    runLookup,
    selectionDraft,
    undoStack.length,
    user,
  ]);

  // Close popovers on scroll or outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest("[data-annotator-popover='true']")) return;
      if (el.closest("[data-ann-id]")) return;
      setActivePopover(null);
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, []);

  const handleAnnotationClick = (
    ann: PassageAnnotation,
    e: React.MouseEvent<HTMLElement>
  ) => {
    if (readOnly) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return; // user is dragging a new selection
    e.stopPropagation();

    if (brushMode === "eraser") {
      commitAnnotations(annotations.filter((a) => a.id !== ann.id));
      return;
    }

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
    commitAnnotations(next);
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
    commitAnnotations(annotations.filter((a) => a.id !== id));
    if (activePopover?.annotation.id === id) setActivePopover(null);
  };

  const scrollToAnnotation = (ann: PassageAnnotation) => {
    setShowMarks(true);
    const el = containerRef.current?.querySelector<HTMLElement>(
      `[data-ann-id="${ann.id}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(ann.id);
      setTimeout(() => setFlashId((cur) => (cur === ann.id ? null : cur)), 1400);
    }
  };

  const filteredAnnotations = useMemo(() => {
    return annotations.filter((a) => {
      if (filterType === "all") return true;
      if (filterType === "underline") return Boolean(a.underline);
      if (filterType === "note") return Boolean(a.note?.trim());
      return a.color === filterType;
    });
  }, [annotations, filterType]);

  const renderParagraph = (paraText: string, paraIndex: number) => {
    if (!showMarks) {
      return paraText;
    }
    const paraAnns = annotations
      .filter((a) => a.paraIndex === paraIndex)
      .sort((a, b) => a.start - b.start);

    if (paraAnns.length === 0) return paraText;

    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    for (const ann of paraAnns) {
      const start = Math.max(cursor, Math.min(paraText.length, ann.start));
      const end = Math.max(start, Math.min(paraText.length, ann.end));
      if (start > cursor) {
        nodes.push(paraText.slice(cursor, start));
      }
      if (end > start) {
        const bgClass = ann.color ? COLOR_META[ann.color].markClass : "";
        const underlineClass = ann.underline
          ? "underline decoration-indigo-600 decoration-2 underline-offset-4"
          : "";
        const isFlashing = flashId === ann.id;
        nodes.push(
          <mark
            key={ann.id}
            data-ann-id={ann.id}
            title={ann.note ? `Ghi chú: ${ann.note}` : "Nhấn để chỉnh sửa hoặc xóa đánh dấu"}
            onClick={(e) => handleAnnotationClick(ann, e)}
            className={`cursor-pointer rounded-[3px] px-0.5 transition ${bgClass} ${underlineClass} ${
              !ann.color ? "bg-transparent text-inherit" : ""
            } ${isFlashing ? "ring-2 ring-indigo-500 ring-offset-1" : ""}`}
          >
            {paraText.slice(start, end)}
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

    if (cursor < paraText.length) {
      nodes.push(paraText.slice(cursor));
    }
    return nodes;
  };

  return (
    <article className="relative h-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-7">
      {/* Header + Annotation Toolbar (desktop/tablet only; on mobile, selecting text opens the floating menu directly) */}
      <div className="sticky -top-4 z-20 -mx-4 mb-3 hidden border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur md:block sm:-top-7 sm:-mx-7 sm:mb-5 sm:px-7 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-blue-700">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Reading Passage</span>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Mode selector: Select / Brush Colors / Underline / Eraser */}
              <div
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
                role="toolbar"
                aria-label="Công cụ bôi đen và gạch chân"
              >
                <button
                  type="button"
                  title="Chế độ chọn thường (bôi đen để hiện menu)"
                  onClick={() => setBrushMode("select")}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition ${
                    brushMode === "select"
                      ? "bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Chọn</span>
                </button>

                <span className="mx-0.5 h-4 w-px bg-slate-200" />

                {COLOR_KEYS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={`Bút tô nhanh: ${COLOR_META[color].label}`}
                    onClick={() =>
                      setBrushMode((cur) => (cur === color ? "select" : color))
                    }
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                      brushMode === color
                        ? "bg-white shadow-sm ring-2 ring-indigo-500"
                        : "hover:bg-white/70"
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full border ${COLOR_META[color].swatch}`}
                    />
                  </button>
                ))}

                <button
                  type="button"
                  title="Bút gạch chân nhanh"
                  onClick={() =>
                    setBrushMode((cur) =>
                      cur === "underline" ? "select" : "underline"
                    )
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                    brushMode === "underline"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  title="Tẩy đánh dấu (bôi đen hoặc click vào đoạn đã tô để xóa)"
                  onClick={() =>
                    setBrushMode((cur) => (cur === "eraser" ? "select" : "eraser"))
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                    brushMode === "eraser"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-rose-700"
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Undo / Redo */}
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  title="Hoàn tác (Ctrl+Z)"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Làm lại (Ctrl+Y)"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Toggle visibility */}
              <button
                type="button"
                title={showMarks ? "Ẩn tạm đánh dấu" : "Hiện lại đánh dấu"}
                onClick={() => setShowMarks((v) => !v)}
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                {showMarks ? (
                  <Eye className="h-3.5 w-3.5 text-slate-600" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>

              {/* Saved Keywords Drawer toggle */}
              <button
                type="button"
                onClick={() => setShowDrawer((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                  showDrawer
                    ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Highlighter className="h-3.5 w-3.5" />
                <span>Keywords ({annotations.length})</span>
              </button>
            </div>
          )}
        </div>

        {/* Helpful mode hint */}
        {!readOnly && (
          <p className="mt-2 text-[11px] text-slate-500">
            {brushMode === "select"
              ? "Bôi đen đoạn văn để tô màu (1–4), gạch chân (U), ghi chú (N), tra từ/dịch (T) hoặc lưu Flashcard (F)."
              : brushMode === "eraser"
              ? "Đang ở chế độ Tẩy: bôi đen hoặc click trực tiếp vào đoạn đã đánh dấu để xóa."
              : brushMode === "underline"
              ? "Đang ở chế độ Gạch chân nhanh: bôi đen bất kỳ đoạn chữ nào để gạch chân ngay."
              : `Đang ở chế độ Bút tô nhanh (${COLOR_META[brushMode].label}): bôi đen chữ để tô ngay.`}
          </p>
        )}

        {/* Collapsible Keywords & Notes Summary Panel */}
        {showDrawer && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <ListFilter className="h-3.5 w-3.5 text-slate-400" />
                {(
                  [
                    { key: "all", label: "Tất cả" },
                    { key: "yellow", label: "Vàng" },
                    { key: "green", label: "Xanh lá" },
                    { key: "blue", label: "Xanh dương" },
                    { key: "pink", label: "Hồng" },
                    { key: "underline", label: "Gạch chân" },
                    { key: "note", label: "Có ghi chú" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterType(tab.key)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-medium transition ${
                      filterType === tab.key
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {annotations.length > 0 && !readOnly && (
                <div>
                  {confirmClearAll ? (
                    <span className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-rose-700">Xóa hết?</span>
                      <button
                        type="button"
                        onClick={() => {
                          commitAnnotations([]);
                          setConfirmClearAll(false);
                          setActivePopover(null);
                        }}
                        className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                      >
                        Hủy
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                      Xóa tất cả
                    </button>
                  )}
                </div>
              )}
            </div>

            {filteredAnnotations.length === 0 ? (
              <p className="mt-2.5 text-xs text-slate-500">
                Chưa có keyword nào trong bộ lọc này.
              </p>
            ) : (
              <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {filteredAnnotations.map((ann) => {
                  const snippet = (paragraphs[ann.paraIndex] || "").slice(
                    ann.start,
                    ann.end
                  );
                  return (
                    <li
                      key={ann.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => scrollToAnnotation(ann)}
                        className="min-w-0 flex-1 text-left hover:opacity-80"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-400">
                            Đoạn {ann.paraIndex + 1}
                          </span>
                          {ann.color && (
                            <span
                              className={`inline-block h-2.5 w-2.5 rounded-full border ${COLOR_META[ann.color].swatch}`}
                            />
                          )}
                          {ann.underline && (
                            <span className="rounded bg-indigo-50 px-1 text-[10px] font-semibold text-indigo-700">
                              U
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 font-medium text-slate-800">
                          &ldquo;{snippet}&rdquo;
                        </p>
                        {ann.note && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-indigo-700">
                            <StickyNote className="h-3 w-3 shrink-0" />
                            <span>{ann.note}</span>
                          </p>
                        )}
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          title="Xóa đánh dấu"
                          onClick={() => removeSingleAnnotation(ann.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Inline Dictionary & Translation Panel (visible on both desktop & mobile when opened) */}

      {lookupState && (
        <div className="sticky top-0 z-20 mb-3 rounded-xl border border-indigo-200 bg-indigo-50/95 p-3 text-sm shadow-sm backdrop-blur">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  <Languages className="h-3 w-3" />
                  Tra từ &amp; Dịch
                </span>
                {lookupState.entry?.source && (
                  <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">
                    {lookupState.entry.source === "library"
                      ? "Kho IELTS"
                      : lookupState.entry.source === "ai"
                      ? "AI ngữ cảnh"
                      : lookupState.entry.source === "cache"
                      ? "Đã lưu đệm"
                      : "Từ điển trực tuyến"}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900 break-words">
                  {lookupState.text}
                </p>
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
                {lookupState.text.length <= 200 && (
                  <Listen
                    text={lookupState.text}
                    voice={voice}
                    label="Nghe"
                  />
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
            <div className="mt-2.5 flex items-center gap-2 text-xs text-indigo-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Đang tra từ và dịch...</span>
            </div>
          ) : (
            <div className="mt-2.5 space-y-2">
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

              {lookupState.entry?.collocations && (
                <p className="text-xs text-slate-700">
                  <strong className="text-slate-800">Collocations:</strong>{" "}
                  {lookupState.entry.collocations}
                </p>
              )}

              {lookupState.entry?.synonyms && (
                <p className="text-xs text-slate-700">
                  <strong className="text-slate-800">Đồng nghĩa:</strong>{" "}
                  {lookupState.entry.synonyms}
                </p>
              )}

              {lookupState.entry?.example_sentence && (
                <p className="rounded-lg bg-white/80 px-2.5 py-1.5 font-serif text-xs italic text-slate-700">
                  &ldquo;{lookupState.entry.example_sentence}&rdquo;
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
                {!user && (
                  <span className="text-[11px] text-slate-500">
                    Đăng nhập để lưu từ vào bộ Flashcard cá nhân.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Passage Title & Interactive Body */}
      <h2 className="font-serif text-lg font-bold tracking-tight text-slate-900 sm:text-2xl">
        {title}
      </h2>

      <div
        ref={containerRef}
        onMouseUp={captureSelection}
        onTouchEnd={captureSelection}
        className={`mt-3 space-y-4 font-serif text-[15px] leading-7 text-slate-800 sm:mt-5 sm:space-y-5 sm:text-[16px] sm:leading-8 ${
          brushMode === "eraser" ? "cursor-cell" : "select-text"
        }`}
      >
        {paragraphs.map((para, idx) => (
          <p
            key={idx}
            data-para-index={idx}
            className="whitespace-pre-line"
          >
            {renderParagraph(para, idx)}
          </p>
        ))}
      </div>

      {/* Floating Selection Popover (when selecting text in Select mode) */}
      {selectionDraft && !readOnly && (
        <div
          data-annotator-popover="true"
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
                title={`${COLOR_META[color].label} (Phím ${COLOR_META[color].shortcut})`}
                onClick={() =>
                  applySelectionAction({ type: "color", color })
                }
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
              title="Gạch chân (Phím U)"
              onClick={() => applySelectionAction({ type: "underline" })}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-100 transition hover:bg-white/15"
            >
              <Underline className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Thêm ghi chú (Phím N)"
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
              title="Tra từ & Dịch (Phím T)"
              onClick={() => {
                const first = selectionDraft.ranges[0];
                const ctx = first
                  ? extractContextForRange(
                      first.paraIndex,
                      first.start,
                      first.end
                    )
                  : "";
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
                title="Lưu thành Flashcard (Phím F)"
                onClick={() => {
                  const first = selectionDraft.ranges[0];
                  const ctx = first
                    ? extractContextForRange(
                        first.paraIndex,
                        first.start,
                        first.end
                      )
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
                placeholder="Ghi chú keyword (VD: Q3, bẫy phủ định)..."
                className="w-56 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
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

      {/* Floating Edit Popover (when clicking an existing highlight/underline) */}
      {activePopover && !readOnly && (
        <div
          data-annotator-popover="true"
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
                  const text = (paragraphs[ann.paraIndex] || "").slice(
                    ann.start,
                    ann.end
                  );
                  const ctx = extractContextForRange(
                    ann.paraIndex,
                    ann.start,
                    ann.end
                  );
                  void runLookup(text, ctx);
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
                    const text = (paragraphs[ann.paraIndex] || "").slice(
                      ann.start,
                      ann.end
                    );
                    const ctx = extractContextForRange(
                      ann.paraIndex,
                      ann.start,
                      ann.end
                    );
                    openFlashcardSave(
                      { word: text, note: ann.note },
                      ctx
                    );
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
    </article>
  );
}
