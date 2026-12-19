"use client";
import {useState,useEffect} from "react";
import {request,getSkill,type SkillData} from "@/lib/api";
import {send,errorText} from "@/lib/study";
import {useAuth} from "@/contexts/AuthContext";
import Link from "next/link";
type Rates={input:number;cached:number;output:number;daily:number;per_user:number};
type Trial={date:string;task:number;results:{version:string;simulation:boolean;mae:number;within:number;above_one:number;rows:{model:string;band:number;teacher:number;error:number}[]}[]};
type Dashboard={quota?:{used:number;limit:number}|null;rates:Rates;rows:{model:string;kind:string;user:string;input:number;cached:number;output:number;calls:number;usd:number;failed:number}[];history:Trial[]};
const url="/admin/evaluation";
const labels={input:"Đầu vào",cached:"Đầu vào đã cache",output:"Đầu ra",daily:"Ngân sách ngày",per_user:"Mỗi người mỗi ngày"};
export default function Admin(){
 const {isAdmin,loading}=useAuth();
 if(loading)return <p>Đang tải…</p>;
 if(!isAdmin)return <p>Chỉ dành cho quản trị viên.</p>;
 return <Evaluation/>;
}
function Evaluation(){
 const [data,setData]=useState<Dashboard>(),[rates,setRates]=useState<Rates>();
 const [n,setN]=useState(2),[versions,setVersions]=useState<SkillData["versions"]>([]);
 const [selected,setSelected]=useState<string[]>([]),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false);
 const [samples,setSamples]=useState([{question:"",essay:"",teacher:6.5}]);
 async function run(fn:()=>Promise<void>){setBusy(true);setMsg("");try{await fn()}catch(e){setMsg(errorText(e))}finally{setBusy(false)}}
 async function refresh(){const d=await request<Dashboard>(url);setData(d);setRates(d.rates)}
 useEffect(()=>{run(refresh)},[]);
 useEffect(()=>{let live=true;setVersions([]);setSelected([]);
 getSkill(n).then(r=>{if(live){setVersions(r.versions);setSelected([r.versions[0].version])}}).catch(e=>setMsg(errorText(e)));return ()=>{live=false}},[n]);
 if(!data||!rates)return <p>{msg||"Đang tải…"}</p>;
 const total=data.rows.reduce((a,r)=>a+r.usd,0);
 const input=data.rows.reduce((a,r)=>a+r.input,0),cached=data.rows.reduce((a,r)=>a+r.cached,0);
 return <div className="voc space-y-4">
 <section className="study-banner"><div><strong className="eyebrow">QUẢN TRỊ AI · HÔM NAY UTC+7</strong><h1>{rates.input||rates.output?"≈ $"+total.toFixed(5):"Chưa đặt đơn giá"}</h1>
 <p>{input} token đầu vào · {input?(100*cached/input).toFixed(1)+"% cache":"Chưa đo cache"} · {data.rows.reduce((a,r)=>a+r.calls,0)} lượt gọi được ghi nhận</p>
 {data.quota && <p>Hạn mức toàn hệ thống · {data.quota.used}/{data.quota.limit} lượt gửi AI và giọng nói hôm nay {data.quota.used>=data.quota.limit?"· Đã khóa lượt mới":""}</p>}</div></section>
 <p role="status" className="sticky top-2 bg-white text-indigo-800 z-10">{busy?"Đang xử lý…":msg}</p>
 <fieldset disabled={busy} className="space-y-4 min-w-0">
 <section className="paper space-y-3"><h2 className="font-bold text-xl">Sử dụng theo tài khoản và tác vụ</h2>
 <div className="overflow-auto"><table className="text-sm w-full text-left whitespace-nowrap"><thead><tr>{["Tài khoản","Tác vụ","Model","Lượt","Đầu vào","Cache","Đầu ra","Lỗi chấm","USD"].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead>
 <tbody>{data.rows.map((r,i)=><tr key={i} className="border-t">{[r.user,r.kind,r.model,r.calls,r.input,r.cached,r.output,r.failed,r.usd.toFixed(6)].map((x,j)=><td key={j} className="p-2">{x}</td>)}</tr>)}</tbody></table></div>
 <form className="grid gap-3 md:grid-cols-3" onSubmit={e=>{e.preventDefault();run(async()=>{await send(url,rates,"PUT");await refresh();setMsg("Đã cập nhật đơn giá và ngưỡng.")})}}>
 {(Object.keys(labels) as (keyof Rates)[]).map(k=><label key={k}>{labels[k]}<input required type="number" step="any" min={0} value={rates[k]} onChange={e=>setRates({...rates,[k]:+e.target.value})}/></label>)}
 <button className="action">Lưu cấu hình</button></form>
 <p className="text-sm">Đơn giá chung bằng USD cho một triệu token. Ngân sách bằng USD, 0 để tắt. Khi đạt ngưỡng ước tính, tạm dừng yêu cầu AI bổ trợ mới. Chấm thi vẫn hoạt động. Không bao gồm STT và các lần gọi không báo token. Chi phí thực tế có thể khác.</p></section>
 <section className="paper space-y-3"><h2 className="font-bold text-xl">Kiểm định Writing</h2>
 <Link href="/admin/skills" className="underline">Quản lý phiên bản prompt</Link>
 <div className="flex gap-2">{[1,2].map(i=><button className="soft" key={i} aria-pressed={n===i} onClick={()=>setN(i)}>Task {i}</button>)}</div>
 <p>Chọn một hoặc hai phiên bản. Chỉ dùng đề văn bản và bài đã ẩn thông tin cá nhân, có quyền sử dụng.</p>
 {versions.map(v=><div key={v.version}><label><input type="checkbox" checked={selected.includes(v.version)} disabled={selected.length===2&&!selected.includes(v.version)} onChange={()=>setSelected(selected.includes(v.version)?selected.filter(k=>k!==v.version):[...selected,v.version])}/> {v.version}</label></div>)}
 <div className="grid md:grid-cols-2 gap-3">{selected.map(k=><pre className="note max-h-52 overflow-auto whitespace-pre-wrap text-xs" key={k}>{versions.find(v=>v.version===k)?.text}</pre>)}</div>
 {samples.map((s,i)=><div className="note space-y-2" key={i}>
 <b>Bài {i+1}</b>{(["question","essay","teacher"] as const).map((k,j)=><label className="block" key={k}>{["Đề bài","Bài làm","Điểm giáo viên"][j]}{k==="teacher"?<input type="number" min={0} max={9} step={.5} value={s.teacher} onChange={e=>setSamples(samples.map((v,m)=>m===i?{...v,teacher:+e.target.value}:v))}/>:<textarea rows={k==="essay"?5:2} value={s[k]} onChange={e=>setSamples(samples.map((v,m)=>m===i?{...v,[k]:e.target.value}:v))}/>}</label>)}
 {samples.length>1&&<button className="soft" onClick={()=>setSamples(samples.filter((_,j)=>i!==j))}>Bỏ bài</button>}</div>)}
 <div className="flex gap-2 flex-wrap"><button className="soft" disabled={samples.length>=10} onClick={()=>setSamples([...samples,{question:"",essay:"",teacher:6.5}])}>+ Thêm bài</button>
 <button className="action" disabled={!selected.length||samples.some(s=>s.question.trim().length<5||s.essay.trim().length<10)} onClick={()=>run(async()=>{await send(url,{number:n,samples,versions:selected});await refresh();setMsg("Đã lưu kết quả kiểm định.")})}>Chạy {samples.length*selected.length} lượt chấm · có thể mất phí</button></div>
 </section></fieldset>
 {data.history.map((t,i)=><section className="paper space-y-3" key={i}><b>Task {t.task} · {new Date(t.date).toLocaleString("vi-VN")}</b>
 {t.results.map(r=><div className="note" key={r.version}><b>{r.version}</b><p>{r.simulation?"Mô phỏng · không dùng để kiểm định":"Sai số tuyệt đối trung bình "+r.mae+" · Trong ±0.5 band "+r.within+"% · Lệch trên 1 band "+r.above_one+"%"}</p>
 {r.rows.map((x,j)=><p key={j}>Bài {j+1} · {x.model} · {x.band} so với giáo viên {x.teacher}</p>)}</div>)}</section>)}
 </div>
}
