"use client";

import {useRef, useState} from "react";

export const chartKinds:Record<string,string> = {
  auto:"Tự nhận diện", bar:"Biểu đồ cột", line:"Biểu đồ đường", pie:"Biểu đồ tròn",
  table:"Bảng số liệu", map:"Bản đồ", process:"Quy trình", mixed:"Dạng kết hợp"
};

function Picture({src,index,zoom=100}:{src:string;index:number;zoom?:number}){
  const [failed,setFailed]=useState(false);
  if(failed) return <span className="block p-4 text-rose-700">Không mở được hình {index+1}. Hãy kiểm tra tệp hoặc đường dẫn.</span>;
  return <img src={src} referrerPolicy="no-referrer" alt={"Hình "+(index+1)+" của đề Task 1"}
    onError={()=>setFailed(true)} style={{width:zoom+"%",maxWidth:"none",height:"auto"}}/>;
}

export function ChartGallery({images,kind="auto"}:{images:string[];kind?:string|null}){
  const [selected,setSelected]=useState(0);
  const [zoom,setZoom]=useState(100);
  const modal=useRef<HTMLDialogElement>(null);
  if(!images.length)return null;
  const index=Math.min(selected,images.length-1);
  function open(i:number){
    setSelected(i);setZoom(100);
    modal.current?.showModal();
  }
  return <div className="my-4 space-y-3">
    <div className="text-xs font-bold text-indigo-700">{kind && kind!=="auto"?chartKinds[kind]:"Hình minh họa"} · {images.length} hình</div>
    {images.map((src,i)=><button type="button" key={i+src.slice(-36)} onClick={()=>open(i)}
      className="block w-full overflow-hidden rounded-xl border bg-white hover:border-indigo-400">
      <Picture src={src} index={i}/>
      <span className="block bg-indigo-50 p-2 text-sm font-semibold text-indigo-800">Phóng to hình {i+1} ↗</span>
    </button>)}
    <dialog ref={modal} aria-label="Xem hình Task 1" className="m-auto w-[96vw] max-w-5xl rounded-2xl bg-white backdrop:bg-slate-950/75"
      onCancel={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-center gap-2 border-b p-3">
        {images.map((_,i)=><button key={i} type="button" className="soft" aria-pressed={i===index}
          onClick={()=>{setSelected(i);setZoom(100)}}>Hình {i+1}</button>)}
        <button type="button" className="soft" disabled={zoom<=50} aria-label="Thu nhỏ" onClick={()=>setZoom(zoom-25)}>−</button>
        <button type="button" className="soft" title="Đặt lại" onClick={()=>setZoom(100)}>{zoom}%</button>
        <button type="button" className="soft" disabled={zoom>=300} aria-label="Phóng to" onClick={()=>setZoom(zoom+25)}>+</button>
        <button type="button" className="action" onClick={()=>modal.current?.close()}>Đóng</button>
      </div>
      <div key={index} className="max-h-[72vh] overflow-auto overscroll-contain">
        <Picture src={images[index]} index={index} zoom={zoom}/>
      </div>
    </dialog>
  </div>
}
