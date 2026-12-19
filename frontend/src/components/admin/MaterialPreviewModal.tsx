"use client";
import {ChartGallery} from "@/components/ChartGallery";

import { useState } from "react";
import {
  BookOpen,
  Clock,
  FileText,
  Headphones,
  Loader2,
  Mic,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LevelBadge, SkillBadge, StatusBadge } from "@/components/Badges";
import { QuestionList } from "@/components/exam/QuestionList";
import { AudioPlayer } from "@/components/exam/AudioPlayer";
import type { AdminMaterialDetail } from "@/types/ielts";

interface MaterialPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  material: AdminMaterialDetail | null;
  loading?: boolean;
  onEdit?: (material: AdminMaterialDetail) => void;
}

export function MaterialPreviewModal({
  open,
  onOpenChange,
  material,
  loading = false,
  onEdit,
}: MaterialPreviewModalProps) {
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string>>(
    {}
  );
  const [showTranscript, setShowTranscript] = useState(false);

  const handleAnswerChange = (qId: string, val: string) => {
    setPreviewAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto bg-slate-50 p-0">
        {loading || !material ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-sm text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
            <span>Đang tải bản xem trước phòng thi...</span>
          </div>
        ) : (
          <>
            {/* Preview Header */}
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-4">
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <SkillBadge skill={material.skill} />
                  <LevelBadge
                    level={material.level}
                    bandRange={material.band_range}
                  />
                  <StatusBadge status={material.status} />
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    <Clock className="h-3 w-3" />
                    {material.duration_minutes} phút
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    {material.exam_type}
                  </span>
                </div>
                <DialogTitle className="mt-2 text-lg font-bold text-slate-900">
                  {material.title}
                </DialogTitle>
                {material.description && (
                  <DialogDescription className="text-xs text-slate-500">
                    {material.description}
                  </DialogDescription>
                )}
              </DialogHeader>
            </div>

            {/* Exam Room Realistic Preview Body */}
            <div className="p-6">
              {(material.skill === "reading" ||
                material.skill === "full_test") && (
                <div className="grid gap-6 lg:grid-cols-12">
                  <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-7">
                    <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-blue-700">
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Reading Passage Preview</span>
                    </div>
                    <h2 className="font-serif text-2xl font-bold tracking-tight text-slate-900">
                      {material.passage_title || material.title}
                    </h2>
                    <div className="mt-5 space-y-5 font-serif text-[16px] leading-8 text-slate-800">
                      {(
                        material.passage_content ||
                        "Chưa có nội dung đoạn văn."
                      )
                        .split(/\n\s*\n/)
                        .map((para, idx) => (
                          <p key={idx} className="whitespace-pre-line">
                            {para.trim()}
                          </p>
                        ))}
                    </div>
                  </article>

                  <div className="lg:col-span-5">
                    {material.questions && material.questions.length > 0 ? (
                      <QuestionList
                        questions={material.questions}
                        answers={previewAnswers}
                        onChange={handleAnswerChange}
                      />
                    ) : (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                        Chưa có câu hỏi nào cho bài đọc này.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {material.skill === "listening" && (
                <div className="mx-auto max-w-4xl space-y-5">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-2 rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-purple-700">
                      <Headphones className="h-3.5 w-3.5" />
                      <span>Listening Room Preview</span>
                    </div>
                    {material.transcript && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowTranscript((prev) => !prev)}
                      >
                        {showTranscript ? "Ẩn Transcript" : "Xem Transcript"}
                      </Button>
                    )}
                  </div>

                  <AudioPlayer
                    audioUrl={material.audio_url}
                    transcript={material.transcript}
                  />

                  {showTranscript && material.transcript && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Audio Transcript
                      </p>
                      <p className="whitespace-pre-line text-sm leading-7 text-slate-700">
                        {material.transcript}
                      </p>
                    </div>
                  )}

                  {material.questions && material.questions.length > 0 ? (
                    <QuestionList
                      questions={material.questions}
                      answers={previewAnswers}
                      onChange={handleAnswerChange}
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                      Chưa có câu hỏi nào cho bài nghe này.
                    </div>
                  )}
                </div>
              )}

              {material.skill === "writing" && (
                <Tabs defaultValue="task1" className="space-y-4">
                  <TabsList className="bg-white border border-slate-200">
                    <TabsTrigger value="task1">
                      Writing Task 1 ({material.task1_min_words || 150}+ words)
                    </TabsTrigger>
                    <TabsTrigger value="task2">
                      Writing Task 2 ({material.task2_min_words || 250}+ words)
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="task1">
                    <div className="grid gap-6 lg:grid-cols-12">
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                        <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-700">
                          <FileText className="h-3.5 w-3.5" />
                          <span>Task 1 Prompt</span>
                        </div>
                        <p className="mt-4 whitespace-pre-line font-serif text-[15px] leading-8 text-slate-800">
                          {material.task1_prompt ||
                            "Chưa có đề bài Writing Task 1."}
                        </p>
                        <ChartGallery kind={material.task1_chart_type} images={material.task1_charts?.length?material.task1_charts:material.task1_chart_url?[material.task1_chart_url]:[]}/>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Khung soạn thảo bài làm (Preview)
                        </p>
                        <div className="mt-3 min-h-[220px] rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 font-serif text-sm text-slate-400">
                          Thí sinh sẽ nhập bài làm Task 1 tại đây (tối thiểu{" "}
                          {material.task1_min_words || 150} từ)...
                        </div>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="task2">
                    <div className="grid gap-6 lg:grid-cols-12">
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                        <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-700">
                          <FileText className="h-3.5 w-3.5" />
                          <span>Task 2 Prompt</span>
                        </div>
                        <p className="mt-4 whitespace-pre-line font-serif text-[15px] leading-8 text-slate-800">
                          {material.task2_prompt ||
                            "Chưa có đề bài Writing Task 2."}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Khung soạn thảo bài làm (Preview)
                        </p>
                        <div className="mt-3 min-h-[220px] rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 font-serif text-sm text-slate-400">
                          Thí sinh sẽ nhập bài luận Task 2 tại đây (tối thiểu{" "}
                          {material.task2_min_words || 250} từ)...
                        </div>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              )}

              {material.skill === "speaking" && (
                <div className="mx-auto max-w-4xl space-y-5">
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    <Mic className="h-3.5 w-3.5" />
                    <span>Speaking Exam Room Preview (Part 1 - 2 - 3)</span>
                  </div>

                  {material.speaking_questions &&
                  material.speaking_questions.length > 0 ? (
                    <div className="space-y-4">
                      {([1, 2, 3] as const).map((partNum) => {
                        const partQs = (
                          material.speaking_questions || []
                        ).filter((q) => q.part === partNum);
                        if (partQs.length === 0) return null;

                        return (
                          <div
                            key={partNum}
                            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                          >
                            <h3 className="text-sm font-bold text-slate-900">
                              Part {partNum}{" "}
                              <span className="font-normal text-slate-500">
                                {partNum === 1
                                  ? "— Introduction & Interview"
                                  : partNum === 2
                                  ? "— Individual Long Turn (Cue Card)"
                                  : "— Two-way Discussion"}
                              </span>
                            </h3>

                            <div className="mt-3 space-y-3">
                              {partQs.map((q, idx) => (
                                <div
                                  key={q.id || `${partNum}-${idx}`}
                                  className={`rounded-xl border p-4 ${
                                    partNum === 2
                                      ? "border-emerald-200 bg-emerald-50/40"
                                      : "border-slate-200 bg-slate-50/50"
                                  }`}
                                >
                                  {partNum === 2 && q.cue_card_title && (
                                    <p className="mb-1 text-xs font-bold uppercase tracking-wider text-emerald-700">
                                      Cue Card: {q.cue_card_title}
                                    </p>
                                  )}
                                  <p className="text-sm font-medium text-slate-900">
                                    {q.prompt_text}
                                  </p>

                                  {partNum === 2 &&
                                    q.cue_card_bullets &&
                                    q.cue_card_bullets.length > 0 && (
                                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                                        {q.cue_card_bullets.map((b, bIdx) => (
                                          <li key={bIdx}>{b}</li>
                                        ))}
                                      </ul>
                                    )}

                                  <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                                    {q.prep_seconds ? (
                                      <span>Prep: {q.prep_seconds}s</span>
                                    ) : null}
                                    {q.max_speaking_seconds ? (
                                      <span>
                                        Max speaking: {q.max_speaking_seconds}s
                                      </span>
                                    ) : null}
                                  </div>

                                  {q.sample_answer && (
                                    <div className="mt-3 rounded-lg border border-indigo-100 bg-white p-3 text-xs text-slate-700">
                                      <span className="inline-flex items-center gap-1 font-semibold text-indigo-700">
                                        <Sparkles className="h-3 w-3" />
                                        Sample Answer:
                                      </span>
                                      <p className="mt-1 leading-relaxed">
                                        {q.sample_answer}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                      Chưa có câu hỏi Speaking nào.
                    </div>
                  )}
                </div>
              )}
            </div>

            <DialogFooter className="sticky bottom-0 z-10 flex items-center justify-between border-t border-slate-200 bg-white px-6 py-3.5">
              <p className="text-xs text-slate-500">
                Đây là bản xem trước giao diện phòng thi. Câu trả lời thử không được lưu.
              </p>
              <div className="flex items-center gap-2">
                {onEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onEdit(material);
                    }}
                  >
                    Chỉnh sửa tài liệu
                  </Button>
                )}
                <Button type="button" onClick={() => onOpenChange(false)}>
                  Đóng xem trước
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
