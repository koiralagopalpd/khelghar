import type { AdminGroupQuotaItem, AppConfigResponse, AppFeatures, ChatMessage, ChatReplyPreview, ChatThread, FriendBirthdayItem, FriendEventItem, FriendRequest, GameRoom, GameType, GroupLeaderboardEntry, GroupQuotaInfo, GroupRoomInvite, GroupRoomKeyEnvelope, GroupRoomMember, GroupRoomMsg, GroupRoomReaction, LocationSharePayload, RoomControlMeta, RoomPlayer, SavedMessageItem, ScheduledMessageItem, SocialGroupRoom, StatusItem, UserProfile, WallpaperPreset, WallpaperQuota } from '../types/game';
import { apiUrl, buildAuthenticatedWsUrl, getCurrentCloudflareUser, getCloudflareAccessToken, notifyWsSessionRevoked } from './cloudflareAuth';
import { deletePrivateChatItemById, deletePrivateChatItems, getPrivateChatItemById, getPrivateChatItems, markOutgoingItemsSeen, savePrivateChatItem, updatePrivateChatItemStatus } from './privateChatStorage';
import { createAndUploadE2eeBackup, decryptLocationPayload, decryptPrivatePayload, decryptSavedNote, decryptScheduledForSender, type E2eeEnvelopeMeta, type EcPublicJwk, encryptLocationPayload, encryptPrivatePayload, encryptSavedNote, encryptScheduledPayload, ensureMyE2eeIdentity, formatSafetyCode, getPairE2eeStatus, isWebCryptoSupported, LOCATION_E2EE_PREFIX } from './e2ee';
export { ensureMyE2eeIdentity, formatSafetyCode, getPairE2eeStatus };
export type Unsubscribe = () => void;
const notifyLocalChatUpdate=(chatId:string)=>{try{window.dispatchEvent(new CustomEvent('khelghar:private-chat-local',{detail:{chatId}}));}catch{}};
const activeChatSockets=new Map<string,WebSocket>();
export function sendChatTypingSignal(chatId:string,typing:boolean):void{const ws=activeChatSockets.get(chatId);if(ws&&ws.readyState===WebSocket.OPEN){try{ws.send(JSON.stringify({type:'chat:typing',typing}));}catch{}}}
export const AVATAR_COLORS=['#D97706','#E11D48','#059669','#2563EB','#7C3AED','#EA580C'];
// Allow mobile browsers time to throttle background timers before showing Offline.
export const ONLINE_THRESHOLD_MS=150_000;
const api=async<T=any>(path:string,method='GET',body?:unknown):Promise<T>=>{
 let childToken='';
 try{childToken=sessionStorage.getItem('gchautari.childSession')||'';}catch{}
 const accessToken=getCloudflareAccessToken();
 const res=await fetch(apiUrl('/api'+path),{method,credentials:'include',headers:{'content-type':'application/json',...(accessToken?{Authorization:'Bearer '+accessToken}:{}),...(childToken?{'x-child-session':childToken}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Cloudflare सेवा उपलब्ध भएन।');
 return data as T;
};
const poll=(fn:()=>Promise<void>,onError?: (e:unknown)=>void,ms=2500,opts?:{pauseWhenHidden?:boolean;refreshEvents?:string[]}):Unsubscribe=>{
 let live=true,busy=false,timer:ReturnType<typeof setInterval>|null=null;
 const pauseWhenHidden=opts?.pauseWhenHidden!==false;
 const run=async()=>{if(!live||busy)return;if(pauseWhenHidden&&typeof document!=='undefined'&&document.visibilityState==='hidden')return;busy=true;try{await fn();}catch(e){onError?.(e);}finally{busy=false;}};
 const startTimer=()=>{
  if(timer){clearInterval(timer);timer=null;}
  if(pauseWhenHidden&&typeof document!=='undefined'&&document.visibilityState==='hidden')return;
  timer=setInterval(()=>{void run();},ms);
 };
 const onVisible=()=>{
  startTimer();
  if(typeof document==='undefined'||document.visibilityState==='visible')void run();
 };
 const onRefresh=()=>{void run();};
 void run();
 startTimer();
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',onVisible);
 if(typeof window!=='undefined'){
  window.addEventListener('online',onRefresh);
  for(const ev of (opts?.refreshEvents||[]))window.addEventListener(ev,onRefresh);
 }
 return()=>{
  live=false;
  if(timer)clearInterval(timer);
  if(typeof document!=='undefined')document.removeEventListener('visibilitychange',onVisible);
  if(typeof window!=='undefined'){
   window.removeEventListener('online',onRefresh);
   for(const ev of (opts?.refreshEvents||[]))window.removeEventListener(ev,onRefresh);
  }
 };
};
export function getSortedPair(a:string,b:string):[string,string]{return a<b?[a,b]:[b,a];}
export function getPairId(a:string,b:string):string{const p=getSortedPair(a,b);return p[0]+'_'+p[1];}
export function getServerNowMs(){return Date.now();}
export function toMillis(ts:unknown):number{if(typeof ts==='number')return ts;if(ts&&typeof ts==='object'&&'toMillis'in ts&&typeof (ts as any).toMillis==='function')return (ts as any).toMillis();return 0;}
export function isUserOnline(p:UserProfile|null|undefined,now=Date.now()){const t=toMillis(p?.updatedAt);return !!t&&now-t<=ONLINE_THRESHOLD_MS;}
export async function getUserProfile(uid:string):Promise<UserProfile|null>{const r=await api<{item:UserProfile|null}>('/data/users/'+encodeURIComponent(uid));return r.item;}
export function subscribeUserProfile(uid:string,cb:(p:UserProfile|null)=>void):Unsubscribe{return poll(async()=>cb(await getUserProfile(uid)),undefined,60000);}
export async function createUserProfile(p:{uid:string;email:string;username:string;displayName:string;avatarColor:string}):Promise<UserProfile>{const username=p.username.trim().replace(/[^a-zA-Z0-9_]/g,'').slice(0,24);if(username.length<3)throw new Error('Username must be at least 3 characters (letters, numbers, or _).');const r=await api<{item:UserProfile}>('/data/users','POST',{...p,username});return r.item;}
export async function updateUserDisplayName(uid:string,displayName:string,avatarColor:string):Promise<void>{if(!displayName.trim())throw new Error('कृपया प्रदर्शन नाम लेख्नुहोस्।');await api('/data/users/'+encodeURIComponent(uid),'PATCH',{displayName:displayName.trim().slice(0,40),avatarColor});}
export async function touchUserPresence(p:UserProfile):Promise<void>{try{await api('/data/users/'+encodeURIComponent(p.uid),'PATCH',{displayName:p.displayName,avatarColor:p.avatarColor,isPublicProfile:p.isPublicProfile});}catch{}}
export async function findUserByUsername(name:string):Promise<UserProfile|null>{const target=name.trim().replace(/^@/,'').toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(target))return null;return (await api<{item:UserProfile|null}>('/data/username/'+encodeURIComponent(target))).item;}
export function subscribeLeaderboard(cb:(p:UserProfile[])=>void):Unsubscribe{return poll(async()=>{const r=await api<{items:UserProfile[]}>('/data/users');cb(r.items.sort((a,b)=>b.totalScore-a.totalScore).slice(0,20));},undefined,300000);}
export function subscribeFriendRequests(uid:string,cb:(r:FriendRequest[])=>void):Unsubscribe{return poll(async()=>{const r=await api<{items:FriendRequest[]}>('/data/friendRequests');cb(r.items.filter(x=>x.fromUid===uid||x.toUid===uid));},undefined,60000);}
export async function sendFriendRequest(from:UserProfile,to:UserProfile):Promise<void>{if(from.uid===to.uid)throw new Error('आफैलाई फ्रेन्ड रिक्वेस्ट पठाउन मिल्दैन।');const all=(await api<{items:FriendRequest[]}>('/data/friendRequests')).items;const old=all.find(x=>getPairId(x.fromUid,x.toUid)===getPairId(from.uid,to.uid));if(old?.status==='accepted')throw new Error('तपाईंहरू पहिले नै साथी हुनुहुन्छ।');if(old?.status==='pending')throw new Error('फ्रेन्ड रिक्वेस्ट पहिले नै पठाइएको छ।');await api('/data/friendRequests','POST',{fromUid:from.uid,toUid:to.uid,fromUsername:from.username,fromDisplayName:from.displayName,toUsername:to.username,toDisplayName:to.displayName});}
export async function respondFriendRequest(id:string,decision:'accepted'|'declined'){await api('/data/friendRequests/'+encodeURIComponent(id),'PATCH',{status:decision});}
export async function removeFriendRequest(id:string){await api('/data/friendRequests/'+encodeURIComponent(id),'DELETE');}
export async function ensureChatThread(a:string,b:string):Promise<string>{const r=await api<{id:string}>('/data/chats','POST',{uidA:a,uidB:b});return r.id;}
export async function fetchRecentThreadMessages(chatId:string,uid:string):Promise<ChatMessage[]>{const r=await api<{items:any[]}>('/data/chats/'+encodeURIComponent(chatId)+'/messages');return r.items.map(x=>({...x,participants:[x.uid_a,x.uid_b]}));}
export async function getChatHistoryHiddenBefore(chatId:string):Promise<number>{const r=await api<{hiddenBefore:number}>('/data/chats/'+encodeURIComponent(chatId)+'/messages?meta=1');return Number(r.hiddenBefore)||0;}
export async function deleteChatHistory(chatId:string,uid:string):Promise<number>{const r=await api<{hiddenBefore:number}>('/data/chats/'+encodeURIComponent(chatId)+'/hide','POST',{});const cutoff=Number(r.hiddenBefore)||Date.now();try{await deletePrivateChatItems(chatId,uid,cutoff);}catch{/* Server-side cutoff still hides these local copies from the chat feed. */}return cutoff;}
export function dismissLocalOsChatPush(chatId:string):void{
 if(!chatId)return;
 try{(window as any)?.GChautariAndroid?.clearChatPush?.(chatId);}catch{}
 try{
  if('serviceWorker' in navigator){
   if(navigator.serviceWorker.controller){
    navigator.serviceWorker.controller.postMessage({type:'DISMISS_CHAT_PUSH',chatId});
   }else{
    void navigator.serviceWorker.ready.then((reg)=>reg.active?.postMessage({type:'DISMISS_CHAT_PUSH',chatId})).catch(()=>{});
   }
  }
 }catch{}
}
export async function markChatRead(chatId:string):Promise<void>{dismissLocalOsChatPush(chatId);await api('/data/chats/'+encodeURIComponent(chatId)+'/read','POST',{});}
export async function deleteSentMessage(chatId:string,messageId:string,isPrivateObject:boolean):Promise<void>{
 if(isPrivateObject){
  try{await api('/private-chat/'+encodeURIComponent(messageId),'DELETE');}catch(e:any){
   const msg=String(e?.message||'');
   if(!msg.includes('404')&&!msg.includes('भेटिएन'))throw e;
  }
  await deletePrivateChatItemById(messageId).catch(()=>{});
 }else{
  await api('/data/chats/'+encodeURIComponent(chatId)+'/messages/'+encodeURIComponent(messageId),'DELETE');
  await deletePrivateChatItemById(messageId).catch(()=>{});
 }
 notifyLocalChatUpdate(chatId);
}
export function subscribeChatMessages(chatId:string,uid:string,cb:(m:ChatMessage[])=>void,callbacks?:{onTyping?:(typing:boolean)=>void;onRead?:(readAt:number)=>void}):Unsubscribe{
 let live=true,messages:ChatMessage[]=[];
 let since=0,hiddenBefore=0,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|null=null;
 let syncTimer:ReturnType<typeof setInterval>|null=null;
 const scheduleSync=()=>{if(syncTimer)clearInterval(syncTimer);const hidden=document.visibilityState==='hidden';const connected=socket?.readyState===WebSocket.OPEN;const delay=hidden?60000:(connected?20000:5000);syncTimer=setInterval(()=>{void sync().catch(()=>{});},delay);};
 const mergeMessage=(prev:ChatMessage,next:ChatMessage):ChatMessage=>{
  const order:Record<string,number>={failed:0,sending:1,stored:2,delivered:3,seen:4};
  const nextStatus=next.deliveryStatus;
  const prevStatus=prev.deliveryStatus;
  let deliveryStatus=nextStatus??prevStatus;
  if(nextStatus&&prevStatus&&nextStatus!=='failed'&&prevStatus!=='failed'&&(order[prevStatus]??0)>(order[nextStatus]??0)){deliveryStatus=prevStatus;}
  return{
   ...prev,
   ...next,
   text:next.blob||!prev.blob?next.text:prev.text,
   blob:next.blob||prev.blob,
   payloadKind:next.blob?next.payloadKind:(prev.payloadKind||next.payloadKind),
   fileName:next.fileName||prev.fileName,
   contentType:next.contentType||prev.contentType,
   replyTo:next.replyTo||prev.replyTo,
   deliveryStatus,
   deliveryError:next.deliveryStatus==='failed'?(next.deliveryError||prev.deliveryError):next.deliveryStatus?'':(next.deliveryError??prev.deliveryError),
  };
 };
 const decryptLocationMsg=async(m:ChatMessage):Promise<void>=>{
  if(m.inviteGameType!=='LOCATION'||typeof m.text!=='string'||!m.text.startsWith(LOCATION_E2EE_PREFIX))return;
  const participants=Array.isArray(m.participants)&&m.participants.length===2?m.participants:chatId.split('_');
  const recipientUid=participants.find(p=>p!==m.senderUid)||'';
  if(!recipientUid)return;
  const decoded=await decryptLocationPayload({myUid:uid,chatId,senderUid:m.senderUid,recipientUid,rawText:m.text});
  if(!decoded||!live)return;
  const idx=messages.findIndex(item=>item.id===m.id);
  if(idx>=0&&messages[idx].text!==decoded){
   messages[idx]={...messages[idx],text:decoded};
   cb([...messages]);
  }
 };
 const append=(incoming:ChatMessage[])=>{
  if(!live||!incoming.length)return;
  const byId=new Map(messages.map((m,idx)=>[m.id,idx]));
  const toDecrypt:ChatMessage[]=[];
  let changed=false;
  for(const m of incoming){
   if(toMillis(m.createdAt)<=hiddenBefore)continue;
   if(m.inviteGameType==='LOCATION'&&typeof m.text==='string'&&m.text.startsWith(LOCATION_E2EE_PREFIX)){toDecrypt.push(m);}
   const idx=byId.get(m.id);
   if(idx===undefined){byId.set(m.id,messages.length);messages.push(m);changed=true;}
   else{
    const prev=messages[idx];
    const nextMerged=mergeMessage(prev,m);
    if(nextMerged.inviteGameType==='LOCATION'&&typeof nextMerged.text==='string'&&nextMerged.text.startsWith(LOCATION_E2EE_PREFIX)&&typeof prev.text==='string'&&!prev.text.startsWith(LOCATION_E2EE_PREFIX)){
     toDecrypt.push(m);
    }
    messages[idx]=nextMerged;
    changed=true;
   }
  }
  if(!changed)return;
  messages.sort((a,b)=>toMillis(a.createdAt)-toMillis(b.createdAt));
  messages=messages.slice(-250);since=Math.max(since,...incoming.map(m=>toMillis(m.createdAt)));cb([...messages]);
  for(const locMsg of toDecrypt)void decryptLocationMsg(locMsg);
 };
 const syncLocal=async()=>{
  const local=await getPrivateChatItems(chatId,uid);
  append(local.filter(x=>toMillis(x.createdAt)>hiddenBefore).map(x=>({...x,inviteRoomId:x.inviteRoomId||'',inviteGameType:x.inviteGameType||''})));
 };
 const reconcileStoredDelivery=async()=>{
  const local=await getPrivateChatItems(chatId,uid);
  const stored=local.filter(x=>x.senderUid===uid&&x.deliveryStatus==='stored');
  if(!stored.length)return;
  const ids=stored.slice(-40).map(x=>x.id).join(',');
  const r=await api<{pendingIds:string[]}>('/private-chat/status?chatId='+encodeURIComponent(chatId)+'&ids='+encodeURIComponent(ids));
  const pendingSet=new Set(r.pendingIds||[]);
  let updated=false;
  for(const item of stored.slice(-40)){
   if(!pendingSet.has(item.id)){await updatePrivateChatItemStatus(item.id,{deliveryStatus:'delivered',deliveryError:''});updated=true;}
  }
  if(updated&&live)await syncLocal();
 };
 const syncR2=async(force=false)=>{await syncPendingPrivateChat(uid,force);await syncLocal();await reconcileStoredDelivery().catch(()=>{});};
 const sync=async()=>{
  if(!live)return;
  const latestHiddenBefore=await getChatHistoryHiddenBefore(chatId);
  if(!live)return;
  if(latestHiddenBefore>hiddenBefore){
   hiddenBefore=latestHiddenBefore;
   await deletePrivateChatItems(chatId,uid,hiddenBefore);
   messages=messages.filter(m=>toMillis(m.createdAt)>hiddenBefore);
   since=0;
   cb([...messages]);
  }
  if(!live)return;
  if(!since){const latest=await fetchRecentThreadMessages(chatId,uid);if(!live)return;append(latest);}
  else{const r=await api<{items:any[]}>('/data/chats/'+encodeURIComponent(chatId)+'/messages?since='+since);if(!live)return;append(r.items.map(x=>({...x,participants:[x.uid_a,x.uid_b]})));}
  if(live)await syncR2(false);
 };
 const connect=()=>{
  if(!live)return;
  void buildAuthenticatedWsUrl('/ws/chat/'+encodeURIComponent(chatId)).then((wsUrl)=>{
   if(!live)return;
   const ws=new WebSocket(wsUrl);
   socket=ws;
   activeChatSockets.set(chatId,ws);
   ws.onopen=()=>{void sync().catch(()=>{});scheduleSync();};
   ws.onmessage=(event)=>{
    try{
     const packet=JSON.parse(String(event.data));
     if(packet.type==='session:revoked'){
      live=false;
      try{ws.close();}catch{}
      notifyWsSessionRevoked();
      return;
     }
     if(packet.type==='chat:message'&&packet.message){
      const incoming=packet.message as ChatMessage;
      if(incoming.senderUid!==uid&&!incoming.inviteGameType)void syncR2(true).catch(()=>{});
      else append([incoming]);
     }else if(packet.type==='chat:delivery'&&packet.messageId){
      void updatePrivateChatItemStatus(String(packet.messageId),{deliveryStatus:'delivered',deliveryError:''}).then(()=>{if(live)return syncLocal();}).catch(()=>{});
     }else if(packet.type==='chat:typing'&&packet.senderUid&&packet.senderUid!==uid){
      callbacks?.onTyping?.(Boolean(packet.typing));
     }else if(packet.type==='chat:read'&&packet.readerUid&&packet.readerUid!==uid){
      const readAt=Number(packet.readAt||Date.now());
      void markOutgoingItemsSeen(chatId,uid,readAt).then(()=>{if(live){callbacks?.onRead?.(readAt);return syncLocal();}}).catch(()=>{});
     }else if(packet.type==='chat:delete'&&packet.messageId){
      const targetId=String(packet.messageId);
      messages=messages.filter(m=>m.id!==targetId);
      void deletePrivateChatItemById(targetId).catch(()=>{});
      if(live)cb([...messages]);
     }else if(packet.type==='chat:location'&&packet.locationId&&packet.payload){
      const rawPayload=typeof packet.payload==='string'?packet.payload:JSON.stringify(packet.payload);
      if(rawPayload.startsWith(LOCATION_E2EE_PREFIX)){
       const participants=Array.isArray(packet.participants)&&packet.participants.length===2?packet.participants:chatId.split('_');
       const senderUid=String(packet.senderUid||messages.find(m=>m.inviteGameType==='LOCATION'&&m.inviteRoomId===packet.locationId)?.senderUid||'');
       const recipientUid=participants.find((p:string)=>p!==senderUid)||'';
       if(senderUid&&recipientUid){
        void decryptLocationPayload({myUid:uid,chatId,senderUid,recipientUid,rawText:rawPayload}).then((decoded)=>{
         if(!decoded||!live)return;
         let updated=false;
         messages=messages.map(m=>{
          if(m.inviteGameType==='LOCATION'&&m.inviteRoomId===packet.locationId){
           updated=true;
           return {...m,text:decoded};
          }
          return m;
         });
         if(updated&&live)cb([...messages]);
        });
       }
      }else{
       let updated=false;
       messages=messages.map(m=>{
        if(m.inviteGameType==='LOCATION'&&m.inviteRoomId===packet.locationId){
         updated=true;
         return {...m,text:rawPayload};
        }
        return m;
       });
       if(updated&&live)cb([...messages]);
      }
     }
    }catch{}
   };
   ws.onclose=(event)=>{if(activeChatSockets.get(chatId)===ws)activeChatSockets.delete(chatId);if(event.code===4001){live=false;notifyWsSessionRevoked();return;}if(live){scheduleSync();retry=setTimeout(connect,6000);}};
   ws.onerror=()=>ws.close();
  });
 };
 const onLocalEvent=(event:Event)=>{const detail=(event as CustomEvent<{chatId?:string}>).detail;if(detail?.chatId===chatId&&live)void syncLocal().catch(()=>{});};
 const onVisibility=()=>{scheduleSync();if(document.visibilityState==='visible')void sync().catch(()=>{});};
 window.addEventListener('khelghar:private-chat-local',onLocalEvent);
 document.addEventListener('visibilitychange',onVisibility);
 void syncLocal().catch(()=>{});
 void sync().then(connect).catch(()=>{if(live)connect();});
 scheduleSync();
 return()=>{live=false;if(retry)clearTimeout(retry);if(syncTimer)clearInterval(syncTimer);window.removeEventListener('khelghar:private-chat-local',onLocalEvent);document.removeEventListener('visibilitychange',onVisibility);if(socket&&activeChatSockets.get(chatId)===socket)activeChatSockets.delete(chatId);socket?.close();};
}
let privateQueueSyncAt=0;
let privateQueueSyncPromise:Promise<void>|null=null;
export async function syncPendingPrivateChat(uid:string,force=false):Promise<void>{
 if(!force&&Date.now()-privateQueueSyncAt<2000)return;
 if(privateQueueSyncPromise)return privateQueueSyncPromise;
 privateQueueSyncPromise=(async()=>{
  if(isWebCryptoSupported()){void ensureMyE2eeIdentity(uid).catch(()=>{});}
  const res=await fetch(apiUrl('/api/private-chat'),{credentials:'include',cache:'no-store',headers:getCloudflareAccessToken()?{Authorization:'Bearer '+getCloudflareAccessToken()}:{}});
  if(!res.ok)throw new Error('Private Chat queue sync failed');
  const data=await res.json() as {items:any[]};
  const updatedChats=new Set<string>();
  for(const item of data.items||[]){
   if(item.recipientUid!==uid)continue;
   const content=await fetch(apiUrl('/api/private-chat/'+encodeURIComponent(item.id)+'/content'),{credentials:'include',cache:'no-store',headers:getCloudflareAccessToken()?{Authorization:'Bearer '+getCloudflareAccessToken()}:{}});
   if(!content.ok)continue;
   const e2eeMeta=item.e2eeMeta as E2eeEnvelopeMeta | null | undefined;
   if(e2eeMeta&&e2eeMeta.v===1){
    try{
     const cipherBytes=await content.arrayBuffer();
     const plainBytes=await decryptPrivatePayload({
      myUid:uid,
      chatId:item.chatId,
      senderUid:item.senderUid,
      recipientUid:item.recipientUid,
      cipherBytes,
      meta:e2eeMeta,
     });
     const origType=String(e2eeMeta.origContentType||'application/octet-stream');
     const kind=e2eeMeta.payloadKind==='voice'?'voice':e2eeMeta.payloadKind==='file'?'file':'text';
     const plainCopy=new Uint8Array(plainBytes.byteLength);
     plainCopy.set(plainBytes);
     const decryptedBlob=new Blob([plainCopy.buffer],{type:origType});
     const text=kind==='text'?new TextDecoder().decode(plainBytes):(item.fileName||(kind==='voice'?'Voice message':'फाइल'));
     await savePrivateChatItem({id:item.id,chatId:item.chatId,senderUid:item.senderUid,senderName:'साथी',participants:[item.senderUid,uid],text,inviteRoomId:'',inviteGameType:'',createdAt:item.createdAt,localUserUid:uid,payloadKind:kind,fileName:item.fileName||undefined,contentType:origType,blob:decryptedBlob,replyTo:item.replyTo||undefined,deliveryStatus:'delivered'});
    }catch{
     await savePrivateChatItem({id:item.id,chatId:item.chatId,senderUid:item.senderUid,senderName:'साथी',participants:[item.senderUid,uid],text:'🔒 यो गोप्य सन्देश अर्को यन्त्रको साँचोबाट पठाइएकाले यहाँ खोल्न सकिएन।',inviteRoomId:'',inviteGameType:'',createdAt:item.createdAt,localUserUid:uid,payloadKind:'text',contentType:'text/plain; charset=utf-8',replyTo:item.replyTo||undefined,deliveryStatus:'failed'});
     updatedChats.add(item.chatId);
     continue; // Keep the server copy until decryption succeeds on this device.
    }
    await api('/private-chat/'+encodeURIComponent(item.id)+'/ack','POST',{});
    updatedChats.add(item.chatId);
    continue;
   }
   const blob=await content.blob();
   const ct=String(item.contentType||'').toLowerCase();
   const isText=!item.fileName&&ct.startsWith('text/plain');
   const isVoice=ct.startsWith('audio/');
   const text=isText?await blob.text():(item.fileName||(isVoice?'Voice message':'फाइल'));
   await savePrivateChatItem({id:item.id,chatId:item.chatId,senderUid:item.senderUid,senderName:'साथी',participants:[item.senderUid,uid],text,inviteRoomId:'',inviteGameType:'',createdAt:item.createdAt,localUserUid:uid,payloadKind:isText?'text':isVoice?'voice':'file',fileName:item.fileName||undefined,contentType:item.contentType,blob,replyTo:item.replyTo||undefined,deliveryStatus:'delivered'});
   await api('/private-chat/'+encodeURIComponent(item.id)+'/ack','POST',{});
   updatedChats.add(item.chatId);
  }
  for(const cid of updatedChats)notifyLocalChatUpdate(cid);
  privateQueueSyncAt=Date.now();
 })();
 try{await privateQueueSyncPromise;}finally{privateQueueSyncPromise=null;}
}
export function subscribeMyChats(uid:string,cb:(t:ChatThread[])=>void):Unsubscribe{let lastSignature:string|null=null,live=true,busy=false,timer:ReturnType<typeof setInterval>|null=null;if(isWebCryptoSupported()){void ensureMyE2eeIdentity(uid).catch(()=>{});}const run=async()=>{if(!live||busy)return;if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;busy=true;try{await syncPendingPrivateChat(uid).catch(()=>{});const r=await api<{items:any[]}>('/data/chats');const items=r.items.map(x=>({...x,participants:[x.uid_a,x.uid_b]}));const signature=JSON.stringify(items);if(signature!==lastSignature){lastSignature=signature;cb(items);}}catch{}finally{busy=false;}};const schedule=()=>{if(timer){clearInterval(timer);timer=null;}if(typeof document!=='undefined'&&document.visibilityState==='hidden')return;timer=setInterval(()=>{void run();},15000);};const onVisible=()=>{schedule();if(document.visibilityState==='visible')void run();};const onRefresh=()=>{if(typeof document==='undefined'||document.visibilityState==='visible')void run();};void run();schedule();document.addEventListener('visibilitychange',onVisible);window.addEventListener('khelghar:chats-refresh',onRefresh);window.addEventListener('online',onRefresh);return()=>{live=false;if(timer)clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('khelghar:chats-refresh',onRefresh);window.removeEventListener('online',onRefresh);};}
function buildReplyHeaders(replyTo?:ChatReplyPreview,maskText=false):Record<string,string>{if(!replyTo)return{};return{'x-reply-to-id':replyTo.id,'x-reply-to-text':encodeURIComponent(maskText?'🔒 गोप्य सन्देश':(replyTo.text||'').slice(0,180)),'x-reply-to-sender':encodeURIComponent((replyTo.senderName||'').slice(0,60))};}
async function uploadPrivateChatPayload(p:{id:string;chatId:string;recipientUid:string;payloadKind:'text'|'file'|'voice';text:string;fileName?:string;contentType:string;blob?:Blob;replyTo?:ChatReplyPreview}){
 const myUid=getCurrentCloudflareUser()?.uid||'';
 const plainBytes=p.payloadKind==='text'?new TextEncoder().encode(p.text):(p.blob?new Uint8Array(await p.blob.arrayBuffer()):new Uint8Array(0));
 const origContentType=p.payloadKind==='text'?'text/plain; charset=utf-8':(p.contentType||'application/octet-stream');
 if(!myUid)throw new Error('गोप्य सन्देश पठाउन पहिले लगइन गर्नुहोस्।');
 if(!isWebCryptoSupported())throw new Error('यो उपकरणमा सुरक्षित इन्क्रिप्सन उपलब्ध छैन। गोप्य सन्देश पठाउन सकिँदैन।');
 let encrypted: { cipherBlob: Blob; encodedMetaHeader: string } | null = null;
 try{
  encrypted=await encryptPrivatePayload({
   myUid,
   chatId:p.chatId,
   peerUid:p.recipientUid,
   plainBytes,
   payloadKind:p.payloadKind,
   origContentType,
  });
 }catch{
  throw new Error('गोप्य सन्देश सुरक्षित गर्न सकिएन। केही पनि नपठाई फेरि प्रयास गर्नुहोस्।');
 }
 if(!encrypted)throw new Error('गोप्य सन्देश सुरक्षित गर्न सकिएन। केही पनि नपठाई फेरि प्रयास गर्नुहोस्।');
 const fileName=p.payloadKind==='text'?'':(p.fileName||'attachment');
 const response=await fetch(apiUrl('/api/private-chat'),{method:'POST',credentials:'include',headers:{...(getCloudflareAccessToken()?{Authorization:'Bearer '+getCloudflareAccessToken()}:{}),'x-chat-id':p.chatId,'x-recipient-uid':p.recipientUid,'x-message-id':p.id,'x-e2ee-meta':encrypted.encodedMetaHeader,...(fileName?{'x-file-name':encodeURIComponent(fileName)}:{}),'x-file-size':String(encrypted.cipherBlob.size),...buildReplyHeaders(p.replyTo,true),'content-type':'application/octet-stream'},body:encrypted.cipherBlob});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'सन्देश पठाउन सकिएन।');
}
export async function sendChatMessage(p:{sender:UserProfile;recipientUid:string;text:string;inviteRoomId?:string;inviteGameType?:string;replyTo?:ChatReplyPreview}):Promise<void>{
 const text=p.text.trim().slice(0,500);if(!text)return;
 const chatId=await ensureChatThread(p.sender.uid,p.recipientUid);
 if(p.inviteRoomId||p.inviteGameType){const saved=await api<{id:string;createdAt:number}>('/data/chats/'+encodeURIComponent(chatId)+'/messages','POST',{senderName:p.sender.displayName,text,inviteRoomId:p.inviteRoomId,inviteGameType:p.inviteGameType});const message={id:saved.id,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text,inviteRoomId:p.inviteRoomId||'',inviteGameType:p.inviteGameType||'',createdAt:saved.createdAt||Date.now()};await api('/chat-hub/'+encodeURIComponent(chatId)+'/broadcast','POST',{message}).catch(()=>{});return;}
 const id=crypto.randomUUID(),createdAt=Date.now();
 await savePrivateChatItem({id,chatId,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text,inviteRoomId:'',inviteGameType:'',createdAt,localUserUid:p.sender.uid,payloadKind:'text',contentType:'text/plain; charset=utf-8',replyTo:p.replyTo,deliveryStatus:'sending',deliveryError:''});
 notifyLocalChatUpdate(chatId);
 try{
  await uploadPrivateChatPayload({id,chatId,recipientUid:p.recipientUid,payloadKind:'text',text,contentType:'text/plain; charset=utf-8',replyTo:p.replyTo});
  await updatePrivateChatItemStatus(id,{deliveryStatus:'stored',deliveryError:''});
  notifyLocalChatUpdate(chatId);
 }catch(error){
  const msg=error instanceof Error?error.message:'सन्देश पठाउन सकिएन।';
  await updatePrivateChatItemStatus(id,{deliveryStatus:'failed',deliveryError:msg});
  notifyLocalChatUpdate(chatId);
  throw error;
 }
}
export async function sendPrivateChatFile(p:{sender:UserProfile;recipientUid:string;file:File;replyTo?:ChatReplyPreview}):Promise<void>{
 const file=p.file;if(!file.size)throw new Error('खाली फाइल पठाउन मिल्दैन।');if(file.size>50*1024*1024)throw new Error('फाइलको अधिकतम आकार ५० MB हो।');
 const chatId=await ensureChatThread(p.sender.uid,p.recipientUid),id=crypto.randomUUID(),createdAt=Date.now();
 const isVoice=String(file.type||'').toLowerCase().startsWith('audio/');
 const payloadKind=isVoice?'voice':'file';
 await savePrivateChatItem({id,chatId,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text:file.name,inviteRoomId:'',inviteGameType:'',createdAt,localUserUid:p.sender.uid,payloadKind,fileName:file.name,contentType:file.type||'application/octet-stream',blob:file,replyTo:p.replyTo,deliveryStatus:'sending',deliveryError:''});
 notifyLocalChatUpdate(chatId);
 try{
  await uploadPrivateChatPayload({id,chatId,recipientUid:p.recipientUid,payloadKind,text:file.name,fileName:file.name,contentType:file.type||'application/octet-stream',blob:file,replyTo:p.replyTo});
  await updatePrivateChatItemStatus(id,{deliveryStatus:'stored',deliveryError:''});
  notifyLocalChatUpdate(chatId);
 }catch(error){
  const msg=error instanceof Error?error.message:'फाइल पठाउन सकिएन।';
  await updatePrivateChatItemStatus(id,{deliveryStatus:'failed',deliveryError:msg});
  notifyLocalChatUpdate(chatId);
  throw error;
 }
}
export async function retryPrivateChatMessage(itemId:string,sender:UserProfile,recipientUid:string):Promise<void>{
 const item=await getPrivateChatItemById(itemId);
 if(!item||item.localUserUid!==sender.uid)throw new Error('यो सन्देश पुनः पठाउन उपलब्ध छैन।');
 await ensureChatThread(sender.uid,recipientUid);
 await updatePrivateChatItemStatus(item.id,{deliveryStatus:'sending',deliveryError:''});
 notifyLocalChatUpdate(item.chatId);
 try{
  await uploadPrivateChatPayload({id:item.id,chatId:item.chatId,recipientUid,payloadKind:item.payloadKind,text:item.text,fileName:item.fileName,contentType:item.contentType||'application/octet-stream',blob:item.blob,replyTo:item.replyTo});
  await updatePrivateChatItemStatus(item.id,{deliveryStatus:'stored',deliveryError:''});
  notifyLocalChatUpdate(item.chatId);
 }catch(error){
  const msg=error instanceof Error?error.message:'पुनः पठाउन सकिएन।';
  await updatePrivateChatItemStatus(item.id,{deliveryStatus:'failed',deliveryError:msg});
  notifyLocalChatUpdate(item.chatId);
  throw error;
 }
}
export async function sendInGameChatBurst(p:{sender:UserProfile;room:GameRoom;text:string}):Promise<void>{const text=p.text.trim().slice(0,120);if(!text)return;await sendGroupRoomChat(p.room.id,text);}
function code(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const random=crypto.getRandomValues(new Uint8Array(6));return Array.from(random,x=>chars[x%chars.length]).join('');}
export async function createGameRoom(p:{host:UserProfile;gameType:GameType;maxPlayers:number;isPublic:boolean;initialGameState:Record<string,unknown>}):Promise<GameRoom>{const id=code(),player:RoomPlayer={uid:p.host.uid,username:p.host.username,displayName:p.host.displayName,avatarColor:p.host.avatarColor,seatIndex:0};const room:GameRoom={id,roomCode:id,gameType:p.gameType,hostUid:p.host.uid,hostName:p.host.displayName.slice(0,40),status:'waiting',maxPlayers:Math.min(4,Math.max(2,p.maxPlayers)),playerUids:[p.host.uid],players:[player],currentTurnSeat:0,winnerUid:'',winnerName:'',isPublic:p.isPublic,moveCount:0,gameState:p.initialGameState,createdAt:Date.now(),updatedAt:Date.now()};const r=await api<{item:GameRoom}>('/data/rooms','POST',room);roomCache.set(id,r.item);try{await api('/room-hub/'+encodeURIComponent(id),'PUT',r.item);}catch(error){roomCache.delete(id);await api('/data/rooms/'+encodeURIComponent(id),'DELETE').catch(()=>{});throw error;}return r.item;}
const roomCache=new Map<string,GameRoom>();
export async function getRoomById(id:string):Promise<GameRoom|null>{const uid=getCurrentCloudflareUser()?.uid;const room=(await api<{room:GameRoom|null}>('/room-hub/'+encodeURIComponent(id))).room;if(room&&uid&&room.playerUids.includes(uid))roomCache.set(id,room);else roomCache.delete(id);return room;}
export async function addKhelgharToGroupRoom(roomId:string):Promise<GameRoom>{const result=await api<{item:GameRoom}>('/room-hub/'+encodeURIComponent(roomId)+'/add-khelghar','POST',{});roomCache.set(roomId,result.item);return result.item;}
export async function joinGameRoomByCode(input:string,p:UserProfile):Promise<GameRoom>{const id=input.trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'');if(id.length<4)throw new Error('कृपया सही Room Code लेख्नुहोस्।');const result=await api<{item:GameRoom}>('/room-hub/'+encodeURIComponent(id)+'/join','POST',{uid:p.uid,username:p.username,displayName:p.displayName,avatarColor:p.avatarColor});roomCache.set(id,result.item);return result.item;}
export async function startGameRoom(id:string,state:Record<string,unknown>){const r=await getRoomById(id);if(!r)throw new Error('Room not found');const next={...r,status:'playing' as const,currentTurnSeat:0,gameState:state,updatedAt:Date.now()};const res=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(id),'PUT',next);roomCache.set(id,res?.room||next);}
export async function updateGameRoom(room:GameRoom,patch:Partial<GameRoom>){const base=roomCache.get(room.id)||room;const attemptPut=async(src:GameRoom)=>{const next={...src,...patch,updatedAt:Date.now()};const res=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(room.id),'PUT',next);const saved=res?.room||next;roomCache.set(room.id,saved);return saved;};try{return await attemptPut(base);}catch(err){const status=(err as {status?:number}|null)?.status;if(status===409){const fresh=await getRoomById(room.id);if(fresh)return attemptPut(fresh);}throw err;}}
const SERVER_GROUP_META_KEYS=['_groupId','_spectatorUids','_invitedUids','_declinedUids','_forfeitedUids','_forfeitedSeats','_roomControl'] as const;
export async function submitRoomMove(p:{roomId:string;moveCount:number;currentTurnSeat:number;gameState:Record<string,unknown>;winnerUid?:string;winnerName?:string}){const buildNext=(base:GameRoom)=>{const mergedGameState:Record<string,unknown>={...p.gameState};const existingState=(base.gameState||{}) as Record<string,unknown>;for(const k of SERVER_GROUP_META_KEYS){if(existingState[k]!==undefined&&mergedGameState[k]===undefined){mergedGameState[k]=existingState[k];}}return{...base,status:p.winnerUid?'finished' as const:'playing' as const,moveCount:Math.max(p.moveCount,base.moveCount+1),currentTurnSeat:p.currentTurnSeat,winnerUid:p.winnerUid||'',winnerName:(p.winnerName||'').slice(0,40),gameState:mergedGameState,updatedAt:Date.now()};};const r=roomCache.get(p.roomId)||(await getRoomById(p.roomId));if(!r)throw new Error('Room not found');const next=buildNext(r);try{const res=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(p.roomId),'PUT',next);roomCache.set(p.roomId,res?.room||next);}catch(err){const status=(err as {status?:number}|null)?.status;if(status===409){roomCache.delete(p.roomId);const fresh=await getRoomById(p.roomId).catch(()=>null);if(fresh&&fresh.status==='playing'&&fresh.currentTurnSeat===r.currentTurnSeat){const stripMeta=(s:Record<string,unknown>)=>{const out:Record<string,unknown>={};for(const [k,v] of Object.entries(s)){if(!SERVER_GROUP_META_KEYS.includes(k as typeof SERVER_GROUP_META_KEYS[number]))out[k]=v;}return JSON.stringify(out);};if(stripMeta(fresh.gameState||{})===stripMeta(r.gameState||{})){const retryNext=buildNext(fresh);const retryRes=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(p.roomId),'PUT',retryNext);roomCache.set(p.roomId,retryRes?.room||retryNext);return;}}}roomCache.delete(p.roomId);throw err;}}
export async function deleteGameRoom(id:string){await api('/room-hub/'+encodeURIComponent(id),'DELETE').catch((e)=>{if(!/404|not found/i.test(String(e)))throw e;});await api('/data/rooms/'+encodeURIComponent(id),'DELETE').catch((e)=>{if(!/404|not found/i.test(String(e)))throw e;});roomCache.delete(id);}
export async function deleteWaitingRoom(id:string){try{await deleteGameRoom(id);}catch{}}
export async function updateRoomControl(p:{room:GameRoom;control:RoomControlMeta;statusOverride?:'playing'|'finished'}){const base=roomCache.get(p.room.id)||p.room;const attemptPut=async(room:GameRoom)=>{const next={...room,status:p.statusOverride??room.status,moveCount:room.moveCount+1,gameState:{...room.gameState,_roomControl:p.control},updatedAt:Date.now()};const res=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(room.id),'PUT',next);roomCache.set(p.room.id,res?.room||next);};try{await attemptPut(base);}catch(err){const status=(err as {status?:number}|null)?.status;if(status===409){const fresh=await getRoomById(p.room.id);if(fresh){await attemptPut(fresh);return;}}throw err;}}
export async function leaveGameRoom(room:GameRoom,uid:string){const latest=(await getRoomById(room.id))||room;if(latest.hostUid===uid&&latest.status==='waiting'){await deleteGameRoom(latest.id);return;}if(latest.status==='waiting'&&latest.playerUids.includes(uid)){const next={...latest,playerUids:latest.playerUids.filter(x=>x!==uid),players:latest.players.filter(x=>x.uid!==uid).map((x,i)=>({...x,seatIndex:i})),updatedAt:Date.now()};const res=await api<{ok?:boolean;room?:GameRoom}>('/room-hub/'+encodeURIComponent(latest.id),'PUT',next);roomCache.set(latest.id,res?.room||next);}}
export type GroupRoomChatMessage={id:string;roomId:string;senderUid:string;senderName:string;text:string;createdAt:number};
export async function sendGroupRoomChat(roomId:string,text:string):Promise<void>{const value=text.trim().slice(0,240);if(!value)return;await api('/room-hub/'+encodeURIComponent(roomId)+'/broadcast','POST',{text:value});}
const activeRoomSockets=new Map<string,WebSocket>();
export function sendGameTableSignal(roomId:string,payload:Record<string,unknown>):boolean{
 const ws=activeRoomSockets.get(roomId);
 if(!ws||ws.readyState!==WebSocket.OPEN)return false;
 try{ws.send(JSON.stringify(payload));return true;}catch{return false;}
}
export function subscribeRoom(id:string,cb:(r:GameRoom|null)=>void,onChat?:(m:GroupRoomChatMessage)=>void):Unsubscribe{let live=true,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|null=null;const canView=(room:GameRoom|null)=>{const uid=getCurrentCloudflareUser()?.uid||'';const invite=(room?.gameState as any)?._invite;const spectators:string[]=Array.isArray((room?.gameState as any)?._spectatorUids)?(room?.gameState as any)._spectatorUids:[];return !!room&&(room.playerUids.includes(uid)||spectators.includes(uid)||(room.status==='waiting'&&invite?.toUid===uid));};const connect=()=>{if(!live)return;void buildAuthenticatedWsUrl('/ws/'+encodeURIComponent(id)).then((wsUrl)=>{if(!live)return;const ws=new WebSocket(wsUrl);socket=ws;activeRoomSockets.set(id,ws);ws.onopen=()=>{ws.send(JSON.stringify({type:'room:get'}));};ws.onmessage=(event)=>{try{const packet=JSON.parse(String(event.data));if(packet.type==='session:revoked'){live=false;try{ws.close();}catch{}notifyWsSessionRevoked();return;}if(packet.type==='room:state'){if(packet.room)roomCache.set(id,packet.room);else roomCache.delete(id);cb(packet.room||null);}else if(packet.type==='room:chat'&&packet.roomId===id&&onChat){onChat({...packet,createdAt:Number(packet.serverAt||Date.now())} as GroupRoomChatMessage);}else if(packet.type==='room:rtc-signal'||packet.type==='room:mic-state'){try{window.dispatchEvent(new CustomEvent('khelghar:table-rtc',{detail:{roomId:id,...packet}}));}catch{}}}catch{}};ws.onclose=(event)=>{if(activeRoomSockets.get(id)===ws)activeRoomSockets.delete(id);if(event.code===4001){live=false;notifyWsSessionRevoked();return;}if(live)retry=setTimeout(async()=>{if(!live)return;roomCache.delete(id);try{const latest=await getRoomById(id);if(!canView(latest)){live=false;cb(null);return;}connect();}catch{if(live)retry=setTimeout(connect,10000);}},3000);};ws.onerror=()=>ws.close();});};const forceResync=()=>{if(!live)return;if(retry){clearTimeout(retry);retry=null;}roomCache.delete(id);void getRoomById(id).then(room=>{if(!live)return;if(canView(room)){roomCache.set(id,room!);cb(room);if(!socket||socket.readyState!==WebSocket.OPEN){try{socket?.close();}catch{}connect();}else{try{socket.send(JSON.stringify({type:'room:get'}));}catch{try{socket.close();}catch{}connect();}}}else{cb(null);}}).catch(()=>{if(!socket||socket.readyState!==WebSocket.OPEN)connect();});};if(typeof window!=='undefined'){window.addEventListener('online',forceResync);window.addEventListener('khelghar:force-resync',forceResync);}void getRoomById(id).then(room=>{if(canView(room)){roomCache.set(id,room!);cb(room);connect();}else{cb(null);}}).catch(()=>{connect();});return()=>{live=false;if(retry)clearTimeout(retry);if(typeof window!=='undefined'){window.removeEventListener('online',forceResync);window.removeEventListener('khelghar:force-resync',forceResync);}if(socket&&activeRoomSockets.get(id)===socket)activeRoomSockets.delete(id);socket?.close();};}
export function subscribeMyActiveRooms(uid:string,cb:(r:GameRoom[])=>void):Unsubscribe{return poll(async()=>{const r=await api<{items:GameRoom[]}>('/data/rooms');const now=Date.now();cb(r.items.filter(x=>{const state=(x.gameState||{}) as Record<string,any>;const forfeited:string[]=Array.isArray(state._forfeitedUids)?state._forfeitedUids:[];const invite=state._invite&&typeof state._invite==='object'?state._invite:null;const inviteExpired=Number(invite?.expiresAtMs||0)>0&&Number(invite.expiresAtMs)<=now;const waitingExpired=Number(state._waitingExpiresAt||0)>0&&Number(state._waitingExpiresAt)<=now;const inviteClosed=invite?.cancelled===true||invite?.status==='cancelled'||invite?.status==='expired';const staleWaiting=x.status==='waiting'&&(inviteExpired||waitingExpired||inviteClosed);return x.playerUids.includes(uid)&&!forfeited.includes(uid)&&(x.status==='playing'||x.status==='waiting')&&!staleWaiting&&state._roomControl?.phase!=='dismissed';}).sort((a,b)=>toMillis(b.updatedAt)-toMillis(a.updatedAt)));},undefined,15000,{pauseWhenHidden:true,refreshEvents:['khelghar:rooms-refresh','khelghar:notifications-refresh']});}
export function subscribePublicWaitingRooms(cb:(r:GameRoom[])=>void):Unsubscribe{return poll(async()=>{const r=await api<{items:GameRoom[]}>('/data/rooms');cb(r.items.filter(x=>x.isPublic&&x.status==='waiting').sort((a,b)=>toMillis(b.createdAt)-toMillis(a.createdAt)).slice(0,15));},undefined,60000);}
export async function recordMatchResult(p:{uid:string;gameType:GameType;won:boolean;roomId?:string}):Promise<number>{const id=p.roomId?p.roomId+'_'+p.uid:crypto.randomUUID();if(p.roomId)await new Promise(resolve=>setTimeout(resolve,350));let lastError:unknown;for(let attempt=0;attempt<(p.roomId?5:1);attempt++){try{const r=await api<{points:number}>('/data/scoreClaims','POST',{claim:{id,uid:p.uid,roomId:p.roomId||'',gameType:p.gameType,won:p.won}});return r.points;}catch(error){lastError=error;if(!p.roomId||attempt===4)break;await new Promise(resolve=>setTimeout(resolve,300));}}throw lastError instanceof Error?lastError:new Error('Score could not be saved');}
export async function getFriendsProfiles(reqs:FriendRequest[],uid:string):Promise<UserProfile[]>{const ids=[...new Set(reqs.filter(r=>r.status==='accepted').map(r=>r.fromUid===uid?r.toUid:r.fromUid))];const result=await Promise.all(ids.map(getUserProfile));return result.filter((x):x is UserProfile=>!!x);}
export async function fetchAllPublicUsers():Promise<UserProfile[]>{const r=await api<{items:UserProfile[]}>('/data/users');return r.items.sort((a,b)=>b.totalScore-a.totalScore).slice(0,30);}


