"use client";
import {useState,useEffect} from "react";
import Link from "next/link";
import {Home,Source,Room,Weak,skills,get,post,useRun} from "./shared";
function local(days:number){
 const now=new Date(Date.now()+days*86400000);
 return new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
export function Choose({room,selected,change}:{room:Room;selected:string[];change:(ids:string[])=>void}){
 return <div className="list note">{room.members.filter(m=>m.state==="active").map(m=><label key={m.id}><input type="checkbox" checked={selected.includes(m.id)} onChange={()=>change(selected.includes(m.id)?selected.filter(k=>k!==m.id):[...selected,m.id])}/>{m.name} · @{m.username}</label>)}<b>Đã chọn {selected.length} học sinh</b></div>
}
export function Assign({room,weak,done}:{room:Room;weak?:Weak;done:()=>void}){
 const [home,setHome]=useState<Home>(),[sources,setSources]=useState<Source[]>([]);
 const [classes,setClasses]=useState([room.id]),[students,setStudents]=useState(weak?.students||[]);
 const [scope,setScope]=useState(weak?"selected":"all"),[skill,setSkill]=useState(weak?"quiz":"writing");
 const [text,setText]=useState(""),[topic,setTopic]=useState(weak?.category||""),[advice,setAdvice]=useState("");
 const [template,setTemplate]=useState<Record<string,string>>({}),[quiz,setQuiz]=useState("");
 const {run,status,busy}=useRun();
 const manual=["essay","correction","dictation","shadowing"].includes(skill);
 const usesAI=["writing","speaking","full"].includes(skill);
 const available=sources.filter(s=>s.skill===(["dictation","shadowing"].includes(skill)?"listening":skill));
 useEffect(()=>{run(async()=>{setTemplate(JSON.parse(localStorage.getItem("class-template."+room.id)||"{}"));setSources(await get<Source[]>("/sources"));setHome(await get<Home>(""))})},[]);
 if(!home)return <div>{status}</div>
 return <form className="paper" onSubmit={e=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const options={minutes:String(f.get("minutes")),attempts:String(f.get("attempts")),target:String(f.get("target")),grading:String(f.get("grading")),reveal:String(f.get("reveal"))};
  run(async()=>{
   const questions=skill==="quiz"?quiz.split("\n").filter(x=>x.trim()).map(l=>{const [prompt,answer]=l.split("|");if(!prompt?.trim()||!answer?.trim())throw Error("Mỗi dòng cần một câu hỏi và đáp án cách nhau bằng |.");return {prompt,answer}}):[];
   const settings={...options,title:f.get("title"),instructions:text,skill:skill==="full"?"reading":skill,classes:["selected","group"].includes(scope)?[room.id]:classes,students,scope,group:f.get("group")||"",below:Number(f.get("below")||5.5),source:f.get("source")||"",task:Number(f.get("task")||2),opens:new Date(String(f.get("opens"))).toISOString(),due:new Date(String(f.get("due"))).toISOString(),grading:manual?"manual":options.grading,late:f.has("late"),dictionary:f.has("dictionary"),hints:f.has("hints"),reveal:f.get("reveal"),sample:f.get("sample"),payer:f.get("payer")||"teacher",questions};
   if(skill==="full")await post("/bundle",{settings,tests:Object.fromEntries(["reading","listening","writing","speaking"].map(k=>[k,f.get("test_"+k)]))});
   else await post("/assign",settings);
   if(f.has("template"))try{localStorage.setItem("class-template."+room.id,JSON.stringify(options))}catch{}
   done()
  })
 }}>
 <h2>Giao bài tập</h2>{status}
 <fieldset disabled={busy}>
 <label>Tiêu đề<input name="title" defaultValue={weak?"Ôn lại · "+weak.category:""} required maxLength={150}/></label>
 <div className="cols"><label>Người nhận<select value={scope} onChange={e=>setScope(e.target.value)}>
 <option value="all">Cả lớp hoặc nhiều lớp</option><option value="selected">Chọn học sinh</option><option value="group">Nhóm nhỏ</option><option value="below">Theo điểm đã trả gần nhất</option></select></label>
 {scope==="group"&&<label>Nhóm<select required name="group"><option value="">Chọn nhóm</option>{room.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>}
 {scope==="below"&&<label>Chỉ giao cho học sinh có điểm dưới<input name="below" type="number" step=".5" min={0} max={9} defaultValue={5.5}/></label>}</div>
 {scope==="selected"?<Choose room={room} selected={students} change={setStudents}/>:scope!=="group"&&<div className="line">{home.classes.filter(c=>c.owner&&!c.archived).map(c=><label key={c.id}><input type="checkbox" disabled={c.id===room.id} checked={classes.includes(c.id)} onChange={e=>setClasses(e.target.checked?[...classes,c.id]:classes.filter(i=>i!==c.id))}/>{c.title}</label>)}</div>}
 <div className="cols"><label>Loại bài<select value={skill} onChange={e=>setSkill(e.target.value)}>{Object.entries(skills).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {!["quiz","essay","correction","full"].includes(skill)&&<label>Đề hoặc bộ từ<select name="source" key={skill} required={skill!=="writing"}><option value="">{skill==="writing"?"Tự nhập đề bên dưới":"Chọn nguồn"}</option>{available.map(t=><option value={t.id} key={t.id}>{t.title}</option>)}</select></label>}
 {skill==="writing"&&<label>Task<select name="task" defaultValue={2}><option value="1">Task 1</option><option value="2">Task 2</option></select></label>}</div>
 <Link href="/import" target="_blank" className="text-indigo-700">Tạo thêm đề từ tài liệu ↗</Link>
 {skill==="full"&&<div className="note"><b>Giao cùng lúc 5 phần thi có thời gian riêng</b><p>Listening 30 phút · Reading 60 phút · Writing 20 + 40 phút · Speaking 15 phút. Chọn đề Writing có cả hai Task.</p>
 {["listening","reading","writing","speaking"].map(k=><label key={k}>{skills[k]}<select name={"test_"+k} required><option value="">Chọn đề</option>{sources.filter(x=>x.skill===k).map(x=><option value={x.id} key={x.id}>{x.title}</option>)}</select></label>)}</div>}
 {skill==="quiz"&&<div className="note">
 <label>Chủ đề hoặc lỗi cần ôn<input value={topic} onChange={e=>setTopic(e.target.value)}/></label>
 <div className="line">{[5,10,20].map(count=><button type="button" key={count} className="soft" disabled={!topic.trim()} onClick={()=>run(async()=>{
 const r=await post<{questions:{prompt:string;answer:string}[];advice_vi:string}>("/practice/"+room.id,{category:topic,count});
 setQuiz(r.questions.map(q=>q.prompt+" | "+q.answer).join("\n"));setAdvice(r.advice_vi)
 })}>AI tạo {count} câu</button>)}</div>
 <small>Gửi chủ đề và số liệu lỗi tổng hợp cho AI, có thể mất phí. Kiểm tra trước khi giao.</small>
 {advice&&<p>{advice}</p>}<label>Mỗi dòng một câu hỏi | đáp án<textarea rows={6} required value={quiz} onChange={e=>setQuiz(e.target.value)} placeholder="She ___ to school every day. | goes"/></label></div>}
 <label>Đề bài hoặc hướng dẫn<textarea rows={4} value={text} onChange={e=>setText(e.target.value)} maxLength={5000}/></label>
 <div className="cols"><label>Mở từ<input required name="opens" type="datetime-local" defaultValue={local(0)}/></label><label>Hạn nộp<input name="due" type="datetime-local" required defaultValue={local(7)}/></label>
 <label hidden={skill==="full"}>Phút mỗi lượt<input name="minutes" required type="number" min="1" max="1440" defaultValue={template.minutes||40}/></label>
 <label>Số lượt<input name="attempts" required type="number" min="1" max="20" defaultValue={template.attempts||1}/></label>
 <label>Mục tiêu /9<input name="target" type="number" step=".5" min={0} max={9} defaultValue={template.target||room.settings.target}/></label>
 <label>Chế độ chấm<select key={String(manual)} name="grading" defaultValue={manual?"manual":template.grading||"review"}>{!manual&&<><option value="review">Máy chấm, giáo viên duyệt</option><option value="auto">Tự động trả điểm</option></>}<option value="manual">Giáo viên chấm tay</option></select></label>
 {usesAI&&<label>Nguồn lượt chấm AI<select name="payer"><option value="teacher">Giáo viên</option><option value="student">Học sinh đồng ý khi làm</option>{home.admin&&<option value="platform">Nền tảng</option>}</select></label>}
 <label>Công bố đáp án và bài mẫu<select defaultValue={template.reveal||"due"} name="reveal"><option value="due">Sau hạn và đã trả bài</option><option value="returned">Khi trả bài</option><option value="never">Không công bố</option></select></label></div>
 <label>Bài mẫu hoặc hướng dẫn giải<textarea name="sample" rows={2}/></label>
 <div className="line"><label><input type="checkbox" name="late"/>Nhận bài muộn</label><label><input type="checkbox" name="dictionary"/>Tra kho từ</label><label><input type="checkbox" name="hints"/>Cho phép gợi ý AI</label></div>
 <label><input type="checkbox" name="template"/>Nhớ thời lượng, lượt, mục tiêu và cách chấm trên máy này</label>
 <p className="muted">Đề được sao chép tại thời điểm giao. Bài có AI có thể phát sinh phí. Nếu hết lượt hoặc đang mô phỏng, giáo viên sẽ duyệt thủ công.</p>
 <button className="action">Giao bài</button>
 </fieldset></form>
}
