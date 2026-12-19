"use client";
import {ChartGallery} from "@/components/ChartGallery";

import { useState, useRef } from "react";
import Link from "next/link";
import { ArrowLeft, NotebookPen } from "lucide-react";
import type { WritingScoringOutput, TaskScoringResult } from "@/types/ielts";
import { tutorText } from "@/lib/api";

const tabs=["Tổng quan","Đáp ứng đề","Điểm mạnh","Cần cải thiện","Chữa câu","Nâng cấp","Bài mẫu","Kế hoạch"];
const labels={met:"Đã đạt",partial:"Một phần",missing:"Còn thiếu",unverified:"Chưa xác minh"};
type Props={demoSample?:string;figures?:string[];kind?:string|null;external?:boolean;testTitle:string;sessionId:string;result:WritingScoringOutput;task1Essay:string;task2Essay:string;questions:string[]};

export function WritingResultsView({result:r,demoSample,figures,kind,external,sessionId,testTitle,task1Essay,task2Essay,questions}:Props) {
  const [n,setN]=useState(r.task2 ? 2 : 1);
  const task=n===1?r.task1:r.task2;
  const mock=!!r.evidence?.simulation || r.model_version.startsWith("mock");
  const vision=(r.evidence?.task1 as {vision_model?:string}|undefined)?.vision_model;
  const usage=r.evidence?.token_usage as {prompt_token_count:number;cached_token_count?:number;candidates_token_count:number}|undefined;
  if(!task) return null;
  return <div data-vocab-results className="space-y-4">
      <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">Bôi đen một từ hoặc cụm từ tiếng Anh để tra nghĩa và lưu vào bộ từ sau khi đăng nhập.</p>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link className="soft" href="/"><ArrowLeft size={16}/>Thư viện đề</Link>
      <Link className="soft" href="/notebook"><NotebookPen size={16}/>Sổ lỗi Writing</Link>
    </div>
    <section className="paper flex flex-wrap gap-5 items-center">
      <div className="band">{r.overall_band.toFixed(1)}</div>
      <div className="flex-1 min-w-[165px]">
        <span className="eyebrow">{mock ? "MÔ PHỎNG · KHÔNG PHẢI ĐIỂM AI" : r.task1 && r.task2 ? "WRITING · ĐIỂM AI ƯỚC TÍNH" : "ĐIỂM AI ƯỚC TÍNH CHO MỘT TASK"}</span>
        <h1 className="text-xl font-bold mt-1">{testTitle}</h1>
        {r.needs_manual_review && <p className="text-amber-800">Cần giáo viên kiểm tra lại kết quả.</p>}
      </div>
      {[r.task1,r.task2].map((t,i)=>t && <button key={i} aria-pressed={n===i+1} className="soft" onClick={()=>setN(i+1)}>Task {i+1} · {t.task_band.toFixed(1)}</button>)}
    </section>
    <Feedback key={n} demoSample={demoSample} figures={n===1?figures:[]} kind={kind} external={n===1 && external} task={task} essay={n===1?task1Essay:task2Essay} session={sessionId} question={task.question||questions[n-1]} mock={mock}/>
    <details className="text-xs text-slate-600"><summary className="cursor-pointer">Thông tin lần chấm</summary>
      {r.model_version} · {r.prompt_version} · {r.rubric_version} · {r.processing_time_ms} ms
      {vision && <p>Model đọc hình Task 1 · {vision}</p>}
      {usage && <p>Token đầu vào {usage.prompt_token_count} · Đã dùng lại {usage.cached_token_count ?? "—"} · Đầu ra {usage.candidates_token_count}</p>}
    </details>
  </div>
}

