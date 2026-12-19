"use client";

import {useEffect,useState} from "react";
import Link from "next/link";
import {Bookmark, CheckCircle2} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {getNotebook,changeReview,type Notebook,type Mistake} from "@/lib/api";

export default function NotebookPage(){
  const {user,loading}=useAuth();
  if(loading) return <p>Đang tải…</p>;
  if(!user) return <Link className="action" href="/login">Đăng nhập để mở sổ lỗi</Link>;
  return <ReviewList key={user.id}/>;
}

function ReviewList(){
  const [data,setData]=useState<Notebook>();
  const [error,setError]=useState("");
  const [filter,setFilter]=useState(0);
  const [category,setCategory]=useState("");
  useEffect(()=>{getNotebook().then(setData).catch(()=>setError("Chưa tải được sổ lỗi."))},[]);
  if(error) return <p>{error} <button className="soft" onClick={()=>location.reload()}>Thử lại</button></p>;
  if(!data) return <p>Đang tổng hợp bài viết…</p>;
  const pending=data.items.filter(x=>!x.done);
  const groups=[pending,data.items.filter(x=>x.saved),data.items.filter(x=>x.done),data.items];
  const items=groups[filter].filter(x=>!category||x.category===category);
  function update(id:string,patch:Partial<Mistake>){
    setData(prev=>prev && {...prev,items:prev.items.map(x=>x.id===id?{...x,...patch}:x)});
  }
  const counts=new Map<string,number>();
  pending.forEach(x=>counts.set(x.category,(counts.get(x.category)||0)+1));
  return <div className="space-y-5 max-w-4xl mx-auto">
    <section className="study-banner">
      <div><span className="eyebrow">ÔN TẬP CÁ NHÂN</span><h1>Sổ lỗi Writing</h1>
      <p>{data.attempts} bài đã chấm · {pending.length} lỗi cần ôn · {groups[2].length} lỗi đã sửa</p>
      <Link className="action mt-4" href="/?skill=writing">Luyện đề Writing</Link></div>
    </section>
    {!!data.bands.length && <section className="paper">
      <h2 className="font-bold mb-2">Điểm ước tính gần đây · từ cũ đến mới</h2>
      <div className="flex gap-2 flex-wrap">{data.bands.map((b,i)=><span key={i} className="soft">{b.toFixed(1)}</span>)}</div>
      {!!data.trends.length && <div className="mt-4">
        <h3 className="font-bold">Số lỗi trong {data.window} bài trước → {data.window} bài gần nhất</h3>
        {data.trends.map(t=><div className="flex justify-between gap-3 border-b py-2" key={t.category}>
          <span>{t.category.replaceAll("_"," ")}</span>
          <b className={t.current<t.previous?"text-teal-700":t.current>t.previous?"text-amber-800":""}>{t.previous} → {t.current}</b>
        </div>)}
      </div>}
      {!!pending.length && <div className="mt-4 flex flex-wrap gap-2 items-center">Nên ôn trước
        {[...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=><button className="soft" key={k} aria-pressed={category===k} onClick={()=>{setCategory(k===category?"":k);setFilter(0)}}>{k.replaceAll("_"," ")} · {v}</button>)}
      </div>}
    </section>}
    <div className="flex flex-wrap gap-2">{["Cần ôn","Đã lưu","Đã sửa","Tất cả"].map((s,i)=><button className="soft" key={s} aria-pressed={filter===i&&!category} onClick={()=>{setFilter(i);setCategory("")}}>{s} ({groups[i].length})</button>)}</div>
    {!items.length && <div className="paper">{!data.attempts?"Sau khi bạn nộp bài Writing được AI chấm, các lỗi có dẫn chứng và cách sửa sẽ tự xuất hiện ở đây. Bài mô phỏng được bỏ qua.":"Chưa có lỗi trong nhóm này."}</div>}
    {items.map(x=><Card key={x.id} x={x} update={update}/>)}
  </div>
}

function Card({x,update}:{x:Mistake;update:(id:string,patch:Partial<Mistake>)=>void}){
  const [answer,setAnswer]=useState("");
  const [msg,setMsg]=useState("");
  const [busy,setBusy]=useState(false);
  async function save(patch:Parameters<typeof changeReview>[1]){
    setBusy(true);
    try{
      const next=await changeReview(x.id,patch);
      update(x.id,next);
      setMsg(patch.answer ? next.done?"Chính xác!":"Chưa khớp với cách sửa gợi ý. Hãy thử lại.":"");
    } catch {setMsg("Không lưu được. Hãy thử lại.")}
    finally {setBusy(false)}
  }
  return <article className="paper space-y-4">
    <div className="flex flex-wrap gap-2 items-center justify-between">
      <b>{x.category.replaceAll("_"," ")} · Task {x.task}</b>
      <button className="soft" disabled={busy} aria-pressed={!!x.saved} onClick={()=>save({saved:!x.saved})}><Bookmark size={15}/>{x.saved?"Đã lưu":"Lưu lỗi"}</button>
    </div>
    <p lang="en" className="leading-8">{x.before}<mark>{x.original}</mark>{x.after}</p>
    {x.done?<div className="flex flex-wrap items-center gap-2 text-teal-700"><CheckCircle2 size={18}/>{x.replacement}<button className="soft" disabled={busy} onClick={()=>{setAnswer("");save({reset:true})}}>Ôn lại</button></div>:
      <form className="flex flex-wrap gap-3" onSubmit={e=>{e.preventDefault();save({answer})}}>
        <input className="min-w-0 flex-1 border rounded-xl p-3" placeholder="Sửa phần tô vàng" aria-label="Sửa phần tô vàng" value={answer} onChange={e=>setAnswer(e.target.value)}/>
        <button className="action" disabled={busy||!answer.trim()}>Kiểm tra</button>
      </form>}
    <p role="status">{msg}</p>
    <details><summary className="cursor-pointer text-indigo-700">Xem gợi ý và giải thích</summary><b>{x.replacement}</b><p>{x.why}</p></details>
    <Link className="block text-sm text-slate-600 underline" href={"/exam/writing/"+x.session}>Xem bài ngày {new Date(x.date).toLocaleDateString("vi-VN")} · {x.tries||0} lần luyện</Link>
  </article>
}