export interface AppNotification {
 id:string; type:string; title:string; body:string; actorUid?:string|null; actorName?:string|null;
 targetId?:string|null; actionData?:Record<string,unknown>; createdAt:number; readAt:number|null; actedAt:number|null;
}
export async function getNotifications():Promise<AppNotification[]>{const r=await api<{items:AppNotification[]}>('/notifications');return r.items||[];}
export async function markNotificationRead(id:string,acted=false):Promise<void>{await api('/notifications/'+encodeURIComponent(id),'PATCH',{acted});}
export async function markAllNotificationsRead():Promise<void>{await api('/notifications/read-all','POST',{});}
export async function deleteNotification(id:string):Promise<void>{await api('/notifications/'+encodeURIComponent(id),'DELETE');}
export async function deleteAllNotifications():Promise<void>{await api('/notifications','DELETE');}
export async function savePushSubscription(subscription:CloudflarePushSubscriptionPayload):Promise<void>{await api('/push/subscribe','POST',{subscription});}
export async function saveFcmToken(token:string,platform='android'):Promise<void>{await api('/push/fcm/subscribe','POST',{token,platform});}
export async function removeFcmToken(token:string):Promise<void>{await api('/push/fcm/subscribe','DELETE',{token});}
export interface CloudflarePushSubscriptionPayload {endpoint:string;expirationTime?:number|null;keys:{p256dh:string;auth:string};}

