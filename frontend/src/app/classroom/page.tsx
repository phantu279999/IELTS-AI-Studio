"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useState,useEffect} from "react";
import {Users,ChevronRight,Bell,Plus,BookOpen} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {Home,Quota,dt,post,get,Badge,fileData,useRun} from "@/components/classroom/shared";

export default function Page(){
 const {user,loading}=useAuth();
 const [next,setNext]=useState("/classroom");
 useEffect(()=>setNext("/classroom"+location.search),[]);
 if(loading)return <p>Đang mở lớp…</p>;
 return user?<Hub key={user.id}/>:<Link href={"/login?next="+encodeURIComponent(next)} className="action">Đăng nhập để vào lớp</Link>
}
function Hub(){
 const router=useRouter(),{run,busy,status}=useRun();
 const [data,setData]=useState<Home>(),[tab,setTab]=useState("classes"),[code,setCode]=useState("");
 const [cover,setCover]=useState("");
 async function load(){setData(await get<Home>(""))}
 useEffect(()=>{setCode(new URLSearchParams(location.search).get("invite")||"");run(load)},[]);
 if(!data)return <div className="school">{status}</div>;
 const unread=data.notices.filter(n=>!n.seen).length;
 return <div className="school voc">
 <section className="study-banner"><div><strong className="eyebrow">CLASSROOM · {data.admin?"QUẢN TRỊ":data.can?"GIÁO VIÊN":"HỌC SINH"}</strong>
 <h1>Lớp học của tôi</h1><p>{data.can?"Giao bài, xem tiến độ và trả nhận xét cho từng học sinh.":"Theo dõi bài tập, nhận xét và tài liệu giáo viên chia sẻ."}</p>
 <div className="line mt-4">{data.can&&<button className="action" onClick={()=>setTab("new")}><Plus size={17}/>Tạo lớp</button>}
 <button className="soft" onClick={()=>setTab("classes")}><Users size={17}/>Lớp học</button>
 <button className="soft" onClick={()=>setTab("bell")}><Bell size={17}/>Thông báo ({unread})</button>
 {data.admin&&<button className="soft" onClick={()=>setTab("admin")}>Duyệt giáo viên và hạn mức</button>}</div></div></section>
 {status}
 {tab==="admin"&&data.admin&&<Admin/>}
 {tab==="bell"&&<section className="paper"><div className="line"><h2>Thông báo gần đây</h2><button className="soft" onClick={()=>run(async()=>{await post("/seen");await load()})}>Đánh dấu đã đọc</button></div>
 {!data.notices.length&&<p>Chưa có thông báo.</p>}
 {data.notices.map((n,i)=><Link key={i} className="note" href={"/classroom/"+n.room}><small>{!n.seen?"● Mới · ":""}{dt(n.date)}</small>{n.text}</Link>)}</section>}
 {tab==="classes"&&<>
 {!data.admin&&<form className="paper" onSubmit={e=>{e.preventDefault();run(async()=>{
 const r=await post<{id:string;state:string}>("/join",{code});
 if(r.state==="active")router.push("/classroom/"+r.id);else{setCode("");await load()}
 })}}><h2>Tham gia lớp</h2><div className="line"><input required className="flex-1" placeholder="Nhập mã giáo viên gửi" maxLength={32} value={code} onChange={e=>setCode(e.target.value)}/><button className="action" disabled={busy}>Tham gia <ChevronRight size={16}/></button></div>
 {data.pending.map((t,i)=><p key={i}>{t} · Chờ giáo viên duyệt</p>)}</form>}
 <div className="cols">{data.classes.map(c=><Link href={"/classroom/"+c.id} key={c.id} className="paper lesson">
 {c.settings.cover&&<img src={c.settings.cover} alt=""/>}<div className="line"><BookOpen size={18}/><span className="tag">{c.archived?"Đã lưu trữ":c.owner?"Quản lý":"Đang học"}</span></div><h2>{c.title}</h2>
 <p className="muted">{c.settings.about}</p><b>Band mục tiêu · {c.settings.target}</b><span className="text-indigo-700">Mở lớp →</span></Link>)}</div>
 {!data.classes.length&&<div className="paper">Chưa có lớp. {data.can?"Chọn Tạo lớp để mời học sinh.":"Nhập mã để tham gia lớp đầu tiên."}</div>}
 <section className="paper"><span>Hạn mức AI lớp học · Tháng {data.quota.period} · Đã dùng {data.quota.used}/{data.quota.allowance} lượt</span>
 {!data.can&&<details><summary>Bạn là giáo viên? <Badge state={data.status}/></summary>
 {["student","rejected"].includes(data.status)&&<form className="space-y-2 mt-3" onSubmit={e=>{e.preventDefault();const bio=new FormData(e.currentTarget).get("bio");run(async()=>{await post("/apply",{bio});await load()},"Đã gửi yêu cầu.")}}>
 <textarea name="bio" required minLength={5} placeholder="Giới thiệu kinh nghiệm giảng dạy và nhu cầu mở lớp"/><button className="soft" disabled={busy}>Gửi quản trị viên</button></form>}</details>}</section></>}
 {tab==="new"&&data.can&&<form className="paper" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);run(async()=>{
 const c=await post<{id:string}>("/classes",{title:f.get("title"),about:f.get("about"),target:Number(f.get("target")),approval:f.has("approval"),start:f.get("start")||null,end:f.get("end")||null,cover});
 router.push("/classroom/"+c.id)
 })}}>
 <h2>Tạo lớp học</h2><label>Tên lớp<input name="title" required placeholder="Ví dụ IELTS 6.5 · Tối thứ ba"/></label><label>Mô tả<textarea name="about"/></label>
 <div className="cols"><label>Band mục tiêu<input name="target" defaultValue={6.5} min={0} max={9} step=".5" type="number"/></label>
 <label>Ngày bắt đầu<input type="date" name="start"/></label><label>Ngày kết thúc<input type="date" name="end"/></label></div>
 <label>Ảnh lớp · tối đa 180 KB<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)run(async()=>setCover(await fileData(f)))}}/></label>
 <label><input type="checkbox" name="approval" defaultChecked/>Duyệt học sinh trước khi vào lớp</label><button disabled={busy} className="action">Tạo lớp và mã mời</button></form>}
 </div>
}

