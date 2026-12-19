"use client";

import { useCallback, useEffect, useState } from "react";
import {Listen,useVoice,VoiceBar,say,stopAudio} from "@/components/vocab/Speech";
import {SaveSelection} from "@/components/vocab/Capture";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  getFlashcardStats,
  listVocabularyTopics,
  listVocabularyWords,
  reviewFlashcard,
} from "@/lib/api";
import type {
  FlashcardStatsResponse,
  SM2Rating,
  VocabularyReviewResponse,
  VocabularyTopicSummary,
  VocabularyWord,
} from "@/types/ielts";
import { formatShortDate } from "@/components/Badges";

const DEFAULT_TOPICS = [
  "All",
  "Education",
  "Environment",
  "Technology",
  "Society",
];
const BAND_FILTERS = ["All", "6.5", "7.0", "7.5", "8.0+"] as const;

type BandFilter = (typeof BAND_FILTERS)[number];
type ViewMode = "list" | "flashcard";

const RATING_BUTTONS: Array<{
  rating: SM2Rating;
  label: string;
  hint: string;
  classes: string;
}> = [
  {
    rating: "again",
    label: "Again",
    hint: "Reset (1d)",
    classes:
      "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 hover:border-rose-300",
  },
  {
    rating: "hard",
    label: "Hard",
    hint: "Shorter interval",
    classes:
      "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:border-amber-300",
  },
  {
    rating: "good",
    label: "Good",
    hint: "Standard SM-2",
    classes:
      "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-300",
  },
  {
    rating: "easy",
    label: "Easy",
    hint: "Bonus interval",
    classes:
      "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 hover:border-blue-300",
  },
];

