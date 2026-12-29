const BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000/api/v1";
export async function apiRequest<T>(path:string, options:RequestInit={}):Promise<T>{
 const response=await fetch(`${BASE}${path}`,{...options,headers:{"Content-Type":"application/json",...options.headers}});
 if(!response.ok){const body=await response.json().catch(()=>null);throw new Error(body?.error?.message??`Request failed (${response.status})`);}
 if(response.status===204)return undefined as T;
 return response.json() as Promise<T>;
}
