"use client";
import Link from "next/link";
import {useParams,useRouter} from "next/navigation";
import {useState,useEffect} from "react";
import {requestMultipart} from "@/lib/api";
import {attachment,Badge,Room,Weak,dt,get,post,download,useRun,skills,labels,Assignment} from "@/components/classroom/shared";
import {Assign,Choose} from "@/components/classroom/Assign";
import {useAuth} from "@/contexts/AuthContext";

export default function Page(){
 const {user,loading}=useAuth(),{id}=useParams<{id:string}>();
 if(loading)return <p>Đang tải…</p>;
 return user?<ClassPage id={id} key={user.id+id}/>:<Link href="/login">Đăng nhập</Link>
}
function ClassPage({id}:{id:string}){
 const path="/classes/"+id,router=useRouter(),{run,busy,status}=useRun();
 const [r,setRoom]=useState<Room>(),[tab,setTab]=useState("Bài tập"),[selected,setSelected]=useState<string[]>([]),[group,setGroup]=useState("");
 const [weak,setWeak]=useState<Weak>(),[filter,setFilter]=useState(""),[student,setStudent]=useState(""),[link,setLink]=useState("");
 async function load(){setRoom(await get<Room>(path))}
 useEffect(()=>{run(load);setLink(location.origin+"/classroom?invite=")},[id]);
 useEffect(()=>{
 if(!r)return;
 const target=new URLSearchParams(location.search).get("work");
 if(target)document.getElementById(target)?.scrollIntoView();
 if(!r.assignments.some(a=>a.rows.some(row=>row.attempts.at(-1)?.state==="queued")))return;
 const t=setTimeout(()=>run(load),5000);return ()=>clearTimeout(t)
 },[r]);
 if(!r)return <div className="school"><Link href="/classroom">← Lớp học</Link>{status}</div>;
 const manage=r.owner&&!r.archived;
 const active=r.members.filter(m=>m.state==="active");
 const all=r.assignments.flatMap(a=>a.rows.map(x=>x.attempts.at(-1)));
 const submitted=all.filter(x=>x?.submitted);
 const bands=submitted.map(x=>x?.teacher??(x?.simulation?null:x?.band)).filter((x):x is number=>x!=null);
 const change=(action:string,body:unknown={},method="POST")=>run(async()=>{await post(path+action,body,method);await load()},"Đã cập nhật.");
 const batch=(aid:string,action:string)=>run(async()=>{
   const res=await post<{count:number}>("/batch/"+aid+"?action="+action);await load();alert("Đã xử lý "+res.count+" học sinh.")
 });
 async function start(a:Assignment){
  let consent=false;
  if(a.payer==="student"&&a.grading!=="manual"){
    consent=confirm("Bài có thể dùng một lượt chấm AI của bạn. Bạn đồng ý tiếp tục?");if(!consent)return;
  }
  const s=await post<{id:string}>("/start/"+a.id+"?consent="+consent);
  router.push("/classroom/work/"+s.id)
 }
 function reports(){return <div className="line">{["xlsx","pdf"].map(fmt=><button className="soft" disabled={busy} key={fmt} onClick={()=>run(()=>download(id,fmt,student))}>Xuất {fmt.toUpperCase()}</button>)}</div>}
 return <div className="school voc"><Link href="/classroom" className="soft">← Lớp học của tôi</Link>
 <section className="study-banner"><div><strong className="eyebrow">{r.archived?"ĐÃ LƯU TRỮ":r.owner?"GIÁO VIÊN":"HỌC SINH"} · MỤC TIÊU {r.settings.target}</strong>
 <h1>{r.title}</h1><p>{r.settings.about}</p><p>{[r.settings.start,r.settings.end].filter(Boolean).join(" → ")}</p>
 <div className="line mt-3">{manage&&<button className="soft" onClick={()=>setTab("Cài đặt")}>Mời học sinh · {r.code}</button>}{manage&&<button className="action" onClick={()=>{setWeak(undefined);setTab("Giao bài")}}>+ Giao bài</button>}<button className="soft" onClick={()=>run(load)}>Cập nhật</button></div></div></section>
 {r.owner&&<div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[[active.length,"Học sinh"],[submitted.length+"/"+all.length,"Lượt giao đã nộp"],[all.filter(x=>x?.state==="review").length,"Cần duyệt"],[bands.length?(bands.reduce((s,v)=>s+v,0)/bands.length).toFixed(1):"—","Điểm gần nhất TB"]].map(([v,k])=><div key={k} className="metric"><b>{v}</b>{k}</div>)}</div>}
 <nav className="line">{["Bài tập","Bảng tin và tài liệu",...(r.owner?["Thành viên","Phân tích","Cài đặt"]:[])].map(t=><button key={t} className="soft" aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav>
 {status}
 {tab==="Giao bài"&&manage&&<Assign room={r} weak={weak} done={()=>{setTab("Bài tập");setFilter("");run(load,"Đã giao bài và thông báo cho học sinh.")}}/>}
 {tab==="Cài đặt"&&r.owner&&<section className="paper"><h2>Mời học sinh</h2><b className="text-2xl">{r.code}</b><input readOnly value={link+r.code} onFocus={e=>e.target.select()}/>
 <div className="line"><button className="soft" onClick={()=>run(()=>navigator.clipboard.writeText(link+r.code),"Đã sao chép.")}>Sao chép link</button>
 <button className="soft" onClick={()=>{if(confirm("Mã cũ sẽ hết hiệu lực. Đổi mã?"))change("/rotate")}}>Đổi mã</button>
 <button className="soft" onClick={()=>change("/lock")}>{r.settings.locked?"Mở lại mã":"Khóa mã"}</button>
 <button className="soft" onClick={()=>change("/approval")}>{r.settings.approval?"Bật tham gia tự do":"Yêu cầu phê duyệt"}</button>
 <button className="soft" onClick={()=>{if(confirm("Đổi trạng thái lớp? Lớp lưu trữ chỉ cho phép xem."))change("/archive")}}>{r.archived?"Mở lại lớp":"Lưu trữ lớp"}</button></div></section>}
 {tab==="Thành viên"&&r.owner&&<><section className="paper"><h2>Danh sách lớp</h2>
 {manage&&<p>Mã tham gia · <b>{r.code}</b> · {r.settings.locked?"Đã khóa":r.settings.approval?"Cần duyệt":"Tự do"}</p>}
 {r.members.map(m=><div className="line" key={m.id}><span className="flex-1">{m.name} · @{m.username}</span><Badge state={m.state}/>
 {manage&&m.state!=="active"&&<button className="soft" onClick={()=>change("/member/"+m.id+"?state=active",{},"PUT")}>Duyệt</button>}
 {manage&&m.state!=="removed"&&<button className="soft" onClick={()=>{if(confirm("Ngừng quyền xem lớp của học sinh?"))change("/member/"+m.id+"?state=removed",{},"PUT")}}>Loại</button>}</div>)}</section>
 {manage&&<section className="paper"><h2>Chia nhóm</h2><div className="line">{r.groups.map(g=><button key={g.id} className="soft" onClick={()=>{setGroup(g.title);setSelected(g.students)}}>{g.title} · {g.students.length}</button>)}</div>
 <input placeholder="Tên nhóm · trùng tên sẽ cập nhật thành viên" value={group} onChange={e=>setGroup(e.target.value)}/><Choose room={r} selected={selected} change={setSelected}/>
 <button className="action" disabled={!group.trim()||!selected.length||busy} onClick={()=>change("/groups",{title:group,students:selected},"PUT")}>Lưu nhóm</button></section>}</>}
 {tab==="Bảng tin và tài liệu"&&<>
 {manage&&<form className="paper" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const fields=new FormData(form);const file=fields.get("file");fields.delete("file");run(async()=>{
 if(file instanceof File&&file.size>12000000)throw Error("Tệp tối đa 12 MB");
 const saved=await post<{id:string}>(path+"/posts",Object.fromEntries(fields),"PUT");
 if(file instanceof File&&file.size){const body=new FormData();body.append("file",file);try{await requestMultipart("/classroom/files/"+saved.id,body)}catch{await load();throw Error("Đã đăng nội dung nhưng chưa tải được tệp đính kèm.")}}
 form.reset();await load()},"Đã đăng lên lớp.")}}>
 <div className="cols"><label>Nội dung<select name="kind"><option value="notice">Thông báo</option><option value="material">Tài liệu</option></select></label><label>Tuần hoặc chủ đề<input name="section"/></label></div>
 <textarea name="text" required placeholder="Nội dung chia sẻ"/><label>Liên kết tài liệu<input name="link" type="url" placeholder="https://…"/></label><label>Tệp đính kèm · tối đa 12 MB<input type="file" name="file" accept=".pdf,.docx,.xlsx,.txt,.csv,.png,.jpeg,.jpg,.mp3"/></label><button className="action" disabled={busy}>Đăng cho lớp</button></form>}
 {!r.posts.length&&<p>Chưa có bài đăng.</p>}
 {Array.from(new Set(r.posts.map(p=>p.section))).map(k=><section className="paper" key={k}><h2>{k||"Chung"}</h2>{r.posts.filter(p=>p.section===k).map(p=><div className="note" key={p.id}><small>{p.kind==="notice"?"Thông báo":"Tài liệu"} · {dt(p.date)}</small><p className="whitespace-pre-wrap">{p.text}</p>{p.filename&&<button className="soft" onClick={()=>run(()=>attachment(p.id,p.filename!))}>Tải {p.filename}</button>}{p.link&&<a href={p.link} target="_blank" rel="noreferrer" className="text-indigo-700 underline">Mở tài liệu ↗</a>}</div>)}</section>)}</>}
 {tab==="Phân tích"&&r.owner&&<section className="paper"><h2>Lỗi cần luyện lại</h2><p className="muted">Tổng hợp theo lượt nộp có lỗi, loại kết quả mô phỏng. Điểm hiển thị theo thang luyện tập 9.</p>
 {!r.errors.length&&<p>Chưa có lỗi từ bài chấm hoặc nhãn của giáo viên.</p>}
 {r.errors.map(x=><div className="note" key={x.category}><b>{x.category} · {x.students.length} học sinh · {x.count} lượt</b>
 <progress value={x.students.length} max={Math.max(active.length,x.students.length)}/>
 {manage&&<button className="soft" onClick={()=>{setWeak({...x,students:x.students.filter(s=>active.some(m=>m.id===s))});setTab("Giao bài")}}>Tạo bài bổ sung cho nhóm này</button>}</div>)}
 <h2>Tiến độ cá nhân</h2>
 <select value={student} onChange={e=>setStudent(e.target.value)}><option value="">Cả lớp</option>{r.members.map(m=><option key={m.id} value={m.id}>{m.name} · @{m.username}</option>)}</select>
 {student&&r.assignments.map(a=>{const row=a.rows.find(x=>x.uid===student);return row&&<div className="line" key={a.id}><b>{a.title}</b>{row.attempts.length?row.attempts.map(t=><Link className="soft" key={t.id} href={"/classroom/work/"+t.id}>Lượt {t.number} · {t.teacher??(t.simulation?"Mô phỏng":t.band)??labels[t.state]}</Link>):"Chưa làm"}</div>})}
 {reports()}</section>}
 {tab==="Bài tập"&&<>
 {r.owner&&<div className="line"><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Tất cả trạng thái</option>{["missing","working","queued","review","revise","returned"].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></div>}
 {!r.assignments.length&&<section className="paper">Chưa có bài tập. {manage?"Vào Thành viên để lấy mã mời hoặc duyệt học sinh.":""}</section>}
 {r.assignments.map(a=><section id={a.id} key={a.id} className="paper scroll-mt-20"><div className="line"><span className="tag">{skills[a.skill]}</span><b>{a.minutes} phút · {a.attempts} lượt · {labels[a.grading]}</b></div>
 <h2>{a.title}</h2><p className="muted">Mở {dt(a.opens)} · Hạn {dt(a.due)} · Mục tiêu {a.target} {a.late?"· Nhận bài muộn":""}</p>
 {manage&&<div className="line"><button disabled={busy} className="soft" onClick={()=>batch(a.id,"remind")}>Nhắc nộp</button><button disabled={busy} className="soft" onClick={()=>{if(confirm("Duyệt mọi điểm máy hợp lệ đang chờ của bài này?"))batch(a.id,"approve")}}>Duyệt hàng loạt</button></div>}
 {a.rows.filter(row=>!filter||(row.attempts.at(-1)?.state||"missing")===filter).map(row=>{
 const last=row.attempts.at(-1),working=last?.state==="working";
 const allowed=working||row.attempts.length<a.attempts+row.extra;
 const open=Date.now()>=Date.parse(a.opens)&&(working||a.late||last?.state==="revise"||Date.now()<Date.parse(a.due));
 return <div key={row.uid} className="note"><div className="line">{r.owner&&<b>{row.name} · @{row.username}</b>}<Badge state={last?.state||"missing"}/>{last?.late&&<span className="tag warning">Nộp muộn</span>}
 {row.attempts.filter(t=>t.submitted).map(t=><Link key={t.id} className="soft" href={"/classroom/work/"+t.id}>Lượt {t.number} · {t.simulation?"Mô phỏng":t.band!=null?"Máy "+t.band:""} {t.teacher!=null?"GV "+t.teacher:labels[t.state]} →</Link>)}</div>
 {!r.owner&&!r.archived&&allowed&&<button disabled={busy||!open} className="action" onClick={()=>run(()=>start(a))}>{!open?"Ngoài thời gian mở":working?"Tiếp tục":last?"Làm lại":"Bắt đầu làm bài"}</button>}</div>
 })}</section>)}</>}
 </div>
}
