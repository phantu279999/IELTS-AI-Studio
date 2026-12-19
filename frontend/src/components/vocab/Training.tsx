"use client";
import {useEffect,useState,useRef} from "react";
import {ChevronLeft,ChevronRight,RotateCw} from "lucide-react";
import {decks,failure,normalize,type Card} from "@/lib/decks";
import {Listen,say,stopAudio,type Voice} from "./Speech";

const FLASH_RATINGS=[
  {rating:"again",label:"Chưa nhớ",hint:"Ôn lại sớm (1 ngày)",classes:"border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 hover:border-rose-300"},
  {rating:"hard",label:"Khó",hint:"Khoảng cách ngắn",classes:"border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:border-amber-300"},
  {rating:"good",label:"Nhớ",hint:"Chuẩn SM-2",classes:"border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-300"},
  {rating:"easy",label:"Dễ",hint:"Tăng khoảng cách",classes:"border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 hover:border-blue-300"},
] as const;

function formatReviewDate(iso?:string){
  if(!iso)return "Chưa lên lịch";
  const d=new Date(iso);
  if(Number.isNaN(d.getTime()))return "Chưa lên lịch";
  return d.toLocaleDateString("vi-VN",{day:"2-digit",month:"2-digit"});
}

function splitCollocations(raw?:string){
  if(!raw)return [];
  return raw.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
}

export const modes=["Flashcard","Ôn đến hạn","Trắc nghiệm","Gõ từ","Nghe từ","Chép câu","Ghép cặp","Điền khuyết","Nghe liên tục","Kiểm tra nhanh"];
export function shuffled<T>(input:T[]){
  const out=[...input];
  for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}
  return out;
}
function comparable(s:string){return normalize(s).replace(/[.!?]+$/,"").replace(/[’‘]/g,"'")}
function blank(c:Card){
  const sentence=c.example_sentence||"";
  const i=sentence.toLowerCase().indexOf(c.word.toLowerCase());
  if(i<0)return "";
  return sentence.slice(0,i)+" ______ "+sentence.slice(i+c.word.length);
}
function eligible(c:Card,mode:string){
  if(mode==="Ôn đến hạn")return c.is_due;
  if(mode==="Chép câu")return !!c.example_sentence;
  if(mode==="Điền khuyết")return !!blank(c);
  if(["Trắc nghiệm","Gõ từ","Ghép cặp","Kiểm tra nhanh"].includes(mode))return !!c.meaning_vi;
  return true;
}
type Props={id:string;cards:Card[];mode:string;voice:Voice;exit:()=>void;update:(c:Card)=>void};

export function Training(props:Props){
  const {cards,mode,exit}=props;
  const [queue]=useState(()=>{
    const eligibleCards=cards.filter(c=>eligible(c,mode));
    if(mode==="Nghe liên tục")return eligibleCards;
    if(mode==="Ghép cặp"){
      const words=new Set<string>(),meanings=new Set<string>();
      return shuffled(eligibleCards).filter(c=>{
        const word=normalize(c.word),meaning=normalize(c.meaning_vi!);
        if(words.has(word)||meanings.has(meaning))return false;
        words.add(word);meanings.add(meaning);return true;
      }).slice(0,6);
    }
    if(mode==="Kiểm tra nhanh")return shuffled(eligibleCards).slice(0,10);
    return shuffled(eligibleCards);
  });
  useEffect(()=>()=>stopAudio(),[]);
  const insufficient=mode==="Trắc nghiệm" && new Set(queue.map(c=>normalize(c.meaning_vi!))).size<2;
  return <section className="paper space-y-4">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <h2 className="text-lg font-bold">{mode} · {queue.length} thẻ</h2>
      <button className="soft" onClick={exit}>Về danh sách</button>
    </div>
    {insufficient||(mode==="Ghép cặp"&&queue.length<2)?<p>Cần ít nhất hai từ khác nhau với nghĩa khác nhau.</p>:!queue.length?
      <p>{mode==="Ôn đến hạn"?"Bạn đã ôn xong các thẻ đến hạn.":mode==="Điền khuyết"?"Thêm câu ví dụ có chứa nguyên từ cần học.":mode==="Chép câu"?"Cần thẻ có câu ví dụ.":"Thêm thẻ và nghĩa tiếng Việt để bắt đầu."}</p>:
      mode==="Nghe liên tục"?<Playlist cards={queue} voice={props.voice}/>:
      mode==="Ghép cặp"?<Pairs {...props} cards={queue}/>:<Round {...props} cards={queue}/>}
  </section>
}

