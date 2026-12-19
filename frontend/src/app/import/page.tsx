"use client";
import Link from "next/link";
import {useState} from "react";
import {requestMultipart} from "@/lib/api";
import {send,errorText} from "@/lib/study";
import {resolveAudioUrl} from "@/components/exam/AudioPlayer";
type Item={prompt:string;answer:string;evidence:string;explanation:string};
type Draft={title:string;passage:string;questions:Item[];task1:string;task2:string};
const empty={title:"",passage:"",task1:"",task2:"",questions:[]};
const blank={prompt:"",answer:"",evidence:"",explanation:""};
export default function ImportPage(){
 const [raw,setRaw]=useState(""),[skill,setSkill]=useState("reading"),[audio,setAudio]=useState("");
 const [draft,setDraft]=useState<Draft>(empty),[duration,setDuration]=useState(20);
 const [stt,setSTT]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[saved,setSaved]=useState(false);
 function patch(next:Partial<Draft>){setDraft(v=>({...v,...next}));setSaved(false)}
 async function run(fn:()=>Promise<void>){setBusy(true);setMsg("");try{await fn()}catch(e){setMsg(errorText(e))}finally{setBusy(false)}}
 async function upload(file:File,media:boolean){
  const form=new FormData();form.append("file",file);
  const r=await requestMultipart<{text:string;audio_url?:string}>("/imports/"+(media?"audio?transcribe="+stt:"text"),form);
  if(r.audio_url)setAudio(r.audio_url);
  if(r.text)setRaw(r.text);
  setMsg("Đã đọc tệp. Kiểm tra nguồn rồi tách đề.");
 }
 async function outline(ai:boolean){
  const d=await send<Draft>("/imports/outline",{skill,text:raw,ai});
  patch({...d,title:d.title||draft.title});
  setMsg("Đã tách "+d.questions.length+" câu. Kiểm tra nội dung trước khi lưu.");
 }
 async function save(){
  if(!draft.title.trim()||!Number.isInteger(duration)||duration<1||duration>300)throw Error("Nhập tiêu đề và thời lượng 1–300 phút.");
  if(skill==="writing"?!draft.task1.trim()&&!draft.task2.trim():!draft.questions.length||draft.questions.some(q=>!q.prompt.trim()||!q.answer.trim()))throw Error("Cần đề Writing hoặc câu hỏi kèm đáp án.");
  if(skill==="listening"&&!audio)throw Error("Hãy thêm audio.");
  if(skill==="reading"&&!draft.passage.trim())throw Error("Cần bài đọc.");
  await send("/my-materials",{title:draft.title,skill,duration_minutes:duration,
   ...(skill==="writing"?{task1_prompt:draft.task1||null,task2_prompt:draft.task2||null}:{
    ...(skill==="reading"?{passage_content:draft.passage}:{audio_url:audio,transcript:draft.passage}),
    questions:draft.questions.map((q,i)=>({question_id:"q"+(i+1),question_number:i+1,question_type:"fill_blank",prompt:q.prompt,accepted_answers:q.answer.split(";").map(x=>x.trim()).filter(Boolean),evidence:q.evidence,explanation_vi:q.explanation}))})});
  setSaved(true);setMsg("Đã lưu đề riêng tư trong Tài liệu của tôi.");
 }
 return <div className="voc space-y-4">
 <section className="study-banner"><div><strong className="eyebrow">TÀI LIỆU CỦA TÔI</strong><h1>Tạo đề từ tài liệu</h1><p>Trích nội dung, kiểm tra câu hỏi và lưu vào kho riêng.</p></div></section>
 <fieldset disabled={busy} className="space-y-4 min-w-0">
 <section className="paper space-y-3"><h2 className="text-lg font-bold">1 · Chọn nguồn</h2>
 <div className="flex flex-wrap gap-2">{["reading","listening","writing"].map(s=><button key={s} className="soft capitalize" aria-pressed={skill===s} onClick={()=>{setSkill(s);setSaved(false)}}>{s}</button>)}</div>
 {skill==="listening"&&<div className="note space-y-2"><label><input type="checkbox" checked={stt} onChange={e=>setSTT(e.target.checked)}/> Gửi âm thanh cho dịch vụ STT để phiên âm, có thể mất phí</label>
 <label>MP3, WAV, M4A hoặc MP4 · tối đa 32 MB và dưới 40 phút<input type="file" accept="audio/*,video/mp4" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)run(()=>upload(f,true))}}/></label>
 {audio&&<audio className="w-full" controls src={resolveAudioUrl(audio)||undefined}/>}</div>}
 <label>PDF, DOCX, ảnh, Excel, CSV, SRT, VTT hoặc TXT · tối đa 12 MB<input type="file" accept=".pdf,.docx,.jpg,.jpeg,.png,.webp,.xlsx,.txt,.csv,.srt,.vtt" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)run(()=>upload(f,false))}}/></label>
 <textarea rows={7} aria-label="Văn bản nguồn" maxLength={60000} placeholder={"Dán bài đọc ở đây. Mỗi câu hỏi ở một dòng theo mẫu\nQuestion | Answer | Evidence"} value={raw} onChange={e=>setRaw(e.target.value)}/>
 <p className="text-sm">Tách theo dòng nhận cột câu hỏi, đáp án, bằng chứng cách nhau bằng Tab hoặc |. Mốc lời thoại có dạng [12.50] hoặc [01:15]. Tách lại sẽ thay bản xem trước.</p>
 <div className="flex flex-wrap gap-2"><button className="soft" disabled={raw.trim().length<5} onClick={()=>run(()=>outline(false))}>Tách theo dòng</button>
 <button className="soft" disabled={raw.trim().length<5} onClick={()=>run(()=>outline(true))}>Gửi nguồn cho AI tách hoặc tạo câu hỏi · có thể mất phí</button></div></section>
 <section className="paper space-y-3"><h2 className="text-lg font-bold">2 · Duyệt đề</h2>
 <div className="grid gap-3 sm:grid-cols-2"><label>Tên đề<input value={draft.title} onChange={e=>patch({title:e.target.value})}/></label><label>Thời lượng (phút)<input type="number" min={1} max={300} value={duration} onChange={e=>setDuration(+e.target.value)}/></label></div>
 {skill==="writing"?<>(Thêm biểu đồ trong phần sửa tài liệu sau khi lưu.){(["task1","task2"] as const).map(k=><label key={k} className="block">{k}<textarea rows={5} value={draft[k]} onChange={e=>patch({[k]:e.target.value})}/></label>)}</>:<>
 <label>{skill==="reading"?"Bài đọc":"Lời thoại"}<textarea rows={7} value={draft.passage} onChange={e=>patch({passage:e.target.value})}/></label>
 <p>Câu trả lời ngắn · ngăn cách các đáp án hợp lệ bằng dấu chấm phẩy.</p>
 {draft.questions.map((q,i)=><div className="note grid gap-2 md:grid-cols-2" key={i}><b>Câu {i+1}</b><button className="justify-self-end text-rose-700" onClick={()=>patch({questions:draft.questions.filter((_,j)=>j!==i)})}>Xóa câu</button>
 {(["prompt","answer","evidence","explanation"] as const).map((k,n)=><label key={k}>{["Câu hỏi","Đáp án","Trích dẫn nguyên văn","Giải thích"][n]}<input value={q[k]} onChange={e=>patch({questions:draft.questions.map((x,j)=>i===j?{...x,[k]:e.target.value}:x)})}/></label>)}
 {q.evidence&&!draft.passage.includes(q.evidence)&&<span className="text-amber-800">Không tìm thấy trích dẫn trong nguồn.</span>}</div>)}
 <button className="soft" onClick={()=>patch({questions:[...draft.questions,blank]})}>+ Thêm câu</button></>}
 </section>
 <button className="action" disabled={saved} onClick={()=>run(save)}>Đã kiểm tra · Lưu đề riêng tư</button> <Link className="soft" href="/my-materials">Tài liệu của tôi</Link>
 </fieldset><p role="status" className="sticky bottom-2 bg-white rounded-lg shadow px-3">{busy?"Đang xử lý…":msg}</p></div>
}