export async function uploadProfileAvatar(file:File):Promise<string>{
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('कृपया PNG, JPG वा WEBP फोटो मात्र छान्नुहोस्।');
 if(file.size>2*1024*1024)throw new Error('प्रोफाइल फोटो अधिकतम २ MB मात्र हुनुपर्छ।');
 const accessToken=getCloudflareAccessToken();
 const res=await fetch(apiUrl('/api/profile/avatar'),{method:'POST',credentials:'include',headers:{'content-type':file.type,...(accessToken?{Authorization:'Bearer '+accessToken}:{})},body:file});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'फोटो अपलोड गर्न सकिएन।');
 return String(data.avatarUrl||'');
}
export async function removeProfileAvatar():Promise<void>{await api('/profile/avatar','DELETE');}
export interface BlockedUserItem{uid:string;username:string;displayName:string;avatarColor:string;avatarUrl?:string;createdAt:number;}
export async function getBlockedUsers():Promise<BlockedUserItem[]>{const r=await api<{items:BlockedUserItem[]}>('/blocks');return r.items||[];}
export async function blockUser(targetUid:string):Promise<void>{await api('/blocks','POST',{targetUid});}
export async function unblockUser(targetUid:string):Promise<void>{await api('/blocks/'+encodeURIComponent(targetUid),'DELETE');}
export async function reportUser(targetUid:string,reason:string,details=''):Promise<void>{await api('/reports','POST',{targetUid,reason,details});}