function Round({cards,mode,id,update,voice}:Props){
  const [idx,setIndex]=useState(0),[answer,setAnswer]=useState(""),[show,setShow]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [scores,setScores]=useState<boolean[]>([]);
  const card=cards[idx];
  const flash=mode==="Flashcard"||mode==="Ôn đến hạn";
  const dictation=mode==="Chép câu";
  const quick=mode==="Kiểm tra nhanh";
  const listening=mode==="Nghe từ"||dictation||(quick&&idx%3===2);
  const [options]=useState(()=>{
    if(!quick&&mode!=="Trắc nghiệm")return [];
    const pool=[...new Map(cards.map(c=>[normalize(c.meaning_vi!),c.meaning_vi!])).values()];
    return cards.map(c=>{
      const alternatives=shuffled(pool.filter(m=>normalize(m)!==normalize(c.meaning_vi!)));
      return shuffled([c.meaning_vi!,...alternatives.slice(0,3)]);
    });
  });
  const choice=mode==="Trắc nghiệm"||(quick&&idx%3===0&&options[idx]?.length>1);
  const expected=card&&(dictation?card.example_sentence!:choice?card.meaning_vi!:card.word);
  const spoken=card&&(dictation?card.example_sentence!:card.word);
  useEffect(()=>{
    let live=true;
    if(spoken&&(listening||(voice.auto&&(flash||choice))))say(spoken,voice).catch(e=>{if(live)setError(failure(e))});
    return ()=>{live=false;stopAudio()};
  },[spoken,voice,flash,choice,listening,idx]);
  if(!card)return <div className="space-y-3">
    <h3 className="text-2xl font-bold">Hoàn thành · {scores.filter(Boolean).length}/{cards.length} {flash?"thẻ đã nhớ":"câu đúng"}</h3>
    {cards.map((c,i)=>!scores[i]&&<p key={c.id}><b>{c.word}</b> · {c.meaning_vi||c.example_sentence}</p>)}
    <button className="action" onClick={()=>{setScores([]);setIndex(0)}}>Làm lại lượt này</button>
  </div>;
  async function rate(rating:string){
    if(busy)return;
    setBusy(true);setError("");
    try{
      update(await decks.rate(id,card.id,rating));
      setScores(s=>[...s,rating!=="again"]);
      if(flash)next();else setShow(true);
    }catch(e){setError(failure(e))}finally{setBusy(false)}
  }
  function next(){setAnswer("");setShow(false);setIndex(i=>i+1);setError("")}
  function check(value:string){
    setAnswer(value);
    void rate(comparable(value)===comparable(expected)?"good":"again");
  }
  if(flash){
    const collocations=splitCollocations(card.collocations);
    return <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center gap-3">
        <progress className="flex-1" max={cards.length} value={idx}/>
        <span className="text-xs font-medium text-slate-500">Thẻ {idx+1} / {cards.length}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Listen text={card.word} voice={voice} label="Nghe từ"/>
          {card.example_sentence&&<Listen text={card.example_sentence} voice={voice} label="Nghe ví dụ"/>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={idx===0||busy}
            onClick={()=>{setShow(false);setIndex(i=>Math.max(0,i-1));setError("")}}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5"/>
            Trước
          </button>
          <button
            type="button"
            disabled={idx>=cards.length-1||busy}
            onClick={()=>{setShow(false);setIndex(i=>Math.min(cards.length-1,i+1));setError("")}}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Tiếp
            <ChevronRight className="h-3.5 w-3.5"/>
          </button>
        </div>
      </div>

      {/* 3D Flip Card */}
      <div
        key={`${card.id}-${idx}`}
        role="button"
        tabIndex={0}
        onClick={()=>setShow(prev=>!prev)}
        onKeyDown={e=>{
          if(e.key===" "||e.key==="Enter"){
            e.preventDefault();
            setShow(prev=>!prev);
          }
        }}
        className="perspective-1000 h-80 w-full cursor-pointer select-none focus:outline-none sm:h-[22rem]"
      >
        <div
          className={`transform-style-3d relative h-full w-full transition-transform duration-500 ${
            show?"rotate-y-180":""
          }`}
        >
          {/* Front */}
          <div className="backface-hidden absolute inset-0 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-md sm:p-8">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
                {card.topic||mode}
              </span>
              {card.part_of_speech&&<span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
                {card.part_of_speech}
              </span>}
            </div>

            <div className="text-center">
              <h3 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                {card.word}
              </h3>
              {(card.ipa||card.part_of_speech)&&<p className="mt-2 font-mono text-sm text-slate-500">
                {card.ipa}
                {card.ipa&&card.part_of_speech?" • ":""}
                {card.part_of_speech&&<span className="font-sans italic">{card.part_of_speech}</span>}
              </p>}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Ôn tiếp: {formatReviewDate(card.next_review_at)}</span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                <RotateCw className="h-3.5 w-3.5"/>
                Chạm để lật thẻ
              </span>
            </div>
          </div>

          {/* Back */}
          <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col justify-between overflow-y-auto rounded-2xl border border-slate-900 bg-slate-900 p-6 text-white shadow-md sm:p-8">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-300">
                {card.word}{" "}
                {card.ipa&&<span className="font-mono text-xs text-slate-400">{card.ipa}</span>}
              </span>
              {(card.topic||card.part_of_speech)&&<span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-slate-200">
                {[card.topic,card.part_of_speech].filter(Boolean).join(" • ")}
              </span>}
            </div>

            <div className="my-3 space-y-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Nghĩa tiếng Việt
                </p>
                <p className="mt-1 text-xl font-semibold text-white">
                  {card.meaning_vi||"Chưa có nghĩa"}
                </p>
              </div>

              {collocations.length>0&&<div className="flex flex-wrap gap-1.5">
                {collocations.map(col=><span key={col} className="rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-blue-200">
                  {col}
                </span>)}
              </div>}

              {card.example_sentence&&<div className="rounded-xl bg-white/5 p-3.5">
                <p className="font-serif text-sm italic leading-relaxed text-slate-200">
                  &ldquo;{card.example_sentence}&rdquo;
                </p>
                {card.translation&&<p className="mt-1.5 text-xs text-slate-400">{card.translation}</p>}
              </div>}

              {card.note&&<p className="text-xs text-amber-200/90">Ghi chú: {card.note}</p>}
            </div>

            <p className="text-right text-xs text-slate-400">
              Chọn mức độ nhớ bên dưới để lên lịch ôn SM-2
            </p>
          </div>
        </div>
      </div>

      {/* SM-2 Rating Buttons */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {FLASH_RATINGS.map(btn=><button
          key={btn.rating}
          type="button"
          disabled={busy}
          onClick={()=>void rate(btn.rating)}
          className={`flex flex-col items-center justify-center rounded-xl border px-4 py-3 text-center transition disabled:cursor-not-allowed disabled:opacity-60 ${btn.classes}`}
        >
          <span className="text-sm font-bold">{btn.label}</span>
          <span className="mt-0.5 text-[11px] opacity-80">{btn.hint}</span>
        </button>)}
      </div>
      {error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
    </div>;
  }
  return <>
    <div className="flex gap-3 items-center"><progress className="flex-1" max={cards.length} value={idx+Number(show)}/><small>{idx+1}/{cards.length}</small></div>
    <div className="study-face space-y-4">
      {listening?<Listen text={spoken} voice={voice} label={dictation?"Nghe câu":"Nghe từ"}/>:<h3 className="text-2xl font-bold">{choice?card.word:mode==="Điền khuyết"?blank(card):card.meaning_vi}</h3>}
      {choice?<div className="grid gap-2 sm:grid-cols-2">{options[idx].map(x=><button className="soft" key={x} disabled={busy||show} aria-pressed={answer===x} onClick={()=>check(x)}>{x}</button>)}</div>:
       <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();if(answer.trim()&&!show&&!busy)check(answer)}}>
         <input className="min-w-0 flex-1" autoComplete="off" spellCheck={false} disabled={show||busy} value={answer} onChange={e=>setAnswer(e.target.value)} placeholder={dictation?"Gõ lại câu vừa nghe":"Nhập từ tiếng Anh"}/>
         {!show&&<button className="action" disabled={busy||!answer.trim()}>Kiểm tra</button>}
       </form>}
      {show && <div className="space-y-2">
        <strong role="status" className={scores[idx]?"text-teal-700":"text-rose-700"}>{scores[idx]?"Chính xác":"Đáp án gợi ý"} · {expected}</strong>
        <p>{card.word} {card.ipa} · {card.meaning_vi}</p>
        {card.example_sentence&&<><p>{card.example_sentence}</p><Listen text={card.example_sentence} voice={voice} label="Nghe ví dụ"/><p>{card.translation}</p></>}
        <p>{card.collocations}</p><p>{card.note}</p>
      </div>}
    </div>
    {show&&<button className="action" onClick={next}>{idx===cards.length-1?"Xem kết quả":"Câu tiếp theo"}</button>}
    {error&&<p role="alert">{error}</p>}
  </>
}

function Pairs({cards,id,update}:Props){
  const [right]=useState(()=>shuffled(cards));
  const [left,setLeft]=useState<Card>();
  const [solved,setSolved]=useState<string[]>([]);
  const [msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
  async function match(c:Card){
    if(!left||busy)return;
    setBusy(true);
    const hit=left.id===c.id;
    try{
      update(await decks.rate(id,left.id,hit?"good":"again"));
      if(hit)setSolved([...solved,c.id]);
      setMsg(hit?"Đúng rồi!":"Chưa khớp. Hãy chọn lại từ.");
      setLeft(undefined);
    }catch(e){setMsg(failure(e))}finally{setBusy(false)}
  }
  return <>
    <p>Chọn một từ rồi chọn nghĩa tương ứng. Mỗi lượt tối đa 6 cặp.</p>
    <div className="grid grid-cols-2 gap-3">
      <div className="grid gap-2">{cards.map(c=><button key={c.id} className="soft" disabled={busy||solved.includes(c.id)} aria-pressed={left?.id===c.id} onClick={()=>setLeft(c)}>{solved.includes(c.id)?"✓ ":null}{c.word} {c.part_of_speech}</button>)}</div>
      <div className="grid gap-2">{right.map(c=><button key={c.id} className="soft" disabled={!left||busy||solved.includes(c.id)} onClick={()=>match(c)}>{solved.includes(c.id)?"✓ ":null}{c.meaning_vi}</button>)}</div>
    </div>
    <p role="status">{solved.length===cards.length?"Bạn đã ghép xong tất cả các cặp.":msg}</p>
  </>
}

function Playlist({cards,voice}:{cards:Card[];voice:Voice}){
  const [idx,setIndex]=useState(0),[running,setRunning]=useState(false);
  const [gap,setGap]=useState(2),[loops,setLoops]=useState(1);
  const [parts,setParts]=useState(["word","meaning_vi","collocations","example_sentence"]);
  const [msg,setMsg]=useState("");
  const epoch=useRef(0);
  function halt(){epoch.current++;stopAudio();setRunning(false)}
  useEffect(()=>{halt();return ()=>{epoch.current++;stopAudio()}},[voice]);
  async function start(){
    const run=++epoch.current;
    setRunning(true);setMsg("");
    try{
      for(let i=idx;i<cards.length;i++){
        if(run!==epoch.current)return;
        setIndex(i);
        for(let n=0;n<loops;n++)for(const part of parts){
          if(run!==epoch.current)return;
          const text=cards[i][part as "word"|"meaning_vi"|"example_sentence"|"collocations"];
          if(!text)continue;
          await say(text,{...voice,locale:part==="meaning_vi"?"vi-VN":voice.locale});
          if(run!==epoch.current)return;
          await new Promise(r=>setTimeout(r,gap*1000));
        }
      }
      if(run===epoch.current){setIndex(0);setMsg("Đã nghe hết bộ.")}
    }catch(e){if(run===epoch.current)setMsg(failure(e))}
    finally{if(run===epoch.current)setRunning(false)}
  }
  const card=cards[idx];
  return <div className="space-y-4">
    <div className="study-face"><small>{idx+1}/{cards.length}</small><h3 className="text-3xl font-bold my-4">{card.word}</h3><p>{card.meaning_vi}</p><p>{card.example_sentence}</p></div>
    <fieldset disabled={running} className="space-y-3">
      <div className="flex gap-3 flex-wrap">
        <label>Nghỉ <select value={gap} onChange={e=>setGap(+e.target.value)}>{[0,1,2,3,5].map(i=><option key={i} value={i}>{i} giây</option>)}</select></label>
        <label>Lặp <select value={loops} onChange={e=>setLoops(+e.target.value)}>{[1,2,3,5].map(i=><option key={i} value={i}>{i} lần</option>)}</select></label>
      </div>
      <p className="text-sm">Bật các phần theo thứ tự bạn muốn nghe.</p>
      <div className="flex flex-wrap gap-2">{["word","meaning_vi","collocations","example_sentence"].map((p,i)=><button key={p} className="soft" aria-pressed={parts.includes(p)} onClick={()=>setParts(parts.includes(p)?parts.filter(x=>x!==p):[...parts,p])}>{parts.includes(p)?parts.indexOf(p)+1+". ":""}{["Từ","Nghĩa tiếng Việt","Cụm từ","Ví dụ"][i]}</button>)}</div>
    </fieldset>
    <div className="flex gap-3">
      <button className="soft" onClick={()=>{halt();setIndex(Math.max(0,idx-1))}}>Trước</button>
      <button className="action" disabled={!parts.length} onClick={()=>running?halt():start()}>{running?"Dừng":"Phát từ thẻ này"}</button>
      <button className="soft" onClick={()=>{halt();setIndex((idx+1)%cards.length)}}>Tiếp</button>
    </div>
    <p role="status">{msg}</p>
  </div>
}
