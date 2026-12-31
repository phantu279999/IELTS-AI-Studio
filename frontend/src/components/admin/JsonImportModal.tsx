"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  FileJson,
  Loader2,
  Sparkles,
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
import { Textarea } from "@/components/ui/textarea";
import { importAdminMaterialsJson, importMyMaterialsJson } from "@/lib/api";
import type {
  AdminMaterialUpsertPayload,
  LibraryMaterialItem,
} from "@/types/ielts";

interface JsonImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
  mode?: "admin" | "user";
}

const SAMPLE_TEMPLATE = {
  materials: [
    {
      title: "IELTS Reading — Renewable Microgrids in Rural Communities",
      description:
        "Short academic passage exploring how solar microgrids transform off-grid villages.",
      skill: "reading",
      test_format: "academic",
      level: "B2",
      band_range: "6.0-7.0",
      exam_type: "IELTS Academic",
      topic_tags: ["Environment", "Technology"],
      duration_minutes: 15,
      status: "draft",
      passage_title: "Decentralized Energy: The Microgrid Revolution",
      passage_content:
        "For decades, extending national electricity grids to remote rural settlements has proved prohibitively expensive. Recent advances in solar panels and lithium-iron battery storage now allow small communities to generate and manage power locally.\n\nUnlike centralized power stations, microgrids can operate independently during severe weather events, reducing outage times and supporting local clinics, schools, and agricultural cold storage.",
      questions: [
        {
          id: "q1",
          question_number: 1,
          question_type: "tfng",
          prompt:
            "Extending national power grids to remote villages has historically been inexpensive.",
          accepted_answers: ["FALSE"],
          explanation:
            "The passage states that extending national electricity grids has proved 'prohibitively expensive'.",
        },
        {
          id: "q2",
          question_number: 2,
          question_type: "fill_blank",
          prompt:
            "Local microgrids combine solar panels with ________ storage to supply power.",
          accepted_answers: ["battery", "lithium-iron battery"],
          max_words: 2,
          explanation:
            "Paragraph 1 mentions 'solar panels and lithium-iron battery storage'.",
        },
      ],
    },
  ],
};

export function JsonImportModal({
  open,
  onOpenChange,
  onImported,
  mode = "admin",
}: JsonImportModalProps) {
  const [jsonText, setJsonText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    created_count: number;
    items: LibraryMaterialItem[];
  } | null>(null);

  const handleLoadSample = () => {
    setJsonText(JSON.stringify(SAMPLE_TEMPLATE, null, 2));
    setError(null);
    setResult(null);
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      const content = await file.text();
      setJsonText(content);
    } catch {
      setError("Không thể đọc file JSON đã chọn.");
    }
  };

  const handleImport = async () => {
    if (!jsonText.trim()) {
      setError("Vui lòng dán nội dung JSON hoặc tải file .json lên.");
      return;
    }

    let parsed:
      | AdminMaterialUpsertPayload
      | { materials: AdminMaterialUpsertPayload[] };
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      setError(
        `Lỗi cú pháp JSON: ${
          err instanceof Error ? err.message : "Invalid JSON"
        }`
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    setResult(null);

    try {
      const res =
        mode === "user"
          ? await importMyMaterialsJson(parsed)
          : await importAdminMaterialsJson(parsed);
      setResult(res);
      setJsonText("");
      onImported();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Import thất bại. Vui lòng kiểm tra lại cấu trúc JSON."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setJsonText("");
      setError(null);
      setResult(null);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <FileJson className="h-5 w-5 text-indigo-600" />
            <span>Import nhanh từ JSON</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Hỗ trợ import 1 đề thi đơn lẻ hoặc hàng loạt qua mảng{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">
              {"{\"materials\": [...]}"}
            </code>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleLoadSample}
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5 text-indigo-600" />
                Load Sample Template
              </Button>

              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                <span>Chọn file .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    e.target.value = "";
                    void handleFileUpload(file);
                  }}
                />
              </label>
            </div>

            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              <Code2 className="h-3.5 w-3.5" />
              UTF-8 JSON
            </span>
          </div>

          <Textarea
            rows={14}
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value);
              setError(null);
              if (result) setResult(null);
            }}
            placeholder='{"materials": [{ "title": "...", "skill": "reading", ... }]}'
            className="font-mono text-xs leading-relaxed bg-slate-50/50"
          />

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  Đã import thành công {result.created_count} tài liệu!
                </span>
              </div>
              {result.items.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-emerald-700">
                  {result.items.map((item) => (
                    <li key={item.id}>
                      {item.title} ({item.skill} • {item.level})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Đóng
          </Button>
          <Button
            type="button"
            onClick={() => void handleImport()}
            disabled={submitting || !jsonText.trim()}
          >
            {submitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Import JSON
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