type Account={id:string;username:string;name:string;bio:string;state:string;quota:Quota};
function Admin(){
 const [list,setList]=useState<Account[]>([]),[q,setQ]=useState("");
 const {run,status,busy}=useRun();
 async function load(){setList(await get<Account[]>("/admin"))}
 useEffect(()=>{run(load)},[]);
 function update(id:string,body:object){run(async()=>{await post("/admin/"+id,body,"PUT");await load()},"Đã cập nhật.")}
 return <div className="paper"><h2>Quyền giáo viên và lượt chấm mỗi tháng</h2>{status}
 <input placeholder="Tìm tên hoặc tài khoản" value={q} onChange={e=>setQ(e.target.value)}/>
 {list.filter(x=>(x.name+x.username).toLowerCase().includes(q.toLowerCase())).sort((a,b)=>Number(b.state==="pending")-Number(a.state==="pending")).map(x=><div key={x.id} className="note">
 <div className="line"><b>{x.name} · @{x.username}</b><Badge state={x.state}/></div>
 {x.bio&&<><p>{x.bio}</p><div className="line">{x.state!=="approved"&&<button disabled={busy} className="action" onClick={()=>update(x.id,{state:"approved"})}>Duyệt giáo viên</button>}
 <button disabled={busy} className="soft" onClick={()=>update(x.id,{state:x.state==="approved"?"suspended":"rejected"})}>{x.state==="approved"?"Tạm ngưng":"Từ chối"}</button></div></>}
 <form className="line" onSubmit={e=>{e.preventDefault();update(x.id,{allowance:Number(new FormData(e.currentTarget).get("allowance"))})}}>
 <span>Đã dùng {x.quota.used} lượt / </span><label className="max-w-32"><input type="number" aria-label="Hạn mức" required min={0} max={1000000} defaultValue={x.quota.allowance} name="allowance"/></label><button className="soft" disabled={busy}>Lưu hạn mức</button></form></div>)}</div>
}
