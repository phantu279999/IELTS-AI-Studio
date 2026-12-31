"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  CloudUpload,
  Eraser,
  Flag,
  Languages,
  Loader2,
  Lock,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Send,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Underline,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { ExamSession, QuestionItem, TestDetail } from "@/types/ielts";
import type { SaveState } from "@/components/exam/ExamHeader";
import { resolveAudioUrl } from "@/components/exam/AudioPlayer";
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

interface ListeningExamWorkspaceProps {
  sessionId: string;
  session: ExamSession;
  test: TestDetail;
  answers: Record<string, string>;
  saveState: SaveState;
  error: string | null;
  isSubmitting: boolean;
  onAnswerChange: (questionId: string, value: string) => void;
  onSubmit: () => void;
}

type FontScale = "sm" | "md" | "lg";
type WorkspaceMode = "practice" | "exam";

interface QuestionGroup {
  id: string;
  questionType: QuestionItem["question_type"];
  instruction: string;
  startNum: number;
  endNum: number;
  questions: Array<{ item: QuestionItem; flatIndex: number; qKey: string }>;
  diagramUrl?: string | null;
}

interface ListeningPart {
  partNumber: number;
  label: string;
  contextText: string;
  startNum: number;
  endNum: number;
  groups: QuestionGroup[];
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

interface MemoData {
  notes: string;
  marks: string[];
}

const SPEEDS = [0.75, 1, 1.25] as const;
const TFNG_OPTIONS = ["TRUE", "FALSE", "NOT GIVEN"] as const;
const FONT_CLASSES: Record<FontScale, string> = {
  sm: "text-[14px] leading-6",
  md: "text-[15.5px] leading-7",
  lg: "text-[17.5px] leading-8",
};
const BLANK_RE = /_{3,}|\.{4,}|\[blank\]/i;

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatAudioTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function buildDefaultInstruction(q: QuestionItem): string {
  if (q.instruction && q.instruction.trim()) return q.instruction.trim();
  if (q.question_type === "fill_blank") {
    if (q.max_words && q.max_numbers) {
      return `Complete the notes below. Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""} AND/OR ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""} for each answer.`;
    }
    if (q.max_words) {
      return `Complete the notes below. Write NO MORE THAN ${q.max_words} WORD${q.max_words > 1 ? "S" : ""} for each answer.`;
    }
    if (q.max_numbers) {
      return `Complete the notes below. Write NO MORE THAN ${q.max_numbers} NUMBER${q.max_numbers > 1 ? "S" : ""} for each answer.`;
    }
    return "Complete the notes below. Write your answer clearly in each blank.";
  }
  if (q.question_type === "mcq") {
    return "Choose the correct letter, A, B or C.";
  }
  if (q.question_type === "tfng") {
    return "Decide if the following statements are TRUE, FALSE, or NOT GIVEN.";
  }
  return "Match each item with the correct option from the list.";
}

function parsePartNumber(section?: string | null): number {
  if (!section) return 1;
  const match = section.match(/(?:part|section)\s*(\d+)/i);
  if (match) return Math.max(1, Number(match[1]));
  return 1;
}

function groupListeningQuestions(
  questions: QuestionItem[],
  test: TestDetail
): ListeningPart[] {
  const sorted = [...questions].sort(
    (a, b) => a.question_number - b.question_number
  );
  if (sorted.length === 0) return [];

  const partMap = new Map<
    number,
    Array<{ item: QuestionItem; flatIndex: number; qKey: string }>
  >();

  sorted.forEach((item, flatIndex) => {
    const partNum = parsePartNumber(item.section);
    const qKey = item.question_id || item.id;
    const list = partMap.get(partNum) || [];
    list.push({ item, flatIndex, qKey });
    partMap.set(partNum, list);
  });

  const sortedPartNums = Array.from(partMap.keys()).sort((a, b) => a - b);

  return sortedPartNums.map((partNum) => {
    const entries = partMap.get(partNum) || [];
    const groups: QuestionGroup[] = [];

    for (const entry of entries) {
      const instr = buildDefaultInstruction(entry.item);
      const qAny = entry.item as QuestionItem & {
        diagram_url?: string | null;
        image_url?: string | null;
        map_url?: string | null;
      };
      const diagramUrl =
        qAny.diagram_url || qAny.image_url || qAny.map_url || null;

      const prev = groups[groups.length - 1];
      if (
        prev &&
        prev.questionType === entry.item.question_type &&
        prev.instruction === instr &&
        (prev.diagramUrl || null) === diagramUrl
      ) {
        prev.questions.push(entry);
        prev.endNum = entry.item.question_number;
      } else {
        groups.push({
          id: `p${partNum}-g${groups.length + 1}`,
          questionType: entry.item.question_type,
          instruction: instr,
          startNum: entry.item.question_number,
          endNum: entry.item.question_number,
          questions: [entry],
          diagramUrl,
        });
      }
    }

    return {
      partNumber: partNum,
      label: `Part ${partNum}`,
      contextText:
        test.description?.trim() ||
        "Listen carefully to the recording and answer the questions below.",
      startNum: entries[0].item.question_number,
      endNum: entries[entries.length - 1].item.question_number,
      groups,
    };
  });
}

function renderHighlightedInstruction(text: string) {
  const parts = text.split(/(NO MORE THAN [A-Z0-9 /]+|ONE WORD ONLY|TRUE|FALSE|NOT GIVEN)/g);
  return parts.map((chunk, idx) =>
    /^(NO MORE THAN [A-Z0-9 /]+|ONE WORD ONLY|TRUE|FALSE|NOT GIVEN)$/.test(
      chunk
    ) ? (
      <strong key={idx} className="font-bold text-slate-900">
        {chunk}
      </strong>
    ) : (
      <span key={idx}>{chunk}</span>
    )
  );
}

export function ListeningExamWorkspace({
  sessionId,
  session,
  test,
  answers,
  saveState,
  error,
  isSubmitting,
  onAnswerChange,
  onSubmit,
}: ListeningExamWorkspaceProps) {
  const sortedQuestions = useMemo(
    () =>
      [...(test.questions || [])].sort(
        (a, b) => a.question_number - b.question_number
      ),
    [test.questions]
  );

  const parts = useMemo(
    () => groupListeningQuestions(sortedQuestions, test),
    [sortedQuestions, test]
  );

  const isLocked = session.is_locked;
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    session.mode === "exam" ? "exam" : "practice"
  );
  const [fontScale, setFontScale] = useState<FontScale>("md");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [roomCode, setRoomCode] = useState("");

