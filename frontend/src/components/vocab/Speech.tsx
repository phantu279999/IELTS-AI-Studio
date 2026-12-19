"use client";
import {useEffect,useState} from "react";
import {Volume2} from "lucide-react";
import {decks,failure} from "@/lib/decks";
import {useAuth} from "@/contexts/AuthContext";

export type Voice={locale:string;rate:number;server:boolean;auto:boolean};
const defaults:Voice={locale:"en-US",rate:1,server:false,auto:false};
const preference="learn-en.voice.1";
export function useVoice(){
  const [voice,set]=useState(defaults);
  useEffect(()=>{
    try{set({...defaults,...JSON.parse(localStorage.getItem(preference)||"{}")})}catch{}
    return ()=>stopAudio();
  },[]);
  function change(value:Partial<Voice>){
    const next={...voice,...value};stopAudio();set(next);
    try{localStorage.setItem(preference,JSON.stringify(next))}catch{}
  }
  return {voice,change};
}

let generation=0;
let audio:HTMLAudioElement|undefined;
let finish:(()=>void)|undefined;
export function stopAudio(){
  generation++;
  if(typeof window==="undefined")return;
  audio?.pause();audio=undefined;
  finish?.();finish=undefined;
  window.speechSynthesis?.cancel();
}
export async function say(text:string,voice:Voice){
  stopAudio();
  const current=generation;
  if(!text.trim())return;
  if(voice.server||!window.speechSynthesis){
    const result=await decks.audio(text,voice.locale);
    if(generation!==current)return;
    return new Promise<void>((ok,fail)=>{
      const player=new Audio(result.audio);
      audio=player;finish=ok;
      player.playbackRate=voice.rate;
      player.onended=()=>ok();
      player.onerror=()=>fail(new Error("Không phát được tệp âm thanh."));
      player.play().catch(()=>fail(new Error("Hãy nhấn nút nghe để cho phép phát âm thanh.")));
    });
  }
  return new Promise<void>((ok,fail)=>{
    const msg=new SpeechSynthesisUtterance(text);
    msg.lang=voice.locale;msg.rate=voice.rate;
    const exact=window.speechSynthesis.getVoices().find(v=>v.lang.replace("_","-").toLowerCase()===voice.locale.toLowerCase());
    if(exact)msg.voice=exact;
    msg.onend=()=>ok();finish=ok;
    msg.onerror=()=>current!==generation?ok():fail(new Error("Không có giọng phù hợp. Thử chuyển sang máy chủ."));
    window.speechSynthesis.speak(msg);
  });
}
export function VoiceBar({voice,change}:ReturnType<typeof useVoice>){
  const {user}=useAuth();
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <select aria-label="Giọng đọc" value={voice.locale} onChange={e=>change({locale:e.target.value})}><option value="en-US">Anh – Mỹ</option><option value="en-GB">Anh – Anh</option></select>
    <select aria-label="Tốc độ" value={voice.rate} onChange={e=>change({rate:Number(e.target.value)})}>{[0.5,0.75,1,1.25].map(r=><option key={r} value={r}>{r}×</option>)}</select>
    {user && <select aria-label="Nguồn phát âm" value={voice.server?"server":"browser"} onChange={e=>change({server:e.target.value==="server"})}><option value="browser">Trình duyệt</option><option value="server">Máy chủ · lưu âm thanh</option></select>}
    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={voice.auto} onChange={e=>change({auto:e.target.checked})}/>Đọc khi chuyển thẻ</label>
  </div>
}
export function Listen({text,voice,label="Nghe"}:{text:string;voice:Voice;label?:string}){
  const [error,setError]=useState("");
  const {user}=useAuth();
  if(!text)return null;
  return <><button type="button" className="soft" onClick={e=>{e.stopPropagation();setError("");say(text,{...voice,server:!!user&&voice.server}).catch(e=>setError(failure(e)))}}><Volume2 size={16}/>{label}</button>{error&&<small role="alert">{error}</small>}</>;
}
