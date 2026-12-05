export interface CloudflareUser { uid:string; email:string|null; displayName:string|null; emailVerified:boolean; dateOfBirth?:string|null; termsVersion?:string|null; termsAcceptedAt?:number|null; }
export async function cloudflareRequest<T=any>(path:string,method='GET',body?:unknown):Promise<T>{const r=await fetch('/api'+path,{method,credentials:'include',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'लगइन सेवा उपलब्ध भएन।');return d as T;}
let listenerSet=new Set<(user:CloudflareUser|null)=>void>();
let current:CloudflareUser|null=null,ready=false;
async function refresh(){try{const r=await cloudflareRequest<{user:CloudflareUser|null}>('/auth/session');current=r.user?{...r.user,emailVerified:!!r.user.emailVerified}:null;}catch{current=null;}ready=true;listenerSet.forEach(fn=>fn(current));}
export function onCloudflareAuthStateChanged(fn:(user:CloudflareUser|null)=>void){listenerSet.add(fn);if(ready)fn(current);else void refresh();return()=>{listenerSet.delete(fn);};}
export async function signInWithEmail(email:string,password:string){await cloudflareRequest('/auth/login','POST',{email,password});await refresh();}
export async function createAccountWithEmail(email:string,password:string,dateOfBirth:string,acceptTerms:boolean,acceptPrivacy:boolean){await cloudflareRequest('/auth/register','POST',{email,password,dateOfBirth,acceptTerms,acceptPrivacy});await refresh();}
export async function completeLegalAcceptance(dateOfBirth:string,acceptTerms:boolean,acceptPrivacy:boolean){await cloudflareRequest('/auth/complete-legal','POST',{dateOfBirth,acceptTerms,acceptPrivacy});await refresh();}
export async function signOutCloudflare(){await cloudflareRequest('/auth/logout','POST',{});current=null;ready=true;listenerSet.forEach(fn=>fn(null));}
export function startGoogleSignIn(){window.location.assign('/api/auth/google/start');}
export function getCurrentCloudflareUser(){return current;}