export interface GAIProfile {
 preferredName:string; about:string; ageRange:string; schoolGrade:string; language:string;
 interests:string[]; behaviorStyle:string; memoryConsent:boolean; onboardingComplete:boolean; updatedAt?:number;
}
export async function getGAIProfile():Promise<GAIProfile|null>{
 const r=await api<{profile:GAIProfile|null}>('/g/profile');
 return r.profile;
}
export async function saveGAIProfile(profile:GAIProfile):Promise<void>{
 await api('/g/profile','PUT',profile);
}
export interface GAIMemoryData {
 notes:string[];
 memoryConsent:boolean;
}
export async function getGAIMemory(mode:'child'|'adult'='child'):Promise<GAIMemoryData>{
 return api<GAIMemoryData>('/g/memory?mode='+encodeURIComponent(mode));
}
export async function deleteGAIMemoryNote(index:number,mode:'child'|'adult'='child'):Promise<string[]>{
 const r=await api<{ok:boolean;notes:string[]}>('/g/memory?mode='+encodeURIComponent(mode)+'&index='+encodeURIComponent(String(index)),'DELETE');
 return r.notes||[];
}
export async function clearGAIMemory(mode:'child'|'adult'='child'):Promise<void>{
 await api('/g/memory?mode='+encodeURIComponent(mode),'DELETE');
}
export async function clearGChatHistory(mode:'child'|'adult'='child'):Promise<void>{
 await api('/g/chat?mode='+encodeURIComponent(mode),'DELETE');
}

