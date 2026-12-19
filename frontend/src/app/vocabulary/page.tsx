"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {BookOpen,Layers,Plus,ArrowUpRight,Globe2,Headphones} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {accessNames,decks,deckPath,failure,type Deck} from "@/lib/decks";
import {DeckDialog} from "@/components/vocab/DeckDialog";
import {getFlashcardStats} from "@/lib/api";

export default function Vocabulary(){
  const {user,loading}=useAuth();
  if(loading)return <p>Đang mở thư viện…</p>;
  return <Hub key={user?.id||"guest"} signed={!!user}/>;
}

function Hub({signed}:{signed:boolean}){
  const router=useRouter();
  const [pub,setPub]=useState(!signed),[create,setCreate]=useState(false);
  const [rows,setRows]=useState<Deck[]>([]),[q,setQ]=useState("");
  const [error,setError]=useState(""),[loading,setLoading]=useState(true);
  const [common,setCommon]=useState<number>();
  useEffect(()=>{if(signed)getFlashcardStats().then(x=>setCommon(x.due_today_count)).catch(()=>{})},[signed]);
  useEffect(()=>{
    let active=true;setLoading(true);setError("");setRows([]);
    decks.list(pub).then(r=>{if(active)setRows(r)}).catch(e=>{if(active)setError(failure(e))}).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[pub]);
  const shown=rows.filter(x=>x.title.toLowerCase().includes(q.toLowerCase().trim()));
  const due=rows.reduce((s,d)=>s+(d.due||0),0);
  const next=rows.find(d=>d.due);
  function add(){if(signed)setCreate(true);else router.push("/login?next=/vocabulary")}
  return <div className="voc space-y-5">
    <section className="study-banner"><div>
      <strong className="eyebrow">SỔ TỪ VỰNG</strong>
      <h1>{!pub&&due?due+" thẻ đến hạn ôn":"Học từ theo cách của bạn"}</h1>
      <p>{!pub&&next?"Bắt đầu với bộ “"+next.title+"” hoặc chọn bộ bên dưới.":"Gom từ mới, luyện nghe và ôn theo lịch riêng."}</p>
      <div className="flex flex-wrap gap-2 mt-4">
        {!pub&&next&&<Link className="action" href={deckPath(next.id)+"?review=1"}>Ôn ngay</Link>}
        <button className={pub||!next?"action":"soft"} onClick={add}><Plus size={18}/>{signed?"Tạo bộ từ":"Đăng nhập để tạo bộ từ"}</button>
      </div>
    </div></section>
    <Link href="/vocabulary/library" className="paper flex gap-4 items-center hover:border-indigo-400">
      <BookOpen className="shrink-0 text-indigo-700"/><div className="flex-1"><b>Kho từ IELTS có sẵn</b><p className="text-sm text-slate-600">Học theo chủ đề và band điểm{common!==undefined?" · "+common+" thẻ cần ôn":""}</p></div><ArrowUpRight/>
    </Link>
    <div className="flex flex-wrap items-center gap-2">
      {signed&&<button className="soft" aria-pressed={!pub} onClick={()=>{setPub(false);setQ("")}}><Layers size={16}/>Bộ của tôi</button>}
      <button className="soft" aria-pressed={pub} onClick={()=>{setPub(true);setQ("")}}><Globe2 size={16}/>Khám phá</button>
      <input className="sm:ml-auto sm:max-w-60" placeholder="Tìm bộ từ…" aria-label="Tìm bộ từ" value={q} onChange={e=>setQ(e.target.value)}/>
    </div>
    {loading?<p>Đang tải…</p>:error?<p role="alert">{error}</p>:!shown.length?
      <section className="paper text-center space-y-3">
        <Headphones size={36} className="mx-auto text-indigo-600"/>
        <h2 className="font-bold text-lg">{q?"Không thấy bộ phù hợp":pub?"Chưa có bộ từ công khai":"Tạo bộ từ đầu tiên"}</h2>
        <p className="text-slate-600">Bạn có thể nhập Excel, dán danh sách hoặc lưu từ sau khi nộp bài thi.</p>
        <button className="action" onClick={add}>Bắt đầu</button>
      </section>:
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{shown.map(d=><Link key={d.id} href={deckPath(d.id)} className="paper space-y-3 hover:border-indigo-400">
        <div className="flex justify-between text-sm text-slate-500"><span>{accessNames[d.visibility]}</span><span>{d.total} thẻ</span></div>
        <h2 className="text-lg font-bold">{d.title}</h2>
        {d.owned?<><progress max={d.total||1} value={d.mastered||0}/><p className="text-sm">{d.mastered} đã thuộc · {d.due} cần ôn</p></>:<p className="text-indigo-700">Xem bộ từ →</p>}
      </Link>)}</div>}
    {create&&<DeckDialog close={()=>setCreate(false)} done={d=>router.push(deckPath(d.id)+"?add=1")}/>}
  </div>
}
