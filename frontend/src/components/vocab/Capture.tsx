"use client";
import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";
import Link from "next/link";
import {BookmarkPlus} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {decks,deckPath,failure,type Deck,type Entry} from "@/lib/decks";
import {Dialog,DialogTitle,DialogContent} from "@/components/ui/dialog";
import {Listen,useVoice} from "./Speech";

export function SaveSelection({entry,context="",close}:{entry:Entry;context?:string;close:()=>void}){
  const [all,setAll]=useState<Deck[]>([]),[id,setId]=useState("");
  const [title,setTitle]=useState("Từ mới của tôi"),[card,setCard]=useState(entry);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[saved,setSaved]=useState("");
  const {voice}=useVoice();
  useEffect(()=>{
    let active=true;
    decks.list().then(r=>{if(active){setAll(r);setId(r.find(d=>d.visibility==="private")?.id||"")}}).catch(e=>setMessage(failure(e)));
    return ()=>{active=false};
  },[]);
  async function lookup(ai:boolean){
    setBusy(true);setMessage("");
    try{
      const info=(await decks.generate([entry.word],ai,ai?context:"")).entries[0];
      if(info)setCard({...card,...info,note:card.note});
      else setMessage("Kho chưa có từ này. Bạn có thể tự nhập nghĩa hoặc dùng AI.");
    }catch(e){setMessage(failure(e))}finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);
    try{
      let target=id;
      if(!target){
        const created=await decks.save(title);
        target=created.id;setId(target);setAll(old=>[created,...old]);
      }
      const r=await decks.add(target,[card]);
      setSaved(target);setMessage(r.added?"Đã lưu từ.":"Từ và nghĩa này đã có trong bộ.");
    }catch(e){setMessage(failure(e))}finally{setBusy(false)}
  }
  return <Dialog open onOpenChange={v=>{if(!v&&!busy)close()}}><DialogContent className="voc">
    <DialogTitle>Lưu vào bộ từ</DialogTitle>
    <div className="flex flex-wrap gap-3 items-center"><b className="text-xl">{entry.word}</b><span>{card.ipa}</span><Listen text={entry.word} voice={voice}/></div>
    {!saved&&<fieldset disabled={busy} className="min-w-0 space-y-3">
      {!entry.meaning_vi&&<>
        <div className="flex gap-2 flex-wrap"><button className="soft" onClick={()=>lookup(false)}>Tra kho từ</button>
          <button className="soft" onClick={()=>lookup(true)}>AI tra theo ngữ cảnh</button></div>
        {context&&<details><summary className="text-sm cursor-pointer">Ngữ cảnh chỉ gửi khi bấm AI</summary><p>{context}</p></details>}
      </>}
      <input value={card.meaning_vi||""} placeholder="Nhập nghĩa tiếng Việt" onChange={e=>setCard({...card,meaning_vi:e.target.value})}/>
      {card.example_sentence&&<p>{card.example_sentence}</p>}
      <input value={card.note||""} placeholder="Ghi chú riêng" onChange={e=>setCard({...card,note:e.target.value})}/>
      <select className="w-full" value={id} onChange={e=>setId(e.target.value)} aria-label="Bộ từ đích">
        <option value="">+ Tạo bộ riêng mới</option>{all.map(d=><option key={d.id} value={d.id}>{d.title}{d.visibility==="private"?"":" · được chia sẻ"}</option>)}
      </select>
      {!id&&<input value={title} onChange={e=>setTitle(e.target.value)} aria-label="Tên bộ mới"/>}
      {id&&all.find(d=>d.id===id)?.visibility!=="private"&&<p className="text-amber-800">Nội dung thẻ và ví dụ sẽ được chia sẻ theo quyền của bộ này.</p>}
      <button className="action" disabled={!id&&!title.trim()} onClick={save}>Lưu từ</button>
    </fieldset>}
    <p role="status">{busy?"Đang xử lý…":message}</p>
    {saved&&<div className="flex gap-2"><button className="soft" onClick={close}>Tiếp tục đọc</button><Link className="action" href={deckPath(saved)}>Mở bộ từ</Link></div>}
  </DialogContent></Dialog>
}

export function Capture(){
  const {user}=useAuth(),path=usePathname();
  const [pick,setPick]=useState<{word:string;context:string}>();
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!user||open||!path.startsWith("/exam/"))return;
    function select(){
      const s=document.getSelection();
      const word=s?.toString().trim();
      if(!s||!s.rangeCount||!word||word.length>128||!/[a-z]/i.test(word)){setPick(undefined);return}
      const range=s.getRangeAt(0);
      const node=range.commonAncestorContainer;
      const parent=node instanceof Element?node:node.parentElement;
      if(!parent?.closest("[data-vocab-results]")){setPick(undefined);return}
      const content=parent.textContent||"";
      const i=content.indexOf(word);
      setPick({word,context:content.slice(Math.max(0,i-140),i+word.length+140)});
    }
    document.addEventListener("selectionchange",select);
    return ()=>document.removeEventListener("selectionchange",select);
  },[user,path,open]);
  if(!user||!pick)return null;
  if(open)return <SaveSelection entry={{word:pick.word}} context={pick.context} close={()=>{setOpen(false);setPick(undefined);window.getSelection()?.removeAllRanges()}}/>;
  return <button type="button" className="action fixed bottom-6 right-5 z-40 max-w-[88vw] shadow-xl" onMouseDown={e=>e.preventDefault()} onClick={()=>setOpen(true)}><BookmarkPlus size={18}/><span className="truncate">Lưu từ · {pick.word}</span></button>;
}