  // Active part & question navigation
  const [activePartNum, setActivePartNum] = useState<number>(
    parts[0]?.partNumber ?? 1
  );
  const [activeQuestionKey, setActiveQuestionKey] = useState<string>(
    sortedQuestions[0]
      ? sortedQuestions[0].question_id || sortedQuestions[0].id
      : ""
  );
  const [flaggedKeys, setFlaggedKeys] = useState<Record<string, boolean>>({});

  // Countdown timer
  const durationMinutes = test.duration_minutes || 30;
  const [remainingSeconds, setRemainingSeconds] = useState(
    durationMinutes * 60
  );
  useEffect(() => {
    if (isLocked || !session.deadline) return;
    const base = performance.now();
    const total =
      Date.parse(session.deadline) -
      (session.server_now ? Date.parse(session.server_now) : Date.now());
    const tick = () =>
      setRemainingSeconds(
        Math.max(0, Math.ceil((total - (performance.now() - base)) / 1000))
      );
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [session.deadline, session.server_now, isLocked]);

  const expired = !isLocked && !!session.deadline && remainingSeconds === 0;
  useEffect(() => {
    if (!expired) return;
    const t = setInterval(() => {
      if (navigator.onLine) location.reload();
    }, 6000);
    return () => clearInterval(t);
  }, [expired]);

  // Audio player state
  const resolvedAudioUrl = useMemo(
    () => resolveAudioUrl(test.audio_url),
    [test.audio_url]
  );
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [skipStep, setSkipStep] = useState<5 | 10>(5);
  const [volume, setVolume] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const hasSpeechSynthesis =
    typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    if (workspaceMode === "exam") {
      setSpeed(1);
      if (audioRef.current) audioRef.current.playbackRate = 1;
      if (hasSpeechSynthesis) {
        window.speechSynthesis.cancel();
        setIsSpeaking(false);
      }
    }
  }, [workspaceMode, hasSpeechSynthesis]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Notes & Marks Drawer (compatible with Tools `study.memo.<sessionId>`)
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const memoKey = `study.memo.${sessionId}`;
  const [memo, setMemo] = useState<MemoData>({ notes: "", marks: [] });

  // Highlights / Underlines on question prompts
  const annStorageKey = `ielts.questions.annotations.v1.${sessionId}`;
  const flagsStorageKey = `ielts.listening.flags.v1.${sessionId}`;
  const [annotations, setAnnotations] = useState<PassageAnnotation[]>([]);
  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(
    null
  );
  const [activePopover, setActivePopover] = useState<ActivePopover | null>(
    null
  );
  const [noteInputOpen, setNoteInputOpen] = useState(false);
  const [noteText, setNoteText] = useState("");

  // Dictionary Lookup & Flashcard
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

  const mainRef = useRef<HTMLDivElement | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const questionBlockRefs = useRef<Record<string, HTMLElement | null>>({});
  const hydratedRef = useRef(false);

