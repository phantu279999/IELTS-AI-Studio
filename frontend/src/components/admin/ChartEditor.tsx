"use client";

import {useEffect,useRef,useState} from "react";

import {ChartGallery,chartKinds} from "@/components/ChartGallery";

const LIMIT=5*1024*1024;
async function readImage(file:Blob){
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>LIMIT)
    throw new Error("Chọn ảnh PNG, JPEG hoặc WebP tối đa 5 MB mỗi ảnh.");
  const src=await new Promise<string>((ok,fail)=>{
    const reader=new FileReader();
    reader.onload=()=>ok(String(reader.result));
    reader.onerror=()=>fail(new Error("Không thể đọc tệp."));
    reader.readAsDataURL(file);
  });
  const img=new Image();
  img.src=src;
  await img.decode();
  if(img.naturalWidth*img.naturalHeight>16000000)throw new Error("Ảnh vượt 16 triệu điểm ảnh. Hãy thu nhỏ trước khi tải.");
  return src;
}

type Props={images:string[];onImages:(v:string[])=>void;kind:string;onKind:(v:string)=>void;
  url:string;onUrl:(v:string)=>void;localOnly?:boolean;busy:boolean;onBusy:(v:boolean)=>void};

export function ChartEditor({images,onImages,kind,onKind,url,onUrl,busy,onBusy,localOnly}:Props){
  const input=useRef<HTMLInputElement>(null);
  const [error,setError]=useState("");
  const [over,setOver]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
  async function add(files:Blob[],remote=false){
    if(busy)return;
    setError("");onBusy(true);
    try{
      if(images.length+(remote?1:files.length)>3)throw new Error("Mỗi đề có tối đa 3 ảnh.");
      if(remote){
        if(!/^https?:\/\//i.test(url.trim()))throw new Error("Nhập đường dẫn HTTP hoặc HTTPS.");
        const response=await fetch(url.trim(),{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000)});
        if(!response.ok||Number(response.headers.get("content-length"))>LIMIT)throw new Error("Không tải được ảnh hoặc ảnh vượt 5 MB.");
        files=[await response.blob()];
      }
      if(!files.length)throw new Error("Không tìm thấy tệp ảnh.");
      const incoming=await Promise.all(files.map(readImage));
      if(mounted.current){onImages([...images,...incoming]);onUrl("")}
    } catch(e){
      if(mounted.current)setError(e instanceof TypeError || (e instanceof DOMException && remote)
        ?"Trang nguồn không cho phép nhập ảnh. Hãy lưu ảnh vào máy rồi chọn tệp."
        : e instanceof Error ? e.message : "Không đọc được ảnh.");
    } finally {if(mounted.current)onBusy(false)}
  }
  useEffect(()=>{
    function paste(e:ClipboardEvent){
      const files=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith("image/"));
      if(files.length){e.preventDefault();void add(files)}
    }
    document.addEventListener("paste",paste);
    return ()=>document.removeEventListener("paste",paste);
  });
  function move(i:number,j:number){
    const next=[...images];[next[i],next[j]]=[next[j],next[i]];onImages(next);
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <legend className="mb-2 text-sm font-bold">Hình minh họa Task 1 · {images.length}/3</legend>
    <select className="w-full rounded-lg border bg-white p-2 text-sm" aria-label="Dạng hình" value={kind} onChange={e=>onKind(e.target.value)}>
      {Object.entries(chartKinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select>
    <input ref={input} hidden multiple type="file" accept="image/jpeg,image/png,image/webp"
      onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";if(files.length)void add(files)}}/>
    {images.length<3 && <button type="button" className={"w-full rounded-xl border-2 border-dashed p-5 text-center text-sm "+(over?"bg-indigo-100 border-indigo-600":"bg-white border-indigo-200")}
      onClick={()=>input.current?.click()} onDragOver={e=>{e.preventDefault();setOver(true)}} onDragLeave={()=>setOver(false)}
      onDrop={e=>{e.preventDefault();setOver(false);void add(Array.from(e.dataTransfer.files))}}>
      <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mx-auto mb-2 text-indigo-600">
        <rect x="3" y="6" width="24" height="22" rx="4"/><circle cx="10" cy="13" r="2"/>
        <path d="M4 24l8-6 4 3 6-6 5 5"/><circle fill="white" cx="25" cy="7" r="6"/><path d="M22 7h6m-3-3v6"/>
      </svg>
      <strong className="text-indigo-700">{busy?"Đang đọc ảnh…":"Chọn ảnh từ máy"}</strong> · Kéo thả hoặc dán bằng Ctrl + V
      <span className="mt-1 block text-xs text-slate-500">PNG, JPEG, WebP · Tối đa 5 MB mỗi ảnh · {localOnly?"Chỉ xem thử trên thiết bị":"Ảnh được lưu khi bạn lưu đề"}</span>
    </button>}
    {!localOnly && images.length<3 && <div className="flex flex-wrap gap-2">
      <input aria-label="Đường dẫn ảnh" className="min-w-0 flex-1 rounded-lg border p-2 text-sm" placeholder="https://…/chart.png"
        value={url} onChange={e=>onUrl(e.target.value)}/>
      <button type="button" className="soft" disabled={!url.trim()} onClick={()=>add([],true)}>Nhập từ URL</button>
    </div>}
    {url.trim() && <p className="text-xs text-amber-800">Nhấn Nhập từ URL để lưu ảnh cho AI. Nếu chỉ lưu liên kết, ảnh dùng để xem. Khi thêm tệp, ảnh sẽ thay liên kết này.</p>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {images.map((src,i)=><div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-2" key={i}>
      <img className="h-16 w-24 rounded object-contain" src={src} alt={"Hình "+(i+1)}/>
      <b className="mr-auto text-sm">Hình {i+1}</b>
      {i>0 && <button type="button" className="soft" aria-label="Đưa lên" onClick={()=>move(i,i-1)}>↑</button>}
      {i<images.length-1 && <button type="button" className="soft" aria-label="Đưa xuống" onClick={()=>move(i,i+1)}>↓</button>}
      <button type="button" className="p-2 text-sm text-rose-700" onClick={()=>{onImages(images.filter((_,k)=>k!==i));setError("")}}>Xóa</button>
    </div>)}
    {(images.length>0||/^https?:\/\//i.test(url)) && <details><summary className="cursor-pointer text-sm text-indigo-700">Xem trước như phòng thi</summary>
      <ChartGallery images={images.length?images:[url]} kind={kind}/></details>}
  </fieldset>
}
