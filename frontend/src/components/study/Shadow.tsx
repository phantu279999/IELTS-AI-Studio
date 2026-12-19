"use client";
import {useEffect,useRef,useState} from "react";
export function Shadow(){
 const mic=useRef<MediaRecorder|null>(null),link=useRef(""),alive=useRef(true);
 const [url,setUrl]=useState(""),[msg,setMsg]=useState(""),[active,setActive]=useState(false),[pending,setPending]=useState(false);
 useEffect(()=>{alive.current=true;return ()=>{
   alive.current=false;
   mic.current?.stream.getTracks().forEach(t=>t.stop());
   if(link.current)URL.revokeObjectURL(link.current);
 }},[]);
 async function record(){
  if(active){mic.current?.stop();return}
  setMsg("");setPending(true);
  let stream:MediaStream|undefined;
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!alive.current){stream.getTracks().forEach(t=>t.stop());return}
   const recorder=new MediaRecorder(stream),chunks:Blob[]=[];
   mic.current=recorder;
   recorder.ondataavailable=e=>chunks.push(e.data);
   recorder.onstop=()=>{
    recorder.stream.getTracks().forEach(t=>t.stop());
    if(!alive.current)return;
    if(link.current)URL.revokeObjectURL(link.current);
    link.current=URL.createObjectURL(new Blob(chunks,{type:recorder.mimeType}));
    setUrl(link.current);setActive(false);
   };
   recorder.start();setActive(true);
   setTimeout(()=>{if(recorder.state==="recording")recorder.stop()},60000);
  }catch{stream?.getTracks().forEach(t=>t.stop());setMsg("Cần quyền micro và trình duyệt hỗ trợ ghi âm trên HTTPS hoặc localhost.")}
  finally{setPending(false)}
 }
 return <div className="note space-y-2"><b>Luyện nói theo</b><p>Đeo tai nghe, nghe mẫu rồi ghi lại giọng của bạn. Tối đa 60 giây, chỉ phát trên thiết bị.</p>
 <button className="soft" disabled={pending} onClick={record}>{active?"Dừng ghi":"Ghi âm"}</button>
 {url&&<audio className="w-full" controls src={url}/>}<p role="status">{msg}</p></div>
}