export async function fetchAppConfig():Promise<AppConfigResponse>{
 return api<AppConfigResponse>('/app/config');
}
export async function updateSelectedWallpaper(
 wallpaperId:string,
 roomKey?:string
):Promise<{selectedWallpaperId:string;roomWallpapers:Record<string,string>;wallpaperQuota?:WallpaperQuota}>{
 return api('/profile/wallpaper','PUT',roomKey?{wallpaperId,roomKey}:{wallpaperId});
}
export async function updateMyBirthday(birthday:string):Promise<void>{
 await api('/profile/birthday','PUT',{birthday});
}

export async function getSavedMessages():Promise<SavedMessageItem[]>{
 const r=await api<{items:SavedMessageItem[]}>('/saved-messages');
 const myUid=getCurrentCloudflareUser()?.uid||'';
 const items=r.items||[];
 if(!myUid)return items;
 return Promise.all(items.map(async(item)=>({...item,content:await decryptSavedNote(myUid,item.content)})));
}
export async function saveMessageBookmark(input:{chatId?:string;sourceSenderName?:string;content:string;payloadKind?:string;meta?:Record<string,unknown>}):Promise<string>{
 const myUid=getCurrentCloudflareUser()?.uid||'';
 if(!myUid)throw new Error('सेभ सन्देश सुरक्षित गर्न पहिले लगइन गर्नुहोस्।');
 const content=await encryptSavedNote(myUid,input.content);
 const r=await api<{id:string}>('/saved-messages','POST',{...input,content});
 return r.id;
}
export async function deleteSavedMessage(id:string):Promise<void>{
 await api('/saved-messages/'+encodeURIComponent(id),'DELETE');
}
export async function createE2eeBackupWithSavedMigration(uid:string,passphrase:string):Promise<{fingerprint:string;publicJwk:EcPublicJwk}>{
 // Backing up the existing identity must not rotate it: existing private/group chats and
 // saved notes depend on this exact key. The backup routine preserves that identity.
 return createAndUploadE2eeBackup(uid,passphrase);
}

