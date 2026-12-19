"use client";
import {usePathname} from "next/navigation";
import {useEffect,useState} from "react";
import Link from "next/link";
import {getSessionDetail} from "@/lib/api";
type Memo={notes:string;marks:string[]};
export function Tools(){
 const path=usePathname(),id=path.split("/").at(-1);
 const [room,setRoom]=useState(""),[memo,setMemo]=useState<Memo>({notes:"",marks:[]});
 const [clock,setClock]=useState(""),[msg,setMsg]=useState("");
 const key="study.memo."+id;
 useEffect(()=>{
   setRoom(new URLSearchParams(location.search).get("room")||"");
   try{setMemo(JSON.parse(localStorage.getItem(key)||'{"notes":"","marks":[]}'))}catch{}
   if(!id||!path.includes("/speaking/"))return;
   let live=true,t:ReturnType<typeof setInterval>|undefined;
   getSessionDetail(id).then(({session:s})=>{
     if(!live||s.is_locked||!s.deadline)return;
     const base=performance.now(),total=Date.parse(s.deadline)-Date.parse(s.server_now!);
     t=setInterval(()=>{const left=Math.ceil((total-performance.now()+base)/1000);setClock(left>0?Math.floor(left/60)+":"+String(left%60).padStart(2,"0"):"Hết giờ · đang nộp các bản ghi đã lưu");if(left< -6&&navigator.onLine)location.reload()},1000);
   }).catch(()=>{});
   return ()=>{live=false;clearInterval(t)};
 },[path,key,id]);
 function save(next:Memo){setMemo(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{setMsg("Không lưu được ghi chú trên máy.")}}
 return <div className="voc mb-3 space-y-2">
 <div className="flex gap-2 items-center flex-wrap">
 {room&&<Link href={"/rooms?code="+encodeURIComponent(room)} className="action">Về phòng · {room}</Link>}
 {clock&&<b>{clock}</b>}
 <button className="soft" onClick={()=>{if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>setMsg("Trình duyệt chưa cho phép toàn màn hình."))}}>Toàn màn hình</button>
 <button className="soft" onMouseDown={e=>e.preventDefault()} onClick={()=>{const s=window.getSelection()?.toString().trim();if(!s){setMsg("Bôi đen chữ hoặc số câu rồi nhấn Đánh dấu.");return}save({...memo,marks:[...new Set([...memo.marks,s.slice(0,600)])]});setMsg("")}}>Đánh dấu đoạn chọn</button>
 <span role="status">{msg}</span></div>
 <details><summary className="cursor-pointer text-sm">Ghi chú và đánh dấu ({memo.marks.length}) · lưu trên trình duyệt</summary>
 {memo.marks.map((s,i)=><div key={i} className="note"><mark>{s}</mark> <button className="soft" onClick={()=>save({...memo,marks:memo.marks.filter((_,j)=>j!==i)})}>Bỏ</button></div>)}
 <textarea placeholder="Ghi số câu cần xem lại…" value={memo.notes} onChange={e=>save({...memo,notes:e.target.value})}/></details></div>
}