  // Hydrate persisted state (font, room, memo, annotations, flags)
  useEffect(() => {
    hydratedRef.current = false;
    setRoomCode(new URLSearchParams(window.location.search).get("room") || "");
    try {
      const savedFont = localStorage.getItem(
        "ielts.listening.font.v1"
      ) as FontScale | null;
      if (savedFont === "sm" || savedFont === "md" || savedFont === "lg") {
        setFontScale(savedFont);
      }
      const rawMemo = localStorage.getItem(memoKey);
      if (rawMemo) setMemo(JSON.parse(rawMemo));
      const rawAnns = localStorage.getItem(annStorageKey);
      if (rawAnns) {
        const parsed = JSON.parse(rawAnns);
        if (Array.isArray(parsed)) setAnnotations(parsed);
      }
      const rawFlags = localStorage.getItem(flagsStorageKey);
      if (rawFlags) {
        const parsed = JSON.parse(rawFlags);
        if (parsed && typeof parsed === "object") setFlaggedKeys(parsed);
      }
    } catch {
      // ignore storage errors
    }
    hydratedRef.current = true;
  }, [memoKey, annStorageKey, flagsStorageKey]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(annStorageKey, JSON.stringify(annotations));
    } catch {
      // ignore
    }
  }, [annotations, annStorageKey]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(flagsStorageKey, JSON.stringify(flaggedKeys));
    } catch {
      // ignore
    }
  }, [flaggedKeys, flagsStorageKey]);

  const saveMemo = (next: MemoData) => {
    setMemo(next);
    try {
      localStorage.setItem(memoKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  // Fullscreen sync
  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const changeFontScale = (next: FontScale) => {
    setFontScale(next);
    try {
      localStorage.setItem("ielts.listening.font.v1", next);
    } catch {
      // ignore
    }
  };

  // Close popovers on outside click / Escape
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest("[data-l-popover='true']")) return;
      if (el.closest("[data-l-ann-id]")) return;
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

  // Audio controls
  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || audioError) return;
    try {
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        el.playbackRate = workspaceMode === "exam" ? 1 : speed;
        await el.play();
        setIsPlaying(true);
      }
    } catch {
      setAudioError(true);
      setIsPlaying(false);
    }
  };

  const handleSpeedChange = (nextSpeed: number) => {
    if (workspaceMode === "exam") return;
    setSpeed(nextSpeed);
    if (audioRef.current) audioRef.current.playbackRate = nextSpeed;
  };

  const handleSeek = (val: number) => {
    if (workspaceMode === "exam" || !audioRef.current) return;
    audioRef.current.currentTime = val;
    setCurrentTime(val);
  };

  const handleSkip = (deltaSeconds: number) => {
    if (workspaceMode === "exam" || !audioRef.current || audioError) return;
    const el = audioRef.current;
    const maxDur =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const rawNext = (el.currentTime || 0) + deltaSeconds;
    const clamped =
      maxDur > 0 ? Math.max(0, Math.min(maxDur, rawNext)) : Math.max(0, rawNext);
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    setMuted(nextVol === 0);
    if (audioRef.current) {
      audioRef.current.volume = nextVol;
      audioRef.current.muted = nextVol === 0;
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (audioRef.current) audioRef.current.muted = nextMuted;
  };

  const toggleReadAloud = () => {
    if (workspaceMode === "exam" || !hasSpeechSynthesis) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const text =
      test.transcript ||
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

  // Navigate to a specific question (switches part if needed, scrolls, focuses input)
  const focusQuestion = useCallback(
    (qKey: string) => {
      setActiveQuestionKey(qKey);
      const found = sortedQuestions.find(
        (q) => (q.question_id || q.id) === qKey
      );
      if (found) {
        const targetPart = parsePartNumber(found.section);
        setActivePartNum(targetPart);
      }
      requestAnimationFrame(() => {
        const input = inputRefs.current[qKey];
        if (input) {
          input.focus({ preventScroll: false });
          input.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        const block = questionBlockRefs.current[qKey];
        if (block) {
          block.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    },
    [sortedQuestions]
  );

  const activeIndex = sortedQuestions.findIndex(
    (q) => (q.question_id || q.id) === activeQuestionKey
  );

  const jumpRelative = (delta: number) => {
    if (sortedQuestions.length === 0) return;
    const base = activeIndex >= 0 ? activeIndex : 0;
    const nextIdx = Math.max(
      0,
      Math.min(sortedQuestions.length - 1, base + delta)
    );
    const nextQ = sortedQuestions[nextIdx];
    if (nextQ) focusQuestion(nextQ.question_id || nextQ.id);
  };

  const toggleFlagActive = () => {
    if (!activeQuestionKey) return;
    setFlaggedKeys((prev) => ({
      ...prev,
      [activeQuestionKey]: !prev[activeQuestionKey],
    }));
  };

  // Text selection & annotation helpers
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
    if (isLocked) return;
    const sel = window.getSelection();
    const root = mainRef.current;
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
      root.querySelectorAll<HTMLElement>("[data-l-prompt-index]")
    );
    const extracted: Array<{ paraIndex: number; start: number; end: number }> =
      [];

    for (const pEl of promptEls) {
      if (!range.intersectsNode(pEl)) continue;
      const qIdx = Number(pEl.dataset.lPromptIndex);
      const segText = pEl.dataset.lRawText || "";
      if (!segText) continue;

      const startOff = pEl.contains(range.startContainer)
        ? getOffsetInParagraph(pEl, range.startContainer, range.startOffset)
        : 0;
      const endOff = pEl.contains(range.endContainer)
        ? getOffsetInParagraph(pEl, range.endContainer, range.endOffset)
        : segText.length;

      const clampedStart = Math.max(0, Math.min(segText.length, startOff));
      const clampedEnd = Math.max(0, Math.min(segText.length, endOff));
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
    const top = Math.max(68, rect.top - 10);

    setActivePopover(null);
    setNoteInputOpen(false);
    setNoteText("");
    setSelectionDraft({
      ranges: extracted,
      text: selectedText,
      rect: { top, left },
    });
  }, [isLocked]);

  const handleAnnotationClick = (
    ann: PassageAnnotation,
    e: React.MouseEvent<HTMLElement>
  ) => {
    if (isLocked) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    e.stopPropagation();

    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(
      145,
      Math.min(window.innerWidth - 165, rect.left + rect.width / 2)
    );
    const top = Math.max(68, rect.top - 10);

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

  // Dictionary Lookup & Flashcard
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

  const renderAnnotatedSpan = (text: string, paraKey: number) => {
    const list = annotations
      .filter((a) => a.paraIndex === paraKey)
      .sort((a, b) => a.start - b.start);
    if (list.length === 0) return text;

    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    for (const ann of list) {
      const start = Math.max(cursor, Math.min(text.length, ann.start));
      const end = Math.max(start, Math.min(text.length, ann.end));
      if (start > cursor) nodes.push(text.slice(cursor, start));
      if (end > start) {
        const bgClass = ann.color ? COLOR_META[ann.color].markClass : "";
        const underlineClass = ann.underline
          ? "underline decoration-indigo-600 decoration-2 underline-offset-4"
          : "";
        nodes.push(
          <mark
            key={ann.id}
            data-l-ann-id={ann.id}
            title={
              ann.note
                ? `Ghi chú: ${ann.note}`
                : "Nhấn để chỉnh sửa hoặc xóa đánh dấu"
            }
            onClick={(e) => handleAnnotationClick(ann, e)}
            className={`cursor-pointer rounded-[2px] px-0.5 transition ${bgClass} ${underlineClass} ${
              !ann.color ? "bg-transparent text-inherit" : ""
            }`}
          >
            {text.slice(start, end)}
            {ann.note && (
              <span
                data-ignore-offset="true"
                className="ml-0.5 inline-flex select-none align-super text-indigo-700"
              >
                <StickyNote className="inline h-3 w-3" />
              </span>
            )}
          </mark>
        );
      }
      cursor = end;
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
  };

  const renderInlineCompletionPrompt = (
    entry: { item: QuestionItem; flatIndex: number; qKey: string }
  ) => {
    const { item, flatIndex, qKey } = entry;
    const val = answers[qKey] ?? "";
    const isActive = activeQuestionKey === qKey;
    const isFlagged = Boolean(flaggedKeys[qKey]);
    const match = item.prompt.match(BLANK_RE);

    const inlineInput = (
      <span className="mx-1 inline-flex items-center align-baseline">
        <span
          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-l border border-r-0 px-1.5 font-mono text-xs font-bold ${
            isActive
              ? "border-indigo-600 bg-indigo-600 text-white"
              : val.trim()
              ? "border-slate-700 bg-slate-800 text-white"
              : "border-slate-300 bg-slate-100 text-slate-700"
          }`}
        >
          {item.question_number}
        </span>
        <input
          ref={(el) => {
            inputRefs.current[qKey] = el;
          }}
          type="text"
          value={val}
          disabled={isLocked}
          onFocus={() => setActiveQuestionKey(qKey)}
          onChange={(e) => onAnswerChange(qKey, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              jumpRelative(1);
            }
          }}
          aria-label={`Question ${item.question_number}`}
          className={`h-6 min-w-[140px] max-w-[220px] rounded-r border px-2 text-sm font-medium text-slate-900 outline-none transition ${
            isActive
              ? "border-indigo-600 bg-indigo-50/30 ring-2 ring-indigo-500/20"
              : "border-slate-300 bg-white focus:border-indigo-600"
          } disabled:bg-slate-100`}
        />
        {isFlagged && (
          <Flag className="ml-1 inline h-3.5 w-3.5 fill-amber-400 text-amber-500" />
        )}
      </span>
    );

    if (match && match.index !== undefined) {
      const before = item.prompt.slice(0, match.index);
      const after = item.prompt.slice(match.index + match[0].length);
      const beforeKey = flatIndex * 2;
      const afterKey = flatIndex * 2 + 1;
      return (
        <div
          key={qKey}
          ref={(el) => {
            questionBlockRefs.current[qKey] = el;
          }}
          onClick={() => setActiveQuestionKey(qKey)}
          className={`flex items-baseline gap-2 rounded px-2 py-1.5 transition ${
            isActive ? "bg-indigo-50/40" : "hover:bg-slate-50/70"
          }`}
        >
          <span className="select-none text-slate-400">•</span>
          <div className="flex-1 text-slate-800">
            {before && (
              <span
                data-l-prompt-index={beforeKey}
                data-l-raw-text={before}
                onMouseUp={capturePromptSelection}
                onTouchEnd={capturePromptSelection}
                className="select-text"
              >
                {renderAnnotatedSpan(before, beforeKey)}
              </span>
            )}
            {inlineInput}
            {after && (
              <span
                data-l-prompt-index={afterKey}
                data-l-raw-text={after}
                onMouseUp={capturePromptSelection}
                onTouchEnd={capturePromptSelection}
                className="select-text"
              >
                {renderAnnotatedSpan(after, afterKey)}
              </span>
            )}
          </div>
        </div>
      );
    }

    const promptKey = flatIndex * 2;
    return (
      <div
        key={qKey}
        ref={(el) => {
          questionBlockRefs.current[qKey] = el;
        }}
        onClick={() => setActiveQuestionKey(qKey)}
        className={`flex flex-wrap items-baseline gap-y-1 rounded px-2 py-1.5 transition ${
          isActive ? "bg-indigo-50/40" : "hover:bg-slate-50/70"
        }`}
      >
        <span className="mr-2 select-none text-slate-400">•</span>
        <span
          data-l-prompt-index={promptKey}
          data-l-raw-text={item.prompt}
          onMouseUp={capturePromptSelection}
          onTouchEnd={capturePromptSelection}
          className="mr-2 select-text text-slate-800"
        >
          {renderAnnotatedSpan(item.prompt, promptKey)}
        </span>
        {inlineInput}
      </div>
    );
  };

  if (expired) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-slate-50">
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-xl font-bold text-slate-900">Đã hết giờ</h2>
          <p className="mt-2 text-sm text-slate-600">
            Máy chủ đang nộp bản đã lưu trước hạn. Kết nối mạng để xem kết quả.
          </p>
          <button
            type="button"
            className="mt-4 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            onClick={() => location.reload()}
          >
            Xem kết quả
          </button>
        </section>
      </div>
    );
  }

  const isLowTime = !!session.deadline && !isLocked && remainingSeconds <= 300;
  const activePart =
    parts.find((p) => p.partNumber === activePartNum) || parts[0];
  const totalNotesBadge = memo.marks.length + annotations.length + (memo.notes.trim() ? 1 : 0);
  const answeredCount = sortedQuestions.filter((q) => {
    const k = q.question_id || q.id;
    return (answers[k] ?? "").trim().length > 0;
  }).length;

  return (
    <div className="fixed inset-0 z-40 flex h-[100dvh] flex-col overflow-hidden bg-[#f5f6f8] text-slate-900">
      {/* Hidden native audio element */}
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

      {/* ==================== 1. TOP HEADER (h-14 fixed) ==================== */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-5">
        {/* Left: Back + Title + Exam/Practice Mode Switch */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <Link
            href={roomCode ? `/rooms?code=${encodeURIComponent(roomCode)}` : "/"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            title={roomCode ? `Về phòng ${roomCode}` : "Quay lại thư viện"}
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-[15px]">
              {test.title}
            </h1>
            <p className="hidden text-[11px] text-slate-500 md:block">
              IELTS Listening • {answeredCount}/{sortedQuestions.length} đã trả lời
            </p>
          </div>

          {/* Exam / Practice Mode Switch */}
          <div
            className="hidden shrink-0 items-center rounded border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold lg:inline-flex"
            role="group"
            aria-label="Chế độ phòng thi"
          >
            <button
              type="button"
              onClick={() => setWorkspaceMode("practice")}
              className={`rounded px-2 py-1 transition ${
                workspaceMode === "practice"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Practice Mode
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode("exam")}
              className={`rounded px-2 py-1 transition ${
                workspaceMode === "exam"
                  ? "bg-slate-900 text-white"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Exam Mode
            </button>
          </div>
        </div>

        {/* Center: Countdown Timer */}
        <div className="flex shrink-0 items-center justify-center">
          <div
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-sm font-bold tracking-tight ${
              isLocked
                ? "border-slate-200 bg-slate-100 text-slate-600"
                : isLowTime
                ? "border-rose-300 bg-rose-50 text-rose-700"
                : "border-slate-200 bg-slate-50 text-slate-900"
            }`}
          >
            {isLocked ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>Đã khóa</span>
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  {session.deadline
                    ? formatTimer(remainingSeconds)
                    : session.mode === "learn"
                    ? "Học"
                    : "Tự luyện"}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right: Save status + Font size + Fullscreen + Notes Drawer + Submit */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Save indicator */}
          {!isLocked && (
            <span className="hidden items-center gap-1 text-[11px] font-medium xl:inline-flex">
              {saveState === "saving" && (
                <span className="inline-flex items-center gap-1 text-blue-600">
                  <CloudUpload className="h-3.5 w-3.5 animate-pulse" />
                  Đang lưu
                </span>
              )}
              {saveState === "saved" && (
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã lưu
                </span>
              )}
              {saveState === "error" && (
                <span className="text-rose-600">Lỗi lưu</span>
              )}
            </span>
          )}

          {/* Font size A- / A / A+ */}
          <div className="hidden items-center rounded border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold md:inline-flex">
            {(
              [
                { key: "sm", label: "A-" },
                { key: "md", label: "A" },
                { key: "lg", label: "A+" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => changeFontScale(opt.key)}
                className={`rounded px-1.5 py-0.5 transition ${
                  fontScale === opt.key
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Fullscreen toggle */}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? "Thu nhỏ lại" : "Toàn màn hình"}
            className="inline-flex h-8 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
            <span className="hidden xl:inline">
              {isFullscreen ? "Thu nhỏ" : "Toàn màn hình"}
            </span>
          </button>

          {/* Notes & Highlights Drawer Button */}
          <button
            type="button"
            onClick={() => setNotesDrawerOpen(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition ${
              notesDrawerOpen
                ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ghi chú</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
              {totalNotesBadge}
            </span>
          </button>

          {/* Submit Test */}
          {!isLocked && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onSubmit}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:px-3.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="hidden sm:inline">Đang chấm…</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Nộp bài</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* ==================== COMPACT AUDIO BAR (Sticky under Header) ==================== */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-3 py-2 sm:px-5">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 sm:gap-3">
          {/* Play / Pause + Skip Controls (Practice Mode) */}
          <div className="flex shrink-0 items-center gap-1">
            {workspaceMode === "practice" && (
              <button
                type="button"
                disabled={!resolvedAudioUrl || audioError}
                onClick={() => handleSkip(-skipStep)}
                title={`Tua lùi ${skipStep} giây`}
                aria-label={`Tua lùi ${skipStep} giây`}
                className="inline-flex h-8 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 font-mono text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw className="h-3 w-3" />
                <span>-{skipStep}s</span>
              </button>
            )}

            <button
              type="button"
              disabled={!resolvedAudioUrl || audioError}
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? "Pause audio" : "Play audio"}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="ml-0.5 h-3.5 w-3.5" />
              )}
            </button>

            {workspaceMode === "practice" && (
              <>
                <button
                  type="button"
                  disabled={!resolvedAudioUrl || audioError}
                  onClick={() => handleSkip(skipStep)}
                  title={`Tua nhanh ${skipStep} giây`}
                  aria-label={`Tua nhanh ${skipStep} giây`}
                  className="inline-flex h-8 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 font-mono text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>+{skipStep}s</span>
                  <RotateCw className="h-3 w-3" />
                </button>

                <button
                  type="button"
                  onClick={() => setSkipStep((s) => (s === 5 ? 10 : 5))}
                  title="Đổi bước tua nhanh giữa 5 giây và 10 giây"
                  className="inline-flex h-8 items-center rounded border border-slate-200 bg-slate-100 px-1.5 font-mono text-[10px] font-bold text-slate-600 transition hover:bg-slate-200"
                >
                  {skipStep}s
                </button>
              </>
            )}
          </div>

          {/* Progress Bar (Seekable in Practice Mode, Locked in Exam Mode) */}
          <div className="flex min-w-[160px] flex-1 items-center gap-2.5">
            <span className="w-10 font-mono text-xs text-slate-600">
              {formatAudioTime(currentTime)}
            </span>
            {workspaceMode === "practice" ? (
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.5}
                value={currentTime}
                disabled={!resolvedAudioUrl || audioError || duration === 0}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Audio progress"
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded bg-slate-200 accent-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              />
            ) : (
              <div
                className="relative h-1.5 flex-1 overflow-hidden rounded bg-slate-200"
                title="Exam Mode: thanh tua bị khóa"
              >
                <div
                  className="h-full bg-slate-800 transition-all"
                  style={{
                    width:
                      duration > 0
                        ? `${Math.min(100, (currentTime / duration) * 100)}%`
                        : "0%",
                  }}
                />
              </div>
            )}
            <span className="w-10 text-right font-mono text-xs text-slate-500">
              {formatAudioTime(duration)}
            </span>
          </div>

          {/* Volume control */}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={toggleMute}
              className="text-slate-600 hover:text-slate-900"
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="h-1 w-16 cursor-pointer appearance-none rounded bg-slate-200 accent-slate-700"
            />
          </div>

          {/* Practice Mode extras: Speed + Read Transcript Aloud */}
          {workspaceMode === "practice" ? (
            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center rounded border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleSpeedChange(s)}
                    className={`rounded px-1.5 py-0.5 transition ${
                      speed === s
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              {(test.transcript || !resolvedAudioUrl || audioError) && (
                <button
                  type="button"
                  disabled={!hasSpeechSynthesis}
                  onClick={toggleReadAloud}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition ${
                    isSpeaking
                      ? "border-rose-300 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  } disabled:opacity-50`}
                >
                  {isSpeaking ? (
                    <>
                      <Square className="h-3 w-3" />
                      <span>Dừng đọc</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3 w-3" />
                      <span className="hidden sm:inline">Read Transcript Aloud</span>
                      <span className="sm:hidden">Đọc lời thoại</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              <Lock className="h-3 w-3" />
              Exam Mode
            </span>
          )}

          {/* Mobile Mode Switcher */}
          <button
            type="button"
            onClick={() =>
              setWorkspaceMode((m) => (m === "practice" ? "exam" : "practice"))
            }
            className="ml-auto rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 lg:hidden"
          >
            {workspaceMode === "practice" ? "Practice" : "Exam"}
          </button>
        </div>
      </div>

      {/* ==================== 2. MAIN CONTENT (flex-1 overflow-y-auto) ==================== */}
      <main
        ref={mainRef}
        className={`flex-1 overflow-y-auto px-4 py-5 sm:px-8 ${FONT_CLASSES[fontScale]}`}
      >
        <div className="mx-auto max-w-4xl space-y-6 pb-8">
          {error && (
            <div className="flex items-center gap-2 rounded border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {session.mode === "learn" && (
            <details className="rounded border border-slate-200 bg-white px-4 py-2.5 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-700">
                Gợi ý đáp án theo câu (Chế độ Học)
              </summary>
              <div className="mt-2 space-y-1.5 text-xs text-slate-600">
                {sortedQuestions.map((q) => (
                  <p key={q.id}>
                    <strong>Câu {q.question_number}:</strong>{" "}
                    {q.explanation_vi ||
                      q.explanation_en ||
                      q.accepted_answers?.join(", ")}
                  </p>
                ))}
              </div>
            </details>
          )}

          {/* Inline Dictionary & Translation Panel */}
          {lookupState && (
            <div className="rounded border border-indigo-200 bg-indigo-50/80 p-3.5 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      <Languages className="h-3 w-3" />
                      Tra từ &amp; Dịch
                    </span>
                    <strong className="text-slate-900">
                      {lookupState.text}
                    </strong>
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
                  onClick={() => setLookupState(null)}
                  className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-900"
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
                <div className="mt-2 space-y-1.5">
                  {lookupState.error && (
                    <p className="text-xs text-rose-700">{lookupState.error}</p>
                  )}
                  {lookupState.entry?.meaning_vi && (
                    <p className="rounded bg-white px-3 py-1.5 text-sm font-semibold text-slate-900">
                      {lookupState.entry.meaning_vi}
                    </p>
                  )}
                  {lookupState.entry?.definition && (
                    <p className="text-xs text-slate-700">
                      <strong>Định nghĩa:</strong>{" "}
                      {lookupState.entry.definition}
                    </p>
                  )}
                  {user && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={lookupState.aiLoading}
                        onClick={() => void runAiContextLookup()}
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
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
                        className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span>Lưu Flashcard</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Active Part Content */}
          {activePart && (
            <>
              {/* Part Header */}
              <section className="border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-bold uppercase tracking-wide text-slate-900">
                    {activePart.label}{" "}
                    <span className="font-normal text-slate-400">|</span>{" "}
                    <span className="font-semibold text-slate-700">
                      Questions {activePart.startNum}–{activePart.endNum}
                    </span>
                  </h2>
                  <span className="text-xs text-slate-400">
                    Bôi đen chữ bất kỳ để highlight, gạch chân hoặc tra từ
                  </span>
                </div>
                <p className="mt-1 text-sm italic text-slate-600">
                  {activePart.contextText}
                </p>
              </section>

              {/* Question Groups */}
              <div className="space-y-8">
                {activePart.groups.map((group) => (
                  <section key={group.id} className="space-y-3">
                    {/* Single Group Instruction Header */}
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-slate-900">
                        Questions{" "}
                        {group.startNum === group.endNum
                          ? group.startNum
                          : `${group.startNum}–${group.endNum}`}
                      </h3>
                      <p className="text-sm text-slate-700">
                        {renderHighlightedInstruction(group.instruction)}
                      </p>
                    </div>

                    {/* GROUP TYPE 1: Form / Note / Summary Completion (Unified Exam Paper Block) */}
                    {group.questionType === "fill_blank" && (
                      <div className="rounded-md border border-slate-200 bg-white">
                        <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5">
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            {test.passage_title || test.title}
                          </p>
                        </div>
                        <div className="space-y-1.5 p-4 sm:p-6">
                          {group.questions.map((entry) =>
                            renderInlineCompletionPrompt(entry)
                          )}
                        </div>
                      </div>
                    )}

                    {/* GROUP TYPE 2: Multiple Choice */}
                    {group.questionType === "mcq" && (
                      <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                        {group.questions.map(({ item, flatIndex, qKey }) => {
                          const currentVal = answers[qKey] ?? "";
                          const isActive = activeQuestionKey === qKey;
                          const isFlagged = Boolean(flaggedKeys[qKey]);
                          const promptKey = flatIndex * 2;

                          return (
                            <div
                              key={qKey}
                              ref={(el) => {
                                questionBlockRefs.current[qKey] = el;
                              }}
                              onClick={() => setActiveQuestionKey(qKey)}
                              className={`p-4 sm:px-6 sm:py-5 transition ${
                                isActive ? "bg-indigo-50/25" : ""
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <span
                                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
                                    isActive
                                      ? "bg-indigo-600 text-white"
                                      : currentVal.trim()
                                      ? "bg-slate-800 text-white"
                                      : "border border-slate-300 bg-slate-50 text-slate-700"
                                  }`}
                                >
                                  {item.question_number}
                                </span>
                                <div className="min-w-0 flex-1 space-y-2.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <p
                                      data-l-prompt-index={promptKey}
                                      data-l-raw-text={item.prompt}
                                      onMouseUp={capturePromptSelection}
                                      onTouchEnd={capturePromptSelection}
                                      className="select-text font-medium text-slate-900"
                                    >
                                      {renderAnnotatedSpan(
                                        item.prompt,
                                        promptKey
                                      )}
                                    </p>
                                    {isFlagged && (
                                      <Flag className="mt-1 h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
                                    )}
                                  </div>

                                  <div className="space-y-1.5 pl-0.5">
                                    {(item.options || []).map((opt, oIdx) => {
                                      const prefixMatch = opt
                                        .trim()
                                        .match(/^([A-Z])\s*[.):]\s*/i);
                                      const letter = prefixMatch
                                        ? prefixMatch[1].toUpperCase()
                                        : String.fromCharCode(65 + oIdx);
                                      const checked =
                                        currentVal.toUpperCase() === letter ||
                                        currentVal === opt;
                                      return (
                                        <label
                                          key={opt}
                                          className={`flex cursor-pointer items-center gap-2.5 rounded px-2.5 py-1.5 transition ${
                                            checked
                                              ? "bg-indigo-50 font-medium text-indigo-950"
                                              : "text-slate-700 hover:bg-slate-50"
                                          } ${isLocked ? "cursor-not-allowed opacity-60" : ""}`}
                                        >
                                          <input
                                            type="radio"
                                            name={`lq-${qKey}`}
                                            value={letter}
                                            checked={checked}
                                            disabled={isLocked}
                                            onChange={() => {
                                              setActiveQuestionKey(qKey);
                                              onAnswerChange(qKey, letter);
                                            }}
                                            className="h-4 w-4 accent-indigo-600"
                                          />
                                          <span>{opt}</span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* GROUP TYPE 3: True / False / Not Given */}
                    {group.questionType === "tfng" && (
                      <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                        {group.questions.map(({ item, flatIndex, qKey }) => {
                          const currentVal = answers[qKey] ?? "";
                          const isActive = activeQuestionKey === qKey;
                          const isFlagged = Boolean(flaggedKeys[qKey]);
                          const promptKey = flatIndex * 2;

                          return (
                            <div
                              key={qKey}
                              ref={(el) => {
                                questionBlockRefs.current[qKey] = el;
                              }}
                              onClick={() => setActiveQuestionKey(qKey)}
                              className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 ${
                                isActive ? "bg-indigo-50/25" : ""
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
                                    isActive
                                      ? "bg-indigo-600 text-white"
                                      : currentVal.trim()
                                      ? "bg-slate-800 text-white"
                                      : "border border-slate-300 bg-slate-50 text-slate-700"
                                  }`}
                                >
                                  {item.question_number}
                                </span>
                                <p
                                  data-l-prompt-index={promptKey}
                                  data-l-raw-text={item.prompt}
                                  onMouseUp={capturePromptSelection}
                                  onTouchEnd={capturePromptSelection}
                                  className="select-text text-slate-900"
                                >
                                  {renderAnnotatedSpan(item.prompt, promptKey)}
                                  {isFlagged && (
                                    <Flag className="ml-1.5 inline h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                                  )}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5 pl-9 sm:pl-0">
                                {TFNG_OPTIONS.map((opt) => {
                                  const selected =
                                    currentVal.toUpperCase() === opt;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      disabled={isLocked}
                                      onClick={() => {
                                        setActiveQuestionKey(qKey);
                                        onAnswerChange(qKey, opt);
                                      }}
                                      className={`rounded border px-2.5 py-1 text-xs font-semibold transition ${
                                        selected
                                          ? "border-slate-900 bg-slate-900 text-white"
                                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                      } disabled:opacity-50`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* GROUP TYPE 4: Matching / Map & Diagram Labelling */}
                    {group.questionType === "matching" && (
                      <div
                        className={`rounded-md border border-slate-200 bg-white p-4 sm:p-6 ${
                          group.diagramUrl
                            ? "grid gap-6 md:grid-cols-12"
                            : "space-y-3"
                        }`}
                      >
                        {group.diagramUrl && (
                          <div className="md:col-span-6">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={resolveAudioUrl(group.diagramUrl) || group.diagramUrl}
                              alt="Diagram / Map"
                              className="max-h-96 w-full rounded border border-slate-200 object-contain bg-slate-50"
                            />
                          </div>
                        )}
                        <div
                          className={`space-y-2.5 ${
                            group.diagramUrl ? "md:col-span-6" : ""
                          }`}
                        >
                          {group.questions.map(({ item, flatIndex, qKey }) => {
                            const currentVal = answers[qKey] ?? "";
                            const isActive = activeQuestionKey === qKey;
                            const isFlagged = Boolean(flaggedKeys[qKey]);
                            const promptKey = flatIndex * 2;
                            const opts =
                              item.options && item.options.length > 0
                                ? item.options
                                : ["A", "B", "C", "D", "E", "F", "G", "H"];

                            return (
                              <div
                                key={qKey}
                                ref={(el) => {
                                  questionBlockRefs.current[qKey] = el;
                                }}
                                onClick={() => setActiveQuestionKey(qKey)}
                                className={`flex flex-wrap items-center justify-between gap-3 rounded border px-3 py-2 transition ${
                                  isActive
                                    ? "border-indigo-300 bg-indigo-50/30"
                                    : "border-slate-200"
                                }`}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <span
                                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
                                      isActive
                                        ? "bg-indigo-600 text-white"
                                        : currentVal.trim()
                                        ? "bg-slate-800 text-white"
                                        : "border border-slate-300 bg-slate-50 text-slate-700"
                                    }`}
                                  >
                                    {item.question_number}
                                  </span>
                                  <span
                                    data-l-prompt-index={promptKey}
                                    data-l-raw-text={item.prompt}
                                    onMouseUp={capturePromptSelection}
                                    onTouchEnd={capturePromptSelection}
                                    className="select-text text-slate-900"
                                  >
                                    {renderAnnotatedSpan(
                                      item.prompt,
                                      promptKey
                                    )}
                                  </span>
                                  {isFlagged && (
                                    <Flag className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
                                  )}
                                </div>

                                <select
                                  value={currentVal}
                                  disabled={isLocked}
                                  onFocus={() => setActiveQuestionKey(qKey)}
                                  onChange={(e) =>
                                    onAnswerChange(qKey, e.target.value)
                                  }
                                  aria-label={`Select answer for question ${item.question_number}`}
                                  className="h-8 min-w-[110px] rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 focus:border-indigo-600 focus:outline-none"
                                >
                                  <option value="">-- Chọn --</option>
                                  {opts.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </main>

      {/* ==================== 3. BOTTOM FOOTER NAVIGATOR (h-14 fixed) ==================== */}
      <footer className="flex h-14 shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 sm:px-5">
        {/* Left/Center: Part Tabs + Question Number Boxes */}
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1">
          {parts.map((part) => {
            const isPartActive = part.partNumber === activePart?.partNumber;
            const partQs = part.groups.flatMap((g) => g.questions);

            return (
              <div
                key={part.partNumber}
                className="flex shrink-0 items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActivePartNum(part.partNumber);
                    if (partQs[0]) setActiveQuestionKey(partQs[0].qKey);
                  }}
                  className={`rounded px-2.5 py-1 text-xs font-bold transition ${
                    isPartActive
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {part.label}
                </button>

                {isPartActive && (
                  <div className="flex items-center gap-1">
                    {partQs.map(({ item, qKey }) => {
                      const answered = (answers[qKey] ?? "").trim().length > 0;
                      const active = activeQuestionKey === qKey;
                      const flagged = Boolean(flaggedKeys[qKey]);
                      return (
                        <button
                          key={qKey}
                          type="button"
                          onClick={() => focusQuestion(qKey)}
                          className={`relative flex h-7 min-w-[28px] items-center justify-center rounded border px-1.5 font-mono text-xs font-semibold transition ${
                            answered
                              ? "border-slate-800 bg-slate-800 text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          } ${
                            active
                              ? "ring-2 ring-indigo-500 ring-offset-1"
                              : ""
                          }`}
                        >
                          {item.question_number}
                          {flagged && (
                            <span
                              className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400 ring-1 ring-white"
                              title="Đã cắm cờ xem lại"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right: Review Flag + Prev/Next Arrows */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!activeQuestionKey}
            onClick={toggleFlagActive}
            className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold transition ${
              activeQuestionKey && flaggedKeys[activeQuestionKey]
                ? "border-amber-400 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            title="Cắm cờ xem lại câu hiện tại"
          >
            <Flag
              className={`h-3.5 w-3.5 ${
                activeQuestionKey && flaggedKeys[activeQuestionKey]
                  ? "fill-amber-400 text-amber-500"
                  : ""
              }`}
            />
            <span className="hidden sm:inline">Review</span>
          </button>

          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => jumpRelative(-1)}
            aria-label="Câu trước"
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={
              activeIndex < 0 || activeIndex >= sortedQuestions.length - 1
            }
            onClick={() => jumpRelative(1)}
            aria-label="Câu tiếp theo"
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </footer>

      {/* ==================== NOTES & HIGHLIGHTS SIDE DRAWER ==================== */}
      {notesDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25"
          onClick={() => setNotesDrawerOpen(false)}
        >
          <aside
            className="flex h-full w-full max-w-sm flex-col border-l border-slate-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <StickyNote className="h-4 w-4 text-indigo-600" />
                <span>Ghi chú &amp; Đánh dấu ({totalNotesBadge})</span>
              </h2>
              <button
                type="button"
                onClick={() => setNotesDrawerOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-4 text-sm">
              {/* Scratchpad Notes */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Ghi chú nháp (lưu trên trình duyệt)
                </label>
                <textarea
                  rows={5}
                  value={memo.notes}
                  onChange={(e) => saveMemo({ ...memo, notes: e.target.value })}
                  placeholder="Ghi số câu phân vân, từ khóa nghe được..."
                  className="w-full rounded border border-slate-200 bg-slate-50 p-2.5 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Highlighted keywords in questions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Từ đã đánh dấu ({annotations.length})
                  </span>
                  {annotations.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAnnotations([])}
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Xóa hết
                    </button>
                  )}
                </div>

                {annotations.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Bôi đen chữ trong câu hỏi để tô màu, gạch chân hoặc thêm ghi chú.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {annotations.map((ann) => {
                      const qIdx = Math.floor(ann.paraIndex / 2);
                      const q = sortedQuestions[qIdx];
                      return (
                        <li
                          key={ann.id}
                          className="flex items-start justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {q && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotesDrawerOpen(false);
                                    focusQuestion(q.question_id || q.id);
                                  }}
                                  className="font-mono text-[11px] font-bold text-indigo-700 hover:underline"
                                >
                                  Câu {q.question_number}
                                </button>
                              )}
                              {ann.color && (
                                <span
                                  className={`inline-block h-2.5 w-2.5 rounded-full border ${COLOR_META[ann.color].swatch}`}
                                />
                              )}
                              {ann.underline && (
                                <span className="rounded bg-indigo-100 px-1 text-[10px] font-bold text-indigo-700">
                                  U
                                </span>
                              )}
                            </div>
                            {ann.note && (
                              <p className="mt-1 text-slate-700">{ann.note}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeSingleAnnotation(ann.id)}
                            className="rounded p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Legacy saved text marks */}
              {memo.marks.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Đoạn đã lưu ({memo.marks.length})
                  </span>
                  {memo.marks.map((s, i) => (
                    <div
                      key={i}
                      className="flex items-start justify-between gap-2 rounded border border-slate-200 bg-amber-50/50 p-2 text-xs"
                    >
                      <span className="text-slate-800">{s}</span>
                      <button
                        type="button"
                        onClick={() =>
                          saveMemo({
                            ...memo,
                            marks: memo.marks.filter((_, j) => j !== i),
                          })
                        }
                        className="text-rose-600 hover:underline"
                      >
                        Bỏ
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ==================== FLOATING SELECTION POPOVER ==================== */}
      {selectionDraft && !isLocked && (
        <div
          data-l-popover="true"
          style={{
            position: "fixed",
            top: selectionDraft.rect.top,
            left: selectionDraft.rect.left,
            transform: "translate(-50%, -100%)",
          }}
          onMouseDown={(e) => e.preventDefault()}
          className="z-50 rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-white shadow-lg"
        >
          <div className="flex items-center gap-1">
            {COLOR_KEYS.map((color) => (
              <button
                key={color}
                type="button"
                title={COLOR_META[color].label}
                onClick={() => applySelectionAction({ type: "color", color })}
                className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/15"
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
              className="flex h-7 w-7 items-center justify-center rounded text-slate-100 hover:bg-white/15"
            >
              <Underline className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Thêm ghi chú"
              onClick={() => setNoteInputOpen((v) => !v)}
              className={`flex h-7 w-7 items-center justify-center rounded ${
                noteInputOpen ? "bg-indigo-500" : "hover:bg-white/15"
              }`}
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Xóa đánh dấu"
              onClick={() => applySelectionAction({ type: "clear" })}
              className="flex h-7 w-7 items-center justify-center rounded text-rose-300 hover:bg-rose-500/20"
            >
              <Eraser className="h-4 w-4" />
            </button>

            <span className="mx-0.5 h-4 w-px bg-white/20" />

            <button
              type="button"
              onClick={() => {
                const first = selectionDraft.ranges[0];
                const q = first
                  ? sortedQuestions[Math.floor(first.paraIndex / 2)]
                  : undefined;
                void runLookup(selectionDraft.text, q?.prompt || "");
              }}
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-sky-200 hover:bg-white/15"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>Dịch</span>
            </button>

            {user && (
              <button
                type="button"
                onClick={() => {
                  const first = selectionDraft.ranges[0];
                  const q = first
                    ? sortedQuestions[Math.floor(first.paraIndex / 2)]
                    : undefined;
                  openFlashcardSave(
                    { word: selectionDraft.text },
                    q?.prompt || ""
                  );
                }}
                className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-emerald-200 hover:bg-white/15"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Flashcard</span>
              </button>
            )}
          </div>

          {noteInputOpen && (
            <form
              className="mt-1.5 flex items-center gap-1.5 border-t border-white/15 pt-1.5"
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
                className="w-52 rounded border border-white/20 bg-white/10 px-2 py-1 text-xs text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Lưu
              </button>
            </form>
          )}
        </div>
      )}

      {/* ==================== FLOATING EDIT POPOVER ==================== */}
      {activePopover && !isLocked && (
        <div
          data-l-popover="true"
          style={{
            position: "fixed",
            top: activePopover.rect.top,
            left: activePopover.rect.left,
            transform: "translate(-50%, -100%)",
          }}
          className="z-50 min-w-[220px] rounded-lg border border-slate-700 bg-slate-900 p-2 text-white shadow-lg"
        >
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              {COLOR_KEYS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() =>
                    updateSingleAnnotation(activePopover.annotation.id, {
                      color:
                        activePopover.annotation.color === color ? null : color,
                    })
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded ${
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
              <button
                type="button"
                onClick={() =>
                  updateSingleAnnotation(activePopover.annotation.id, {
                    underline: !activePopover.annotation.underline,
                  })
                }
                className={`flex h-7 w-7 items-center justify-center rounded ${
                  activePopover.annotation.underline
                    ? "bg-indigo-500"
                    : "hover:bg-white/15"
                }`}
              >
                <Underline className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setNoteInputOpen((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded ${
                  noteInputOpen || activePopover.annotation.note
                    ? "bg-indigo-500/80"
                    : "hover:bg-white/15"
                }`}
              >
                <StickyNote className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                removeSingleAnnotation(activePopover.annotation.id)
              }
              className="flex h-7 w-7 items-center justify-center rounded text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {activePopover.annotation.note && !noteInputOpen && (
            <p className="mt-1.5 rounded bg-white/10 px-2 py-1 text-xs text-slate-200">
              {activePopover.annotation.note}
            </p>
          )}

          {noteInputOpen && (
            <form
              className="mt-1.5 flex items-center gap-1.5 border-t border-white/15 pt-1.5"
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
                className="w-44 rounded border border-white/20 bg-white/10 px-2 py-1 text-xs text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-indigo-500 px-2 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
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
