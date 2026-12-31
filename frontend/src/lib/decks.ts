import {request,requestMultipart} from "./api";
export type Access="private"|"public"|"link";
export type Deck={id:string;title:string;visibility:Access;share_key?:string;owned:boolean;total:number;due?:number;mastered?:number};
export const labels={word:"Từ hoặc cụm từ",meaning_vi:"Nghĩa tiếng Việt",ipa:"Phiên âm IPA",part_of_speech:"Từ loại",example_sentence:"Câu ví dụ",translation:"Dịch ví dụ",collocations:"Cụm từ thường gặp",definition:"Định nghĩa tiếng Anh",synonyms:"Đồng nghĩa",antonyms:"Trái nghĩa",family:"Họ từ",topic:"Chủ đề",note:"Ghi chú riêng tư"};
export type Field=keyof typeof labels;
export type Entry={word:string}&Partial<Record<Field,string>>;
export type Card=Entry & {id:string;is_due?:boolean;next_review_at?:string;progress?:{attempts?:number;errors?:number;interval_days?:number;repetitions?:number}};
export type FullDeck=Deck & {cards:Card[]};
export const accessNames={private:"Riêng tư",link:"Có liên kết",public:"Công khai"};
export const failure=(e:unknown)=>e instanceof Error?e.message:"Không thực hiện được thao tác.";
const send=(body:unknown,method="POST")=>({method,body:JSON.stringify(body)});
const url=(id:string)=>"/decks/"+encodeURIComponent(id);
const token=(key:string)=>key?"?key="+encodeURIComponent(key):"";
export const decks={
  list:(pub=false)=>request<Deck[]>("/decks?public="+pub),
  get:(id:string,key="")=>request<FullDeck>(url(id)+token(key)),
  save:(title:string,visibility:Access="private",id?:string)=>request<Deck>(id?url(id):"/decks",send({title,visibility},id?"PUT":"POST")),
  remove:(id:string,card?:string)=>request(url(id)+(card?"/cards/"+card:""),{method:"DELETE"}),
  copy:(id:string,key:string)=>request<Deck>(url(id)+"/copy"+token(key),{method:"POST"}),
  add:(id:string,cards:Entry[])=>request<{added:number;skipped:number}>(url(id)+"/cards",send({cards})),
  edit:(id:string,card:string,data:Entry)=>request<Card>(url(id)+"/cards/"+card,send(data,"PUT")),
  rate:(id:string,card:string,rating:string)=>request<Card>(url(id)+"/cards/"+card+"/review",send({rating})),
  parse:(file:File)=>{const form=new FormData();form.append("file",file);return requestMultipart<Entry[]>("/decks/parse",form)},
  generate:(words:string[],use_ai=true,context="")=>request<{entries:Entry[];cached:number}>("/decks/generate",send({words,context,use_ai})),
  extract:(text:string,use_ai:boolean)=>request<string[]>("/decks/extract",send({text,use_ai})),
  lookup:(text:string,context="")=>request<Entry & {source?:string}>("/decks/lookup",send({text,context})),
  audio:(text:string,locale:string)=>request<{audio:string;cached:boolean}>("/decks/speech",send({text,locale}))
};
export const deckPath=(id:string)=>"/vocabulary/deck/"+id;
export const normalize=(s:string)=>s.toLowerCase().trim().replace(/\s+/g," ");
export const identity=(e:Entry)=>normalize(e.word)+"\n"+normalize(e.meaning_vi||"");
