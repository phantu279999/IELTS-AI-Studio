"use client";
import {useEffect,useState} from "react";
import {request} from "@/lib/api";
import {send,errorText} from "@/lib/study";
import Link from "next/link";
import {useRouter} from "next/navigation";
type Test={id:string;skill:string;title:string;duration:number};
type Room={title:string;ready:boolean;code:string;start:string|null;items:(Test&{sid:string|null;done:boolean;score:number|null})[]};
export default function Rooms(){
 const router=useRouter();
 const [tests,setTests]=useState<Test[]>([]),[recent,setRecent]=useState<Record<string,string>>({});
 const [ids,setIds]=useState<Record<string,string>>({}),[title,setTitle]=useState("Thi thử IELTS"),[date,setDate]=useState("");
 const [code,setCode]=useState(""),[room,setRoom]=useState<Room>(),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const skills=["listening","reading","writing","speaking"];
 async function run(fn:()=>Promise<void>){setMsg("");setBusy(true);try{await fn()}catch(e){setMsg(errorText(e))}finally{setBusy(false)}}
 async function open(c:string,advance=false){
   const r=await send<Room>("/rooms/"+encodeURIComponent(c.trim())+"?advance="+advance,{});
   setCode(r.code);setRoom(r);setRecent(old=>({...old,[r.code]:r.title}));
   window.history.replaceState(null,"","/rooms?code="+r.code);
   const active=r.items.find(x=>x.sid&&!x.done);
   if(advance&&active)router.push("/exam/"+active.skill+"/"+active.sid+"?room="+r.code);
 }
 useEffect(()=>{run(async()=>{
   const res=await request<{tests:Test[];rooms:Record<string,string>}>("/rooms");
   setTests(res.tests);setRecent(res.rooms);
   const c=new URLSearchParams(location.search).get("code");if(c)await open(c);
 })},[]);
 async function create(){
   const r=await send<{code:string}>("/rooms",{title,tests:skills.map(k=>ids[k]).filter(Boolean),start:date?new Date(date).toISOString():null});
   await open(r.code);
 }
 return <div className="voc space-y-4">
 <section className="study-banner"><div><strong className="eyebrow">PHÒNG THI</strong><h1>Thi thử nhiều kỹ năng</h1><p>Chọn từ một đến bốn đề công khai. Mỗi người có bài làm và điểm riêng.</p></div></section>
 <fieldset disabled={busy} className="min-w-0 space-y-4">
 <div className="paper flex flex-wrap gap-2"><input className="flex-1" placeholder="Mã phòng" value={code} onChange={e=>setCode(e.target.value)}/><button className="action" disabled={!code.trim()} onClick={()=>run(()=>open(code))}>Vào phòng</button></div>
 {room&&<section className="paper space-y-3"><h2 className="font-bold text-xl">{room.title} · {room.code}</h2>
 <p>Chia sẻ mã phòng để mời bạn học. {room.start&&"Mở từ "+new Date(room.start).toLocaleString("vi-VN")}</p>
 {room.items.map(x=><div key={x.skill} className="note flex justify-between gap-2 flex-wrap"><b>{x.skill} · {x.title} · {x.duration} phút</b>{x.sid&&<Link className="underline" href={"/exam/"+x.skill+"/"+x.sid+"?room="+room.code}>{x.done?"Kết quả "+(x.score??""):"Tiếp tục"}</Link>}</div>)}
 {room.items.some(x=>!x.done)&&<button className="action" onClick={()=>run(()=>open(room.code,true))}>{room.ready?"Bắt đầu hoặc tiếp tục phần thi":"Kiểm tra giờ mở"}</button>}
 <p className="text-sm">Đồng hồ từng phần bắt đầu khi bạn mở phần đó. Hết giờ sẽ tự nộp dữ liệu đã lưu.</p></section>}
 <section className="paper space-y-3"><h2 className="font-bold text-xl">Tạo phòng</h2>
 <label>Tên phòng<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <label>Giờ mở tại thiết bị của bạn · có thể bỏ trống<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>
 {skills.map(k=><label key={k} className="block capitalize">{k}<select className="block w-full" value={ids[k]||""} onChange={e=>setIds({...ids,[k]:e.target.value})}><option value="">Bỏ qua</option>{tests.filter(t=>t.skill===k).map(t=><option value={t.id} key={t.id}>{t.title} · {t.duration} phút</option>)}</select></label>)}
 <button className="action" disabled={!title.trim()||!Object.values(ids).some(Boolean)} onClick={()=>run(create)}>Tạo mã phòng</button></section>
 <div className="flex flex-wrap gap-2">{Object.entries(recent).map(([c,t])=><button key={c} className="soft" onClick={()=>run(()=>open(c))}>{t} · {c}</button>)}</div>
 </fieldset><p role="status">{busy?"Đang xử lý…":msg}</p></div>
}
