"use client";
import Link from "next/link";
import {useParams} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {get,post,useRun,Assignment,Attempt,Badge,Room,skills} from "@/components/classroom/shared";
import {Recorder} from "@/components/classroom/Recorder";
import {resolveAudioUrl} from "@/components/exam/AudioPlayer";
import {errorText} from "@/lib/study";
import {useAuth} from "@/contexts/AuthContext";
type Grade={notes?:{quote:string;feedback:string}[];hidden?:number[];band:number;criteria?:Record<string,number>;comment?:string;quote?:string;audio?:string;tags?:string[];link?:string;by?:string;date?:string};
type Submission=Attempt&{assignment:Assignment;room:string;own:boolean;server:string;student:string;instructions:string;answers:Record<string,string>;questions:{question_id:string;prompt:string;options?:string[];instruction?:string;accepted_answers?:string[];explanation_vi?:string}[];prompt:string;audio?:string;passage?:string;images:string[];transcript?:string;sample?:string;grade:Grade;log:Grade[];result:{message?:string;issues?:{original:string;replacement:string;explanation_vi:string}[];criteria?:{name:string;band:number;summary?:string}[];details?:{correct:boolean}[];correct?:number;total?:number}};
export default function Page(){
 const {id}=useParams<{id:string}>(),{user,loading}=useAuth();
 if(loading)return <p>Đang mở bài…</p>;
 return user?<Work key={user.id+id} id={id}/>:<Link href="/login">Đăng nhập</Link>
}
function Work({id}:{id:string}){
 const path="/submissions/"+id;
 const [s,setS]=useState<Submission>(),[answers,setAnswers]=useState<Record<string,string>>({});
 const [label,setLabel]=useState(""),[seconds,setSeconds]=useState(0),[hint,setHint]=useState(""),[prompt,setPrompt]=useState("");
 const [previous,setPrevious]=useState<Submission>(),[next,setNext]=useState("");
 const {run,busy,status}=useRun();
 const latest=useRef<Record<string,string>>({}),timer=useRef<ReturnType<typeof setTimeout>|null>(null),chain=useRef(Promise.resolve());
 const finished=useRef(false),ready=useRef(true);
 const key="homework.draft."+id;
 async function load(){
  const data=await get<Submission>(path);if(!ready.current)return;
  const working=data.state==="working";
  const diff=Math.max(0,Date.parse(data.until)-Date.parse(data.server));
  finished.current=!working||diff===0;setSeconds(Math.ceil(diff/1000));
  setS(data);latest.current=data.answers;setAnswers(data.answers);
  try{
   const raw=localStorage.getItem(key);
   if(!working)localStorage.removeItem(key);
   else if(raw&&diff>0){latest.current=JSON.parse(raw);setAnswers(latest.current);sync(false)}
  }catch{}
  if(!working){
   const room=await get<Room>("/classes/"+data.room);
   const a=room.assignments.find(x=>x.id===data.assignment.id);
   const row=a?.rows.find(x=>x.attempts.some(t=>t.id===id));
   const prev=row?.attempts.find(t=>t.number===data.number-1);
   if(prev)setPrevious(await get<Submission>("/submissions/"+prev.id));
   if(data.own)setNext(a?.rows.flatMap(x=>x.attempts).find(t=>t.id!==id&&t.state==="review")?.id||"");
  }
 }
 function sync(submit:boolean){
   const payload=latest.current;
   if(timer.current)clearTimeout(timer.current);
   if(submit){finished.current=true;setLabel("Đang nộp…")}
   chain.current=chain.current.then(async()=>{
    try{
     const r=await post<{state:string;expired:boolean}>(path,{answers:payload,submit},"PUT");
     if(!ready.current)return;
     if(latest.current===payload){
      try{localStorage.removeItem(key)}catch{}
      setLabel(r.expired?"Hết giờ, dùng bản đã lưu trước hạn.":"Đã lưu")
     }
     if(r.state!=="working")await load();
    }catch(e){
     if(!ready.current)return;
     setLabel("Chưa đồng bộ · "+errorText(e));
     if(submit){finished.current=false;await load().catch(()=>{})}
     else if(!finished.current&&latest.current===payload)timer.current=setTimeout(()=>sync(false),5000)
    }
   });
   return chain.current
 }
 function edit(k:string,v:string){
  if(finished.current)return;
  const next={...latest.current,[k]:v};
  setAnswers(next);latest.current=next;setLabel("Đang lưu…");
  try{localStorage.setItem(key,JSON.stringify(next))}catch{setLabel("Không lưu được bản cục bộ. Đang gửi máy chủ…")}
  if(timer.current)clearTimeout(timer.current);
  timer.current=setTimeout(()=>sync(false),550)
 }
 useEffect(()=>{
   ready.current=true;run(load);
   const online=()=>{if(finished.current)void load().catch(()=>{});else if(Object.keys(latest.current).length)sync(false)};
   window.addEventListener("online",online);
   return ()=>{ready.current=false;if(timer.current)clearTimeout(timer.current);window.removeEventListener("online",online)}
 },[id]);
 useEffect(()=>{
   if(!s)return;
   if(s.state==="queued"){const t=setTimeout(()=>run(load),4000);return ()=>clearTimeout(t)}
   if(s.state!=="working")return;
   const end=performance.now()+Date.parse(s.until)-Date.parse(s.server);
   const t=setInterval(()=>{
     const n=Math.max(0,Math.ceil((end-performance.now())/1000));setSeconds(n);
     if(!n){finished.current=true;setLabel("Đã hết giờ. Đang lấy kết quả…");if(navigator.onLine){clearInterval(t);post(path,{answers:latest.current,submit:true},"PUT").catch(()=>{}).finally(()=>load().catch(()=>location.reload()))}}
   },1000);
   return ()=>clearInterval(t)
 },[s]);
 if(!s)return <div className="school"><Link className="soft" href="/classroom">Về lớp học</Link>{status}</div>;
 const a=s.assignment,working=s.state==="working",audio=["speaking","shadowing"].includes(a.skill);
 function input(k:string){
   const val=answers[k]||"";
   if(working)return audio?<Recorder value={val} change={v=>edit(k,v)}/>:k==="text"?<><textarea rows={14} maxLength={16000} placeholder="Nhập bài làm…" value={val} onChange={e=>edit(k,e.target.value)}/><small>{val.trim()?val.trim().split(/\s+/).length:0} từ</small></>:<input placeholder="Trả lời…" value={val} onChange={e=>edit(k,e.target.value)}/>;
   if(!val)return <i>Chưa có câu trả lời</i>;
   if(audio)return <audio controls src={val}/>;
   const q=s?.grade?.quote,i=q?val.indexOf(q):-1;
   return <div className="whitespace-pre-wrap">{q&&i>=0?<>{val.slice(0,i)}<mark>{q}</mark>{val.slice(i+q.length)}</>:val}</div>
 }
 async function help(kind:string){const r=await post<{guidance_vi:string}>("/help/"+id,{kind,text:prompt});setHint(r.guidance_vi)}
 return <div className="school voc">
 <div className="line"><Link className="soft" href={"/classroom/"+s.room+"?work="+a.id}>← Về lớp</Link>{next&&<Link className="soft" href={"/classroom/work/"+next}>Bài tiếp theo →</Link>}</div>
 <div className="paper"><span className="eyebrow">{skills[a.skill]} · {s.student} · Lượt {s.number}</span><h2>{a.title}</h2><div className="line"><Badge state={s.state}/>{s.simulation&&<b>Mô phỏng · chưa xác minh</b>}{s.band!=null&&<b>Máy {s.band}/9</b>}{s.teacher!=null&&<b>Giáo viên {s.teacher}/9</b>}</div></div>
 {status}
 {working&&<div className="paper sticky top-0 z-20"><div className="line"><b className={seconds<300?"text-red-700":""}>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</b><span role="status" className="flex-1">{label}</span>
 <button className="action" disabled={!seconds||busy} onClick={()=>{if(confirm("Nộp và khóa lượt làm bài này?"))run(()=>sync(true))}}>Nộp bài</button></div></div>}
 {s.state==="queued"&&<p className="note">Đã nhận bài. Kết quả sẽ tự cập nhật khi chấm xong.</p>}
 {s.state==="review"&&!s.own&&<p className="note">Giáo viên đang xem bài. Bạn sẽ nhận thông báo khi có kết quả.</p>}
 {working&&(a.dictionary||a.hints)&&<details className="paper"><summary>Trợ giúp được phép</summary><input maxLength={500} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Một từ hoặc câu hỏi"/>
 <div className="line">{a.dictionary&&<button className="soft" disabled={busy||!prompt} onClick={()=>run(()=>help("dictionary"))}>Tra kho từ</button>}{a.hints&&<button className="soft" disabled={busy||!prompt} onClick={()=>run(()=>help("hints"))}>Gửi câu hỏi cho AI · có thể mất phí</button>}</div><p>{hint}</p></details>}
 <div className="grid gap-4 lg:grid-cols-2 items-start">
 <section className="paper lg:sticky lg:top-28 max-h-[65vh] overflow-auto"><h2>Đề và hướng dẫn</h2><p className="whitespace-pre-wrap">{s.instructions}</p>
 {s.prompt!==s.instructions&&<b>{s.prompt}</b>}{s.images.map((im,i)=><img alt={"Hình "+(i+1)} key={i} src={im}/>)}
 {s.audio&&<audio controls src={resolveAudioUrl(s.audio)||undefined}/>}<article className="whitespace-pre-wrap leading-8">{s.passage}</article>
 {s.transcript&&<details><summary>Lời thoại</summary><p className="whitespace-pre-wrap">{s.transcript}</p></details>}</section>
 <fieldset className="paper" disabled={working&&(!seconds||busy)}><h2>Bài làm</h2>
 {s.questions.length?s.questions.map((q,i)=><div className="note" key={q.question_id}><b>{i+1}. {q.prompt}</b><small>{q.instruction}</small>
 {q.options?.map((x,j)=><p key={j}>{x}</p>)}{input(q.question_id)}
 {s.result.details?.[i]&&<b>{s.result.details[i].correct?"✓ Đúng":"Cần xem lại"}</b>}
 {q.accepted_answers&&<p>Đáp án · {q.accepted_answers.join(" / ")} {q.explanation_vi}</p>}</div>):input("text")}</fieldset></div>
 {previous&&<details className="paper"><summary>Đối chiếu lượt trước · {previous.teacher??previous.band??"Chưa có điểm"}</summary>{Object.entries(previous.answers).map(([k,v])=>audio?<audio key={k} controls src={v}/>:<p className="whitespace-pre-wrap" key={k}>{v}</p>)}{previous.grade.comment}</details>}
 {s.result.message&&<div className="note">{s.result.message}{s.own&&<button className="soft" disabled={busy} onClick={()=>run(async()=>{await post("/retry/"+id);await load()})}>Thử chấm lại</button>}</div>}
 {!!s.result.criteria?.length&&<section className="paper"><h2>Phân tích theo tiêu chí</h2>
 {s.result.criteria.map(c=><div key={c.name} className="note"><b>{c.name} · {c.band}</b>{c.summary}</div>)}
 {s.result.issues?.map((x,i)=><div className="note" key={i}><p><del>{x.original}</del> → <b>{x.replacement}</b></p>{x.explanation_vi}</div>)}</section>}
 {s.sample&&<details className="paper"><summary>Bài mẫu</summary><p className="whitespace-pre-wrap">{s.sample}</p></details>}
 {s.teacher!=null&&<div className="paper"><h2>Nhận xét của {s.grade.by}</h2><p>{s.grade.comment}</p>{s.grade.notes?.map((n,i)=><div className="note" key={i}><q>{n.quote}</q>{n.feedback}</div>)}{Object.entries(s.grade.criteria||{}).map(([k,v])=><b key={k}>{k} · {v}</b>)}{s.grade.audio&&<audio controls src={s.grade.audio}/>}{s.grade.link&&<a href={s.grade.link} target="_blank" rel="noreferrer">Tài liệu giáo viên gửi ↗</a>}</div>}
 {s.own&&s.state!=="queued"&&<Mark key={id+s.log.length} s={s} reload={load}/>}
 </div>
}
function Mark({s,reload}:{s:Submission;reload:()=>Promise<void>}){
 const {status,busy,run}=useRun();
 const [notes,setNotes]=useState(s.grade.notes||[]),[hidden,setHidden]=useState(s.grade.hidden||[]),[comment,setComment]=useState("");
 const [audio,setAudio]=useState(s.grade.audio||""),[quote,setQuote]=useState(s.grade.quote||"");
 const criteria=s.result.criteria?.map(x=>x.name)||Object.keys(s.grade.criteria||{});
 if(!criteria.length&&["writing","speaking"].includes(s.assignment.skill))criteria.push(...(s.assignment.skill==="writing"?["Task","Coherence","Lexical","Grammar"]:["Fluency","Lexical","Grammar","Pronunciation"]));
 return <form className="paper" onSubmit={e=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const grades=Object.fromEntries(criteria.filter(k=>f.get(k)!=="").map(k=>[k,Number(f.get(k))]));
  const revise=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="revise";
  run(async()=>{await post("/grade/"+s.id,{notes,hidden,band:Number(f.get("band")),comment:f.get("comment"),tags:String(f.get("tags")).split(",").map(x=>x.trim()).filter(Boolean),quote,audio,link:f.get("link"),criteria:grades,revise});await reload()})
 }}>
 <h2>Chấm và trả bài</h2>{status}<fieldset disabled={busy}>
 <div className="cols">{criteria.map((k,i)=><label key={k}>{k}<input type="number" name={k} step=".5" min={0} max={9} defaultValue={s.grade.criteria?.[k]??(s.simulation?"":s.result.criteria?.[i]?.band)}/></label>)}</div>
 <label>Điểm giáo viên /9<input type="number" name="band" step=".5" min={0} max={9} required defaultValue={s.teacher??(s.simulation?"":s.band??"")}/></label>
 <button type="button" className="soft" onMouseDown={e=>e.preventDefault()} onClick={()=>setQuote(window.getSelection()?.toString().trim()||"")}>Dùng đoạn vừa bôi đen</button>
 <label>Trích dẫn bài làm<textarea value={quote} onChange={e=>setQuote(e.target.value)} maxLength={2000}/></label>
 <label>Góp ý cho riêng phần trích dẫn<input value={comment} onChange={e=>setComment(e.target.value)} maxLength={1500}/></label>
 <button type="button" className="soft" disabled={!quote.trim()||!comment.trim()} onClick={()=>{setNotes([...notes,{quote,feedback:comment}]);setQuote("");setComment("")}}>+ Thêm góp ý theo đoạn</button>
 {notes.map((n,i)=><div key={i} className="note"><q>{n.quote}</q>{n.feedback}<button className="soft" type="button" onClick={()=>setNotes(notes.filter((_,j)=>i!==j))}>Bỏ</button></div>)}
 {!!s.result.issues?.length&&<details><summary>Ẩn nhận xét máy chưa phù hợp khi trả bài</summary>{s.result.issues.map((x,i)=><label className="block" key={i}><input type="checkbox" checked={hidden.includes(i)} onChange={()=>setHidden(hidden.includes(i)?hidden.filter(j=>j!==i):[...hidden,i])}/>Ẩn · {x.original} → {x.replacement}</label>)}</details>}
 <label>Nhận xét<textarea rows={4} name="comment" maxLength={6000} defaultValue={s.grade.comment}/></label>
 <label>Nhóm lỗi, cách nhau bằng dấu phẩy<input name="tags" defaultValue={s.grade.tags?.join(", ")}/></label>
 <label>Tài liệu hướng dẫn<input name="link" type="url" defaultValue={s.grade.link}/></label>
 <Recorder value={audio} change={setAudio} limit={4000000}/>
 <div className="line"><button className="action" value="return">Trả điểm</button><button className="soft" value="revise">Yêu cầu sửa và nộp lại</button></div>
 </fieldset>{s.log.length>0&&<details><summary>Lịch sử chấm của giáo viên</summary>{s.log.map((g,i)=><p key={i}>{g.by} · {g.date} · {g.band} · {g.comment}</p>)}</details>}</form>
}