function Feedback({demoSample,figures=[],kind,external,task,essay,session,question,mock}:{demoSample?:string;figures?:string[];kind?:string|null;external?:boolean;task:TaskScoringResult;essay:string;session:string;question:string;mock:boolean}) {
  const [tab,setTab]=useState(0);
  const [index,setIndex]=useState(0);
  const [span,setSpan]=useState<[number,number]>([0,0]);
  const mark=useRef<HTMLElement>(null);
  const names={task_achievement:task.task_number===2?"Task Response":"Task Achievement",coherence_cohesion:"Coherence & Cohesion",lexical_resource:"Lexical Resource",grammatical_range_accuracy:"Grammatical Range & Accuracy"};
  const c=task.criteria[index];
  const req=task.prompt_requirements;
  const issues=task.criteria.flatMap(x=>x.issues).filter(x=>x.original!==x.replacement).sort((a,b)=>a.start_offset-b.start_offset);
  const chars=Array.from(essay);
  function focus(quote:string,start?:number){
    if(!quote || !essay.includes(quote)) return;
    const a=start??Array.from(essay.slice(0,essay.indexOf(quote))).length;
    setSpan([a,a+Array.from(quote).length]);
    requestAnimationFrame(()=>mark.current?.scrollIntoView({block:"center",behavior:"smooth"}));
  }
  const [a,b]=span;
  return <div className="feedback">
    <article className="paper reading-pane">
      <details open className="mb-6"><summary className="eyebrow cursor-pointer">ĐỀ BÀI · TASK {task.task_number}</summary><p lang="en" className="mt-3 whitespace-pre-wrap">{question}</p><ChartGallery images={figures} kind={kind}/></details>
      <div className="flex justify-between items-center"><h2 className="font-bold">Bài viết của bạn</h2><span className="text-sm text-slate-500">{task.word_count} / {req.min_words} từ</span></div>
      <p lang="en" className="whitespace-pre-wrap mt-3 leading-8">{chars.slice(0,a).join("")}<mark ref={mark}>{chars.slice(a,b).join("")}</mark>{chars.slice(b).join("")}</p>
    </article>
    <section className="paper space-y-4">
      <div className="flex gap-2 flex-wrap">{tabs.map((t,i)=><button key={t} aria-pressed={i===tab} className="soft" onClick={()=>{setTab(i);setSpan([0,0])}}>{t}</button>)}</div>
      {figures.length>0 && (tab===0||tab===1) && <div className="space-y-2">
        <h3 className="font-bold">Đối chiếu hình minh họa</h3>
        <div className="text-sm text-slate-600">{task.visual_status==="checked"?"AI đã đối chiếu "+figures.length+" hình. Chọn trích dẫn để xem câu gốc.":task.visual_status==="review"?"AI chưa xác minh đủ dữ liệu. Cần kiểm tra lại.":"Chưa đối chiếu ảnh. Điểm tạm tính từ văn bản."}</div>
        {task.visual_checks?.map((x,i)=><button type="button" key={i} disabled={!x.quote} className="note" onClick={()=>focus(x.quote)}>
          <b className={x.verdict==="supported"?"text-teal-700":"text-amber-800"}>Hình {x.figure} · {{supported:"Khớp với hình",mismatch:"Chưa khớp",missing:"Thiếu thông tin",uncertain:"Chưa rõ"}[x.verdict]}</b>
          {x.quote && <q>{x.quote}</q>}<span className="block">{x.evidence_vi}</span>
        </button>)}
      </div>}
      {tab===0 && <>
        <div className="grid grid-cols-2 gap-2">{task.criteria.map((x,i)=><button key={i} className="score" aria-pressed={index===i} onClick={()=>setIndex(i)}><b>{x.band.toFixed(1)}</b>{names[x.criterion]}</button>)}</div>
        {c && <><h2 className="font-bold">{names[c.criterion]}</h2><p>{c.summary_vi}</p>
          {c.dimensions?.map((d,i)=><button className="note" key={i} onClick={()=>focus(d.quote)}><b>{d.name} · {d.level}/5</b>
            <progress value={d.level} max={5}/>{d.reason_vi}<q>{d.quote}</q></button>)}</>}
        {task.consistency_warnings.map((w,i)=><p key={i} className="text-sm text-amber-800">{w}</p>)}
        <button className="action" onClick={()=>setTab(4)}>Xem góp ý từng câu ({issues.length})</button>
      </>}
      {tab===1 && <>
        <h2 className="font-bold">{req.checks?.length ? req.checks.filter(x=>x.status==="met").length+"/"+req.required_elements.length+" yêu cầu đã đạt" : "Yêu cầu của đề · Chưa có đánh giá từng ý"}</h2>
        {req.required_elements.map((e,i)=>{
          const x=req.checks?.[i];
          return <button className="note" key={i} disabled={!x?.quote} onClick={()=>x && focus(x.quote)}>
            {x && <strong className={x.status==="met"?"text-teal-700":"text-amber-800"}>{labels[x.status]} · </strong>}{e}
            {x?.quote && <q>{x.quote}</q>}<span className="block">{x?.suggestion_vi}</span></button>
        })}
      </>}
      {(tab===2||tab===3) && task.criteria.map(x=><div className="note" key={x.criterion}><b>{names[x.criterion]}</b><ul className="list-disc pl-5">{(tab===2?x.strengths:x.weaknesses).map((s,i)=><li key={i}>{s}</li>)}</ul></div>)}
      {tab===4 && <>
        <p>{issues.length?"Chọn một góp ý để xem vị trí trong bài.":"Chưa có lỗi kèm cách sửa cụ thể."}</p>
        {issues.map((x,i)=><button key={i} className="note" onClick={()=>focus(x.original,x.start_offset)}>
          <small>{names[x.criterion]} · {x.category || x.severity}</small>
          <span className="block my-2"><del className="text-rose-700">{x.original}</del> → <b className="text-teal-700">{x.replacement}</b></span>{x.explanation_vi}
        </button>)}
        {task.minimal_revision && <details><summary>Bản sửa tối thiểu</summary>{task.minimal_revision}</details>}
      </>}
      {[5,6].map(i=><div key={i} hidden={tab!==i}>{external ? <p>Hình chỉ có liên kết ngoài. Cần lưu tệp ảnh vào đề và bắt đầu phiên mới để tạo bài.</p> : <Tutor session={session} n={task.task_number} mock={mock} upgrade={i===5} existing={i===5?task.upgraded_revision:demoSample||""}/>}</div>)}
      {tab===7 && <>
        <h2 className="font-bold">Ưu tiên cho lần viết tiếp theo</h2>
        {[...task.criteria].sort((x,y)=>x.band-y.band).slice(0,2).map((x,i)=><div className="note" key={i}><b>{i+1}. {names[x.criterion]}</b><p>{x.weaknesses[0]||x.summary_vi}</p></div>)}
        <p>Viết lại đoạn yếu nhất, đối chiếu với bản nâng cấp rồi làm lại đề để theo dõi tiến bộ.</p>
        <Link className="action" href="/notebook">Luyện lỗi đã gặp</Link>
      </>}
    </section>
  </div>
}

function Tutor({session,n,mock,upgrade,existing}:{session:string;n:number;mock:boolean;upgrade:boolean;existing:string}) {
  const [text,setText]=useState(existing);
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  async function generate(){
    setBusy(true);setErr("");
    try {setText((await tutorText(session,n,upgrade?"upgrade":"sample")).text)}
    catch(e){setErr(e instanceof Error?e.message:"Chưa thể tạo bài.")}
    finally{setBusy(false)}
  }
  if(text) return <p lang="en" className="whitespace-pre-wrap leading-8">{text}</p>
  if(mock) return <p>Bật dịch vụ AI để tạo bài.</p>
  return <div className="space-y-3">
    <p>{upgrade?"Giữ ý của bạn và cải thiện cách diễn đạt.":"Tham khảo một cách triển khai độc lập cho đề này."} Nếu chưa có bản lưu, thao tác này sẽ gọi AI.</p>
    <button className="action" disabled={busy} onClick={generate}>{busy?"Đang chuẩn bị…":upgrade?"Mở bản nâng cấp":"Mở bài mẫu"}</button>
    <p role="status">{err}</p>
  </div>
}
