"use client";
import {useState} from "react";
import {ChartEditor} from "@/components/admin/ChartEditor";
import {ChartGallery} from "@/components/ChartGallery";

export default function DemoCharts(){
  const [images,setImages]=useState<string[]>([]);
  const [kind,setKind]=useState("auto");
  const [busy,setBusy]=useState(false);
  const [question,setQuestion]=useState("The charts below show changes in the use of public transport. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.");
  return <div className="space-y-5">
    <section className="paper">
      <strong className="eyebrow">PROJECTLEARNEN · WRITING TASK 1</strong>
      <h1 className="text-2xl font-bold mt-2">Thử thêm hình vào đề Writing</h1>
      <p className="text-slate-600 mt-2">Ảnh chỉ hiển thị trên thiết bị. Bản thử này không lưu dữ liệu và không gọi AI.</p>
    </section>
    <div className="feedback">
      <section className="paper space-y-4">
        <h2 className="font-bold text-lg">Soạn đề</h2>
        <textarea aria-label="Đề bài" value={question} onChange={e=>setQuestion(e.target.value)} rows={5}
          className="block w-full rounded-xl border p-3 text-sm"/>
        <ChartEditor localOnly images={images} onImages={setImages} kind={kind} onKind={setKind}
          busy={busy} onBusy={setBusy} url="" onUrl={()=>{}}/>
      </section>
      <section className="paper">
        <strong className="eyebrow">XEM TRƯỚC PHÒNG THI</strong>
        <p className="whitespace-pre-wrap leading-8 mt-3" lang="en">{question}</p>
        {!images.length && <div className="bg-indigo-50 text-indigo-800 rounded-xl p-5 mt-4 text-sm">Chọn ảnh ở phần Soạn đề để thử phóng to và chuyển hình.</div>}
        <ChartGallery images={images} kind={kind}/>
      </section>
    </div>
  </div>
}
