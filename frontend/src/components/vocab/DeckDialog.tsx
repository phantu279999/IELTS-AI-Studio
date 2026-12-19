"use client";
import {useState} from "react";
import {Dialog,DialogTitle,DialogContent} from "@/components/ui/dialog";
import {accessNames,decks,failure,type Deck,type Access} from "@/lib/decks";
export function DeckDialog({deck,close,done}:{deck?:Deck;close:()=>void;done:(d:Deck)=>void}){
  const [title,setTitle]=useState(deck?.title||"");
  const [visibility,setVisibility]=useState<Access>(deck?.visibility||"private");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  return <Dialog open onOpenChange={v=>{if(!v&&!busy)close()}}><DialogContent className="voc">
    <DialogTitle>{deck?"Cài đặt bộ từ":"Tạo bộ từ mới"}</DialogTitle>
    <form className="space-y-4" onSubmit={async e=>{
      e.preventDefault();setBusy(true);
      try{done(await decks.save(title,visibility,deck?.id))}catch(e){setError(failure(e))}finally{setBusy(false)}
    }}>
      <label>Tên bộ từ<input autoFocus placeholder="Ví dụ: Cambridge 19 · Test 1" maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="flex gap-2 flex-wrap">{(Object.keys(accessNames) as Access[]).map(key=><button key={key} type="button" className="soft" aria-pressed={visibility===key} onClick={()=>setVisibility(key)}>{accessNames[key]}</button>)}</div>
      <p className="text-sm text-slate-600">{visibility==="private"?"Chỉ bạn xem được bộ từ này.":visibility==="link"?"Ai có liên kết đều có thể xem và sao chép thẻ.":"Mọi người đều có thể tìm, xem và sao chép thẻ."} Ghi chú và lịch ôn luôn riêng tư.</p>
      <button disabled={busy||!title.trim()} className="action">{deck?"Lưu thay đổi":"Tạo và thêm từ"}</button>
      {error&&<p role="alert">{error}</p>}
    </form>
  </DialogContent></Dialog>
}
