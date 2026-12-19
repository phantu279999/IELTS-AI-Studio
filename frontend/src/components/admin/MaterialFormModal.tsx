"use client";
import {ChartEditor} from "./ChartEditor";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  FileAudio,

  Loader2,
  Plus,
  Trash2,
  Upload,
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
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  createAdminMaterial,
  createMyMaterial,
  resolveMediaUrl,
  updateAdminMaterial,
  updateMyMaterial,
  uploadAdminAudio,
  uploadMyAudio,
} from "@/lib/api";
import type {
  AdminMaterialDetail,
  AdminMaterialUpsertPayload,
  AdminSpeakingQuestionInput,
  MaterialSkill,
  MaterialStatus,
  MaterialVisibility,
  QuestionItem,
  QuestionType,
} from "@/types/ielts";

interface MaterialFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingMaterial: AdminMaterialDetail | null;
  onSaved: () => void;
  mode?: "admin" | "user";
}

interface EditableQuestion {
  id: string;
  question_number: number;
  question_type: QuestionType;
  prompt: string;
  instruction: string;
  optionsText: string;
  acceptedAnswersText: string;
  max_words: string;
  max_numbers: string;
  explanation: string;
}

interface EditableSpeakingQuestion {
  part: 1 | 2 | 3;
  order_index: number;
  prompt_text: string;
  cue_card_title: string;
  cue_card_bullets_text: string;
  prep_seconds: number;
  max_speaking_seconds: number;
  is_follow_up: boolean;
  sample_answer: string;
}

const SKILLS: Array<{ value: MaterialSkill; label: string }> = [
  { value: "reading", label: "Reading" },
  { value: "listening", label: "Listening" },
  { value: "writing", label: "Writing" },
  { value: "speaking", label: "Speaking" },
  { value: "full_test", label: "Full Test" },
];

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const BAND_RANGES = ["4.0-5.5", "6.0-7.0", "7.5+"] as const;
const EXAM_TYPES = [
  "IELTS Academic",
  "IELTS General",
  "TOEIC",
  "General English",
] as const;

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: "fill_blank", label: "Fill in the Blank" },
  { value: "tfng", label: "True / False / Not Given" },
  { value: "mcq", label: "Multiple Choice" },
  { value: "matching", label: "Matching" },
];

function createEmptyQuestion(num: number): EditableQuestion {
  return {
    id: `q${num}`,
    question_number: num,
    question_type: "fill_blank",
    prompt: "",
    instruction: "",
    optionsText: "",
    acceptedAnswersText: "",
    max_words: "2",
    max_numbers: "",
    explanation: "",
  };
}

function createEmptySpeakingQuestion(
  part: 1 | 2 | 3,
  orderIndex: number
): EditableSpeakingQuestion {
  return {
    part,
    order_index: orderIndex,
    prompt_text: "",
    cue_card_title: part === 2 ? "" : "",
    cue_card_bullets_text: "",
    prep_seconds: part === 2 ? 60 : 0,
    max_speaking_seconds: part === 2 ? 120 : part === 3 ? 60 : 45,
    is_follow_up: false,
    sample_answer: "",
  };
}