export default function VocabularyPage() {
  const router = useRouter();
  const { user } = useAuth();
  const audio=useVoice();
  const [savingWord,setSavingWord]=useState<VocabularyWord>();

  const [topics, setTopics] = useState<VocabularyTopicSummary[]>([]);
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [flashcardStats, setFlashcardStats] =
    useState<FlashcardStatsResponse | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<string>("All");
  const [selectedBand, setSelectedBand] = useState<BandFilter>("All");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Flashcard SM-2 state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [lastReview, setLastReview] = useState<
    (VocabularyReviewResponse & { word: string; rating: SM2Rating }) | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [topicData, wordData, statsData] = await Promise.all([
        listVocabularyTopics(),
        listVocabularyWords({
          topic: selectedTopic === "All" ? undefined : selectedTopic,
          target_band: selectedBand === "All" ? undefined : selectedBand,
        }),
        user ? getFlashcardStats().catch(() => null) : Promise.resolve(null),
      ]);

      setTopics(topicData);
      setWords(wordData);
      setFlashcardStats(statsData);
      setCardIndex(0);
      setIsFlipped(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load vocabulary from backend."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedTopic, selectedBand, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const topicMap = new Map(topics.map((t) => [t.topic, t]));
  const topicPills = Array.from(
    new Set([...DEFAULT_TOPICS, ...topics.map((t) => t.topic)])
  );

  const currentCard = words[cardIndex] ?? null;
  useEffect(()=>{
    if(audio.voice.auto&&currentCard&&viewMode==="flashcard"){
      say(currentCard.word,audio.voice).catch(()=>setError("Thử giọng đọc khác hoặc nhấn Nghe."));
    }
    return ()=>stopAudio();
  },[currentCard?.word,viewMode,audio.voice]);

  const handleRateCard = async (rating: SM2Rating) => {
    if (!currentCard || reviewing) return;
    if (!user) {
      router.push("/login?next=/vocabulary/library");
      return;
    }
    setReviewing(true);
    setError(null);
    try {
      const updated = await reviewFlashcard(currentCard.id, rating);
      setLastReview({
        ...updated,
        word: currentCard.word,
        rating,
      });

      // Update local progress for this word
      setWords((prev) =>
        prev.map((w) =>
          w.id === currentCard.id
            ? {
                ...w,
                progress: {
                  repetitions: updated.repetitions,
                  ease_factor: updated.ease_factor,
                  interval_days: updated.interval_days,
                  next_review_at: updated.next_review_at,
                  last_rating: updated.last_rating ?? rating,
                },
              }
            : w
        )
      );

      // Refresh topic due counts & personal SM-2 stats immediately
      Promise.all([
        listVocabularyTopics().then(setTopics),
        getFlashcardStats().then(setFlashcardStats),
      ]).catch(() => {});

      // Advance to next card if available
      setIsFlipped(false);
      if (words.length > 1) {
        setCardIndex((prev) => (prev + 1) % words.length);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save SM-2 review."
      );
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="voc space-y-6">
      <Link href="/vocabulary" className="soft">← Sổ từ vựng</Link>
      <VoiceBar {...audio}/>
      {savingWord&&<SaveSelection entry={{word:savingWord.word,meaning_vi:savingWord.meaning_vi,ipa:savingWord.ipa,example_sentence:savingWord.example_sentence,topic:savingWord.topic,part_of_speech:savingWord.part_of_speech,collocations:savingWord.collocations?.join(", ")}} close={()=>setSavingWord(undefined)}/>}
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Kho từ IELTS
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Chọn chủ đề, nghe phát âm và lưu vào bộ từ cá nhân.
          </p>
        </div>

        {/* Mode Toggle */}
        <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-1 sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              viewMode === "list"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <span>Word List</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!user) {
                router.push("/login?next=/vocabulary/library");
                return;
              }
              setViewMode("flashcard");
              setIsFlipped(false);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              viewMode === "flashcard"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>Ôn tập Flashcard</span>
          </button>
        </div>
      </section>

      {/* Per-user SM-2 Flashcard Progress Strip */}
      {user && flashcardStats && (
        <section className="rounded-2xl border border-indigo-200/70 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                <span>Cần ôn hôm nay: {flashcardStats.due_today_count}</span>
              </div>
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                <span>
                  Đã thuộc (Mastered): {flashcardStats.mastered_count} /{" "}
                  {flashcardStats.total_words}
                </span>
              </div>
              <span className="text-xs text-slate-500">
                Đã học: <strong>{flashcardStats.studied_count}</strong> từ
              </span>
            </div>
          </div>

          {flashcardStats.by_topic && flashcardStats.by_topic.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
              {flashcardStats.by_topic.map((ts) => (
                <button
                  key={ts.topic}
                  type="button"
                  onClick={() => setSelectedTopic(ts.topic)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50"
                >
                  <span className="font-semibold text-slate-900">
                    {ts.topic}
                  </span>
                  <span className="text-emerald-700">
                    {ts.mastered_count}/{ts.total_words} thuộc
                  </span>
                  <span className="text-amber-700">• {ts.due_count} đến hạn</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filters */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        {/* Topic Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Topic
          </span>
          {topicPills.map((topic) => {
            const summary = topicMap.get(topic);
            const active = selectedTopic === topic;
            return (
              <button
                key={topic}
                type="button"
                onClick={() => setSelectedTopic(topic)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span>{topic}</span>
                {summary && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {summary.total_words}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Target Band Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Target Band
          </span>
          {BAND_FILTERS.map((band) => {
            const active = selectedBand === band;
            return (
              <button
                key={band}
                type="button"
                onClick={() => setSelectedBand(band)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {band === "All" ? "All" : `Band ${band}`}
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Last SM-2 Review Feedback Toast */}
      {lastReview && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Rated <strong>{lastReview.word}</strong> as{" "}
              <strong className="uppercase">{lastReview.rating}</strong> → New
              interval:{" "}
              <strong>
                {lastReview.interval_days} day
                {lastReview.interval_days === 1 ? "" : "s"}
              </strong>{" "}
              (Next review: {formatShortDate(lastReview.next_review_at)}, EF{" "}
              {lastReview.ease_factor.toFixed(2)})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLastReview(null)}
            className="text-emerald-700 underline hover:text-emerald-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2.5 py-16 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading vocabulary...</span>
        </div>
      ) : words.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-800">
            No vocabulary words match your filters
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try selecting &ldquo;All&rdquo; topics or another target band.
          </p>
        </div>
      ) : viewMode === "list" ? (
        /* WORD LIST MODE */
        <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {words.map((w) => (
            <article
              key={w.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-slate-900">
                      {w.word}
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{w.ipa}</span>
                      <span>•</span>
                      <span className="italic">{w.part_of_speech}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                      Band {w.target_band}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                      {w.topic}
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-sm font-medium text-slate-800">
                  {w.meaning_vi}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Listen text={w.word} voice={audio.voice}/><Listen text={w.example_sentence} voice={audio.voice} label="Nghe câu"/>
                  {user&&<button className="soft" onClick={()=>setSavingWord(w)}>+ Lưu từ</button>}
                </div>

                {w.collocations && w.collocations.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {w.collocations.map((col) => (
                      <span
                        key={col}
                        className="rounded-md border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800"
                      >
                        {col}
                      </span>
                    ))}
                  </div>
                )}

                <p className="mt-3 rounded-lg border border-slate-100 bg-slate-50 p-3 font-serif text-xs italic leading-relaxed text-slate-700">
                  &ldquo;{w.example_sentence}&rdquo;
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  Next: {formatShortDate(w.progress?.next_review_at)}
                </span>
                <span>
                  Interval: {w.progress?.interval_days ?? 0}d • EF{" "}
                  {(w.progress?.ease_factor ?? 2.5).toFixed(2)}
                </span>
              </div>
            </article>
          ))}
        </section>
      ) : (
        /* FLASHCARD SM-2 MODE */
        <section className="mx-auto max-w-2xl space-y-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>
              Card {cardIndex + 1} of {words.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsFlipped(false);
                  setCardIndex((prev) => (prev - 1 + words.length) % words.length);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsFlipped(false);
                  setCardIndex((prev) => (prev + 1) % words.length);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {currentCard && (
            <>
              <div className="flex flex-wrap gap-2"><Listen text={currentCard.word} voice={audio.voice}/><Listen text={currentCard.example_sentence} voice={audio.voice} label="Nghe câu"/><button className="soft" onClick={()=>setSavingWord(currentCard)}>+ Lưu từ</button></div>
              {/* 3D Flip Card */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setIsFlipped((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    setIsFlipped((prev) => !prev);
                  }
                }}
                className="perspective-1000 h-80 w-full cursor-pointer select-none focus:outline-none"
              >
                <div
                  className={`transform-style-3d relative h-full w-full transition-transform duration-500 ${
                    isFlipped ? "rotate-y-180" : ""
                  }`}
                >
                  {/* Front */}
                  <div className="backface-hidden absolute inset-0 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 shadow-md">
                    <div className="flex items-center justify-between">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
                        {currentCard.topic}
                      </span>
                      <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
                        Band {currentCard.target_band}
                      </span>
                    </div>

                    <div className="text-center">
                      <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                        {currentCard.word}
                      </h2>
                      <p className="mt-2 font-mono text-sm text-slate-500">
                        {currentCard.ipa} •{" "}
                        <span className="font-sans italic">
                          {currentCard.part_of_speech}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>
                        Next review:{" "}
                        {formatShortDate(currentCard.progress?.next_review_at)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                        <RotateCw className="h-3.5 w-3.5" />
                        Click to flip
                      </span>
                    </div>
                  </div>

                  {/* Back */}
                  <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col justify-between rounded-2xl border border-slate-900 bg-slate-900 p-8 text-white shadow-md">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-300">
                        {currentCard.word}{" "}
                        <span className="font-mono text-xs text-slate-400">
                          {currentCard.ipa}
                        </span>
                      </span>
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-slate-200">
                        {currentCard.topic} • Band {currentCard.target_band}
                      </span>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Vietnamese Meaning
                        </p>
                        <p className="mt-1 text-xl font-semibold text-white">
                          {currentCard.meaning_vi}
                        </p>
                      </div>

                      {currentCard.collocations &&
                        currentCard.collocations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {currentCard.collocations.map((col) => (
                              <span
                                key={col}
                                className="rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-blue-200"
                              >
                                {col}
                              </span>
                            ))}
                          </div>
                        )}

                      <p className="rounded-xl bg-white/5 p-3.5 font-serif text-sm italic leading-relaxed text-slate-200">
                        &ldquo;{currentCard.example_sentence}&rdquo;
                      </p>
                    </div>

                    <p className="text-right text-xs text-slate-400">
                      Rate your recall below to schedule next SM-2 review
                    </p>
                  </div>
                </div>
              </div>

              {/* SM-2 Rating Buttons */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {RATING_BUTTONS.map((btn) => (
                  <button
                    key={btn.rating}
                    type="button"
                    disabled={reviewing}
                    onClick={() => void handleRateCard(btn.rating)}
                    className={`flex flex-col items-center justify-center rounded-xl border px-4 py-3 text-center transition disabled:cursor-not-allowed disabled:opacity-60 ${btn.classes}`}
                  >
                    <span className="text-sm font-bold">{btn.label}</span>
                    <span className="mt-0.5 text-[11px] opacity-80">
                      {btn.hint}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
