"use client";
import {useState,useRef,useEffect} from "react";
import {send,errorText} from "@/lib/study";
import {Shadow} from "./Shadow";
import {resolveAudioUrl} from "@/components/exam/AudioPlayer";
import type {SectionGradeResult} from "@/types/ielts";
type Cue={start:number|null;text:string};
export function cues(raw:string):Cue[]{
 const blocks=raw.trim().replace(/\r/g,"").split(/\n\s*\n/);
 const parsed:Cue[]=[];
 for(const block of blocks){
   const s=block.match(/(?:^|\n)(?:(\d+):)?(\d+):(\d+[.,]\d+)\s*-->[^\n]*\n([\s\S]+)/);
   if(s){parsed.push({start:Number(s[1]||0)*3600+Number(s[2])*60+Number(s[3].replace(",",".")),text:s[4].trim()});continue}
   for(const line of block.split("\n")){
     if(!line.trim()||line.trim()==="WEBVTT")continue;
     const m=line.match(/^\[(?:(\d+):)?(\d+(?:\.\d+)?)\]\s*(.*)/);
     parsed.push(m?{start:Number(m[1]||0)*60+Number(m[2]),text:m[3]}:{start:null,text:line.trim()});
   }
 }
 return parsed;
}
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
export function Review({result,raw,url}:{result:SectionGradeResult;raw:string;url?:string|null}){
 const [id,setId]=useState(result.details.find(x=>!x.is_correct)?.question_id||result.details[0]?.question_id);
 const [filter,setFilter]=useState(""),[show,setShow]=useState(true),[now,setNow]=useState(0);
 const [dict,setDict]=useState(""),[checked,setChecked]=useState(false),[loop,setLoop]=useState(false);
 const [start,setStart]=useState(0),[end,setEnd]=useState(0),[cue,setCue]=useState(0);
 const [msg,setMsg]=useState(""),[retry,setRetry]=useState(false),[answer,setAnswer]=useState("");
 const [translation,setTranslation]=useState(""),[translating,setTranslating]=useState(false);
 const audio=useRef<HTMLAudioElement>(null),mark=useRef<HTMLElement>(null);
 const d=result.details.find(x=>x.question_id===id);
 const listening=result.skill==="listening",rows=cues(raw);
 const groups=Array.from(new Set(result.details.map(x=>x.question_type||"other")));
 const quote=d?.source_quote||d?.ai_passage_quote||"";
 const at=quote?raw.toLowerCase().indexOf(quote.toLowerCase()):-1;
 const hit=at>=0?rows.findIndex(x=>!!x.text&&(norm(x.text).includes(norm(quote))||norm(quote).includes(norm(x.text)))):-1;
 const current=rows.reduce((n,x,i)=>x.start!==null&&x.start<=now?i:n,-1);
 useEffect(()=>{if(!listening&&at>=0)mark.current?.scrollIntoView({block:"nearest"})},[id,retry]);
 useEffect(()=>{
   const g=new URLSearchParams(location.search).get("practice");
   const first=result.details.find(x=>x.question_type===g&&!x.is_correct);
   if(g&&first){
     setFilter(g);setId(first.question_id);setRetry(true);
     document.getElementById("practice-again")?.scrollIntoView();
   }
 },[result]);
 function play(i:number){
  const t=rows[i]?.start;
  setCue(i);setTranslation("");setDict("");setChecked(false);setMsg("");
  if(!audio.current||t==null)return;
  setStart(t);setEnd(rows[i+1]?.start??(Number.isFinite(audio.current.duration)?audio.current.duration:0));
  audio.current.currentTime=t;
  audio.current.play().catch(()=>setMsg("Không phát được audio. Kiểm tra tệp âm thanh."));
 }
 function pick(key:string){setId(key);setAnswer("");setRetry(false)}
 if(!d)return null;
 return <section id="practice-again" className="paper voc space-y-4 scroll-mt-24">
 <h3 className="font-bold text-xl">Ôn theo dạng câu hỏi</h3>
 <div className="flex flex-wrap gap-2">{groups.map(g=>{
 const list=result.details.filter(x=>(x.question_type||"other")===g);
 return <button key={g} className="soft" aria-pressed={filter===g} onClick={()=>{setFilter(filter===g?"":g);pick(list.find(x=>!x.is_correct)?.question_id||list[0].question_id)}}>{g} · {list.filter(x=>x.is_correct).length}/{list.length}</button>})}</div>
 <div className="flex flex-wrap gap-2">{result.details.filter(x=>!filter||(x.question_type||"other")===filter).map(x=><button key={x.question_id} className="soft" aria-pressed={id===x.question_id} onClick={()=>pick(x.question_id)}>{x.question_number} {x.is_correct?"✓":"×"}</button>)}</div>
 <div className="note space-y-2"><b>Câu {d.question_number} · {d.prompt}</b>
 <button className="soft ml-2" onClick={()=>{setRetry(!retry);setAnswer("")}}>{retry?"Xem lời giải":"Làm lại câu này"}</button>
 {retry?<><input value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="Thử trả lời lại"/>{answer&&<p>{d.accepted_answers?.some(a=>norm(a)===norm(answer))?"Khớp đáp án":"Chưa trùng đáp án mẫu"}</p>}</>:<>
 <p>{d.explanation_vi||d.ai_explanation_vi||d.explanation_en||d.explanation}</p>
 {d.ai_error_category&&<p>Khả năng mắc lỗi · {d.ai_error_category}</p>}
 {at<0?<p>Chưa có bằng chứng đã xác minh cho câu này.</p>:<blockquote className="border-l-4 border-indigo-400 pl-3">{quote}</blockquote>}</>}</div>
 {!listening&&raw&&<article className="max-h-72 overflow-auto whitespace-pre-wrap leading-8">{at>=0&&!retry?<>{raw.slice(0,at)}<mark ref={mark}>{raw.slice(at,at+quote.length)}</mark>{raw.slice(at+quote.length)}</>:raw}</article>}
 {listening&&<>
 {url&&<audio controls className="w-full" src={resolveAudioUrl(url)||undefined} ref={audio} onEnded={e=>{if(loop&&end>start){e.currentTarget.currentTime=start;void e.currentTarget.play()}}} onTimeUpdate={e=>{const a=e.currentTarget;if(loop&&end>start&&a.currentTime>=end)a.currentTime=start;setNow(a.currentTime)}}/>}
 <div className="flex flex-wrap gap-2 items-center">
 <select aria-label="Tốc độ nghe" onChange={e=>{if(audio.current)audio.current.playbackRate=+e.target.value}} defaultValue={1}>{[.5,.75,1,1.25,1.5].map(x=><option key={x} value={x}>{x}×</option>)}</select>
 <button className="soft" onClick={()=>setStart(now)}>A · {start.toFixed(1)}s</button><button className="soft" onClick={()=>setEnd(now)}>B · {(end||0).toFixed(1)}s</button>
 <button className="soft" disabled={!(end>start)} aria-pressed={loop} onClick={()=>{if(audio.current&&!loop)audio.current.currentTime=start;setLoop(!loop)}}>Lặp A–B</button>
 <button className="soft" onClick={()=>setShow(!show)}>{show?"Ẩn":"Hiện"} lời thoại</button>
 {hit>=0&&rows[hit].start!==null&&<button className="action" onClick={()=>play(hit)}>Nghe đoạn có bằng chứng</button>}</div>
 {!rows.some(x=>x.start!==null)&&<p>Transcript chưa có mốc thời gian. Dùng nút A và B để lặp đoạn tự chọn.</p>}
 <div className="max-h-72 overflow-y-auto">{rows.map((r,i)=><button key={i} className={"block w-full p-2 text-left rounded-lg "+(i===current?"bg-indigo-100 ":i===hit&&!retry?"bg-amber-100 ":"")+(cue===i?"font-bold":"")} onClick={()=>play(i)}>{r.start===null?"#"+(i+1):r.start.toFixed(1)+"s"} · {show?r.text:"•••"}</button>)}</div>
 {rows[cue]&&<><label>Chép lời đoạn {cue+1}<input value={dict} onChange={e=>{setDict(e.target.value);setChecked(false)}}/></label>
 <button className="soft" onClick={()=>setChecked(true)}>Đối chiếu</button>
 {checked&&<p>{norm(dict)===norm(rows[cue].text)?"Chính xác":"Lời thoại · "+rows[cue].text}</p>}</>}
 {rows[cue]&&<div className="space-y-2"><button className="soft" disabled={translating} onClick={async()=>{
 const i=cue;setTranslating(true);
 try{const r=await send<{vietnamese:string}>("/study/translate",{text:rows[i].text});setTranslation("Đoạn "+(i+1)+" · "+r.vietnamese)}
 catch(e){setMsg(errorText(e))}finally{setTranslating(false)}
 }}>{translating?"Đang dịch…":"Dịch đoạn chọn bằng AI · có thể mất phí"}</button><p>{translation}</p></div>}
 <Shadow/>
 <p role="status">{msg}</p>
 </>}
 </section>
}
