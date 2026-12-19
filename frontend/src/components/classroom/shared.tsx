"use client";
import {useState} from "react";
import {request,API_BASE_URL,getAccessToken} from "@/lib/api";
import {send,errorText} from "@/lib/study";
export type Quota={used:number;allowance:number;period:string};
export type Brief={id:string;title:string;owner:boolean;archived:boolean;code:string;settings:{about:string;cover:string;target:number;approval:boolean;locked:boolean;start:string;end:string}};
export type Home={can:boolean;admin:boolean;status:string;quota:Quota;classes:Brief[];pending:string[];notices:{room:string;date:string;seen:boolean;text:string}[]};
export type Attempt={id:string;number:number;state:string;submitted:string;until:string;band:number|null;teacher:number|null;simulation:boolean;late:boolean};
export type Row={uid:string;name:string;username:string;extra:number;attempts:Attempt[]};
export type Assignment={id:string;title:string;due:string;opens:string;minutes:number;attempts:number;target:number;skill:string;grading:string;late:boolean;payer:string;dictionary:boolean;hints:boolean;rows:Row[]};
export type Weak={category:string;count:number;students:string[]};
export type Room=Brief&{members:{id:string;name:string;username:string;state:string}[];groups:{id:string;title:string;students:string[]}[];posts:{id:string;kind:string;text:string;link:string;section:string;filename?:string;date:string}[];assignments:Assignment[];errors:Weak[]};
export type Source={id:string;skill:string;title:string};
export const base="/classroom";
export const get=<T,>(path:string)=>request<T>(base+path);
export const post=<T,>(path:string,data:unknown={},method="POST")=>send<T>(base+path,data,method);
export const dt=(s:string)=>new Date(/(Z|[+-]\d\d:\d\d)$/.test(s)?s:s+"Z").toLocaleString("vi-VN",{dateStyle:"short",timeStyle:"short"});
export const labels:Record<string,string>={working:"Đang làm",review:"Chờ duyệt",returned:"Đã trả",queued:"Đang chấm",revise:"Cần sửa",missing:"Chưa làm",active:"Thành viên",pending:"Chờ duyệt",removed:"Đã loại",approved:"Giáo viên",suspended:"Đã tạm ngưng",student:"Học sinh",rejected:"Từ chối",platform:"Nền tảng",manual:"Chấm tay",auto:"Tự động",teacher:"Giáo viên"};
export const skills:Record<string,string>={full:"Full Mock Test",reading:"Reading",listening:"Listening",writing:"Writing",speaking:"Speaking",vocabulary:"Từ vựng",quiz:"Mini Test",essay:"Tự luận",correction:"Sửa lỗi",shadowing:"Nói theo",dictation:"Chép chính tả"};
export function Badge({state}:{state:string}){return <span className={"tag "+(["returned","active","approved"].includes(state)?"good":["review","revise","pending"].includes(state)?"warning":"")}>{labels[state]||state}</span>}
export function useRun(){
 const [busy,setBusy]=useState(false),[message,set]=useState("");
 async function run(fn:()=>Promise<unknown>,success=""){
   setBusy(true);set("");
   try{await fn();set(success)}catch(e){set(errorText(e))}finally{setBusy(false)}
 }
 return {run,busy,set,status:(busy||message)?<div role="status" className="signal">{busy?"Đang xử lý…":message}</div>:null};
}
export async function download(cid:string,fmt:string,uid=""){
 const r=await fetch(API_BASE_URL+base+"/report/"+cid+"/"+fmt+"?student="+uid,{headers:{Authorization:"Bearer "+getAccessToken()}});
 if(!r.ok)throw Error("Chưa xuất được báo cáo. Thử tải lại trang.");
 const link=document.createElement("a");link.href=URL.createObjectURL(await r.blob());link.download="Bang-diem."+fmt;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
export function fileData(file:File,max=250000){return new Promise<string>((ok,fail)=>{
 if(file.size>max*.73){fail(Error("Tệp quá lớn, hãy giảm dung lượng."));return}
 const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>fail(Error("Không đọc được tệp."));r.readAsDataURL(file);
})}

export async function attachment(id:string,filename:string){
 const r=await fetch(API_BASE_URL+base+"/files/"+id,{headers:{Authorization:"Bearer "+getAccessToken()}});
 if(!r.ok)throw Error("Không tải được tệp. Hãy kiểm tra lại quyền truy cập.");
 const a=document.createElement("a");a.href=URL.createObjectURL(await r.blob());a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
