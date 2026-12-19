"use client";
import {useRef,useState,useEffect} from "react";
import {fileData} from "./shared";
export function Recorder({value,change,limit=6000000}:{value:string;change:(s:string)=>void;limit?:number}){
 const [active,setActive]=useState(false),[msg,setMsg]=useState(""),[loading,setLoading]=useState(false);
 const recorder=useRef<MediaRecorder|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;recorder.current?.stream.getTracks().forEach(t=>t.stop())}},[]);
 async function choose(f:File){
   try{const s=await fileData(f,limit);if(alive.current){change(s);setMsg("")}}catch{setMsg("Tệp quá lớn. Hãy dùng bản ghi ngắn hơn.")}
 }
 async function record(){
  if(active){recorder.current?.stop();return}
  setLoading(true);let stream:MediaStream|undefined;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!alive.current){stream.getTracks().forEach(t=>t.stop());return}
   const rec=new MediaRecorder(stream,{audioBitsPerSecond:48000}),chunks:Blob[]=[];
   recorder.current=rec;rec.ondataavailable=e=>chunks.push(e.data);
   rec.onstop=()=>{
    rec.stream.getTracks().forEach(t=>t.stop());if(!alive.current)return;
    setActive(false);void choose(new File(chunks,"clip",{type:rec.mimeType.split(";")[0]}))
   };
   rec.start();setActive(true);setMsg("Nhớ dừng ghi trước khi gửi bài.");
   setTimeout(()=>{if(rec.state==="recording")rec.stop()},180000)
  }catch{stream?.getTracks().forEach(t=>t.stop());setMsg("Kiểm tra quyền micro hoặc chọn tệp có sẵn.")}
  finally{setLoading(false)}
 }
 return <div className="space-y-2"><div className="line"><button className="soft" disabled={loading} type="button" onClick={record}>{active?"Dừng ghi":"Ghi âm · tối đa 3 phút"}</button>
 <input className="flex-1" type="file" accept="audio/webm,audio/wav,audio/mp4,audio/ogg,audio/mpeg" onChange={e=>{const f=e.target.files?.[0];if(f)choose(f)}}/></div>{value&&<audio controls src={value}/>}<small>{msg}</small></div>
}
