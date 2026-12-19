"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {request} from "@/lib/api";
import {send,errorText} from "@/lib/study";
type Goal={current:number;target:number;minutes:number;exam:string;focus:string;topic:string};
type Plan={homework:{id:string;room:string;title:string;group:string;due:string;revise:boolean}[];goal:Goal;configured:boolean;days:number;date:string;priority:string[];counts:Record<string,number>;scores:Record<string,number|null>;tasks:{key:string;title:string;minutes:number;done:boolean;href:string}[];accuracy:{skill:string;kind:string;correct:number;total:number}[]};
type Advice={advice_vi:string;practice_vi:string;checkpoint_vi:string};
export default function PlanPage(){
 const [plan,setPlan]=useState<Plan>(),[form,setForm]=useState<Goal>(),[edit,setEdit]=useState(false);
 const [msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[advice,setAdvice]=useState<Advice>();
 async function run(fn:()=>Promise<void>){setBusy(true);setMsg("");try{await fn()}catch(e){setMsg(errorText(e))}finally{setBusy(false)}}
 async function load(){
  const p=await request<Plan>("/study/plan");
  setPlan(p);setForm(p.goal);setEdit(!p.configured);
 }
 useEffect(()=>{run(load)},[]);
 if(!plan||!form)return <p>{msg||"Đang tính lịch học…"}</p>;
 const goal=plan.goal;
 const minutes=plan.tasks.reduce((a,t)=>a+(t.done?t.minutes:0),0);
 return <div className="voc space-y-5">
 <section className="study-banner"><div className="space-y-3"><strong className="eyebrow">KẾ HOẠCH NGÀY {plan.date}</strong>
 <h1>{plan.configured?"Mục tiêu IELTS "+goal.target.toFixed(1):"Tạo lộ trình của bạn"}</h1>
 <p>{plan.days<0?"Đã qua ngày thi, hãy cập nhật mục tiêu.":plan.days+" ngày đến kỳ thi"} · {goal.minutes} phút mỗi ngày</p>
 <div className="flex flex-wrap gap-2"><button className="soft" onClick={()=>setEdit(!edit)}>{edit?"Thu gọn":"Điều chỉnh mục tiêu"}</button><Link className="action" href="/rooms">Thi thử đầu vào</Link></div></div></section>
 {edit&&<form className="paper grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={e=>{e.preventDefault();run(async()=>{await send("/study/goal",form,"PUT");setAdvice(undefined);await load()})}}>
 {(["current","target","minutes"] as const).map((k,i)=><label key={k}>{["Band tự đánh giá","Band mục tiêu","Số phút mỗi ngày"][i]}<input type="number" required min={[0,1,10][i]} step={i===2?1:.5} max={i===2?240:9} value={form[k]} onChange={e=>setForm({...form,[k]:+e.target.value})}/></label>)}
 <label>Ngày thi<input type="date" required min={plan.date} value={form.exam} onChange={e=>setForm({...form,exam:e.target.value})}/></label>
 <label>Kỹ năng cần ưu tiên<select className="block w-full mt-1" value={form.focus} onChange={e=>setForm({...form,focus:e.target.value})}>{Object.keys(plan.scores).map(s=><option key={s}>{s}</option>)}</select></label>
 <label>Chủ đề yêu thích<input value={form.topic} maxLength={100} onChange={e=>setForm({...form,topic:e.target.value})}/></label>
 <button className="action" disabled={busy}>Lưu và lập kế hoạch</button></form>}
 {msg&&<p role="alert">{msg}</p>}
 {!!plan.homework?.length&&<section className="paper space-y-2"><h2 className="font-bold text-xl">Bài tập giáo viên giao</h2>{plan.homework.map(a=><Link key={a.id} className="note" href={"/classroom/"+a.room+"?work="+a.id}>{a.revise?"Sửa lại · ":""}<b>{a.title}</b> · {a.group} · Hạn {new Date(a.due).toLocaleString("vi-VN")}</Link>)}</section>}
 <div className="grid lg:grid-cols-5 gap-4">
 <section className="paper space-y-3 lg:col-span-3"><h2 className="font-bold text-xl">Việc hôm nay · {minutes}/{goal.minutes} phút</h2>
 <progress value={minutes} max={goal.minutes}/>
 {plan.tasks.map(t=><div key={t.key} className="note flex gap-3 items-center">
 <input type="checkbox" disabled={busy} aria-label={t.title} checked={t.done} onChange={()=>run(async()=>{await send("/study/daily",{task:t.key,done:!t.done},"PUT");await load()})}/>
 <Link href={t.href} className={"flex-1 font-medium text-indigo-800 "+(t.done?"line-through":"")}>{t.title} →</Link><span>{t.minutes} phút</span></div>)}
 <p className="text-sm text-slate-600">Đánh dấu khi hoàn thành. Số phút là thời lượng đã lên kế hoạch. Lịch cập nhật theo bài thi, lỗi chưa sửa và thẻ đến hạn.</p>
 </section>
 <section className="paper lg:col-span-2 space-y-3"><h2 className="font-bold text-xl">Ưu tiên luyện tập</h2>
 {plan.priority.map(s=><div key={s}><div className="flex justify-between"><b className="capitalize">{s}</b><span>{plan.scores[s]===null?"Chưa có điểm":plan.scores[s]+" · "+plan.counts[s]+" bài"}</span></div><progress max={9} value={plan.scores[s]||0}/></div>)}
 <p className="text-xs">Trung bình tối đa 5 kết quả gần nhất trong lịch sử được xét. Không tính chế độ học có gợi ý và bài mô phỏng được nhận diện.</p></section>
 </div>
 <section className="paper space-y-3"><h2 className="font-bold text-xl">Huấn luyện viên AI</h2>
 <p>Chỉ gửi mục tiêu, chủ đề, điểm và thống kê dạng câu. Có thể phát sinh phí API. Lịch tự động ở trên vẫn dùng được khi tắt AI.</p>
 <button className="action" disabled={busy} onClick={()=>run(async()=>setAdvice(await send<Advice>("/study/coach",{})))}>{busy?"Đang cập nhật…":"Nhận bài tập hôm nay"}</button>
 {advice&&<div className="note space-y-2"><p>{advice.advice_vi}</p><b>Bài tập</b><p>{advice.practice_vi}</p><b>Tự kiểm tra</b><p>{advice.checkpoint_vi}</p></div>}</section>
 {!!plan.accuracy.length&&<section className="paper space-y-2"><h2 className="font-bold text-xl">Độ chính xác theo dạng câu</h2>{plan.accuracy.map(a=><div key={a.skill+a.kind} className="flex justify-between"><span>{a.skill} · {a.kind}</span><b>{a.correct}/{a.total} · {Math.round(100*a.correct/a.total)}%</b></div>)}</section>}
 </div>
}
