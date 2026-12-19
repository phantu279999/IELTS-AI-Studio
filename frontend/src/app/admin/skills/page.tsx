"use client";

import {useState,useEffect} from "react";
import {useAuth} from "@/contexts/AuthContext";
import {getSkill,publishSkill,type SkillData} from "@/lib/api";

export default function Skills(){
  const {loading,isAdmin}=useAuth();
  const [task,setTask]=useState(2);
  if(loading) return <p>Đang tải…</p>;
  if(!isAdmin) return <p>Chức năng dành cho quản trị viên.</p>;
  return <div className="space-y-5">
    <h1 className="font-bold text-2xl">AI chấm Writing</h1>
    <div className="flex gap-2">{[1,2].map(i=><button key={i} className="soft" aria-pressed={i===task} onClick={()=>setTask(i)}>Task {i}</button>)}</div>
    <Editor key={task} n={task}/>
  </div>
}

function Editor({n}:{n:number}){
  const [data,setData]=useState<SkillData>();
  const [text,setText]=useState("");
  const [selected,setSelected]=useState(0);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{getSkill(n).then(d=>{setData(d);setText(d.versions[0].text)}).catch(()=>setMessage("Không tải được hướng dẫn chấm."))},[n]);
  if(!data) return <p>{message||"Đang tải…"}</p>;
  const {versions,usage:u}=data;
  async function save(){
    if(!data)return;
    setBusy(true);
    try{
      const row=await publishSkill(n,text,versions[0].version);
      setData({...data,versions:[row,...versions]});
      setText(row.text);setSelected(0);setMessage("Đã áp dụng cho các lượt chấm mới.");
    }catch(e){setMessage(e instanceof Error?e.message:"Không thể lưu.")}
    finally{setBusy(false)}
  }
  return <>
    <section className="paper">
      <h2 className="font-bold">100 lượt chấm Writing gần nhất · cả hai Task</h2>
      <p>Cấu hình hiện tại <b>{data.provider}</b> · {u.call_count} lần gọi AI</p>
      <div className="grid gap-3 sm:grid-cols-3 mt-3">
        {[[u.prompt_token_count,"Token đầu vào"],[u.cached_token_count,"Đã dùng lại trong đầu vào"],[u.candidates_token_count,"Token đầu ra"]].map(([v,l])=><div className="score" key={l}><b>{v.toLocaleString()}</b>{l}</div>)}
      </div>
      <p className="mt-2 text-sm">Chỉ tính số liệu API trả về khi chấm chính. Giá trị 0 có thể do dịch vụ chưa báo dữ liệu.</p>
    </section>
    <section className="paper space-y-4">
      <h2 className="font-bold">Hướng dẫn chấm Task {n}</h2>
      <p>Đang áp dụng <b>{versions[0].version}</b>. Chọn bản cũ rồi lưu thành bản mới để khôi phục.</p>
      <select aria-label="Phiên bản" className="border rounded-lg p-2 max-w-full" value={selected} disabled={busy} onChange={e=>{const i=Number(e.target.value);setSelected(i);setText(versions[i].text);setMessage("")}}>
        {versions.map((v,i)=><option key={v.version} value={i}>{v.version} · {v.date?new Date(v.date).toLocaleString("vi-VN"):"Mặc định"}</option>)}
      </select>
      <textarea aria-label="Nội dung hướng dẫn" className="block w-full rounded-xl p-4 font-mono text-sm border leading-6" rows={18} value={text} disabled={busy} maxLength={30000} onChange={e=>{setText(e.target.value);setMessage("")}}/>
      <p>Giữ nguyên các trường dữ liệu và quy tắc trích dẫn. Không đưa bài học viên hoặc khóa API vào đây.</p>
      <button className="action" disabled={busy||text.trim().length<60||text.trim()===versions[0].text} onClick={save}>Lưu và áp dụng phiên bản mới</button>
      <p role="status">{message}</p>
    </section>
  </>
}