export async function getScheduledMessages():Promise<ScheduledMessageItem[]>{
 const r=await api<{items:ScheduledMessageItem[]}>('/scheduled-messages');
 const myUid=getCurrentCloudflareUser()?.uid||'';
 const items=r.items||[];
 if(!myUid)return items;
 return Promise.all(items.map(async(item)=>{
  if(item.e2eeMeta&&item.e2eeCiphertext){
   const decoded=await decryptScheduledForSender({myUid,recipientUid:item.recipientUid,chatId:item.chatId,e2eeMeta:item.e2eeMeta,e2eeCiphertext:item.e2eeCiphertext});
   return {...item,text:decoded};
  }
  return item;
 }));
}
export async function createScheduledMessage(input:{recipientUid:string;text:string;sendAt:number}):Promise<{id:string;chatId:string;sendAt:number}>{
  const myUid=getCurrentCloudflareUser()?.uid||'';
  if(!myUid)throw new Error('नियोजित सन्देश सुरक्षित गर्न पहिले लगइन गर्नुहोस्।');
  if(!isWebCryptoSupported())throw new Error('यो उपकरणमा सुरक्षित E2EE उपलब्ध छैन। नियोजित सन्देश पठाउन सकिँदैन।');
  const chatId=getPairId(myUid,input.recipientUid);
  const enc=await encryptScheduledPayload({myUid,peerUid:input.recipientUid,chatId,text:input.text});
  if(!enc)throw new Error('प्रापकको E2EE साँचो उपलब्ध छैन। सुरक्षित साँचो तयार भएपछि पुनः प्रयास गर्नुहोस्।');
  return api('/scheduled-messages','POST',{recipientUid:input.recipientUid,text:'',sendAt:input.sendAt,e2eeMeta:enc.e2eeMeta,e2eeCiphertext:enc.e2eeCiphertext});
}
export async function cancelScheduledMessage(id:string):Promise<void>{
 await api('/scheduled-messages/'+encodeURIComponent(id),'DELETE');
}

export async function getFriendEvents():Promise<{items:FriendEventItem[];friendBirthdays:FriendBirthdayItem[]}>{
 return api<{items:FriendEventItem[];friendBirthdays:FriendBirthdayItem[]}>('/friend-events');
}
export async function createFriendEvent(input:{friendUid?:string;title:string;eventType:'birthday'|'anniversary'|'meeting'|'reminder';eventDate:string;remindAt:number;repeatYearly?:boolean;notes?:string}):Promise<{id:string}>{
 return api('/friend-events','POST',input);
}
export async function deleteFriendEvent(id:string):Promise<void>{
 await api('/friend-events/'+encodeURIComponent(id),'DELETE');
}

