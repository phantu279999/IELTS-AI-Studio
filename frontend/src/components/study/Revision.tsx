"use client";
import {useEffect,useState} from "react";
import {request} from "@/lib/api";
import {send,errorText} from "@/lib/study";
import type {TaskScoringResult as Task} from "@/types/ielts";
type Version={text:string;assisted:boolean;result?:Task;date?:string;simulation?:boolean;feedback?:{reason_vi:string;suggestion:string;exercise:string}};
function Diff({before,after}:{before:string;after:string}){
  const a=Array.from(before),b=Array.from(after);
  let i=0,j=0;
  while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  while(j<a.length-i&&j<b.length-i&&a[a.length-j-1]===b[b.length-j-1])j++;
  return <p className="whitespace-pre-wrap leading-7">{a.slice(0,i).join("")}<del className="bg-red-100 text-red-900">{a.slice(i,a.length-j).join("")}</del> <ins className="bg-teal-100 text-teal-900">{b.slice(i,b.length-j).join("")}</ins>{a.slice(a.length-j).join("")}</p>
}
export function Revision({sid,task,original,mock}:{sid:string;task:Task;original:string;mock:boolean}){
 const url="/study/writing/"+sid+"/"+task.task_number;
 const [versions,setVersions]=useState<Version[]>([{text:original,result:task,assisted:false,simulation:mock}]);
 const [base,setBase]=useState(0),[text,setText]=useState(original),[assisted,setAssisted]=useState(false);
 const [target,setTarget]=useState<number>(),[part,setPart]=useState(0);
 const [msg,setMsg]=useState(""),[busy,setBusy]=useState(true);
 const [feedback,setFeedback]=useState<Version["feedback"]>();
 const [graded,setGraded]=useState<Version>();
 useEffect(()=>{
  let live=true;
  request<{versions:Version[];target:number}>(url).then(r=>{
    if(!live)return;
    setVersions(v=>[v[0],...r.versions]);setTarget(r.target);
    const last=r.versions.at(-1);
    if(last)load(last);
  }).catch(e=>setMsg(errorText(e))).finally(()=>{if(live)setBusy(false)});
  return ()=>{live=false}
 },[url]);
 function load(v:Version){setText(v.text);setAssisted(v.assisted);setPart(0);setGraded(v);setFeedback(v.feedback)}
 const current=versions[base];
 const lines=text.split("\n").filter(x=>x.trim());
 async function save(action:string){
  setBusy(true);setMsg("");
  try{
    const v=await send<Version>(url,{text,action,assisted,paragraph:part});
    setVersions(old=>[...old,v]);setGraded(v);setFeedback(v.feedback);
    setMsg("Đã lưu phiên bản riêng. Điểm thi gốc giữ nguyên.");
  }catch(e){setMsg(errorText(e))}finally{setBusy(false)}
 }
 const report=graded?.result||current.result;
 return <section className="paper voc space-y-4">
   <div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-bold">Viết lại · Task {task.task_number}</h2><span>{versions.length} phiên bản</span></div>
   <fieldset disabled={busy} className="space-y-3 min-w-0">
   <div className="flex flex-wrap gap-2 items-center">
    <label>So với <select value={base} onChange={e=>setBase(+e.target.value)}>{versions.map((v,i)=><option key={i} value={i}>{i?"Lần "+i+(v.assisted?" · Có hỗ trợ":" · Tự viết"):"Bài thi gốc"} {v.result?.task_band} {v.simulation?"(mô phỏng)":""}</option>)}</select></label>
    <button className="soft" onClick={()=>load(current)}>Đưa bản này vào ô sửa</button>
   </div>
   <div className="grid gap-4 lg:grid-cols-2"><div className="note max-h-96 overflow-y-auto"><b>Thay đổi so với bản đã chọn</b><Diff before={current.text} after={text}/></div>
   <textarea rows={12} maxLength={16000} aria-label="Bài sửa" value={text} onChange={e=>{setText(e.target.value);setPart(0);setFeedback(undefined);setGraded(undefined)}}/></div>
   <details><summary>Gợi ý từ phiên bản đối chiếu</summary>{current.result?.criteria.flatMap(c=>c.issues).map((x,i)=>{
    const at=text.indexOf(x.original);
    const unique=at>=0&&text.lastIndexOf(x.original)===at;
    return <p key={i} className="note">{x.original} → {x.replacement} <button className="soft" disabled={!unique} onClick={()=>{setAssisted(true);setGraded(undefined);setText(text.slice(0,at)+x.replacement+text.slice(at+x.original.length))}}>Áp dụng</button> {x.explanation_vi}</p>
   })}<small>Nếu cụm từ lặp lại, hãy chỉnh trực tiếp trong ô sửa.</small></details>
   <label><input type="checkbox" checked={assisted} onChange={e=>setAssisted(e.target.checked)}/> Có sử dụng gợi ý AI</label>
   <div className="flex gap-2 flex-wrap"><button disabled={!text.trim()} className="action" onClick={()=>save("save")}>Lưu bản sửa</button>
   <button className="soft" disabled={!text.trim()} onClick={()=>save("grade")}>Chấm lại Task</button>
   <select aria-label="Chọn đoạn" value={part} onChange={e=>{setPart(+e.target.value);setFeedback(undefined)}}>{lines.map((line,i)=><option value={i} key={i}>Đoạn {i+1} · {line.slice(0,18)}</option>)}</select>
   <button className="soft" disabled={!lines.length} onClick={()=>save("paragraph")}>AI nhận xét đoạn</button></div>
   <small>Chấm lại và nhận xét có thể phát sinh phí API. Mỗi dòng không trống được tính là một đoạn.</small>
   </fieldset>
   <p role="status">{busy?"Đang xử lý…":msg}</p>
   {feedback&&<div className="note"><p>{feedback.reason_vi}</p><p>{feedback.suggestion}</p><b>Bài tập</b><p>{feedback.exercise}</p></div>}
   {report&&<div><b>{graded?.result?"Kết quả bản sửa":"Điểm bản đối chiếu"} · {report.task_band} {(graded?.result?graded:current).simulation?"· Mô phỏng":""}</b>
   <div className="grid gap-2 md:grid-cols-2 mt-2">{report.criteria.map((c,i)=><div key={i} className="note"><b>{[task.task_number===1?"Task Achievement":"Task Response","Coherence & Cohesion","Lexical Resource","Grammar"][i]} · {c.band}</b>{target&&<span> · Còn {Math.max(0,target-c.band).toFixed(1)} đến mục tiêu {target}</span>}<p>{c.weaknesses[0]||c.summary_vi}</p></div>)}</div></div>}
 </section>
}