export function MaterialFormModal({
  open,
  onOpenChange,
  editingMaterial,
  onSaved,
  mode = "admin",
}: MaterialFormModalProps) {
  const isUserMode = mode === "user";
  const [step, setStep] = useState<1 | 2>(1);
  const [saving, setSaving] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Metadata
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [skill, setSkill] = useState<MaterialSkill>("reading");
  const [level, setLevel] = useState<string>("B2");
  const [bandRange, setBandRange] = useState<string>("6.0-7.0");
  const [examType, setExamType] = useState<string>("IELTS Academic");
  const [topicTagsText, setTopicTagsText] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number>(20);
  const [status, setStatus] = useState<MaterialStatus>("draft");
  const [visibility, setVisibility] = useState<MaterialVisibility>("public");
  const [isOfficial, setIsOfficial] = useState<boolean>(true);

  // Step 2: Reading / Listening
  const [passageTitle, setPassageTitle] = useState("");
  const [passageContent, setPassageContent] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [transcript, setTranscript] = useState("");
  const [questions, setQuestions] = useState<EditableQuestion[]>([
    createEmptyQuestion(1),
  ]);

  // Step 2: Writing
  const [task1Prompt, setTask1Prompt] = useState("");
  const [charts,setCharts]=useState<string[]>([]);
  const [chartType,setChartType]=useState("auto");
  const [readingCharts,setReadingCharts]=useState(false);
  const [task1ChartUrl, setTask1ChartUrl] = useState("");
  const [task1MinWords, setTask1MinWords] = useState<number>(150);
  const [task2Prompt, setTask2Prompt] = useState("");
  const [task2MinWords, setTask2MinWords] = useState<number>(250);

  // Step 2: Speaking
  const [speakingQuestions, setSpeakingQuestions] = useState<
    EditableSpeakingQuestion[]
  >([
    createEmptySpeakingQuestion(1, 1),
    createEmptySpeakingQuestion(2, 2),
    createEmptySpeakingQuestion(3, 3),
  ]);

  useEffect(() => {
    if (!open) return;
    setReadingCharts(false);
    setCharts(editingMaterial?.task1_charts || []);
    setChartType(editingMaterial?.task1_chart_type || "auto");
    setStep(1);
    setError(null);

    if (editingMaterial) {
      setTitle(editingMaterial.title || "");
      setDescription(editingMaterial.description || "");
      setSkill((editingMaterial.skill as MaterialSkill) || "reading");
      setLevel(editingMaterial.level || "B2");
      setBandRange(editingMaterial.band_range || "6.0-7.0");
      setExamType(editingMaterial.exam_type || "IELTS Academic");
      setTopicTagsText((editingMaterial.topic_tags || []).join(", "));
      setDurationMinutes(editingMaterial.duration_minutes || 20);
      setStatus((editingMaterial.status as MaterialStatus) || "draft");
      setVisibility(
        (editingMaterial.visibility as MaterialVisibility) || "public"
      );
      setIsOfficial(Boolean(editingMaterial.is_official));

      setPassageTitle(editingMaterial.passage_title || "");
      setPassageContent(editingMaterial.passage_content || "");
      setAudioUrl(editingMaterial.audio_url || "");
      setTranscript(editingMaterial.transcript || "");

      const existingQs = editingMaterial.questions || [];
      if (existingQs.length > 0) {
        setQuestions(
          existingQs.map((q: QuestionItem, idx: number) => ({
            id: q.id || q.question_id || `q${idx + 1}`,
            question_number: q.question_number || idx + 1,
            question_type: q.question_type || "fill_blank",
            prompt: q.prompt || "",
            instruction: q.instruction || "",
            optionsText: (q.options || []).join("\n"),
            acceptedAnswersText: (q.accepted_answers || []).join(", "),
            max_words: q.max_words ? String(q.max_words) : "",
            max_numbers: q.max_numbers ? String(q.max_numbers) : "",
            explanation: q.explanation_vi || q.explanation || q.explanation_en || "",
          }))
        );
      } else {
        setQuestions([createEmptyQuestion(1)]);
      }

      setTask1Prompt(editingMaterial.task1_prompt || "");
      setTask1ChartUrl(editingMaterial.task1_chart_url || "");
      setTask1MinWords(editingMaterial.task1_min_words || 150);
      setTask2Prompt(editingMaterial.task2_prompt || "");
      setTask2MinWords(editingMaterial.task2_min_words || 250);

      const existingSpeaking = editingMaterial.speaking_questions || [];
      if (existingSpeaking.length > 0) {
        setSpeakingQuestions(
          existingSpeaking.map((sq, idx) => ({
            part: (sq.part as 1 | 2 | 3) || 1,
            order_index: sq.order_index || idx + 1,
            prompt_text: sq.prompt_text || "",
            cue_card_title: sq.cue_card_title || "",
            cue_card_bullets_text: (sq.cue_card_bullets || []).join("\n"),
            prep_seconds: sq.prep_seconds ?? (sq.part === 2 ? 60 : 0),
            max_speaking_seconds:
              sq.max_speaking_seconds ?? (sq.part === 2 ? 120 : 45),
            is_follow_up: Boolean(sq.is_follow_up),
            sample_answer: sq.sample_answer || "",
          }))
        );
      } else {
        setSpeakingQuestions([
          createEmptySpeakingQuestion(1, 1),
          createEmptySpeakingQuestion(2, 2),
          createEmptySpeakingQuestion(3, 3),
        ]);
      }
    } else {
      setTitle("");
      setDescription("");
      setSkill("reading");
      setLevel("B2");
      setBandRange("6.0-7.0");
      setExamType("IELTS Academic");
      setTopicTagsText("");
      setDurationMinutes(20);
      setStatus("draft");
      setVisibility("public");
      setIsOfficial(true);
      setPassageTitle("");
      setPassageContent("");
      setAudioUrl("");
      setTranscript("");
      setQuestions([createEmptyQuestion(1)]);
      setTask1Prompt("");
      setTask1ChartUrl("");
      setTask1MinWords(150);
      setTask2Prompt("");
      setTask2MinWords(250);
      setSpeakingQuestions([
        createEmptySpeakingQuestion(1, 1),
        createEmptySpeakingQuestion(2, 2),
        createEmptySpeakingQuestion(3, 3),
      ]);
    }
  }, [open, editingMaterial]);

  const parsedTags = topicTagsText
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  const handleAudioUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingAudio(true);
    setError(null);
    try {
      const res = isUserMode
        ? await uploadMyAudio(file)
        : await uploadAdminAudio(file);
      setAudioUrl(res.audio_url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload audio file."
      );
    } finally {
      setUploadingAudio(false);
    }
  };

  const updateQuestion = (
    idx: number,
    patch: Partial<EditableQuestion>
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const addQuestion = () => {
    setQuestions((prev) => [...prev, createEmptyQuestion(prev.length + 1)]);
  };

  const removeQuestion = (idx: number) => {
    setQuestions((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((q, i) => ({
          ...q,
          question_number: i + 1,
          id: q.id || `q${i + 1}`,
        }))
    );
  };

  const updateSpeakingQuestion = (
    idx: number,
    patch: Partial<EditableSpeakingQuestion>
  ) => {
    setSpeakingQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const addSpeakingQuestion = (part: 1 | 2 | 3) => {
    setSpeakingQuestions((prev) => [
      ...prev,
      createEmptySpeakingQuestion(part, prev.length + 1),
    ]);
  };

  const removeSpeakingQuestion = (idx: number) => {
    setSpeakingQuestions((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((q, i) => ({ ...q, order_index: i + 1 }))
    );
  };

  const goToStep2 = () => {
    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề tài liệu trước khi tiếp tục.");
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      setError("Tiêu đề tài liệu không được để trống.");
      setStep(1);
      return;
    }

    if (readingCharts) return;
    if (skill==="writing" && task1ChartUrl.trim() && charts.length) {
      setError("Nhấn Nhập từ URL hoặc xóa liên kết đang nhập để lưu các hình đã chọn."); return;
    }
    setSaving(true);
    setError(null);

    const testFormat =
      examType === "IELTS General" ? "general_training" : "academic";

    const payload: AdminMaterialUpsertPayload = {
      title: title.trim(),
      description: description.trim(),
      skill,
      test_format: testFormat,
      level,
      band_range: bandRange,
      exam_type: examType,
      topic_tags: parsedTags,
      duration_minutes: Math.max(1, Number(durationMinutes) || 20),
      ...(isUserMode
        ? {}
        : {
            status,
            visibility,
            is_official: isOfficial,
          }),
    };

    if (skill === "reading" || skill === "full_test") {
      payload.passage_title = passageTitle.trim() || title.trim();
      payload.passage_content = passageContent.trim();
      payload.questions = questions
        .filter((q) => q.prompt.trim().length > 0)
        .map((q, idx) => ({
          question_id: q.id || `q${idx + 1}`,
          question_number: idx + 1,
          question_type: q.question_type,
          prompt: q.prompt.trim(),
          instruction: q.instruction.trim() || null,
          options:
            q.question_type === "mcq"
              ? q.optionsText
                  .split("\n")
                  .map((o) => o.trim())
                  .filter(Boolean)
              : null,
          accepted_answers: q.acceptedAnswersText
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          max_words: q.max_words ? Number(q.max_words) : null,
          max_numbers: q.max_numbers ? Number(q.max_numbers) : null,
          explanation_vi: q.explanation.trim() || null,
        }));
    } else if (skill === "listening") {
      payload.audio_url = audioUrl.trim() || null;
      payload.transcript = transcript.trim() || null;
      payload.questions = questions
        .filter((q) => q.prompt.trim().length > 0)
        .map((q, idx) => ({
          question_id: q.id || `q${idx + 1}`,
          question_number: idx + 1,
          question_type: q.question_type,
          prompt: q.prompt.trim(),
          instruction: q.instruction.trim() || null,
          options:
            q.question_type === "mcq"
              ? q.optionsText
                  .split("\n")
                  .map((o) => o.trim())
                  .filter(Boolean)
              : null,
          accepted_answers: q.acceptedAnswersText
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
          max_words: q.max_words ? Number(q.max_words) : null,
          max_numbers: q.max_numbers ? Number(q.max_numbers) : null,
          explanation_vi: q.explanation.trim() || null,
        }));
    } else if (skill === "writing") {
      payload.task1_prompt = task1Prompt.trim() || null;
      payload.task1_charts=charts;
      payload.task1_chart_type=chartType;
      payload.task1_chart_url = task1ChartUrl.trim() || null;
      payload.task1_min_words = Math.max(50, Number(task1MinWords) || 150);
      payload.task2_prompt = task2Prompt.trim() || null;
      payload.task2_min_words = Math.max(100, Number(task2MinWords) || 250);
    } else if (skill === "speaking") {
      const formattedSpeaking: AdminSpeakingQuestionInput[] = speakingQuestions
        .filter((sq) => sq.prompt_text.trim().length > 0)
        .map((sq, idx) => ({
          part: sq.part,
          order_index: idx + 1,
          prompt_text: sq.prompt_text.trim(),
          cue_card_title:
            sq.part === 2 ? sq.cue_card_title.trim() || null : null,
          cue_card_bullets:
            sq.part === 2
              ? sq.cue_card_bullets_text
                  .split("\n")
                  .map((b) => b.trim())
                  .filter(Boolean)
              : [],
          prep_seconds: Number(sq.prep_seconds) || 0,
          max_speaking_seconds: Number(sq.max_speaking_seconds) || 60,
          is_follow_up: sq.is_follow_up,
          sample_answer: sq.sample_answer.trim() || null,
        }));
      payload.speaking_questions = formattedSpeaking;
    }

    try {
      if (isUserMode) {
        if (editingMaterial) {
          await updateMyMaterial(editingMaterial.id, payload);
        } else {
          await createMyMaterial(payload);
        }
      } else if (editingMaterial) {
        await updateAdminMaterial(editingMaterial.id, payload);
      } else {
        await createAdminMaterial(payload);
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể lưu tài liệu."
      );
    } finally {
      setSaving(false);
    }
  };

  const resolvedAudioPreview = resolveMediaUrl(audioUrl);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto bg-white p-0">
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-4">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-slate-900">
              {editingMaterial ? "Chỉnh sửa tài liệu" : "Tạo tài liệu mới"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Bước {step}/2:{" "}
              {step === 1
                ? "Thông tin chung & Phân loại"
                : `Nội dung chi tiết (${skill.toUpperCase()})`}
            </DialogDescription>
          </DialogHeader>

          {/* Stepper Indicator */}
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => !readingCharts && setStep(1)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                step === 1
                  ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                  step === 1
                    ? "bg-indigo-600 text-white"
                    : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {step > 1 ? <Check className="h-3 w-3" /> : "1"}
              </span>
              Metadata
            </button>
            <div className="h-px flex-1 bg-slate-200" />
            <button
              type="button"
              onClick={goToStep2}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                step === 2
                  ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${
                  step === 2
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200 text-slate-600"
                }`}
              >
                2
              </span>
              Nội dung bài thi
            </button>
          </div>
        </div>

        <div className="px-6 py-5">
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {step === 1 ? (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Tiêu đề bài thi <span className="text-rose-500">*</span>
                </label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: IELTS Academic Reading — Urban Vertical Farming"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Mô tả ngắn
                </label>
                <Textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mô tả nội dung, dạng câu hỏi chính và mục tiêu luyện tập..."
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Kỹ năng (Skill)
                  </label>
                  <select
                    value={skill}
                    onChange={(e) => setSkill(e.target.value as MaterialSkill)}
                    disabled={Boolean(editingMaterial)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
                  >
                    {SKILLS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Trình độ (CEFR)
                  </label>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Band mục tiêu
                  </label>
                  <select
                    value={bandRange}
                    onChange={(e) => setBandRange(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    {BAND_RANGES.map((b) => (
                      <option key={b} value={b}>
                        Band {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Loại kỳ thi (Exam Type)
                  </label>
                  <select
                    value={examType}
                    onChange={(e) => setExamType(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    {EXAM_TYPES.map((et) => (
                      <option key={et} value={et}>
                        {et}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Thời lượng (phút)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={180}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  />
                </div>

                {!isUserMode && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Trạng thái xuất bản
                    </label>
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as MaterialStatus)
                      }
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="draft">Draft (Bản nháp)</option>
                      <option value="published">Published (Công khai)</option>
                    </select>
                  </div>
                )}
              </div>

              {!isUserMode ? (
                <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Phạm vi hiển thị (Visibility)
                    </label>
                    <select
                      value={visibility}
                      onChange={(e) =>
                        setVisibility(e.target.value as MaterialVisibility)
                      }
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="public">Public (Công khai)</option>
                      <option value="private">Private (Riêng tư)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        Đề chính thức (Official)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Hiển thị nhãn Official trong Thư viện đề thi
                      </p>
                    </div>
                    <Switch
                      checked={isOfficial}
                      onCheckedChange={setIsOfficial}
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-xs text-amber-800">
                  Tài liệu cá nhân luôn ở chế độ <strong>Riêng tư (Private)</strong>{" "}
                  — chỉ riêng bạn mới có thể xem, sửa và vào thi.
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Topic Tags (phân cách bằng dấu phẩy)
                </label>
                <Input
                  value={topicTagsText}
                  onChange={(e) => setTopicTagsText(e.target.value)}
                  placeholder="Environment, Technology, Urbanization"
                />
                {parsedTags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {parsedTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* READING / FULL TEST EDITOR */}
              {(skill === "reading" || skill === "full_test") && (
                <>
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Nội dung bài đọc (Reading Passage)
                    </h3>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Tiêu đề đoạn văn
                      </label>
                      <Input
                        value={passageTitle}
                        onChange={(e) => setPassageTitle(e.target.value)}
                        placeholder="VD: The Rise of Vertical Farming"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Đoạn văn (Hiển thị font Merriweather chuẩn phòng thi)
                      </label>
                      <Textarea
                        rows={8}
                        value={passageContent}
                        onChange={(e) => setPassageContent(e.target.value)}
                        placeholder="Nhập nội dung bài đọc. Cách nhau bằng 1 dòng trống để tách đoạn..."
                        className="bg-white font-serif text-[16px] leading-8"
                      />
                    </div>
                  </div>

                  <ObjectiveQuestionsEditor
                    questions={questions}
                    onAdd={addQuestion}
                    onRemove={removeQuestion}
                    onUpdate={updateQuestion}
                  />
                </>
              )}

              {/* LISTENING EDITOR */}
              {skill === "listening" && (
                <>
                  <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Audio & Transcript
                    </h3>

                    <div className="grid gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-8">
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Audio URL (hoặc tải file lên)
                        </label>
                        <Input
                          value={audioUrl}
                          onChange={(e) => setAudioUrl(e.target.value)}
                          placeholder="/api/v1/speaking/audio/admin_uploads/..."
                        />
                      </div>
                      <div className="flex items-end sm:col-span-4">
                        <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100">
                          {uploadingAudio ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Đang tải...</span>
                            </>
                          ) : (
                            <>
                              <Upload className="h-4 w-4" />
                              <span>Upload Audio</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            disabled={uploadingAudio}
                            onChange={(e) =>
                              void handleAudioUpload(
                                e.target.files?.[0] || null
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>

                    {resolvedAudioPreview && (
                      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
                        <FileAudio className="h-5 w-5 shrink-0 text-purple-600" />
                        <audio
                          controls
                          src={resolvedAudioPreview}
                          className="h-8 w-full"
                        />
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Transcript (Dùng cho xem lại kết quả & Read Aloud)
                      </label>
                      <Textarea
                        rows={5}
                        value={transcript}
                        onChange={(e) => setTranscript(e.target.value)}
                        placeholder="Nhập nội dung audio transcript..."
                        className="bg-white"
                      />
                    </div>
                  </div>

                  <ObjectiveQuestionsEditor
                    questions={questions}
                    onAdd={addQuestion}
                    onRemove={removeQuestion}
                    onUpdate={updateQuestion}
                  />
                </>
              )}

              {/* WRITING EDITOR */}
              {skill === "writing" && (
                <div className="space-y-5">
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Writing Task 1
                      </h3>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Min words:</span>
                        <Input
                          type="number"
                          className="h-8 w-20 bg-white text-xs"
                          value={task1MinWords}
                          onChange={(e) =>
                            setTask1MinWords(Number(e.target.value))
                          }
                        />
                      </div>
                    </div>
                    <Textarea
                      rows={4}
                      value={task1Prompt}
                      onChange={(e) => setTask1Prompt(e.target.value)}
                      placeholder="Nhập đề bài Writing Task 1..."
                      className="bg-white"
                    />
                    <ChartEditor images={charts} onImages={setCharts} kind={chartType} onKind={setChartType}
                      url={task1ChartUrl} onUrl={setTask1ChartUrl} busy={readingCharts} onBusy={setReadingCharts}/>
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Writing Task 2
                      </h3>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Min words:</span>
                        <Input
                          type="number"
                          className="h-8 w-20 bg-white text-xs"
                          value={task2MinWords}
                          onChange={(e) =>
                            setTask2MinWords(Number(e.target.value))
                          }
                        />
                      </div>
                    </div>
                    <Textarea
                      rows={5}
                      value={task2Prompt}
                      onChange={(e) => setTask2Prompt(e.target.value)}
                      placeholder="Nhập đề bài Writing Task 2..."
                      className="bg-white"
                    />
                  </div>
                </div>
              )}

              {/* SPEAKING EDITOR */}
              {skill === "speaking" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Danh sách câu hỏi Speaking (Part 1 / Part 2 / Part 3)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Part 2 hỗ trợ Cue Card với tiêu đề, các ý gợi ý và thời gian chuẩn bị.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {([1, 2, 3] as const).map((p) => (
                        <Button
                          key={p}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => addSpeakingQuestion(p)}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          Part {p}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {speakingQuestions.map((sq, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                      >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                              Part {sq.part}
                            </span>
                            <select
                              value={sq.part}
                              onChange={(e) =>
                                updateSpeakingQuestion(idx, {
                                  part: Number(e.target.value) as 1 | 2 | 3,
                                })
                              }
                              className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700"
                            >
                              <option value={1}>Part 1 — Introduction</option>
                              <option value={2}>Part 2 — Cue Card</option>
                              <option value={3}>Part 3 — Discussion</option>
                            </select>
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              <span>Prep(s):</span>
                              <Input
                                type="number"
                                className="h-7 w-16 text-xs"
                                value={sq.prep_seconds}
                                onChange={(e) =>
                                  updateSpeakingQuestion(idx, {
                                    prep_seconds: Number(e.target.value),
                                  })
                                }
                              />
                              <span>Speak(s):</span>
                              <Input
                                type="number"
                                className="h-7 w-16 text-xs"
                                value={sq.max_speaking_seconds}
                                onChange={(e) =>
                                  updateSpeakingQuestion(idx, {
                                    max_speaking_seconds: Number(
                                      e.target.value
                                    ),
                                  })
                                }
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeSpeakingQuestion(idx)}
                              className="h-7 w-7 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Câu hỏi / Yêu cầu chính
                            </label>
                            <Input
                              value={sq.prompt_text}
                              onChange={(e) =>
                                updateSpeakingQuestion(idx, {
                                  prompt_text: e.target.value,
                                })
                              }
                              placeholder={
                                sq.part === 2
                                  ? "Describe a place you visited that left a strong impression on you."
                                  : "Do you enjoy spending time outdoors? Why or why not?"
                              }
                            />
                          </div>

                          {sq.part === 2 && (
                            <div className="grid gap-3 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-emerald-900">
                                  Cue Card Title
                                </label>
                                <Input
                                  value={sq.cue_card_title}
                                  onChange={(e) =>
                                    updateSpeakingQuestion(idx, {
                                      cue_card_title: e.target.value,
                                    })
                                  }
                                  placeholder="A Memorable Place"
                                  className="bg-white"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-emerald-900">
                                  Cue Card Bullets (mỗi dòng 1 ý)
                                </label>
                                <Textarea
                                  rows={3}
                                  value={sq.cue_card_bullets_text}
                                  onChange={(e) =>
                                    updateSpeakingQuestion(idx, {
                                      cue_card_bullets_text: e.target.value,
                                    })
                                  }
                                  placeholder={"Where it is\nWhen you went there\nWhy it was memorable"}
                                  className="bg-white text-xs"
                                />
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Sample Answer (Câu trả lời mẫu tham khảo)
                            </label>
                            <Textarea
                              rows={2}
                              value={sq.sample_answer}
                              onChange={(e) =>
                                updateSpeakingQuestion(idx, {
                                  sample_answer: e.target.value,
                                })
                              }
                              placeholder="Nhập câu trả lời mẫu Band 7.5+..."
                              className="text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="sticky bottom-0 z-10 flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-4">
          <div>
            {step === 2 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => !readingCharts && setStep(1)}
                disabled={saving||readingCharts}
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Quay lại
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={saving||readingCharts}
            >
              Hủy
            </Button>
            {step === 1 ? (
              <Button type="button" onClick={goToStep2}>
                Tiếp tục
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={saving||readingCharts}
              >
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {editingMaterial ? "Lưu thay đổi" : "Tạo tài liệu"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ObjectiveQuestionsEditor({
  questions,
  onAdd,
  onRemove,
  onUpdate,
}: {
  questions: EditableQuestion[];
  onAdd: () => void;
  onRemove: (idx: number) => void;
  onUpdate: (idx: number, patch: Partial<EditableQuestion>) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">
          Danh sách câu hỏi ({questions.length})
        </h3>
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Thêm câu hỏi
        </Button>
      </div>

      <div className="space-y-3">
        {questions.map((q, idx) => (
          <div
            key={`${q.id}-${idx}`}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-600 text-xs font-semibold text-white">
                  {idx + 1}
                </span>
                <select
                  value={q.question_type}
                  onChange={(e) =>
                    onUpdate(idx, {
                      question_type: e.target.value as QuestionType,
                    })
                  }
                  className="h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700"
                >
                  {QUESTION_TYPES.map((qt) => (
                    <option key={qt.value} value={qt.value}>
                      {qt.label}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onRemove(idx)}
                className="h-7 w-7 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Câu hỏi (Prompt)
                </label>
                <Input
                  value={q.prompt}
                  onChange={(e) => onUpdate(idx, { prompt: e.target.value })}
                  placeholder="Nhập nội dung câu hỏi..."
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Đáp án chấp nhận (cách nhau bằng dấu phẩy)
                </label>
                <Input
                  value={q.acceptedAnswersText}
                  onChange={(e) =>
                    onUpdate(idx, { acceptedAnswersText: e.target.value })
                  }
                  placeholder={
                    q.question_type === "tfng"
                      ? "TRUE"
                      : "vertical farming, hydroponics"
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Giới hạn từ
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={q.max_words}
                    onChange={(e) =>
                      onUpdate(idx, { max_words: e.target.value })
                    }
                    placeholder="VD: 2"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Giới hạn số
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={q.max_numbers}
                    onChange={(e) =>
                      onUpdate(idx, { max_numbers: e.target.value })
                    }
                    placeholder="VD: 1"
                  />
                </div>
              </div>

              {q.question_type === "mcq" && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Các lựa chọn (mỗi dòng 1 phương án)
                  </label>
                  <Textarea
                    rows={3}
                    value={q.optionsText}
                    onChange={(e) =>
                      onUpdate(idx, { optionsText: e.target.value })
                    }
                    placeholder={"A. Option 1\nB. Option 2\nC. Option 3\nD. Option 4"}
                    className="text-xs"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Giải thích đáp án (Explanation)
                </label>
                <Input
                  value={q.explanation}
                  onChange={(e) =>
                    onUpdate(idx, { explanation: e.target.value })
                  }
                  placeholder="Giải thích ngắn gọn lý do chọn đáp án..."
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
