"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useRouter,useParams} from "next/navigation";
import {ArrowLeft,Plus,Settings2,Copy} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {decks,deckPath,labels,accessNames,failure,type FullDeck,type Card,type Field} from "@/lib/decks";
import {useVoice,VoiceBar,Listen} from "@/components/vocab/Speech";
import {DeckDialog} from "@/components/vocab/DeckDialog";
import {Editor} from "@/components/vocab/Editor";
import {Training,modes} from "@/components/vocab/Training";

export default function DeckPage(){
  const {user,loading}=useAuth();
  const {id}=useParams<{id:string}>();
  if(loading)return <p>Đang tải…</p>;
  return <DeckView key={(user?.id||"guest")+id} id={id} signed={!!user}/>;
}
function DeckView({id,signed}:{id:string;signed:boolean}){
  const router=useRouter(),audio=useVoice();
  const [d,setDeck]=useState<FullDeck>();
  const [msg,setMsg]=useState(""),[err,setErr]=useState(""),[query,setQuery]=useState("");
  const [settings,setSettings]=useState(false),[editor,setEditor]=useState<Card|"new">();
  const [mode,setMode]=useState(""),[busy,setBusy]=useState(false);
  const [share,setShare]=useState("");
  function key(){return new URLSearchParams(location.search).get("key")||""}
  async function refresh(){setDeck(await decks.get(id,key()))}
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    let active=true;
    decks.get(id,key()).then(deck=>{
      if(!active)return;
      setDeck(deck);
      if(deck.owned&&params.has("add"))setEditor("new");
      if(deck.owned&&params.has("review"))setMode("Ôn đến hạn");
      if(deck.owned&&(params.has("add")||params.has("review")))window.history.replaceState(null,"",deckPath(id));
    }).catch(e=>setErr(failure(e)));
    return ()=>{active=false};
  },[id]);
  async function perform(fn:()=>Promise<void>){
    setBusy(true);setErr("");setMsg("");
    try{await fn()}catch(e){setErr(failure(e))}finally{setBusy(false)}
  }
  if(!d)return <div className="space-y-4"><Link className="soft" href="/vocabulary">Về sổ từ</Link><p>{err||"Đang mở bộ từ…"}</p></div>;
  const cards=d.cards.filter(c=>(c.word+" "+c.meaning_vi+" "+c.topic).toLowerCase().includes(query.toLowerCase()));
  const link=()=>location.origin+deckPath(id)+(d.share_key?"?key="+d.share_key:"");
  return <div className="voc space-y-4">
    <Link className="soft" href="/vocabulary"><ArrowLeft size={16}/>Sổ từ vựng</Link>
    <section className="paper space-y-4">
      <div className="flex gap-3 flex-wrap items-center justify-between">
        <div><span className="eyebrow">{accessNames[d.visibility]} · {d.cards.length} thẻ</span><h1 className="text-2xl font-bold">{d.title}</h1></div>
        {!mode&&<div className="flex flex-wrap gap-2">
          {d.owned?<><button className="action" onClick={()=>setEditor("new")}><Plus size={16}/>Thêm từ</button>
          <button className="soft" onClick={()=>setSettings(true)}><Settings2 size={16}/>Cài đặt</button>
          {d.visibility!=="private"&&<button className="soft" onClick={async()=>{setShare(link());try{await navigator.clipboard.writeText(link());setMsg("Đã sao chép liên kết.")}catch{setMsg("Chọn và sao chép liên kết bên dưới.")}}}>Chia sẻ</button>}</>:
          signed?<button className="action" disabled={busy} onClick={()=>perform(async()=>router.push(deckPath((await decks.copy(id,key())).id)))}><Copy size={16}/>Sao chép để học</button>:
          <Link className="action" href={"/login?next="+encodeURIComponent(deckPath(id)+(key()?"?key="+key():""))}>Đăng nhập để sao chép</Link>}
        </div>}
      </div>
      {share&&<input aria-label="Liên kết bộ từ" value={share} readOnly onFocus={e=>e.target.select()}/>}
      <VoiceBar {...audio}/>
      {d.owned&&!mode&&!!d.cards.length&&<div className="flex flex-wrap gap-2 border-t pt-4">{modes.map((m,i)=><button className={i===0?"action":"soft"} key={m} onClick={()=>{setMode(m);setMsg("")}}>{m}{i===1?" ("+d.cards.filter(c=>c.is_due).length+")":""}</button>)}</div>}
    </section>
    {(msg||err)&&<p role="status" className={err?"text-rose-700":"text-teal-700"}>{err||msg}</p>}
    {mode?<Training id={id} mode={mode} voice={audio.voice} cards={d.cards} exit={()=>setMode("")} update={c=>setDeck(old=>old&&{...old,cards:old.cards.map(x=>c.id===x.id?c:x)})}/>:
    <>
      <input placeholder="Tìm từ, nghĩa hoặc chủ đề…" aria-label="Tìm thẻ" value={query} onChange={e=>setQuery(e.target.value)}/>
      {!cards.length&&<p className="paper">{query?"Không tìm thấy từ.":"Bộ này chưa có thẻ. Chọn Thêm từ để bắt đầu."}</p>}
      {cards.map(c=><article className="paper space-y-3" key={c.id}>
        <div className="flex flex-wrap gap-3 justify-between items-start">
          <div><h2 className="text-xl font-bold">{c.word}</h2><p className="text-slate-600">{[c.ipa,c.part_of_speech,c.topic].filter(Boolean).join(" · ")}</p></div>
          <div className="flex flex-wrap gap-2"><Listen text={c.word} voice={audio.voice}/><Listen text={c.word} voice={{...audio.voice,rate:0.65}} label="Chậm"/></div>
        </div>
        <p className="font-semibold text-teal-800">{c.meaning_vi||"Chưa có nghĩa"}</p>
        {c.example_sentence&&<div className="note space-y-2"><p>{c.example_sentence}</p><p className="text-slate-600">{c.translation}</p><Listen text={c.example_sentence} voice={audio.voice} label="Nghe câu"/></div>}
        {(["definition","collocations","synonyms","antonyms","family","note"] as Field[]).map(k=>c[k]&&<p key={k}><b>{labels[k]}</b> · {c[k]}</p>)}
        {d.owned&&<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          <span>{c.is_due?"Cần ôn":"Ôn lại "+new Date(c.next_review_at!).toLocaleDateString("vi-VN")} · {c.progress?.errors||0} lần sai / {c.progress?.attempts||0} lượt</span>
          <div className="flex gap-3"><button className="soft" onClick={()=>setEditor(c)}>Sửa</button>
          <button disabled={busy} className="text-rose-700" onClick={()=>{if(confirm("Xóa thẻ "+c.word+" và tiến độ của thẻ này?"))perform(async()=>{await decks.remove(id,c.id);await refresh()})}}>Xóa</button></div>
        </div>}
      </article>)}
      {d.owned&&<button disabled={busy} className="p-3 text-sm text-rose-800" onClick={()=>{if(confirm("Xóa vĩnh viễn bộ "+d.title+" cùng tất cả thẻ và lịch ôn?"))perform(async()=>{await decks.remove(id);router.replace("/vocabulary")})}}>Xóa bộ từ này</button>}
    </>}
    {settings&&<DeckDialog deck={d} close={()=>setSettings(false)} done={()=>{setSettings(false);setShare("");perform(refresh)}}/>}
    {editor&&<Editor id={id} cards={d.cards} edit={editor==="new"?undefined:editor} close={()=>setEditor(undefined)} done={m=>{setEditor(undefined);setQuery("");perform(async()=>{await refresh();setMsg(m)})}}/>}
  </div>
}
