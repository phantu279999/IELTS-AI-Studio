import {saveSessionAnswers} from "./api";
import type {ExamSession} from "@/types/ielts";
type Payload=Parameters<typeof saveSessionAnswers>[1];
const pending=new Map<string,Promise<ExamSession>>();
const key=(id:string)=>"learn.draft."+id;
export function storeDraft(id:string,payload:Payload){
  try{localStorage.setItem(key(id),JSON.stringify(payload))}catch{}
}
export function syncDraft(id:string,payload:Payload){
  const task=(pending.get(id)||Promise.resolve()).catch(()=>{}).then(()=>saveSessionAnswers(id,payload));
  pending.set(id,task);
  return task.then(session=>{
    try{if(localStorage.getItem(key(id))===JSON.stringify(payload))localStorage.removeItem(key(id))}catch{}
    return session;
  }).finally(()=>{if(pending.get(id)===task)pending.delete(id)});
}
export function recover(session:ExamSession){
  try{
    if(session.is_locked||session.deadline&&Date.parse(session.deadline)<=Date.parse(session.server_now!)){
      localStorage.removeItem(key(session.id));return false;
    }
    const draft=JSON.parse(localStorage.getItem(key(session.id))||"null");
    if(draft){Object.assign(session,draft);return true}
  }catch{}
  return false;
}
