import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';

export interface CloudflareUser { uid:string; email:string|null; displayName:string|null; emailVerified:boolean; dateOfBirth?:string|null; termsVersion?:string|null; termsAcceptedAt?:number|null; }
const API_ORIGIN='https://khelghar-b8z.pages.dev';
let nativeToken:string|null=null;
let tokenReady:Promise<void>|null=null;
const listeners=new Set<(user:CloudflareUser|null)=>void>();
let current:CloudflareUser|null=null,ready=false;
const isNative=()=>Capacitor.isNativePlatform();
async function loadNativeToken(){if(!tokenReady)tokenReady=Preferences.get({key:'gchautari.native.session'}).then(v=>{nativeToken=v.value;}).catch(()=>{nativeToken=null;});await tokenReady;}
export function getCloudflareAccessToken(){return nativeToken;}
export async function cloudflareRequest<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
 if(isNative())await loadNativeToken();
 const headers:Record<string,string>={'content-type':'application/json'};
 if(nativeToken)headers.Authorization='Bearer '+nativeToken;
 const base=isNative()?API_ORIGIN:'';
 const r=await fetch(base+'/api'+path,{method,credentials:'include',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(d.error||'लगइन सेवा उपलब्ध भएन।');
 return d as T;
}
async function refresh(){try{const r=await cloudflareRequest<{user:CloudflareUser|null}>('/auth/session');current=r.user?{...r.user,emailVerified:!!r.user.emailVerified}:null;}catch{current=null;}ready=true;listeners.forEach(fn=>fn(current));}
export function onCloudflareAuthStateChanged(fn:(user:CloudflareUser|null)=>void){listeners.add(fn);if(ready)fn(current);else void refresh();return()=>{listeners.delete(fn);};}
export async function signInWithEmail(email:string,password:string){if(isNative()){nativeToken=null;await Preferences.remove({key:'gchautari.native.session'});}await cloudflareRequest('/auth/login','POST',{email,password});await refresh();}
export async function createAccountWithEmail(email:string,password:string,dateOfBirth:string,acceptTerms:boolean,acceptPrivacy:boolean){if(isNative()){nativeToken=null;await Preferences.remove({key:'gchautari.native.session'});}await cloudflareRequest('/auth/register','POST',{email,password,dateOfBirth,acceptTerms,acceptPrivacy});await refresh();}
export async function completeLegalAcceptance(dateOfBirth:string,acceptTerms:boolean,acceptPrivacy:boolean){await cloudflareRequest('/auth/complete-legal','POST',{dateOfBirth,acceptTerms,acceptPrivacy});await refresh();}
export async function signOutCloudflare(){try{await cloudflareRequest('/auth/logout','POST',{});}finally{nativeToken=null;if(isNative())await Preferences.remove({key:'gchautari.native.session'});current=null;ready=true;listeners.forEach(fn=>fn(null));}}
let deepLinkListenerReady=false;
async function completeNativeDeepLink(url:string){
 try{
  const parsed=new URL(url);
  if(parsed.protocol!=='gchautari:'||parsed.hostname!=='auth')return;
  const code=parsed.searchParams.get('code');if(!code)return;
  await Browser.close().catch(()=>{});
  const response=await fetch(API_ORIGIN+'/api/auth/native/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})});
  const data=await response.json();
  if(!response.ok||!data.token)throw new Error(data.error||'Google Login पूरा भएन।');
  const accessToken=String(data.token);nativeToken=accessToken;await Preferences.set({key:'gchautari.native.session',value:accessToken});
  current=data.user||null;ready=true;listeners.forEach(fn=>fn(current));
 }catch(error){console.error('Native Google sign-in failed',error);}
}
async function setupNativeDeepLinks(){
 if(!isNative()||deepLinkListenerReady)return;
 deepLinkListenerReady=true;
 await App.addListener('appUrlOpen',({url})=>completeNativeDeepLink(url));
 const launch=await App.getLaunchUrl();
 if(launch?.url)await completeNativeDeepLink(launch.url);
}
if(isNative())void setupNativeDeepLinks().then(()=>loadNativeToken()).then(()=>refresh());
export async function startGoogleSignIn(){
 if(isNative()){await setupNativeDeepLinks();await Browser.open({url:API_ORIGIN+'/api/auth/google/start?native=1',presentationStyle:'fullscreen'});return;}
 window.location.assign('/api/auth/google/start');
}
export function getCurrentCloudflareUser(){return current;}
