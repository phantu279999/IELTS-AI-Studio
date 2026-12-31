"use client";
import {usePathname} from "next/navigation";
import {useEffect,useState} from "react";
import Link from "next/link";
import {Maximize2,Minimize2} from "lucide-react";
import {getSessionDetail} from "@/lib/api";
type Memo={notes:string;marks:string[]};
export function Tools(){
 const path=usePathname(),id=path.split("/").at(-1);
 const [room,setRoom]=useState(""),[memo,setMemo]=useState<Memo>({notes:"",marks:[]});
 const [clock,setClock]=useState(""),[msg,setMsg]=useState("");
 const [isFullscreen,setIsFullscreen]=useState(false);
 const key="study.memo."+id;
 useEffect(()=>{
   const syncFullscreen=()=>setIsFullscreen(Boolean(document.fullscreenElement));
   syncFullscreen();
   document.addEventListener("fullscreenchange",syncFullscreen);
   return ()=>document.removeEventListener("fullscreenchange",syncFullscreen);
 },[]);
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
 async function toggleFullscreen(){
   setMsg("");
   try{
     if(document.fullscreenElement){
       await document.exitFullscreen();
     }else if(document.documentElement.requestFullscreen){
       await document.documentElement.requestFullscreen();
     }else{
       setMsg("Trình duyệt chưa hỗ trợ chế độ toàn màn hình.");
     }
   }catch{
     setMsg("Trình duyệt chưa cho phép toàn màn hình.");
   }
 }
 return <div className="voc mb-1.5 space-y-1.5 sm:mb-3 sm:space-y-2">
 <div className="flex gap-1.5 items-center flex-wrap sm:gap-2">
 {room&&<Link href={"/rooms?code="+encodeURIComponent(room)} className="action !min-h-8 !px-2.5 !py-1 !text-xs sm:!min-h-[41px] sm:!px-3.5 sm:!py-2 sm:!text-sm">Về phòng · {room}</Link>}
 {clock&&<b className="text-xs sm:text-sm">{clock}</b>}
 <button type="button" className="soft !min-h-8 !px-2.5 !py-1 !text-xs sm:!min-h-[41px] sm:!px-3.5 sm:!py-2 sm:!text-sm" aria-pressed={isFullscreen} onClick={()=>void toggleFullscreen()}>{isFullscreen?<><Minimize2 size={14}/>Thu nhỏ lại</>:<><Maximize2 size={14}/>Toàn màn hình</>}</button>
 <button type="button" className="soft hidden sm:inline-flex" onMouseDown={e=>e.preventDefault()} onClick={()=>{const s=window.getSelection()?.toString().trim();if(!s){setMsg("Bôi đen chữ hoặc số câu rồi nhấn Đánh dấu.");return}save({...memo,marks:[...new Set([...memo.marks,s.slice(0,600)])]});setMsg("")}}>Đánh dấu đoạn chọn</button>
 <details className="inline-block sm:block"><summary className="cursor-pointer text-xs text-slate-600 sm:text-sm">Ghi chú ({memo.marks.length})</summary>
 <div className="mt-1.5 space-y-1.5">
 {memo.marks.map((s,i)=><div key={i} className="note"><mark>{s}</mark> <button className="soft" onClick={()=>save({...memo,marks:memo.marks.filter((_,j)=>j!==i)})}>Bỏ</button></div>)}
 <textarea placeholder="Ghi số câu cần xem lại…" value={memo.notes} onChange={e=>save({...memo,notes:e.target.value})}/>
 </div></details>
 <span role="status" className="text-xs">{msg}</span></div></div>
}
