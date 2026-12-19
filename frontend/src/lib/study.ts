import {request} from "./api";
export function send<T>(url:string,body:unknown,method="POST"){
  return request<T>(url,{method,body:JSON.stringify(body)});
}
export function errorText(e:unknown){return e instanceof Error?e.message:"Không xử lý được yêu cầu."}
