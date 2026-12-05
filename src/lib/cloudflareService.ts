import type { ChatMessage, ChatThread, FriendRequest, GameRoom, GameType, RoomControlMeta, RoomPlayer, UserProfile } from '../types/game';
import { getCurrentCloudflareUser } from './cloudflareAuth';
import { deletePrivateChatItems, getPrivateChatItems, savePrivateChatItem } from './privateChatStorage';
export type Unsubscribe = () => void;
export const AVATAR_COLORS=['#D97706','#E11D48','#059669','#2563EB','#7C3AED','#EA580C'];
// Allow mobile browsers time to throttle background timers before showing Offline.
export const ONLINE_THRESHOLD_MS=150_000;
const api=async<T=any>(path:string,method='GET',body?:unknown):Promise<T>=>{
 const res=await fetch('/api'+path,{method,credentials:'include',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Cloudflare सेवा उपलब्ध भएन।');
 return data as T;
};
const poll=(fn:()=>Promise<void>,onError?: (e:unknown)=>void,ms=2500):Unsubscribe=>{
 let live=true,busy=false;
 const run=async()=>{if(!live||busy)return;busy=true;try{await fn();}catch(e){onError?.(e);}finally{busy=false;}};
 void run();const timer=setInterval(run,ms);return()=>{live=false;clearInterval(timer);};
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
export function subscribeChatMessages(chatId:string,uid:string,cb:(m:ChatMessage[])=>void):Unsubscribe{
 let live=true,messages:ChatMessage[]=[];
 let since=0,hiddenBefore=0,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|null=null;
 let syncTimer:ReturnType<typeof setInterval>|null=null;
 const scheduleSync=()=>{if(syncTimer)clearInterval(syncTimer);const hidden=document.visibilityState==='hidden';const connected=socket?.readyState===WebSocket.OPEN;const delay=hidden?60000:(connected?20000:5000);syncTimer=setInterval(()=>{void sync().catch(()=>{});},delay);};
 const append=(incoming:ChatMessage[])=>{
  if(!live||!incoming.length)return;
  const seen=new Set(messages.map(m=>m.id));
  for(const m of incoming)if(toMillis(m.createdAt)>hiddenBefore&&!seen.has(m.id))messages.push(m);
  messages.sort((a,b)=>toMillis(a.createdAt)-toMillis(b.createdAt));
  messages=messages.slice(-250);since=Math.max(since,...incoming.map(m=>toMillis(m.createdAt)));cb(messages);
 };
 const syncLocal=async()=>{
  const local=await getPrivateChatItems(chatId,uid);
  append(local.filter(x=>toMillis(x.createdAt)>hiddenBefore).map(x=>({...x,inviteRoomId:x.inviteRoomId||'',inviteGameType:x.inviteGameType||''})));
 };
 const syncR2=async()=>{await syncPendingPrivateChat(uid);await syncLocal();};
 const sync=async()=>{
  if(!live)return;
  const latestHiddenBefore=await getChatHistoryHiddenBefore(chatId);
  if(!live)return;
  if(latestHiddenBefore>hiddenBefore){
   hiddenBefore=latestHiddenBefore;
   await deletePrivateChatItems(chatId,uid,hiddenBefore);
   messages=messages.filter(m=>toMillis(m.createdAt)>hiddenBefore);
   since=0;
   cb(messages);
  }
  if(!live)return;
  if(!since){const latest=await fetchRecentThreadMessages(chatId,uid);if(!live)return;append(latest);}
  else{const r=await api<{items:any[]}>('/data/chats/'+encodeURIComponent(chatId)+'/messages?since='+since);if(!live)return;append(r.items.map(x=>({...x,participants:[x.uid_a,x.uid_b]})));}
  if(live)await syncR2();
 };
 const connect=()=>{
  if(!live)return;
  const protocol=location.protocol==='https:'?'wss:':'ws:';
  socket=new WebSocket(protocol+'//'+location.host+'/ws/chat/'+encodeURIComponent(chatId));
  socket.onopen=()=>{void sync().catch(()=>{});scheduleSync();};
  socket.onmessage=(event)=>{try{const packet=JSON.parse(String(event.data));if(packet.type==='chat:message'&&packet.message)append([packet.message as ChatMessage]);}catch{}};
  socket.onclose=()=>{if(live){scheduleSync();retry=setTimeout(connect,10000);}};
  socket.onerror=()=>socket?.close();
 };
 const onVisibility=()=>{scheduleSync();if(document.visibilityState==='visible')void sync().catch(()=>{});};
 document.addEventListener('visibilitychange',onVisibility);
 void sync().then(connect).catch(()=>{if(live)connect();});
 scheduleSync();
 return()=>{live=false;if(retry)clearTimeout(retry);if(syncTimer)clearInterval(syncTimer);document.removeEventListener('visibilitychange',onVisibility);socket?.close();};
}
let privateQueueSyncAt=0;
let privateQueueSyncPromise:Promise<void>|null=null;
export async function syncPendingPrivateChat(uid:string):Promise<void>{
 if(Date.now()-privateQueueSyncAt<2000)return;
 if(privateQueueSyncPromise)return privateQueueSyncPromise;
 privateQueueSyncPromise=(async()=>{
  const res=await fetch('/api/private-chat',{credentials:'include',cache:'no-store'});
  if(!res.ok)throw new Error('Private Chat queue sync failed');
  const data=await res.json() as {items:any[]};
  for(const item of data.items||[]){
   if(item.recipientUid!==uid)continue;
   const content=await fetch('/api/private-chat/'+encodeURIComponent(item.id)+'/content',{credentials:'include',cache:'no-store'});
   if(!content.ok)continue;
   const blob=await content.blob();
   const isText=!item.fileName&&String(item.contentType||'').toLowerCase().startsWith('text/plain');
   const text=isText?await blob.text():(item.fileName||'फाइल');
   await savePrivateChatItem({id:item.id,chatId:item.chatId,senderUid:item.senderUid,senderName:'साथी',participants:[item.senderUid,uid],text,inviteRoomId:'',inviteGameType:'',createdAt:item.createdAt,localUserUid:uid,payloadKind:isText?'text':'file',fileName:item.fileName||undefined,contentType:item.contentType,blob} as any);
   await api('/private-chat/'+encodeURIComponent(item.id)+'/ack','POST',{});
  }
  privateQueueSyncAt=Date.now();
 })();
 try{await privateQueueSyncPromise;}finally{privateQueueSyncPromise=null;}
}
export function subscribeMyChats(uid:string,cb:(t:ChatThread[])=>void):Unsubscribe{let lastSignature:string|null=null,live=true,busy=false,timer:ReturnType<typeof setInterval>|null=null;const run=async()=>{if(!live||busy)return;busy=true;try{await syncPendingPrivateChat(uid).catch(()=>{});const r=await api<{items:any[]}>('/data/chats');const items=r.items.map(x=>({...x,participants:[x.uid_a,x.uid_b]}));const signature=JSON.stringify(items);if(signature!==lastSignature){lastSignature=signature;cb(items);}}catch{}finally{busy=false;}};const schedule=()=>{if(timer)clearInterval(timer);timer=setInterval(()=>{void run();},document.visibilityState==='visible'?10000:60000);};const onVisible=()=>{schedule();if(document.visibilityState==='visible')void run();};void run();schedule();document.addEventListener('visibilitychange',onVisible);return()=>{live=false;if(timer)clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};}
export async function sendChatMessage(p:{sender:UserProfile;recipientUid:string;text:string;inviteRoomId?:string;inviteGameType?:string}):Promise<void>{const text=p.text.trim().slice(0,500);if(!text)return;const chatId=await ensureChatThread(p.sender.uid,p.recipientUid);if(p.inviteRoomId||p.inviteGameType){const saved=await api<{id:string;createdAt:number}>('/data/chats/'+encodeURIComponent(chatId)+'/messages','POST',{senderName:p.sender.displayName,text,inviteRoomId:p.inviteRoomId,inviteGameType:p.inviteGameType});const message={id:saved.id,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text,inviteRoomId:p.inviteRoomId||'',inviteGameType:p.inviteGameType||'',createdAt:saved.createdAt||Date.now()};await api('/chat-hub/'+encodeURIComponent(chatId)+'/broadcast','POST',{message}).catch(()=>{});return;}const id=crypto.randomUUID(),createdAt=Date.now();const local={id,chatId,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text,inviteRoomId:'',inviteGameType:'',createdAt,localUserUid:p.sender.uid,payloadKind:'text' as const,contentType:'text/plain; charset=utf-8'};await savePrivateChatItem(local);const response=await fetch('/api/private-chat',{method:'POST',credentials:'include',headers:{'x-chat-id':chatId,'x-recipient-uid':p.recipientUid,'x-message-id':id,'content-type':'text/plain; charset=utf-8'},body:text});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'सन्देश पठाउन सकिएन।');}
export async function sendPrivateChatFile(p:{sender:UserProfile;recipientUid:string;file:File}):Promise<void>{
 const file=p.file;if(!file.size)throw new Error('खाली फाइल पठाउन मिल्दैन।');if(file.size>50*1024*1024)throw new Error('फाइलको अधिकतम आकार ५० MB हो।');
 const chatId=await ensureChatThread(p.sender.uid,p.recipientUid),id=crypto.randomUUID(),createdAt=Date.now();
 const local={id,chatId,senderUid:p.sender.uid,senderName:p.sender.displayName,participants:getSortedPair(p.sender.uid,p.recipientUid),text:file.name,inviteRoomId:'',inviteGameType:'',createdAt,localUserUid:p.sender.uid,payloadKind:'file' as const,fileName:file.name,contentType:file.type||'application/octet-stream',blob:file};
 await savePrivateChatItem(local as any);
 const response=await fetch('/api/private-chat',{method:'POST',credentials:'include',headers:{'x-chat-id':chatId,'x-recipient-uid':p.recipientUid,'x-message-id':id,'x-file-name':encodeURIComponent(file.name),'x-file-size':String(file.size),'content-type':file.type||'application/octet-stream'},body:file});
 const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'फाइल पठाउन सकिएन।');
}
export async function sendInGameChatBurst(p:{sender:UserProfile;room:GameRoom;text:string}):Promise<void>{const text=p.text.trim().slice(0,120);if(!text)return;await Promise.all(p.room.players.filter(x=>x.uid!==p.sender.uid).map(x=>sendChatMessage({sender:p.sender,recipientUid:x.uid,text,inviteRoomId:p.room.id,inviteGameType:'INGAME'}).catch(()=>{})));}
function code(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const random=crypto.getRandomValues(new Uint8Array(6));return Array.from(random,x=>chars[x%chars.length]).join('');}
export async function createGameRoom(p:{host:UserProfile;gameType:GameType;maxPlayers:number;isPublic:boolean;initialGameState:Record<string,unknown>}):Promise<GameRoom>{const id=code(),player:RoomPlayer={uid:p.host.uid,username:p.host.username,displayName:p.host.displayName,avatarColor:p.host.avatarColor,seatIndex:0};const room:GameRoom={id,roomCode:id,gameType:p.gameType,hostUid:p.host.uid,hostName:p.host.displayName.slice(0,40),status:'waiting',maxPlayers:Math.min(4,Math.max(2,p.maxPlayers)),playerUids:[p.host.uid],players:[player],currentTurnSeat:0,winnerUid:'',winnerName:'',isPublic:p.isPublic,moveCount:0,gameState:p.initialGameState,createdAt:Date.now(),updatedAt:Date.now()};const r=await api<{item:GameRoom}>('/data/rooms','POST',room);roomCache.set(id,r.item);try{await api('/room-hub/'+encodeURIComponent(id),'PUT',r.item);}catch(error){roomCache.delete(id);await api('/data/rooms/'+encodeURIComponent(id),'DELETE').catch(()=>{});throw error;}return r.item;}
const roomCache=new Map<string,GameRoom>();
export async function getRoomById(id:string):Promise<GameRoom|null>{const uid=getCurrentCloudflareUser()?.uid;const cached=roomCache.get(id);if(cached&&uid&&cached.playerUids.includes(uid))return cached;if(cached)roomCache.delete(id);const room=(await api<{room:GameRoom|null}>('/room-hub/'+encodeURIComponent(id))).room;if(room&&uid&&room.playerUids.includes(uid))roomCache.set(id,room);return room;}
export async function addKhelgharToGroupRoom(roomId:string):Promise<GameRoom>{const result=await api<{item:GameRoom}>('/room-hub/'+encodeURIComponent(roomId)+'/add-khelghar','POST',{});roomCache.set(roomId,result.item);return result.item;}
export async function joinGameRoomByCode(input:string,p:UserProfile):Promise<GameRoom>{const id=input.trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'');if(id.length<4)throw new Error('कृपया सही Room Code लेख्नुहोस्।');const result=await api<{item:GameRoom}>('/room-hub/'+encodeURIComponent(id)+'/join','POST',{uid:p.uid,username:p.username,displayName:p.displayName,avatarColor:p.avatarColor});roomCache.set(id,result.item);return result.item;}
export async function startGameRoom(id:string,state:Record<string,unknown>){const r=await getRoomById(id);if(!r)throw new Error('Room not found');const next={...r,status:'playing' as const,currentTurnSeat:0,gameState:state,updatedAt:Date.now()};await api('/room-hub/'+encodeURIComponent(id),'PUT',next);roomCache.set(id,next);await api('/data/rooms/'+encodeURIComponent(id),'PATCH',next);}
export async function updateGameRoom(room:GameRoom,patch:Partial<GameRoom>){const latest=(await getRoomById(room.id))||room;const next={...latest,...patch,updatedAt:Date.now()};await api('/room-hub/'+encodeURIComponent(room.id),'PUT',next);roomCache.set(room.id,next);await api('/data/rooms/'+encodeURIComponent(room.id),'PATCH',next);return next;}
export async function submitRoomMove(p:{roomId:string;moveCount:number;currentTurnSeat:number;gameState:Record<string,unknown>;winnerUid?:string;winnerName?:string}){const r=await getRoomById(p.roomId);if(!r)throw new Error('Room not found');const next={...r,status:p.winnerUid?'finished' as const:'playing' as const,moveCount:Math.max(p.moveCount,r.moveCount+1),currentTurnSeat:p.currentTurnSeat,winnerUid:p.winnerUid||'',winnerName:(p.winnerName||'').slice(0,40),gameState:p.gameState,updatedAt:Date.now()};await api('/room-hub/'+encodeURIComponent(p.roomId),'PUT',next);roomCache.set(p.roomId,next);if(p.winnerUid)await api('/data/rooms/'+encodeURIComponent(p.roomId),'PATCH',next);}
export async function deleteGameRoom(id:string){await api('/room-hub/'+encodeURIComponent(id),'DELETE');await api('/data/rooms/'+encodeURIComponent(id),'DELETE');roomCache.delete(id);}
export async function deleteWaitingRoom(id:string){try{await deleteGameRoom(id);}catch{}}
export async function updateRoomControl(p:{room:GameRoom;control:RoomControlMeta;statusOverride?:'playing'|'finished'}){const room=(await getRoomById(p.room.id))||p.room;const next={...room,status:p.statusOverride??room.status,moveCount:room.moveCount+1,gameState:{...room.gameState,_roomControl:p.control},updatedAt:Date.now()};await api('/room-hub/'+encodeURIComponent(room.id),'PUT',next);roomCache.set(room.id,next);await api('/data/rooms/'+encodeURIComponent(room.id),'PATCH',next);}
export async function leaveGameRoom(room:GameRoom,uid:string){const latest=(await getRoomById(room.id))||room;if(latest.hostUid===uid&&latest.status==='waiting'){await deleteGameRoom(latest.id);return;}if(latest.status==='waiting'&&latest.playerUids.includes(uid)){const next={...latest,playerUids:latest.playerUids.filter(x=>x!==uid),players:latest.players.filter(x=>x.uid!==uid).map((x,i)=>({...x,seatIndex:i})),updatedAt:Date.now()};await api('/room-hub/'+encodeURIComponent(room.id),'PUT',next);roomCache.set(room.id,next);await api('/data/rooms/'+encodeURIComponent(room.id),'PATCH',next);}}
export type GroupRoomChatMessage={id:string;roomId:string;senderUid:string;senderName:string;text:string;createdAt:number};
export async function sendGroupRoomChat(roomId:string,text:string):Promise<void>{const value=text.trim().slice(0,240);if(!value)return;await api('/room-hub/'+encodeURIComponent(roomId)+'/broadcast','POST',{text:value});}
export function subscribeRoom(id:string,cb:(r:GameRoom|null)=>void,onChat?:(m:GroupRoomChatMessage)=>void):Unsubscribe{let live=true,socket:WebSocket|null=null,retry:ReturnType<typeof setTimeout>|null=null;const canView=(room:GameRoom|null)=>{const uid=getCurrentCloudflareUser()?.uid||'';const invite=(room?.gameState as any)?._invite;return !!room&&(room.playerUids.includes(uid)||(room.status==='waiting'&&invite?.toUid===uid));};const connect=()=>{if(!live)return;const protocol=location.protocol==='https:'?'wss:':'ws:';socket=new WebSocket(protocol+'//'+location.host+'/ws/'+encodeURIComponent(id));socket.onopen=()=>{socket?.send(JSON.stringify({type:'room:get'}));};socket.onmessage=(event)=>{try{const packet=JSON.parse(String(event.data));if(packet.type==='room:state'){if(packet.room)roomCache.set(id,packet.room);else roomCache.delete(id);cb(packet.room||null);}else if(packet.type==='room:chat'&&packet.roomId===id&&onChat){onChat({...packet,createdAt:Number(packet.serverAt||Date.now())} as GroupRoomChatMessage);}}catch{}};socket.onclose=()=>{if(live)retry=setTimeout(async()=>{if(!live)return;roomCache.delete(id);try{const latest=await getRoomById(id);if(!canView(latest)){live=false;cb(null);return;}connect();}catch{if(live)retry=setTimeout(connect,10000);}},5000);};socket.onerror=()=>socket?.close();};void getRoomById(id).then(room=>{if(canView(room)){roomCache.set(id,room!);cb(room);connect();}else{cb(null);}}).catch(()=>{connect();});return()=>{live=false;if(retry)clearTimeout(retry);socket?.close();};}
export function subscribeMyActiveRooms(uid:string,cb:(r:GameRoom[])=>void):Unsubscribe{return poll(async()=>{const r=await api<{items:GameRoom[]}>('/data/rooms');cb(r.items.filter(x=>x.playerUids.includes(uid)&&(x.status==='playing'||x.status==='waiting')&&(x.gameState as any)?._roomControl?.phase!=='dismissed').sort((a,b)=>toMillis(b.updatedAt)-toMillis(a.updatedAt)));},undefined,5000);}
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
export async function savePushSubscription(subscription:CloudflarePushSubscriptionPayload):Promise<void>{await api('/push/subscribe','POST',{subscription});}
export interface CloudflarePushSubscriptionPayload {endpoint:string;expirationTime?:number|null;keys:{p256dh:string;auth:string};}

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