function buildLocationPayloadObject(input:{locationId:string;lat:number;lng:number;accuracy:number;label?:string;isLive:boolean;expiresAt:number;stopped:boolean;updatedAt:number}):LocationSharePayload{
 const lat=Number(input.lat.toFixed(6));
 const lng=Number(input.lng.toFixed(6));
 return{
  locationId:input.locationId,
  lat,
  lng,
  accuracy:Math.round(Math.max(0,Math.min(5000,Number(input.accuracy||0)))),
  label:String(input.label||'').trim().slice(0,100),
  isLive:input.isLive,
  expiresAt:input.expiresAt,
  stopped:input.stopped,
  updatedAt:input.updatedAt,
  mapsUrl:input.stopped?'':`https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`,
 };
}
export async function shareLocationMessage(input:{chatId:string;peerUid:string;lat:number;lng:number;accuracy:number;label?:string;liveMinutes?:number}):Promise<{id:string;locationId:string;payload:LocationSharePayload;createdAt:number}>{
 const myUid=getCurrentCloudflareUser()?.uid||'';
 if(!myUid||!isWebCryptoSupported())throw new Error('लोकेसन सुरक्षित रूपमा पठाउन E2EE आवश्यक छ।');
 const now=Date.now();
 const locationId=crypto.randomUUID();
 const liveMinutes=Math.max(0,Math.min(180,Math.round(Number(input.liveMinutes||0))));
 const isLive=liveMinutes>0;
 const expiresAt=isLive?now+liveMinutes*60000:0;
 const payload=buildLocationPayloadObject({locationId,lat:input.lat,lng:input.lng,accuracy:input.accuracy,label:input.label,isLive,expiresAt,stopped:false,updatedAt:now});
 const encrypted=await encryptLocationPayload({myUid,peerUid:input.peerUid,chatId:input.chatId,payloadJson:JSON.stringify(payload)});
 if(!encrypted)throw new Error('साथीको E2EE सुरक्षा साँचो उपलब्ध नभएकोले लोकेसन पठाइएन।');
 const res=await api<{id:string;locationId:string;expiresAt:number;createdAt:number}>('/locations/share','POST',{chatId:input.chatId,locationId,liveMinutes,e2eeMeta:encrypted.e2eeMeta,e2eeCiphertext:encrypted.e2eeCiphertext});
 return{id:res.id,locationId:res.locationId||locationId,payload:{...payload,expiresAt:res.expiresAt??expiresAt},createdAt:res.createdAt||now};
}
export async function updateLiveLocation(locationId:string,input:{chatId:string;peerUid:string;expiresAt:number;lat:number;lng:number;accuracy:number}):Promise<{ok:boolean;stopped?:boolean;payload?:LocationSharePayload}>{
 const myUid=getCurrentCloudflareUser()?.uid||'';
 if(!myUid||!isWebCryptoSupported())throw new Error('लोकेसन अद्यावधिक गर्न E2EE आवश्यक छ।');
 const payload=buildLocationPayloadObject({locationId,lat:input.lat,lng:input.lng,accuracy:input.accuracy,isLive:true,expiresAt:input.expiresAt,stopped:false,updatedAt:Date.now()});
 const encrypted=await encryptLocationPayload({myUid,peerUid:input.peerUid,chatId:input.chatId,payloadJson:JSON.stringify(payload)});
 if(!encrypted)throw new Error('लोकेसन सुरक्षित रूपमा इन्क्रिप्ट गर्न सकिएन।');
 const res=await api<{ok:boolean;stopped?:boolean}>('/locations/'+encodeURIComponent(locationId)+'/update','POST',{e2eeMeta:encrypted.e2eeMeta,e2eeCiphertext:encrypted.e2eeCiphertext});
 return{ok:res.ok,stopped:res.stopped,payload};
}
export async function stopLiveLocation(locationId:string,meta?:{chatId:string;peerUid:string}):Promise<{ok:boolean}>{
 const myUid=getCurrentCloudflareUser()?.uid||'';
 let body:Record<string,unknown>={};
 if(myUid&&meta?.chatId&&meta?.peerUid&&isWebCryptoSupported()){
  const payload=buildLocationPayloadObject({locationId,lat:0,lng:0,accuracy:0,isLive:false,expiresAt:Date.now(),stopped:true,updatedAt:Date.now()});
  const encrypted=await encryptLocationPayload({myUid,peerUid:meta.peerUid,chatId:meta.chatId,payloadJson:JSON.stringify(payload)}).catch(()=>null);
  if(encrypted)body={e2eeMeta:encrypted.e2eeMeta,e2eeCiphertext:encrypted.e2eeCiphertext};
 }
 return api('/locations/'+encodeURIComponent(locationId)+'/stop','POST',body);
}

export interface AdminOverviewStats{
 totalUsers:number;bannedUsers:number;totalMessages:number;activeRooms:number;openReports:number;pendingScheduled:number;activeWallpapers:number;
}
export interface AdminUserItem{
 uid:string;email:string;username:string|null;displayName:string;avatarColor:string;avatarUrl?:string;role:string;isBanned:boolean;aiVoiceAllowed:boolean;aiVoiceDailyLimit:number;aiVoiceUsedToday:number;selectedWallpaperId:string;birthday:string;createdAt:number;lastSeenAt:number;isAdmin:boolean;
}
export interface AdminReportItem{
 id:string;reporterUid:string;reporterName:string;targetUid:string;targetName:string;targetBanned:boolean;reason:string;details:string;createdAt:number;
}

export async function adminGetOverview():Promise<{stats:AdminOverviewStats;features:AppFeatures}>{
 return api('/admin/overview');
}
export async function adminUpdateSettings(patch:Partial<AppFeatures>):Promise<{features:AppFeatures}>{
 return api('/admin/settings','PUT',patch);
}
export async function adminListUsers(query=''):Promise<AdminUserItem[]>{
 const r=await api<{items:AdminUserItem[]}>('/admin/users'+(query.trim()?'?q='+encodeURIComponent(query.trim()):''));
 return r.items||[];
}
export async function adminUpdateUser(uid:string,patch:{isBanned?:boolean;aiVoiceAllowed?:boolean;aiVoiceDailyLimit?:number}):Promise<{uid:string;isBanned:boolean;aiVoiceAllowed:boolean;aiVoiceDailyLimit:number}>{
 return api('/admin/users/'+encodeURIComponent(uid),'PATCH',patch);
}
export async function adminListWallpapers():Promise<WallpaperPreset[]>{
 const r=await api<{items:WallpaperPreset[]}>('/admin/wallpapers');
 return r.items||[];
}
export async function adminUploadWallpaperImage(file:File):Promise<{imageKey:string;imageUrl:string}>{
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('PNG, JPG वा WebP फोटो मात्र अपलोड गर्नुहोस्।');
 if(file.size>4*1024*1024)throw new Error('फोटो अधिकतम ४ MB हुनुपर्छ।');
 const accessToken=getCloudflareAccessToken();
 const res=await fetch(apiUrl('/api/admin/wallpapers/image'),{method:'POST',credentials:'include',headers:{'content-type':file.type,...(accessToken?{Authorization:'Bearer '+accessToken}:{})},body:file});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'फोटो अपलोड गर्न सकिएन।');
 return {imageKey:String(data.imageKey||''),imageUrl:String(data.imageUrl||'')};
}
export async function adminCreateWallpaper(input:{name:string;imageKey?:string;imageUrl?:string;bgCss:string;accentColor:string;bubbleMe:string;bubblePeer:string;sortOrder?:number}):Promise<{id:string}>{
 return api('/admin/wallpapers','POST',input);
}
export async function adminToggleWallpaper(id:string,isActive:boolean):Promise<void>{
 await api('/admin/wallpapers/'+encodeURIComponent(id),'PATCH',{isActive});
}
export async function adminDeleteWallpaper(id:string):Promise<void>{
 await api('/admin/wallpapers/'+encodeURIComponent(id),'DELETE');
}
export async function adminListReports():Promise<AdminReportItem[]>{
 const r=await api<{items:AdminReportItem[]}>('/admin/reports');
 return r.items||[];
}
export async function adminDeleteReport(id:string):Promise<void>{
 await api('/admin/reports/'+encodeURIComponent(id),'DELETE');
}
export async function adminBroadcastNotification(title:string,body:string):Promise<{delivered:number}>{
 return api('/admin/broadcast','POST',{title,body});
}

export async function adminListGroupQuotas():Promise<{items:AdminGroupQuotaItem[];defaultMaxGroupsPerUser:number}>{
 return api('/admin/group-quotas');
}

export async function adminUpdateGroupQuota(uid:string,patch:{customMaxGroups:number|null;requestStatus:'none'|'approved'|'rejected'}):Promise<{ok:boolean}>{
 return api('/admin/group-quotas/'+encodeURIComponent(uid),'PATCH',patch);
}

export interface PresenceStatePayload{
 view:'none'|'chat'|'group'|'game';
 targetId?:string;
 visible?:boolean;
 inCall?:boolean;
 callPeerUid?:string;
 inGame?:boolean;
}
let activePresenceSocket:WebSocket|null=null;
let lastPresenceState:PresenceStatePayload={view:'none',targetId:'',visible:true,inCall:false,callPeerUid:'',inGame:false};
export function reportPresenceState(patch:Partial<PresenceStatePayload>):void{
 lastPresenceState={...lastPresenceState,...patch,visible:patch.visible!==undefined?patch.visible:document.visibilityState==='visible'};
 if(activePresenceSocket&&activePresenceSocket.readyState===WebSocket.OPEN){
  try{activePresenceSocket.send(JSON.stringify({type:'presence:state',...lastPresenceState}));}catch{}
 }
}
export function connectUserPresence(uid:string,handlers:{onEvent?:(evt:any)=>void}):Unsubscribe{
 let live=true,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|null=null,ping:ReturnType<typeof setInterval>|null=null;
 const pushState=()=>{
  if(!socket||socket.readyState!==WebSocket.OPEN)return;
  try{socket.send(JSON.stringify({type:'presence:state',...lastPresenceState,visible:document.visibilityState==='visible'}));}catch{}
 };
 const connect=()=>{
  if(!live||!uid)return;
  void buildAuthenticatedWsUrl('/api/presence/ws').then((wsUrl)=>{
   if(!live)return;
   const ws=new WebSocket(wsUrl);
   socket=ws;
   activePresenceSocket=ws;
   ws.onopen=()=>{
    pushState();
    if(ping)clearInterval(ping);
    ping=setInterval(()=>{
     if(ws.readyState===WebSocket.OPEN){
      try{ws.send(JSON.stringify({type:'presence:ping',visible:document.visibilityState==='visible'}));}catch{}
     }
    },25000);
   };
   ws.onmessage=(event)=>{
    try{
     const packet=JSON.parse(String(event.data));
     if(packet.type==='session:revoked'){
      live=false;
      try{ws.close();}catch{}
      notifyWsSessionRevoked();
      return;
     }
     if(packet.type==='push:dismiss'&&packet.chatId){
      dismissLocalOsChatPush(String(packet.chatId));
     }else if(packet.type==='chat:unread-bump'){
      try{window.dispatchEvent(new CustomEvent('khelghar:chats-refresh',{detail:packet}));}catch{}
     }else if(packet.type==='notifications:refresh'){
      try{window.dispatchEvent(new CustomEvent('khelghar:notifications-refresh',{detail:packet}));}catch{}
     }
     handlers.onEvent?.(packet);
    }catch{}
   };
   ws.onclose=(event)=>{
    if(activePresenceSocket===ws)activePresenceSocket=null;
    if(ping){clearInterval(ping);ping=null;}
    if(event.code===4001){live=false;notifyWsSessionRevoked();return;}
    if(live)retry=setTimeout(connect,4000);
   };
   ws.onerror=()=>ws.close();
  }).catch(()=>{if(live)retry=setTimeout(connect,6000);});
 };
 const onVisibility=()=>{pushState();};
 document.addEventListener('visibilitychange',onVisibility);
 connect();
 return()=>{
  live=false;
  document.removeEventListener('visibilitychange',onVisibility);
  if(retry)clearTimeout(retry);
  if(ping)clearInterval(ping);
  if(socket&&activePresenceSocket===socket)activePresenceSocket=null;
  socket?.close();
 };
}
export async function getUserPresenceStatus(uid:string):Promise<{online:boolean;visible:boolean;inCall:boolean;inCallWithMe?:boolean;inGame:boolean;inThisChat:boolean}>{
 return api('/presence/user/'+encodeURIComponent(uid));
}
export async function sendLiveGameChallenge(input:{targetUid:string;gameType:GameType;gameState?:Record<string,unknown>;existingRoomId?:string;requireInChat?:boolean}):Promise<{ok:boolean;room:GameRoom;targetUser?:{uid:string;username:string;displayName:string;avatarColor:string}}>{
 return api('/games/challenge','POST',input);
}
export async function respondLiveGameChallenge(input:{roomId:string;action:'accept'|'reject'|'cancel'|'timeout'}):Promise<{ok:boolean;room?:GameRoom;gone?:boolean}>{
 return api('/games/challenge/respond','POST',input);
}
export async function sendLiveRoomSignal(input:{roomId:string;signalType:'exit_req'|'pause'|'dismiss'|'cancel_exit'|'reopen_req'|'reopen_accept'|'reopen_reject'|'reopen_timeout';data?:Record<string,unknown>}):Promise<{ok:boolean}>{
 return api('/games/room-signal','POST',input);
}

