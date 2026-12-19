"use client";
import {useState} from "react";
import {Dialog,DialogContent,DialogTitle} from "@/components/ui/dialog";
import {decks,labels,identity,normalize,failure,type Field,type Entry,type Card} from "@/lib/decks";

const keys=Object.keys(labels) as Field[];
function merge(card:Entry,info?:Entry):Entry{
  if(!info)return card;
  const next={...card};
  for(const k of keys)if(!next[k]?.trim()&&info[k])next[k]=info[k];
  return next;
}
export function Editor({id,cards,edit,close,done}:{id:string;cards:Card[];edit?:Card;close:()=>void;done:(msg:string)=>void}){
  const [items,setItems]=useState<Entry[]>([edit||{word:""}]);
  const [mode,setMode]=useState("Thủ công");
  const [raw,setRaw]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState(0);
  const [progress,setProgress]=useState("");
  const seen=new Set(cards.filter(x=>x.id!==edit?.id).map(identity));
  const valid=items.filter(x=>{
    if(!x.word.trim()||seen.has(identity(x)))return false;
    seen.add(identity(x));return true;
  });
  const active=items[selected];
  async function run(action:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await action()}catch(e){setMessage(failure(e))}finally{setBusy(false);setProgress("")}
  }
  function preview(rows:Entry[]){
    if(!rows.length){setMessage("Chưa tìm thấy từ. Hãy thử đoạn khác.");return}
    setSelected(0);setItems(rows);setMode("Thủ công");
  }
  async function generate(ai:boolean){
    const words=[...new Map(items.filter(x=>x.word.trim()).map(x=>[normalize(x.word),x.word])).values()];
    const found=new Map<string,Entry>();
    let cached=0;
    for(let i=0;i<words.length;i+=8){
      setProgress("Đang tra "+Math.min(i+8,words.length)+"/"+words.length+" từ…");
      const data=await decks.generate(words.slice(i,i+8),ai);
      data.entries.forEach(x=>found.set(normalize(x.word),x));cached+=data.cached;
      setItems(old=>old.map(x=>merge(x,found.get(normalize(x.word)))));
    }
    setMessage("Có thông tin cho "+found.size+"/"+words.length+" từ, trong đó "+cached+" từ đã có trong kho. Kiểm tra trước khi lưu.");
  }
  async function save(){
    if(edit){await decks.edit(id,edit.id,valid[0]);done("Đã cập nhật thẻ.");return}
    const result=await decks.add(id,valid);
    done("Đã thêm "+result.added+" thẻ. Bỏ qua "+(items.length-result.added)+" dòng trống hoặc trùng.");
  }
  return <Dialog open onOpenChange={v=>{if(!v&&!busy)close()}}><DialogContent className="voc">
    <DialogTitle>{edit?"Sửa thẻ từ":"Thêm từ vào bộ"}</DialogTitle>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {!edit&&<div className="flex flex-wrap gap-2">{["Thủ công","Danh sách","Tệp","Đoạn văn"].map(m=><button key={m} className="soft" aria-pressed={m===mode} onClick={()=>{setMode(m);setMessage("")}}>{m==="Thủ công"&&items.length>1?"Xem trước":m}</button>)}</div>}
      {mode!=="Thủ công"&& <p className="text-sm text-slate-600">Kết quả nhập sẽ thay danh sách đang xem trước. Các thẻ đã lưu được giữ nguyên.</p>}
      {mode==="Tệp"&&<>
        <p>Chọn tệp Excel (.xlsx), CSV UTF-8 hoặc TSV, tối đa 500 dòng và 2 MB. Cột đầu là từ, cột thứ hai là nghĩa.</p>
        <a href="/vocabulary-template.csv" download className="block underline text-indigo-700">Tải CSV mẫu</a>
        <input type="file" accept=".csv,.xlsx,.txt,.tsv" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)run(async()=>preview(await decks.parse(f)))}}/>
      </>}
      {(mode==="Danh sách"||mode==="Đoạn văn")&&<>
        <textarea rows={7} maxLength={mode==="Đoạn văn"?12000:150000} value={raw} onChange={e=>setRaw(e.target.value)} placeholder={mode==="Đoạn văn"?"Dán đoạn tiếng Anh cần trích từ…":"Mỗi dòng một từ hoặc cụm từ. Dùng Tab để thêm nghĩa."}/>
        {mode==="Danh sách"?<button className="action" disabled={!raw.trim()} onClick={()=>run(async()=>preview(await decks.parse(new File([raw],"paste.txt"))))}>Xem trước</button>:
        <div className="flex flex-wrap gap-2">{[false,true].map(ai=><button key={String(ai)} className="soft" disabled={!raw.trim()} onClick={()=>run(async()=>preview((await decks.extract(raw,ai)).map(word=>({word}))))}>{ai?"Gửi đoạn cho AI chọn cụm từ":"Lọc nhanh từ dài từ 5 chữ"}</button>)}</div>}
      </>}
      {mode==="Thủ công"&&<>
        {items.length>1&&<div className="flex gap-2"><select className="min-w-0 flex-1" aria-label="Chọn dòng xem trước" value={selected} onChange={e=>setSelected(Number(e.target.value))}>{items.map((x,i)=><option key={i} value={i}>{i+1}. {x.word} — {x.meaning_vi||"Chưa có nghĩa"}</option>)}</select>
          <button className="soft" onClick={()=>{setItems(items.filter((_,i)=>i!==selected));setSelected(0)}}>Bỏ dòng</button></div>}
        <div className="grid gap-3 sm:grid-cols-2">{keys.slice(0,2).map((k,i)=><label key={k} className={"text-sm font-medium "+(i>5?"sm:col-span-2":"")}>{labels[k]}
          <input value={active[k]||""} onChange={e=>setItems(items.map((x,j)=>j===selected?{...x,[k]:e.target.value}:x))} maxLength={k==="word"?128:undefined}/></label>)}</div>
        <div className="flex flex-wrap gap-2">
          <button className="soft" disabled={!items.some(x=>x.word.trim())} onClick={()=>run(()=>generate(false))}>Tra kho có sẵn</button>
          <button className="soft" disabled={!items.some(x=>x.word.trim())} onClick={()=>run(()=>generate(true))}>AI điền mục trống · {items.length} thẻ</button>
        </div>
        <p className="text-xs text-slate-600">AI chỉ nhận danh sách từ cần tra, có thể phát sinh phí. Kiểm tra IPA, nghĩa và ví dụ trước khi lưu.</p>
        <div className="grid gap-3 sm:grid-cols-2">{keys.slice(2).map(k=><label className="text-sm font-medium" key={k}>{labels[k]}<input value={active[k]||""} onChange={e=>setItems(items.map((x,j)=>j===selected?{...x,[k]:e.target.value}:x))}/></label>)}</div>
        {edit&&identity(edit)!==identity(active)&&<p>Đổi từ hoặc nghĩa sẽ bắt đầu lịch ôn mới cho thẻ.</p>}
        <div className="flex items-center gap-3"><button className="action" disabled={!valid.length} onClick={()=>run(save)}>Lưu {valid.length} thẻ</button><span className="text-sm">{items.length-valid.length} dòng trống hoặc trùng</span></div>
      </>}
    </fieldset>
    <p className="text-sm text-indigo-800" role="status">{busy?progress||"Đang xử lý…":message}</p>
  </DialogContent></Dialog>
}