export interface GroupRoomDetailResponse{
 room:SocialGroupRoom;
 members:GroupRoomMember[];
 invites:GroupRoomInvite[];
 messages:GroupRoomMsg[];
 reactions?:GroupRoomReaction[];
 activeGameRoom:GameRoom|null;
 onlineUids?:string[];
 groupKeys?:GroupRoomKeyEnvelope[];
}

export async function listGroupRooms():Promise<{rooms:SocialGroupRoom[];incomingInvites:GroupRoomInvite[];quota:GroupQuotaInfo}>{
 return api('/group-rooms');
}

export async function createSocialGroupRoom(name:string):Promise<GroupRoomDetailResponse&{quota:GroupQuotaInfo}>{
 return api('/group-rooms','POST',{name});
}

export async function requestExtraGroupQuota(requestedExtraGroups=1,note=''):Promise<{ok:boolean;quota:GroupQuotaInfo}>{
 return api('/group-rooms/quota-request','POST',{requestedExtraGroups,note});
}

export async function getGroupRoomDetail(groupId:string):Promise<GroupRoomDetailResponse>{
 return api('/group-rooms/'+encodeURIComponent(groupId));
}

export async function uploadGroupRoomKeys(groupId:string,payload:{keyVersion:number;senderPublicJwk:EcPublicJwk;envelopes:Array<{targetUid:string;wrappedKey:string;iv:string}>}):Promise<{ok:boolean;keyVersion:number;groupKeys:GroupRoomKeyEnvelope[]}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/keys','POST',payload);
}

export async function inviteToGroupRoom(groupId:string,targetUid:string):Promise<GroupRoomDetailResponse&{ok:boolean;inviteId:string;expiresAt:number}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/invite','POST',{targetUid});
}

export async function cancelGroupInvite(groupId:string,inviteId:string):Promise<GroupRoomDetailResponse&{ok:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/cancel-invite','POST',{inviteId});
}

export async function respondGroupInvite(groupId:string,inviteId:string,accept:boolean):Promise<Partial<GroupRoomDetailResponse>&{ok:boolean;accepted:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/respond','POST',{inviteId,accept});
}

export async function leaveSocialGroupRoom(groupId:string):Promise<{ok:boolean;deleted?:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/leave','POST',{});
}

export async function kickGroupMember(groupId:string,targetUid:string):Promise<GroupRoomDetailResponse&{ok:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/kick','POST',{targetUid});
}

export async function setGroupMemberCohost(groupId:string,targetUid:string,cohost:boolean):Promise<GroupRoomDetailResponse&{ok:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/role','POST',{targetUid,cohost});
}

export async function deleteSocialGroupRoom(groupId:string):Promise<{ok:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId),'DELETE');
}

export async function sendSocialGroupChat(groupId:string,text:string,kind:'text'|'quick'='text',encrypted=false,mediaId?:string):Promise<{ok:boolean;message:GroupRoomMsg}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/chat','POST',{text,kind,encrypted,...(mediaId?{mediaId}:{})});
}

export async function uploadGroupEncryptedMedia(groupId:string,cipherBlob:Blob):Promise<{ok:boolean;mediaId:string}>{
 let childToken='';
 try{childToken=sessionStorage.getItem('gchautari.childSession')||'';}catch{}
 const accessToken=getCloudflareAccessToken();
 const res=await fetch(apiUrl('/api/group-rooms/'+encodeURIComponent(groupId)+'/media'),{
  method:'POST',
  credentials:'include',
  headers:{
   'content-type':'application/octet-stream',
   ...(accessToken?{Authorization:'Bearer '+accessToken}:{}),
   ...(childToken?{'x-child-session':childToken}:{}),
  },
  body:cipherBlob,
 });
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'मिडिया अपलोड गर्न सकिएन।');
 return data as {ok:boolean;mediaId:string};
}

export async function fetchGroupEncryptedMediaBytes(groupId:string,mediaId:string):Promise<Uint8Array>{
 let childToken='';
 try{childToken=sessionStorage.getItem('gchautari.childSession')||'';}catch{}
 const accessToken=getCloudflareAccessToken();
 const res=await fetch(apiUrl('/api/group-rooms/'+encodeURIComponent(groupId)+'/media/'+encodeURIComponent(mediaId)),{
  credentials:'include',
  cache:'force-cache',
  headers:{
   ...(accessToken?{Authorization:'Bearer '+accessToken}:{}),
   ...(childToken?{'x-child-session':childToken}:{}),
  },
 });
 if(!res.ok)throw new Error('मिडिया लोड गर्न सकिएन।');
 return new Uint8Array(await res.arrayBuffer());
}

export async function reactGroupMessage(groupId:string,msgId:string,emoji:string):Promise<{ok:boolean;msgId:string;msgReactions:GroupRoomReaction[]}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/react','POST',{msgId,emoji});
}

export async function getGroupWeeklyLeaderboard(groupId:string):Promise<{weekStartMs:number;entries:GroupLeaderboardEntry[]}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/leaderboard');
}

export async function setSocialGroupMic(groupId:string,micOn:boolean):Promise<{ok:boolean;micOn:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/mic','POST',{micOn});
}

export async function startSocialGroupGame(groupId:string,input:{gameType:GameType;playerUids:string[];gameState:Record<string,unknown>}):Promise<{ok:boolean;room:GameRoom;group:GroupRoomDetailResponse}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/start-game','POST',input);
}

export async function respondGroupGame(groupId:string,accept:boolean):Promise<{ok:boolean;autoStarted?:boolean;room:GameRoom;group:GroupRoomDetailResponse}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/respond-game','POST',{accept});
}

export async function beginGroupGame(groupId:string,gameState?:Record<string,unknown>):Promise<{ok:boolean;room:GameRoom;group:GroupRoomDetailResponse}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/begin-game','POST',gameState?{gameState}:{});
}

export async function leaveGroupGame(groupId:string,mode:'forfeit'|'dismiss'='forfeit'):Promise<{ok:boolean;room:GameRoom|null;group:GroupRoomDetailResponse}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/leave-game','POST',{mode});
}

export async function clearSocialGroupGame(groupId:string):Promise<{ok:boolean;group:GroupRoomDetailResponse}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/clear-game','POST',{});
}

export async function clearSocialGroupChat(groupId:string):Promise<{ok:boolean}>{
 return api('/group-rooms/'+encodeURIComponent(groupId)+'/clear-chat','POST',{});
}

export async function fetchStatuses():Promise<{items:StatusItem[];serverNow:number}>{
 return api<{items:StatusItem[];serverNow:number}>('/statuses');
}

export async function createTextStatus(input:{text:string;bgCss:string}):Promise<StatusItem>{
 const r=await api<{ok:boolean;item:StatusItem}>('/statuses','POST',input);
 return r.item;
}

export async function createImageStatus(file:Blob,contentType:string,caption=''):Promise<StatusItem>{
 const accessToken=getCloudflareAccessToken();
 let childToken='';
 try{childToken=sessionStorage.getItem('gchautari.childSession')||'';}catch{}
 const res=await fetch(apiUrl('/api/statuses/image'),{
  method:'POST',
  credentials:'include',
  headers:{
   'content-type':contentType||'image/jpeg',
   ...(caption.trim()?{'x-status-caption':encodeURIComponent(caption.trim().slice(0,160))}:{}),
   ...(accessToken?{Authorization:'Bearer '+accessToken}:{}),
   ...(childToken?{'x-child-session':childToken}:{}),
  },
  body:file,
 });
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'स्टेटस फोटो अपलोड गर्न सकिएन।');
 return data.item as StatusItem;
}

export async function fetchStatusMediaBlobUrl(mediaPath:string):Promise<string>{
 const accessToken=getCloudflareAccessToken();
 let childToken='';
 try{childToken=sessionStorage.getItem('gchautari.childSession')||'';}catch{}
 const res=await fetch(apiUrl(mediaPath),{
  credentials:'include',
  headers:{
   ...(accessToken?{Authorization:'Bearer '+accessToken}:{}),
   ...(childToken?{'x-child-session':childToken}:{}),
  },
 });
 if(!res.ok)throw new Error('फोटो लोड हुन सकेन।');
 const blob=await res.blob();
 return URL.createObjectURL(blob);
}

export async function markStatusViewed(statusId:string):Promise<void>{
 await api('/statuses/'+encodeURIComponent(statusId)+'/view','POST',{});
}

export async function deleteStatus(statusId:string):Promise<void>{
 await api('/statuses/'+encodeURIComponent(statusId),'DELETE');
}

