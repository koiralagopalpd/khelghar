import { GameRoomHub } from "./room";
export { GameRoomHub };
interface Env { DB:D1Database; GAME_ROOMS:DurableObjectNamespace; CHAT_MEDIA:any; AI?:{run:(model:string,input:any)=>Promise<any>}; ASSETS:Fetcher; ADMIN_EMAIL?:string; GOOGLE_CLIENT_ID?:string; GOOGLE_CLIENT_SECRET?:string; APP_ORIGIN?:string; TURN_KEY_ID?:string; TURN_KEY_API_TOKEN?:string; REALTIME_APP_ID?:string; REALTIME_APP_SECRET?:string; VAPID_PUBLIC_KEY?:string; VAPID_PRIVATE_KEY?:string; VAPID_SUBJECT?:string; GEMINI_API_KEY?:string; RESEND_API_KEY?:string; EMAIL_FROM?:string; FCM_SERVICE_ACCOUNT_JSON?:string; }
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
let chatHidesChecked=false;
let pushTableChecked=false;
let gAiProfileSchemaChecked=false;
let familySchemaChecked=false;
async function ensureFamilySchema(db:D1Database){
 if(familySchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS families (id TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, pin_salt TEXT, pin_hash TEXT, g_shared_knowledge TEXT NOT NULL DEFAULT '', g_family_rules TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
 for(const sql of ["ALTER TABLE families ADD COLUMN g_shared_knowledge TEXT NOT NULL DEFAULT ''","ALTER TABLE families ADD COLUMN g_family_rules TEXT NOT NULL DEFAULT ''"]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 await db.prepare("CREATE TABLE IF NOT EXISTS family_members (id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE, uid TEXT REFERENCES users(uid) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('parent','child')), relation TEXT NOT NULL, display_name TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','accepted')), invited_by TEXT REFERENCES users(uid) ON DELETE SET NULL, invited_to_uid TEXT REFERENCES users(uid) ON DELETE SET NULL, grade TEXT NOT NULL DEFAULT '', daily_minutes INTEGER NOT NULL DEFAULT 60, age_range TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT 'नेपाली', interests TEXT NOT NULL DEFAULT '[]', behavior_style TEXT NOT NULL DEFAULT 'मिल्ने साथी', memory_consent INTEGER NOT NULL DEFAULT 0, onboarding_complete INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, accepted_at INTEGER, UNIQUE(family_id,uid))").run();
 for(const sql of ["ALTER TABLE family_members ADD COLUMN age_range TEXT NOT NULL DEFAULT ''","ALTER TABLE family_members ADD COLUMN about TEXT NOT NULL DEFAULT ''","ALTER TABLE family_members ADD COLUMN language TEXT NOT NULL DEFAULT 'नेपाली'","ALTER TABLE family_members ADD COLUMN interests TEXT NOT NULL DEFAULT '[]'","ALTER TABLE family_members ADD COLUMN behavior_style TEXT NOT NULL DEFAULT 'मिल्ने साथी'","ALTER TABLE family_members ADD COLUMN memory_consent INTEGER NOT NULL DEFAULT 0","ALTER TABLE family_members ADD COLUMN onboarding_complete INTEGER NOT NULL DEFAULT 0"]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 await db.prepare("CREATE INDEX IF NOT EXISTS family_members_uid_idx ON family_members(uid,status)").run();
 await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS family_one_active_parent_uid ON family_members(uid) WHERE role='parent' AND status='accepted' AND uid IS NOT NULL").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS family_child_usage (member_id TEXT NOT NULL REFERENCES family_members(id) ON DELETE CASCADE, usage_date TEXT NOT NULL, used_minutes INTEGER NOT NULL DEFAULT 0, used_seconds INTEGER NOT NULL DEFAULT 0, extra_minutes INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(member_id,usage_date))").run();
 try{await db.prepare("ALTER TABLE family_child_usage ADD COLUMN used_seconds INTEGER NOT NULL DEFAULT 0").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 await db.prepare("CREATE TABLE IF NOT EXISTS family_child_sessions (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES family_members(id) ON DELETE CASCADE, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, last_tick_at INTEGER NOT NULL, created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS family_child_profiles (member_id TEXT PRIMARY KEY REFERENCES family_members(id) ON DELETE CASCADE, preferred_name TEXT NOT NULL DEFAULT '', age_range TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT 'नेपाली', interests TEXT NOT NULL DEFAULT '[]', behavior_style TEXT NOT NULL DEFAULT 'मिल्ने साथी', memory_consent INTEGER NOT NULL DEFAULT 0, onboarding_complete INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
 try{await db.prepare("ALTER TABLE family_child_profiles ADD COLUMN age_range TEXT NOT NULL DEFAULT ''").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 familySchemaChecked=true;
}
let groupRoomsSchemaChecked=false;
async function ensureGroupRoomsSchema(db:D1Database){
 if(groupRoomsSchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS group_rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, host_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, max_members INTEGER NOT NULL DEFAULT 4, active_game_room_id TEXT NOT NULL DEFAULT '', key_version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
 try{await db.prepare("ALTER TABLE group_rooms ADD COLUMN key_version INTEGER NOT NULL DEFAULT 1").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 await db.prepare("CREATE INDEX IF NOT EXISTS group_rooms_host_idx ON group_rooms(host_uid,updated_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS group_room_members (group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'member', is_cohost INTEGER NOT NULL DEFAULT 0, mic_on INTEGER NOT NULL DEFAULT 0, joined_at INTEGER NOT NULL, PRIMARY KEY(group_id,uid))").run();
 try{await db.prepare("ALTER TABLE group_room_members ADD COLUMN is_cohost INTEGER NOT NULL DEFAULT 0").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_members_uid_idx ON group_room_members(uid,joined_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS group_room_invites (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE, from_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, to_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'pending', expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, responded_at INTEGER)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_invites_group_idx ON group_room_invites(group_id,status,expires_at)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_invites_to_idx ON group_room_invites(to_uid,status,expires_at)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS group_room_messages (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE, sender_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, sender_name TEXT NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'text', media_key TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)").run();
 try{await db.prepare("ALTER TABLE group_room_messages ADD COLUMN media_key TEXT NOT NULL DEFAULT ''").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_messages_group_idx ON group_room_messages(group_id,created_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS group_room_reactions (group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE, msg_id TEXT NOT NULL REFERENCES group_room_messages(id) ON DELETE CASCADE, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, emoji TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(msg_id,uid))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_reactions_group_idx ON group_room_reactions(group_id,msg_id)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS group_room_keys (group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE, key_version INTEGER NOT NULL, target_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, sender_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, sender_public_jwk TEXT NOT NULL, wrapped_key TEXT NOT NULL, iv TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(group_id,key_version,target_uid))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS group_room_keys_target_idx ON group_room_keys(target_uid,group_id,key_version)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS user_group_quotas (uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE, custom_max_groups INTEGER, requested_extra_groups INTEGER NOT NULL DEFAULT 0, request_note TEXT NOT NULL DEFAULT '', request_status TEXT NOT NULL DEFAULT 'none', requested_at INTEGER, reviewed_at INTEGER)").run();
 groupRoomsSchemaChecked=true;
}
let statusesSchemaChecked=false;
async function ensureStatusesSchema(db:D1Database){
 if(statusesSchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS user_statuses (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('text','image')), text TEXT NOT NULL DEFAULT '', bg_css TEXT NOT NULL DEFAULT '', media_key TEXT NOT NULL DEFAULT '', content_type TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS user_statuses_uid_expires_idx ON user_statuses(uid,expires_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS status_views (status_id TEXT NOT NULL REFERENCES user_statuses(id) ON DELETE CASCADE, viewer_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, viewed_at INTEGER NOT NULL, PRIMARY KEY(status_id,viewer_uid))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS status_views_viewer_idx ON status_views(viewer_uid,viewed_at DESC)").run();
 statusesSchemaChecked=true;
}
const ALLOWED_STATUS_BGS=new Set([
 "linear-gradient(135deg,#064E3B 0%,#0F766E 52%,#115E59 100%)",
 "linear-gradient(135deg,#7C2D12 0%,#B45309 55%,#D97706 100%)",
 "linear-gradient(135deg,#1E1B4B 0%,#4338CA 55%,#6D28D9 100%)",
 "linear-gradient(135deg,#881337 0%,#BE123C 55%,#E11D48 100%)",
 "linear-gradient(135deg,#0F172A 0%,#1E293B 55%,#334155 100%)",
 "linear-gradient(135deg,#14532D 0%,#15803D 55%,#CA8A04 100%)"
]);
function sanitizeStatusBg(raw:unknown):string{
 const s=String(raw||"").trim();
 return ALLOWED_STATUS_BGS.has(s)?s:"linear-gradient(135deg,#064E3B 0%,#0F766E 52%,#115E59 100%)";
}
async function areAcceptedUnblockedFriends(db:D1Database,uidA:string,uidB:string):Promise<boolean>{
 if(!uidA||!uidB)return false;
 if(uidA===uidB)return true;
 if(await isBlockedBetween(db,uidA,uidB))return false;
 const rel=await db.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(uidA,uidB,uidB,uidA).first<any>();
 return Boolean(rel);
}
let rateLimitChecked=false;
async function ensureRateLimitTable(db:D1Database){if(rateLimitChecked)return;await db.prepare("CREATE TABLE IF NOT EXISTS auth_rate_limits (rate_key TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();rateLimitChecked=true;}
async function checkRateLimit(db:D1Database,key:string){await ensureRateLimitTable(db);const row=await db.prepare("SELECT failures,locked_until AS lockedUntil FROM auth_rate_limits WHERE rate_key=?").bind(key).first<any>();return row&&Number(row.lockedUntil||0)>Date.now()?Number(row.lockedUntil):0;}
async function recordRateFailure(db:D1Database,key:string,maxFailures:number,lockMs:number){await ensureRateLimitTable(db);const now=Date.now();const row=await db.prepare("SELECT failures,locked_until AS lockedUntil FROM auth_rate_limits WHERE rate_key=?").bind(key).first<any>();const prevFailures=Number(row?.lockedUntil||0)>now?Number(row?.failures||0):Number(row?.failures||0);const next=prevFailures+1;const lockedUntil=next>=maxFailures?now+lockMs:0;await db.prepare("INSERT INTO auth_rate_limits(rate_key,failures,locked_until,updated_at) VALUES(?,?,?,?) ON CONFLICT(rate_key) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until,updated_at=excluded.updated_at").bind(key,next>=maxFailures?0:next,lockedUntil,now).run();}
async function clearRateLimit(db:D1Database,key:string){await ensureRateLimitTable(db);await db.prepare("DELETE FROM auth_rate_limits WHERE rate_key=?").bind(key).run();}
let apiRateSchemaChecked=false;
async function ensureApiRateLimitTable(db:D1Database){
 if(apiRateSchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS api_rate_limits (rate_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
 apiRateSchemaChecked=true;
}
async function consumeApiRateLimit(db:D1Database,uid:string,route:string,limit:number,windowMs:number){
 await ensureApiRateLimitTable(db);
 const now=Date.now(),key=uid+":"+route;
 const row=await db.prepare("INSERT INTO api_rate_limits(rate_key,window_start,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(rate_key) DO UPDATE SET request_count=CASE WHEN api_rate_limits.window_start<=? THEN 1 ELSE api_rate_limits.request_count+1 END,window_start=CASE WHEN api_rate_limits.window_start<=? THEN excluded.window_start ELSE api_rate_limits.window_start END,updated_at=excluded.updated_at RETURNING request_count AS requestCount,window_start AS windowStart").bind(key,now,now,now-windowMs,now-windowMs).first<any>();
 return Number(row?.requestCount||0)>limit;
}
function safeDecodeUriComponent(raw:string):string|null{
 try{return decodeURIComponent(raw);}catch{return null;}
}
function getClientIp(req:Request):string{
 const raw=String(req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")||"").split(",")[0].trim();
 return raw.slice(0,64)||"unknown";
}
const ACTIVE_CONTENT_TYPES=new Set(["text/html","application/xhtml+xml","image/svg+xml","text/javascript","application/javascript","application/ecmascript","text/xml","application/xml"]);
function normalizePrivateChatMime(raw:string):string{
 const base=String(raw||"").split(";")[0].trim().toLowerCase();
 if(!base||ACTIVE_CONTENT_TYPES.has(base)||base.includes("svg")||base.includes("html"))return"application/octet-stream";
 return String(raw||"application/octet-stream").slice(0,160);
}
const ALLOWED_CHAT_INVITE_TYPES=new Set(["","pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","call_break","quiz","twenty_nine","checkers","akshar_khel","hisab_daud","nepal_khoj","CHALLENGE","REJECT","TIMEOUT","PLAYED","PAUSE","DISMISS","REOPEN","REOPEN_REQ","REOPEN_REJECT","REOPEN_TIMEOUT","CANCEL_EXIT","EXIT_REQ","INGAME","CALL_LOG"]);
function sanitizeWallpaperCssInput(raw:unknown):string{
 const s=String(raw||"").replace(/[\r\n\t]+/g," ").trim().slice(0,400);
 if(!s||/[;{}<>]|url\s*\(|expression\s*\(|@import|javascript:/i.test(s))return"linear-gradient(180deg,#0E141B 0%,#12202E 100%)";
 return s;
}
function sanitizeWallpaperImageUrlInput(raw:unknown):string{
 const s=String(raw||"").trim().slice(0,300);
 if(!s)return"";
 if(/^\/api\/wallpapers\/image\/[A-Za-z0-9_-]{3,80}$/.test(s))return s;
 if(/^https:\/\/[^\s"'()<>\\]+$/i.test(s))return s;
 return"";
}
let lastRateLimitCleanupAt=0;
async function cleanupTemporaryData(env:Env,force=false){
 const now=Date.now();
 if(!force&&now-lastRateLimitCleanupAt<6*60*60*1000)return;
 lastRateLimitCleanupAt=now;
 const db=env.DB;
 try{
  await ensureRateLimitTable(db);
  await ensureApiRateLimitTable(db);
  await ensureWsTicketsTable(db);
  await ensureMessengerSafetySchema(db);
  await ensureSuperFeaturesSchema(db);
  await ensureFamilySchema(db);
  await ensureGroupRoomsSchema(db);
  await ensureStatusesSchema(db);
  await ensureNotificationsTable(db);
  // 1) Purge acknowledged temporary private chat payloads + R2 blobs older than 30 days (keep un-acked offline media)
  const expiredMedia=await db.prepare("SELECT id,object_key AS objectKey FROM private_chat_objects WHERE recipient_ack=1 AND created_at<? LIMIT 50").bind(now-30*24*60*60*1000).all<any>().catch(()=>({results:[]}));
  for(const row of expiredMedia.results||[]){
   if(!env.CHAT_MEDIA)continue;
   if(row?.objectKey){
    await env.CHAT_MEDIA.delete(String(row.objectKey));
   }
   await db.prepare("DELETE FROM private_chat_objects WHERE id=?").bind(row.id).run();
  }
  // 2) Purge abandoned waiting (>48h) and finished (>14d) game rooms + DO storage
  const staleRooms=await db.prepare("SELECT id FROM game_rooms WHERE (status='waiting' AND updated_at<?) OR (status='finished' AND updated_at<?) LIMIT 40").bind(now-48*60*60*1000,now-14*24*60*60*1000).all<any>().catch(()=>({results:[]}));
  for(const rm of staleRooms.results||[]){
   await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(String(rm.id))).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
   await db.prepare("DELETE FROM game_rooms WHERE id=?").bind(rm.id).run().catch(()=>{});
  }
  // 3) Purge expired sessions, OTPs, tickets, invites, live locations, and aged read notifications
  await db.batch([
   db.prepare("DELETE FROM api_rate_limits WHERE updated_at<?").bind(now-48*60*60*1000),
   db.prepare("DELETE FROM auth_rate_limits WHERE updated_at<? AND locked_until<?").bind(now-7*24*60*60*1000,now),
   db.prepare("DELETE FROM sessions WHERE expires_at<=?").bind(now),
   db.prepare("DELETE FROM ws_tickets WHERE expires_at<=?").bind(now),
   db.prepare("DELETE FROM password_resets WHERE expires_at<?").bind(now-24*60*60*1000),
   db.prepare("DELETE FROM family_child_sessions WHERE expires_at<=?").bind(now),
   db.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at<?").bind(now-45*24*60*60*1000),
   db.prepare("DELETE FROM group_room_invites WHERE status IN ('expired','declined','cancelled') AND expires_at<?").bind(now-7*24*60*60*1000),
   db.prepare("DELETE FROM live_locations WHERE (is_live=0 AND updated_at<?) OR (expires_at>0 AND expires_at<?)").bind(now-7*24*60*60*1000,now-7*24*60*60*1000)
  ]);
  await db.prepare("DELETE FROM notifications WHERE type='incoming_call' AND (acted_at IS NOT NULL OR created_at<?)").bind(now-50000).run().catch(()=>{});
  await db.prepare("DELETE FROM oauth_states WHERE expires_at<=?").bind(now).run().catch(()=>{});
  await db.prepare("DELETE FROM native_oauth_codes WHERE expires_at<=? OR (used_at IS NOT NULL AND used_at<?)").bind(now,now-24*60*60*1000).run().catch(()=>{});
  await db.prepare("DELETE FROM pending_email_registrations WHERE expires_at<=?").bind(now).run().catch(()=>{});
  // 4) Purge expired 24-hour statuses + R2 media
  const expiredStatuses=await db.prepare("SELECT id,media_key AS mediaKey FROM user_statuses WHERE expires_at<=? LIMIT 50").bind(now).all<any>().catch(()=>({results:[]}));
  for(const st of expiredStatuses.results||[]){
   if(st?.mediaKey&&env.CHAT_MEDIA){
    await env.CHAT_MEDIA.delete(String(st.mediaKey)).catch(()=>{});
   }
   await db.prepare("DELETE FROM user_statuses WHERE id=?").bind(st.id).run().catch(()=>{});
  }
 }catch{
  // Cleanup is best-effort; a retention cleanup failure must not block chat or calls.
  lastRateLimitCleanupAt=0;
 }
}
function computeChildRemaining(dailyMinutes:unknown,usedMinutes:unknown,usedSeconds:unknown,extraMinutes:unknown){
 const effectiveUsedSec=Math.max(Number(usedSeconds||0),Number(usedMinutes||0)*60);
 const allowedSec=(Number(dailyMinutes||60)+Number(extraMinutes||0))*60;
 const remainingSec=Math.max(0,allowedSec-effectiveUsedSec);
 return{usedSeconds:effectiveUsedSec,usedMinutes:Math.floor(effectiveUsedSec/60),remainingSeconds:remainingSec,remainingMinutes:remainingSec<=0?0:Math.ceil(remainingSec/60)};
}
async function enforceChildGameAllowed(req:Request,db:D1Database){
 const childToken=String(req.headers.get("x-child-session")||"");
 if(!childToken)return null;
 await ensureFamilySchema(db);
 const now=Date.now();
 const session=await db.prepare("SELECT s.member_id AS memberId,fm.daily_minutes AS dailyMinutes FROM family_child_sessions s JOIN family_members fm ON fm.id=s.member_id WHERE s.token_hash=? AND s.expires_at>? AND fm.status='accepted' AND fm.role='child'").bind(await digest(childToken),now).first<any>();
 if(!session)return json({error:"बच्चाको Session सकियो। अभिभावकसँग अनुमति लिनुहोस्।"},403);
 const date=new Date(now).toISOString().slice(0,10);
 const usage=await db.prepare("SELECT used_minutes AS usedMinutes,used_seconds AS usedSeconds,extra_minutes AS extraMinutes FROM family_child_usage WHERE member_id=? AND usage_date=?").bind(session.memberId,date).first<any>();
 const calc=computeChildRemaining(session.dailyMinutes,usage?.usedMinutes,usage?.usedSeconds,usage?.extraMinutes);
 if(calc.remainingSeconds<=0)return json({error:"आजको गेम समय सकियो। अभिभावकको अनुमति बिना खेल खोल्न मिल्दैन।"},403);
 return null;
}
async function hashPinPbkdf2(pin:string){const salt=crypto.getRandomValues(new Uint8Array(16));return{salt:b64(salt),hash:"pbkdf2:"+(await derive(pin,salt))};}
async function familyPinMatches(db:D1Database,familyId:string,pin:string){
 const row=await db.prepare("SELECT pin_salt,pin_hash FROM families WHERE id=?").bind(familyId).first<any>();
 if(!row?.pin_salt||!row?.pin_hash)return false;
 const stored=String(row.pin_hash);
 if(stored.startsWith("pbkdf2:")){
  const salt=Uint8Array.from(atob(String(row.pin_salt)),c=>c.charCodeAt(0));
  return ("pbkdf2:"+(await derive(pin,salt)))===stored;
 }
 const ok=(await digest(String(row.pin_salt)+":"+pin))===stored;
 if(ok){const upgraded=await hashPinPbkdf2(pin);await db.prepare("UPDATE families SET pin_salt=?,pin_hash=?,updated_at=? WHERE id=?").bind(upgraded.salt,upgraded.hash,Date.now(),familyId).run();}
 return ok;
}

async function ensurePushTable(db:D1Database){if(pushTableChecked)return;await db.prepare("CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL)").run();pushTableChecked=true;}
function b64urlDecode(value:string){const s=value.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(s+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function b64urlEncode(value:Uint8Array){return btoa(String.fromCharCode(...value)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function joinBytes(...parts:Uint8Array[]){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;}
async function hkdfBytes(salt:Uint8Array,ikm:Uint8Array,info:Uint8Array,length:number){const key=await crypto.subtle.importKey("raw",ikm as BufferSource,"HKDF",false,["deriveBits"]);return new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:salt as BufferSource,info:info as BufferSource},key,length*8));}
async function createVapidToken(endpoint:string,env:Env){if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)throw new Error("VAPID_PUSH_NOT_CONFIGURED");const audience=new URL(endpoint).origin,now=Math.floor(Date.now()/1000);const header=b64urlEncode(new TextEncoder().encode(JSON.stringify({typ:"JWT",alg:"ES256"})));const payload=b64urlEncode(new TextEncoder().encode(JSON.stringify({aud:audience,exp:now+43200,sub:env.VAPID_SUBJECT||"mailto:admin@khelghar.app"})));const unsigned=header+"."+payload;const key=await crypto.subtle.importKey("pkcs8",b64urlDecode(env.VAPID_PRIVATE_KEY),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);const sig=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(unsigned)));return{token:unsigned+"."+b64urlEncode(sig),publicKey:env.VAPID_PUBLIC_KEY};}
async function sendWebPush(sub:{endpoint:string;p256dh:string;auth:string},message:unknown,env:Env){const {token,publicKey}=await createVapidToken(sub.endpoint,env);const uaPublic=b64urlDecode(sub.p256dh),auth=b64urlDecode(sub.auth);const recipient=await crypto.subtle.importKey("raw",uaPublic,{name:"ECDH",namedCurve:"P-256"},false,[]);const ephemeral=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);const serverPublic=new Uint8Array(await crypto.subtle.exportKey("raw",ephemeral.publicKey));const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:recipient},ephemeral.privateKey,256));const ikm=await hkdfBytes(auth,shared,joinBytes(new TextEncoder().encode("WebPush: info\0"),uaPublic,serverPublic),32);const salt=crypto.getRandomValues(new Uint8Array(16));const cek=await hkdfBytes(salt,ikm,new TextEncoder().encode("Content-Encoding: aes128gcm\0"),16);const nonce=await hkdfBytes(salt,ikm,new TextEncoder().encode("Content-Encoding: nonce\0"),12);const plain=joinBytes(new TextEncoder().encode(JSON.stringify(message)),new Uint8Array([2]));const aes=await crypto.subtle.importKey("raw",cek,{name:"AES-GCM"},false,["encrypt"]);const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aes,plain));const record=joinBytes(salt,new Uint8Array([0,0,16,0]),new Uint8Array([serverPublic.length]),serverPublic,encrypted);const response=await fetch(sub.endpoint,{method:"POST",headers:{Authorization:"vapid t="+token+", k="+publicKey,"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream","TTL":"45","Urgency":"high"},body:record});if(response.status===404||response.status===410)return false;if(!response.ok)throw new Error("WEB_PUSH_HTTP_"+response.status);return true;}
let messengerSafetyChecked=false;
async function ensureMessengerSafetySchema(db:D1Database){
 if(messengerSafetyChecked)return;
 for(const sql of [
  "ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE private_chat_objects ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE private_chat_objects ADD COLUMN reply_to_text TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE private_chat_objects ADD COLUMN reply_to_sender TEXT NOT NULL DEFAULT ''"
 ]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 await db.prepare("CREATE TABLE IF NOT EXISTS password_resets (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, email TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS password_resets_email_idx ON password_resets(email,created_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS user_blocks (blocker_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, blocked_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(blocker_uid,blocked_uid))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS user_reports (id TEXT PRIMARY KEY, reporter_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, target_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS chat_reads (chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, last_read_at INTEGER NOT NULL, PRIMARY KEY(chat_id,uid))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS fcm_tokens (token TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, platform TEXT NOT NULL DEFAULT 'android', updated_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS fcm_tokens_uid_idx ON fcm_tokens(uid)").run();
 messengerSafetyChecked=true;
}
let e2eeSchemaChecked=false;
async function ensureE2eeSchema(db:D1Database){
 if(e2eeSchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS user_e2ee_keys (uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE, public_jwk TEXT NOT NULL, fingerprint TEXT NOT NULL, encrypted_backup TEXT NOT NULL DEFAULT '', backup_salt TEXT NOT NULL DEFAULT '', backup_kdf_iters INTEGER NOT NULL DEFAULT 0, backup_updated_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
 for(const sql of [
  "ALTER TABLE user_e2ee_keys ADD COLUMN encrypted_backup TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE user_e2ee_keys ADD COLUMN backup_salt TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE user_e2ee_keys ADD COLUMN backup_kdf_iters INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE user_e2ee_keys ADD COLUMN backup_updated_at INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE private_chat_objects ADD COLUMN e2ee_meta TEXT NOT NULL DEFAULT ''"
 ]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 e2eeSchemaChecked=true;
}
let sfuSessionsSchemaChecked=false;
async function ensureSfuSessionsTable(db:D1Database){
 if(sfuSessionsSchemaChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS realtime_sfu_sessions (session_id TEXT PRIMARY KEY, owner_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS realtime_sfu_sessions_owner_idx ON realtime_sfu_sessions(owner_uid,expires_at DESC)").run();
 sfuSessionsSchemaChecked=true;
}
async function canAccessRemoteSfuSession(db:D1Database,viewerUid:string,remoteSessionId:string):Promise<boolean>{
 await ensureSfuSessionsTable(db);
 const row=await db.prepare("SELECT owner_uid AS ownerUid,expires_at AS expiresAt FROM realtime_sfu_sessions WHERE session_id=?").bind(remoteSessionId).first<any>();
 if(!row||!row.ownerUid)return false;
 if(Number(row.expiresAt||0)<Date.now())return false;
 const ownerUid=String(row.ownerUid);
 if(ownerUid===viewerUid)return true;
 if(await isBlockedBetween(db,viewerUid,ownerUid))return false;
 const rel=await db.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(viewerUid,ownerUid,ownerUid,viewerUid).first<any>();
 if(rel)return true;
 const grp=await db.prepare("SELECT m1.group_id FROM group_room_members m1 JOIN group_room_members m2 ON m1.group_id=m2.group_id WHERE m1.uid=? AND m2.uid=? LIMIT 1").bind(viewerUid,ownerUid).first<any>();
 return Boolean(grp);
}
function validateEcPublicJwk(raw:any):{kty:"EC";crv:"P-256";x:string;y:string}|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 if(raw.d!==undefined||raw.k!==undefined)return null;
 if(raw.kty!=="EC"||raw.crv!=="P-256")return null;
 const x=String(raw.x||"").trim(),y=String(raw.y||"").trim();
 if(!/^[A-Za-z0-9_-]{40,46}$/.test(x)||!/^[A-Za-z0-9_-]{40,46}$/.test(y))return null;
 return {kty:"EC",crv:"P-256",x,y};
}
async function computeE2eeFingerprint(jwk:{kty:string;crv:string;x:string;y:string}){
 const canonical=JSON.stringify({crv:jwk.crv,kty:jwk.kty,x:jwk.x,y:jwk.y});
 const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("").slice(0,24).toUpperCase();
}
function parseE2eeMetaHeader(raw:string,normalizeMime:(m:string)=>string){
 if(!raw)return null;
 try{
  const decoded=decodeURIComponent(raw).slice(0,1536);
  const parsed=JSON.parse(decoded);
  if(!parsed||parsed.v!==1||parsed.alg!=="ECDH-P256-HKDF-AES256GCM")return null;
  const iv=String(parsed.iv||"").trim();
  if(!/^[A-Za-z0-9_-]{14,24}$/.test(iv))return null;
  const payloadKind=parsed.payloadKind==="voice"?"voice":parsed.payloadKind==="file"?"file":"text";
  const senderPublicJwk=validateEcPublicJwk(parsed.senderPublicJwk);
  if(!senderPublicJwk)return null;
  return {
   v:1 as const,
   alg:"ECDH-P256-HKDF-AES256GCM" as const,
   iv,
   payloadKind,
   origContentType:normalizeMime(String(parsed.origContentType||"application/octet-stream")),
   senderFp:String(parsed.senderFp||"").slice(0,32),
   recipientFp:parsed.recipientFp?String(parsed.recipientFp).slice(0,32):undefined,
   senderPublicJwk
  };
 }catch{return null;}
}
async function isBlockedBetween(db:D1Database,uidA:string,uidB:string):Promise<boolean>{
 await ensureMessengerSafetySchema(db);
 const row=await db.prepare("SELECT 1 AS blocked FROM user_blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1").bind(uidA,uidB,uidB,uidA).first<any>();
 return Boolean(row?.blocked);
}
let cachedFcmAccess:{token:string;expiresAt:number;projectId:string}|null=null;
function pemToDerBytes(pem:string){
 const clean=pem.replace(/-----BEGIN[^-]+-----/g,"").replace(/-----END[^-]+-----/g,"").replace(/\s+/g,"");
 const bin=atob(clean);const bytes=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
 return bytes;
}
async function getFcmAccessToken(env:Env){
 if(!env.FCM_SERVICE_ACCOUNT_JSON)return null;
 let sa:any;try{sa=JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON);}catch{return null;}
 if(!sa?.client_email||!sa?.private_key||!sa?.project_id)return null;
 const now=Math.floor(Date.now()/1000);
 if(cachedFcmAccess&&cachedFcmAccess.projectId===sa.project_id&&cachedFcmAccess.expiresAt>now+120)return cachedFcmAccess;
 const header=b64urlEncode(new TextEncoder().encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
 const claim=b64urlEncode(new TextEncoder().encode(JSON.stringify({iss:sa.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})));
 const unsigned=header+"."+claim;
 const key=await crypto.subtle.importKey("pkcs8",pemToDerBytes(String(sa.private_key)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned)));
 const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64urlEncode(sig)})});
 const data=await res.json().catch(()=>({})) as any;
 if(!res.ok||!data?.access_token)return null;
 cachedFcmAccess={token:String(data.access_token),expiresAt:now+Number(data.expires_in||3600),projectId:String(sa.project_id)};
 return cachedFcmAccess;
}
async function sendFcmToUser(env:Env,uid:string,payload:{title?:string;body?:string;tag?:string;url?:string;data?:Record<string,string>}):Promise<boolean>{
 if(!env.FCM_SERVICE_ACCOUNT_JSON)return false;
 await ensureMessengerSafetySchema(env.DB);
 const rows=await env.DB.prepare("SELECT token FROM fcm_tokens WHERE uid=?").bind(uid).all<any>();
 const tokens=(rows.results||[]).map((r:any)=>String(r.token||"")).filter(Boolean);
 if(!tokens.length)return false;
 const auth=await getFcmAccessToken(env);
 if(!auth)return false;
 const msgType=String(payload.data?.type||"");
 const isCall=msgType==="incoming_call"||String(payload.tag||"").startsWith("call-");
 const isDataOnly=msgType==="incoming_call"||msgType==="call_ended"||msgType==="chat_message"||msgType==="dismiss_chat_push";
 const dataPayload:Record<string,string>={
  ...(payload.data||{}),
  ...(payload.url?{url:payload.url}:{}),
  ...(payload.title?{title:String(payload.title).slice(0,100)}:{}),
  ...(payload.body?{body:String(payload.body).slice(0,240)}:{}),
  sentAt:String(Date.now())
 };
 let delivered=false;
 for(const token of tokens){
  try{
   const messageBody=isDataOnly
    ?{
      token,
      data:dataPayload,
      android:{priority:"HIGH",...(isCall?{ttl:"45s"}:{})}
     }
    :{
      token,
      notification:{title:String(payload.title||"G CHAUTARI").slice(0,100),body:String(payload.body||"").slice(0,240)},
      data:dataPayload,
      android:{priority:"HIGH",...(isCall?{ttl:"45s"}:{}),notification:{channel_id:isCall?"calls_channel_v2":"messages_channel",tag:String(payload.tag||(isCall?"incoming_call":"message")).slice(0,80),...(isCall?{sound:"default"}:{})}}
     };
   const res=await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(auth.projectId)+"/messages:send",{
    method:"POST",
    headers:{authorization:"Bearer "+auth.token,"content-type":"application/json"},
    body:JSON.stringify({message:messageBody})
   });
   if(res.ok){delivered=true;continue;}
   const errTxt=await res.text().catch(()=>"");
   if(res.status===404||/UNREGISTERED|NOT_FOUND/i.test(errTxt)){
    await env.DB.prepare("DELETE FROM fcm_tokens WHERE token=? AND uid=?").bind(token,uid).run();
   }
  }catch{continue;}
 }
 return delivered;
}
async function hasActiveFcmTokens(db:D1Database,uid:string):Promise<boolean>{
 try{
  await ensureMessengerSafetySchema(db);
  const row=await db.prepare("SELECT 1 AS hasToken FROM fcm_tokens WHERE uid=? LIMIT 1").bind(uid).first<any>();
  return Boolean(row?.hasToken);
 }catch{return false;}
}
async function sendPushToUser(env:Env,uid:string,payload:any):Promise<boolean>{
 let delivered=false;
 let fcmOk=false;
 let hasFcm=false;
 try{
  hasFcm=await hasActiveFcmTokens(env.DB,uid);
  if(hasFcm)fcmOk=await sendFcmToUser(env,uid,payload);
 }catch{}
 if(fcmOk)delivered=true;
 // Skip duplicate Web Push for APK users who already receive native Android FCM notifications.
 if(!hasFcm&&env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY){
  await ensurePushTable(env.DB);
  const rows=await env.DB.prepare("SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE uid=?").bind(uid).all<any>();
  for(const sub of rows.results||[]){try{const ok=await sendWebPush(sub,payload,env);if(!ok)await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint=? AND uid=?").bind(sub.endpoint,uid).run();else delivered=true;}catch{continue;}}
 }
 return delivered;
}
type LivePresenceSummary={online:boolean;tabCount:number;visible:boolean;inCall:boolean;callPeerUid?:string;inGame:boolean;activeView:string;activeTargetId:string;visibleChats:string[];visibleGroups:string[];lastSeenAt:number};
const EMPTY_PRESENCE:LivePresenceSummary={online:false,tabCount:0,visible:false,inCall:false,callPeerUid:"",inGame:false,activeView:"none",activeTargetId:"",visibleChats:[],visibleGroups:[],lastSeenAt:0};
async function queryUserPresence(env:Env,uid:string):Promise<LivePresenceSummary>{
 if(!uid)return EMPTY_PRESENCE;
 try{
  const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("presence:"+uid));
  const res=await stub.fetch("https://room.internal/presence/status");
  if(!res.ok)return EMPTY_PRESENCE;
  return await res.json() as LivePresenceSummary;
 }catch{return EMPTY_PRESENCE;}
}
async function pushPresenceEvent(env:Env,uid:string,event:Record<string,unknown>):Promise<boolean>{
 if(!uid)return false;
 try{
  const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("presence:"+uid));
  const res=await stub.fetch("https://room.internal/presence/push",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});
  if(!res.ok)return false;
  const data=await res.json().catch(()=>({})) as any;
  return Number(data?.delivered||0)>0;
 }catch{return false;}
}
const SILENT_CHAT_INVITE_TYPES="'CALL_LOG','INGAME','REJECT','TIMEOUT','PLAYED','EXIT_REQ','PAUSE','DISMISS','CANCEL_EXIT','REOPEN_REQ','REOPEN','REOPEN_REJECT','REOPEN_TIMEOUT'";
async function getUnreadChatCount(db:D1Database,chatId:string,uid:string):Promise<number>{
 try{
  await ensureChatHides(db);
  const row=await db.prepare(`SELECT ((SELECT COUNT(*) FROM chat_messages cm WHERE cm.chat_id=? AND cm.sender_uid<>? AND COALESCE(cm.invite_game_type,'') NOT IN (${SILENT_CHAT_INVITE_TYPES}) AND cm.created_at>MAX(COALESCE(cr.last_read_at,0),COALESCE(ch.hidden_before,0)))+(SELECT COUNT(*) FROM private_chat_objects pco WHERE pco.chat_id=? AND pco.recipient_uid=? AND pco.recipient_ack=0 AND pco.created_at>MAX(COALESCE(cr.last_read_at,0),COALESCE(ch.hidden_before,0)))) AS unreadCount FROM chats c LEFT JOIN chat_reads cr ON cr.chat_id=c.id AND cr.uid=? LEFT JOIN chat_hides ch ON ch.chat_id=c.id AND ch.uid=? WHERE c.id=?`).bind(chatId,uid,chatId,uid,uid,uid,chatId).first<any>();
  return Math.max(0,Number(row?.unreadCount||0));
 }catch{return 1;}
}
async function notifyCollapsedChatPush(env:Env,input:{recipientUid:string;chatId:string;senderUid:string;senderName:string;preview:string;kind?:"text"|"file"|"voice"|"location"}):Promise<void>{
 const pres=await queryUserPresence(env,input.recipientUid);
 await pushPresenceEvent(env,input.recipientUid,{type:"chat:unread-bump",chatId:input.chatId,senderUid:input.senderUid,at:Date.now()}).catch(()=>{});
 if(pres.visible&&pres.visibleChats.includes(input.chatId))return;
 const unread=Math.max(1,await getUnreadChatCount(env.DB,input.chatId,input.recipientUid));
 const tag="chat-"+input.chatId;
 const url="/?openChat="+encodeURIComponent(input.chatId);
 // Never expose private message text, attachment names, or sender identity on a locked screen.
 const data={type:"chat_message",chatId:input.chatId,actorUid:input.senderUid,unreadCount:String(unread)};
 const body=unread>1?`तपाईंलाई ${unread} नयाँ सन्देश आएका छन्।`:"तपाईंलाई नयाँ सन्देश आएको छ।";
 const payload={title:"G CHAUTARI",body,tag,url,data};
 let hasFcm=false;
 try{
  hasFcm=await hasActiveFcmTokens(env.DB,input.recipientUid);
  if(hasFcm)await sendFcmToUser(env,input.recipientUid,payload);
 }catch{}
 if(!hasFcm&&env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY){
  await ensurePushTable(env.DB);
  const rows=await env.DB.prepare("SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE uid=?").bind(input.recipientUid).all<any>();
  for(const sub of rows.results||[]){try{const ok=await sendWebPush(sub,payload,env);if(!ok)await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint=? AND uid=?").bind(sub.endpoint,input.recipientUid).run();}catch{continue;}}
 }
}
async function dismissChatPushNotifications(env:Env,uid:string,chatId:string):Promise<void>{
 await Promise.allSettled([
  pushPresenceEvent(env,uid,{type:"push:dismiss",chatId}),
  sendFcmToUser(env,uid,{data:{type:"dismiss_chat_push",chatId}})
 ]);
}
async function notifyIncomingCall(env:Env,uid:string,event:any,chatId:string):Promise<boolean>{return sendPushToUser(env,uid,{title:"G CHAUTARI · "+(event.mode==="video"?"भिडियो कल":"आवाज कल"),body:(event.fromName||"साथी")+" बाट कल आउँदैछ।",tag:"call-"+event.callId,url:"/?incomingCall="+encodeURIComponent(chatId)+"&callId="+encodeURIComponent(event.callId),data:{type:"incoming_call",chatId:String(chatId),callId:String(event.callId||""),mode:String(event.mode||"audio"),fromName:String(event.fromName||"साथी"),actorUid:String(event.fromUid||""),callerUid:String(event.fromUid||""),sentAt:String(Date.now())}});}
async function notifyCallEndedFcm(env:Env,uid:string,callId:string,chatId:string,reason:string):Promise<void>{await sendPushToUser(env,uid,{tag:"call-"+String(callId||""),data:{type:"call_ended",callId:String(callId||""),chatId:String(chatId||""),reason:String(reason||"ended"),sentAt:String(Date.now())}});}
async function sendResendOtpEmail(env:Env,toEmail:string,code:string){
 if(!env.RESEND_API_KEY)return false;
 const from=env.EMAIL_FROM||"G CHAUTARI <no-reply@khelghar.app>";
 const res=await fetch("https://api.resend.com/emails",{
  method:"POST",
  headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},
  body:JSON.stringify({from,to:[toEmail],subject:"G CHAUTARI · Password Reset Code",html:`<div style="font-family:sans-serif;padding:16px"><h2>G CHAUTARI पासवर्ड रिसेट कोड</h2><p>तपाईंको पासवर्ड रिसेट गर्न तलको ६ अंकको कोड प्रयोग गर्नुहोस् (१५ मिनेटभित्र मान्य):</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>यदि तपाईंले यो अनुरोध नगर्नुभएको भए यो इमेल बेवास्ता गर्नुहोस्।</p></div>`})
 });
 return res.ok;
}


let notificationsChecked=false;
async function sendRegistrationOtpEmail(env:Env,toEmail:string,code:string){
 if(!env.RESEND_API_KEY)return false;
 const from=env.EMAIL_FROM||"G CHAUTARI <no-reply@khelghar.app>";
 const res=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from,to:[toEmail],subject:"G CHAUTARI · Email Verification Code",html:`<div style="font-family:sans-serif;padding:16px"><h2>G CHAUTARI Email प्रमाणिकरण</h2><p>खाता खोल्न तलको ६ अंकको कोड प्रयोग गर्नुहोस्। यो कोड १५ मिनेटभित्र मात्र मान्य छ।</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>यदि तपाईंले खाता खोल्ने अनुरोध गर्नुभएको होइन भने यो इमेल बेवास्ता गर्नुहोस्।</p></div>`})});
 return res.ok;
}
async function ensureNotificationsTable(db:D1Database){if(notificationsChecked)return;await db.prepare("CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, uid TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, actor_uid TEXT, actor_name TEXT, target_id TEXT, action_data TEXT NOT NULL DEFAULT '{}', dedupe_key TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER, acted_at INTEGER, UNIQUE(uid,dedupe_key))").run();await db.prepare("CREATE INDEX IF NOT EXISTS notifications_uid_created_idx ON notifications(uid,created_at DESC)").run();notificationsChecked=true;}
async function addNotification(db:D1Database,input:{uid:string;type:string;title:string;body:string;actorUid?:string;actorName?:string;targetId?:string;actionData?:unknown;dedupeKey:string},env?:Env):Promise<boolean>{await ensureNotificationsTable(db);const result=await db.prepare("INSERT OR IGNORE INTO notifications(id,uid,type,title,body,actor_uid,actor_name,target_id,action_data,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),input.uid,input.type,input.title.slice(0,100),input.body.slice(0,240),input.actorUid||null,input.actorName||null,input.targetId||null,JSON.stringify(input.actionData||{}),input.dedupeKey,Date.now()).run();const inserted=Number((result as any).meta?.changes||0)>0;if(inserted&&env){await pushPresenceEvent(env,input.uid,{type:"notifications:refresh",notificationType:input.type,at:Date.now()}).catch(()=>{});}return inserted;}
async function ensureChatHides(db:D1Database){
 if(chatHidesChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS chat_hides (chat_id TEXT NOT NULL, uid TEXT NOT NULL, hidden_before INTEGER NOT NULL, PRIMARY KEY(chat_id,uid))").run();
 chatHidesChecked=true;
}
const cookie=(value:string,maxAge:number)=>`khel_session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
async function digest(value:string){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function derive(password:string,salt:Uint8Array){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const saltBuffer=new Uint8Array(salt.byteLength);saltBuffer.set(salt);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:saltBuffer.buffer,iterations:20000,hash:"SHA-256"},key,256);return btoa(String.fromCharCode(...new Uint8Array(bits)));}
const PASSWORD_HASH_PREFIX="pbkdf2-sha256$210000$";
async function derivePassword(password:string,salt:Uint8Array){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const saltBuffer=new Uint8Array(salt.byteLength);saltBuffer.set(salt);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:saltBuffer.buffer,iterations:210000,hash:"SHA-256"},key,256);return PASSWORD_HASH_PREFIX+btoa(String.fromCharCode(...new Uint8Array(bits)));}
async function verifyPassword(password:string,salt:Uint8Array,stored:string){if(stored.startsWith(PASSWORD_HASH_PREFIX))return (await derivePassword(password,salt))===stored;return (await derive(password,salt))===stored;}
function b64(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes));}
const LEGAL_VERSION="2026-12-05";
let complianceChecked=false;
async function ensureCompliance(env:Env){if(complianceChecked)return;await env.DB.prepare("CREATE TABLE IF NOT EXISTS app_migrations (migration_key TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();for(const sql of ["ALTER TABLE users ADD COLUMN date_of_birth TEXT","ALTER TABLE users ADD COLUMN terms_version TEXT","ALTER TABLE users ADD COLUMN terms_accepted_at INTEGER"]){try{await env.DB.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}const inserted=await env.DB.prepare("INSERT OR IGNORE INTO app_migrations(migration_key,applied_at) VALUES(?,?) RETURNING migration_key").bind("force_logout_legal_2026_12_05",Date.now()).first<any>();if(inserted?.migration_key){await env.DB.prepare("DELETE FROM sessions").run();}complianceChecked=true;}
function validAdultDob(s:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+"T00:00:00Z");if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==s)return false;const n=new Date();let a=n.getUTCFullYear()-d.getUTCFullYear();if(n.getUTCMonth()<d.getUTCMonth()||(n.getUTCMonth()===d.getUTCMonth()&&n.getUTCDate()<d.getUTCDate()))a--;return a>=18&&d.getTime()<=Date.now();}
let wsTicketsChecked=false;
async function ensureWsTicketsTable(db:D1Database){
 if(wsTicketsChecked)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS ws_tickets (ticket_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, session_id_hash TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL)").run();
 try{await db.prepare("ALTER TABLE ws_tickets ADD COLUMN session_id_hash TEXT NOT NULL DEFAULT ''").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
 wsTicketsChecked=true;
}
const ADMIN_EMAIL="koiralagopalpd@gmail.com";
const isAdminUser=(u:any)=>String(u?.email||"").trim().toLowerCase()===ADMIN_EMAIL;
type AppFeatures={
 maintenanceMode:boolean;maintenanceMessage:string;minApkVersionCode:number;
 callsEnabled:boolean;videoCallsEnabled:boolean;screenShareEnabled:boolean;
 locationShareEnabled:boolean;scheduledMessagesEnabled:boolean;
 gAiEnabled:boolean;gAiVoiceEnabled:boolean;defaultAiVoiceDailyLimit:number;gamesEnabled:boolean;registrationEnabled:boolean;
 defaultMaxGroupsPerUser:number;dailyWallpaperLimit:number;
};
const DEFAULT_FEATURES:AppFeatures={
 maintenanceMode:false,maintenanceMessage:"एप मर्मत कार्य हुँदैछ। कृपया केही समयपछि फेरि खोल्नुहोस्।",minApkVersionCode:0,
 callsEnabled:true,videoCallsEnabled:true,screenShareEnabled:true,
 locationShareEnabled:true,scheduledMessagesEnabled:true,
 gAiEnabled:true,gAiVoiceEnabled:true,defaultAiVoiceDailyLimit:15,gamesEnabled:true,registrationEnabled:true,
 defaultMaxGroupsPerUser:1,dailyWallpaperLimit:5
};
const DEFAULT_WALLPAPERS=[
 {id:"wp-emerald-night",name:"हरियो चौतारी (Default)",bgCss:"radial-gradient(circle at top right, rgba(16,185,129,0.22), transparent 55%), linear-gradient(180deg, #0E141B 0%, #091118 100%)",accentColor:"#10B981",bubbleMe:"#0B5D4E",bubblePeer:"#1B2532",sortOrder:1},
 {id:"wp-himal-dawn",name:"हिमाल बिहानी",bgCss:"radial-gradient(circle at 20% 10%, rgba(56,189,248,0.25), transparent 50%), radial-gradient(circle at 80% 90%, rgba(16,185,129,0.18), transparent 55%), linear-gradient(180deg, #0D1B2A 0%, #10253A 100%)",accentColor:"#38BDF8",bubbleMe:"#0C4A6E",bubblePeer:"#182635",sortOrder:2},
 {id:"wp-royal-dusk",name:"सन्ध्या सुनौलो",bgCss:"radial-gradient(circle at top left, rgba(245,158,11,0.20), transparent 55%), linear-gradient(180deg, #19131C 0%, #0F141D 100%)",accentColor:"#F59E0B",bubbleMe:"#78350F",bubblePeer:"#221C2A",sortOrder:3},
 {id:"wp-midnight-violet",name:"नक्षत्र रात",bgCss:"radial-gradient(circle at 85% 15%, rgba(139,92,246,0.24), transparent 50%), linear-gradient(180deg, #101223 0%, #090C14 100%)",accentColor:"#8B5CF6",bubbleMe:"#4C1D95",bubblePeer:"#1B1F34",sortOrder:4}
];
let superSchemaChecked=false;
async function ensureSuperFeaturesSchema(db:D1Database){
 if(superSchemaChecked)return;
 for(const sql of [
  "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'",
  "ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN remote_help_allowed INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN ai_voice_allowed INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN ai_voice_daily_limit INTEGER NOT NULL DEFAULT 15",
  "ALTER TABLE users ADD COLUMN selected_wallpaper_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN birthday TEXT NOT NULL DEFAULT ''"
 ]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 await db.prepare("UPDATE users SET role='admin',ai_voice_allowed=1,is_banned=0 WHERE lower(email)=? AND role<>'admin'").bind(ADMIN_EMAIL).run().catch(()=>{});
 await db.prepare("CREATE TABLE IF NOT EXISTS app_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS wallpapers (id TEXT PRIMARY KEY, name TEXT NOT NULL, image_key TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', bg_css TEXT NOT NULL DEFAULT '', accent_color TEXT NOT NULL DEFAULT '#10B981', bubble_me TEXT NOT NULL DEFAULT '#0B5D4E', bubble_peer TEXT NOT NULL DEFAULT '#1B2532', is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS wallpapers_active_sort_idx ON wallpapers(is_active,sort_order,created_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS saved_messages (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, chat_id TEXT NOT NULL DEFAULT '', source_sender_name TEXT NOT NULL DEFAULT '', content TEXT NOT NULL, payload_kind TEXT NOT NULL DEFAULT 'text', meta_json TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS saved_messages_uid_idx ON saved_messages(uid,created_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS scheduled_messages (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, recipient_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, chat_id TEXT NOT NULL, text TEXT NOT NULL, e2ee_meta TEXT NOT NULL DEFAULT '', e2ee_ciphertext TEXT NOT NULL DEFAULT '', send_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', error_msg TEXT NOT NULL DEFAULT '', sent_at INTEGER, created_at INTEGER NOT NULL)").run();
 for(const sql of [
  "ALTER TABLE scheduled_messages ADD COLUMN e2ee_meta TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE scheduled_messages ADD COLUMN e2ee_ciphertext TEXT NOT NULL DEFAULT ''"
 ]){try{await db.prepare(sql).run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}}
 await db.prepare("CREATE INDEX IF NOT EXISTS scheduled_messages_due_idx ON scheduled_messages(status,send_at)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS friend_events (id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, friend_uid TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, event_type TEXT NOT NULL DEFAULT 'birthday', event_date TEXT NOT NULL, remind_at INTEGER NOT NULL, repeat_yearly INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', notified_at INTEGER, created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS friend_events_due_idx ON friend_events(notified_at,remind_at)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS live_locations (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, lat REAL NOT NULL, lng REAL NOT NULL, accuracy REAL NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT '', is_live INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL DEFAULT 0, stopped_at INTEGER, updated_at INTEGER NOT NULL, created_at INTEGER NOT NULL)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS live_locations_chat_idx ON live_locations(chat_id,updated_at DESC)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS user_room_wallpapers (uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, room_key TEXT NOT NULL, wallpaper_id TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (uid, room_key))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS user_room_wallpapers_wp_idx ON user_room_wallpapers(wallpaper_id)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS wallpaper_daily_usage (uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, usage_date TEXT NOT NULL, change_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (uid, usage_date))").run();
 const existingWp=await db.prepare("SELECT COUNT(*) AS c FROM wallpapers").first<any>();
 if(Number(existingWp?.c||0)===0){
  const now=Date.now();
  for(const wp of DEFAULT_WALLPAPERS){
   await db.prepare("INSERT OR IGNORE INTO wallpapers(id,name,bg_css,accent_color,bubble_me,bubble_peer,is_active,sort_order,created_by,created_at) VALUES(?,?,?,?,?,?,1,?,?,?)").bind(wp.id,wp.name,wp.bgCss,wp.accentColor,wp.bubbleMe,wp.bubblePeer,wp.sortOrder,ADMIN_EMAIL,now).run();
  }
 }
 const existingFeatures=await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='features'").first<any>();
 if(!existingFeatures){
  await db.prepare("INSERT OR IGNORE INTO app_settings(setting_key,setting_value,updated_at) VALUES('features',?,?)").bind(JSON.stringify(DEFAULT_FEATURES),Date.now()).run();
 }
 const existingSecret=await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='scheduler_secret'").first<any>();
 if(!existingSecret){
  await db.prepare("INSERT OR IGNORE INTO app_settings(setting_key,setting_value,updated_at) VALUES('scheduler_secret',?,?)").bind(b64urlEncode(crypto.getRandomValues(new Uint8Array(24))),Date.now()).run();
 }
 superSchemaChecked=true;
}
async function getAppFeatures(db:D1Database):Promise<AppFeatures>{
 await ensureSuperFeaturesSchema(db);
 const row=await db.prepare("SELECT setting_value AS val FROM app_settings WHERE setting_key='features'").first<any>();
 if(!row?.val)return{...DEFAULT_FEATURES};
 try{return{...DEFAULT_FEATURES,...JSON.parse(String(row.val))};}catch{return{...DEFAULT_FEATURES};}
}
function getNepalDateKey(now=Date.now()){
 return new Date(now+20700000).toISOString().slice(0,10);
}
async function getUserWallpaperState(db:D1Database,uid:string,dailyLimitRaw:number){
 const dailyLimit=Math.max(0,Math.min(50,Math.round(Number(dailyLimitRaw??DEFAULT_FEATURES.dailyWallpaperLimit))));
 const todayKey=getNepalDateKey();
 const [roomRows,usageRow]=await Promise.all([
  db.prepare("SELECT room_key AS roomKey,wallpaper_id AS wallpaperId FROM user_room_wallpapers WHERE uid=?").bind(uid).all<any>(),
  db.prepare("SELECT change_count AS changeCount FROM wallpaper_daily_usage WHERE uid=? AND usage_date=?").bind(uid,todayKey).first<any>()
 ]);
 const roomWallpapers:Record<string,string>={};
 for(const r of roomRows.results||[]){
  if(r?.roomKey&&r?.wallpaperId)roomWallpapers[String(r.roomKey)]=String(r.wallpaperId);
 }
 const usedToday=Number(usageRow?.changeCount||0);
 const remainingToday=Math.max(0,dailyLimit-usedToday);
 return{todayKey,roomWallpapers,wallpaperQuota:{dailyLimit,usedToday,remainingToday}};
}
function groupGameTitleNe(gameType:string){
 if(gameType==="pasa_ludo")return "लुडो";
 if(gameType==="snake_ladder")return "सर्प र सिँढी";
 if(gameType==="bagh_chal")return "बाघचाल";
 if(gameType==="carrom")return "क्याराम";
 if(gameType==="tayal_chal")return "टायलचाल";
 if(gameType==="call_break")return "कॉल ब्रेक";
 if(gameType==="quiz")return "हाजिरी जवाफ";
 if(gameType==="twenty_nine")return "२९ तास";
 if(gameType==="checkers")return "चेकर्स";
 if(gameType==="akshar_khel")return "अक्षर खेल";
 if(gameType==="hisab_daud")return "हिसाब दौड";
 if(gameType==="nepal_khoj")return "नेपाल खोज";
 return gameType||"खेल";
}
function isValidGroupGamePlayerCount(gameType:string,count:number){
 if(["bagh_chal","tayal_chal","snake_ladder","checkers","akshar_khel","hisab_daud","nepal_khoj"].includes(gameType))return count===2;
 if(gameType==="carrom")return count===2||count===4;
 if(gameType==="call_break"||gameType==="twenty_nine")return count===4;
 if(gameType==="quiz")return count>=2&&count<=4;
 return count>=2&&count<=4;
}
async function broadcastGroupEvent(env:Env,groupId:string,event:Record<string,unknown>){
 try{
  const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("group:"+groupId));
  await hub.fetch("https://room.internal/group/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});
 }catch{}
}
async function postGroupSystemMessage(env:Env,groupId:string,text:string,dedupeId?:string){
 const clean=String(text||"").trim().slice(0,400);
 if(!clean)return null;
 await ensureGroupRoomsSchema(env.DB);
 const msg={id:dedupeId||crypto.randomUUID(),groupId,senderUid:"system",senderName:"चौतारी सूचना",text:clean,kind:"system",createdAt:Date.now()};
 const res=await env.DB.prepare("INSERT OR IGNORE INTO group_room_messages(id,group_id,sender_uid,sender_name,text,kind,created_at) VALUES(?,?,?,?,?,?,?)").bind(msg.id,groupId,msg.senderUid,msg.senderName,msg.text,msg.kind,msg.createdAt).run();
 if(Number((res as any)?.meta?.changes||0)===0)return null;
 await env.DB.prepare("UPDATE group_rooms SET updated_at=? WHERE id=?").bind(msg.createdAt,groupId).run();
 await broadcastGroupEvent(env,groupId,{type:"group:chat",message:msg});
 return msg;
}
 async function getGroupOnlineUids(env:Env,groupId:string):Promise<string[]>{
  try{
   const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("group:"+groupId));
   const res=await hub.fetch("https://room.internal/group/online");
   const data=await res.json().catch(()=>null) as any;
   return Array.isArray(data?.onlineUids)?data.onlineUids.map((x:any)=>String(x)):[];
  }catch{return[];}
 }
 const ALLOWED_GROUP_REACTIONS=new Set(["❤️","🔥","😂","👍","🙏"]);
 async function deleteGroupMediaKeys(env:Env,keys:string[]){
  if(!env.CHAT_MEDIA||!keys.length)return;
  for(const k of keys){
   if(k)await env.CHAT_MEDIA.delete(k).catch(()=>{});
  }
 }
 async function loadLiveGroupSnapshot(env:Env,groupId:string,forUid?:string){
  await ensureGroupRoomsSchema(env.DB);
  await ensureE2eeSchema(env.DB);
  const room=await env.DB.prepare("SELECT id,name,host_uid AS hostUid,max_members AS maxMembers,active_game_room_id AS activeGameRoomId,COALESCE(key_version,1) AS keyVersion,created_at AS createdAt,updated_at AS updatedAt FROM group_rooms WHERE id=?").bind(groupId).first<any>();
  if(!room)return null;
  const [membersRes,invitesRes,msgsRes,reactionsRes,onlineUids,myKeysRes]=await Promise.all([
   env.DB.prepare("SELECT gm.uid,gm.role,COALESCE(gm.is_cohost,0) AS isCohost,gm.mic_on AS micOn,gm.joined_at AS joinedAt,u.username,u.display_name AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl,u.updated_at AS lastSeenAt,ek.public_jwk AS e2eePublicJwk,ek.fingerprint AS e2eeFingerprint FROM group_room_members gm JOIN users u ON u.uid=gm.uid LEFT JOIN user_e2ee_keys ek ON ek.uid=gm.uid WHERE gm.group_id=? ORDER BY CASE WHEN gm.role='host' THEN 0 WHEN COALESCE(gm.is_cohost,0)=1 THEN 1 ELSE 2 END,gm.joined_at ASC").bind(groupId).all<any>(),
   env.DB.prepare("SELECT gi.id,gi.group_id AS groupId,gi.from_uid AS fromUid,gi.to_uid AS toUid,gi.status,gi.expires_at AS expiresAt,gi.created_at AS createdAt,u.username AS toUsername,u.display_name AS toDisplayName,u.avatar_color AS toAvatarColor,u.avatar_url AS toAvatarUrl FROM group_room_invites gi JOIN users u ON u.uid=gi.to_uid WHERE gi.group_id=? AND gi.status='pending' AND gi.expires_at>? ORDER BY gi.created_at ASC").bind(groupId,Date.now()).all<any>(),
   env.DB.prepare("SELECT id,group_id AS groupId,sender_uid AS senderUid,sender_name AS senderName,text,kind,media_key AS mediaKey,created_at AS createdAt FROM group_room_messages WHERE group_id=? ORDER BY created_at DESC LIMIT 80").bind(groupId).all<any>(),
   env.DB.prepare("SELECT msg_id AS msgId,uid,emoji FROM group_room_reactions WHERE group_id=?").bind(groupId).all<any>(),
   getGroupOnlineUids(env,groupId),
   forUid?env.DB.prepare("SELECT key_version AS keyVersion,sender_uid AS senderUid,sender_public_jwk AS senderPublicJwk,wrapped_key AS wrappedKey,iv FROM group_room_keys WHERE group_id=? AND target_uid=? ORDER BY key_version ASC").bind(groupId,forUid).all<any>():Promise.resolve({results:[]})
  ]);
  let activeGameRoom:any=null;
  if(room.activeGameRoomId){
   try{
    const doResp=await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(room.activeGameRoomId)).fetch("https://room.internal/state").then(r=>r.json() as any);
    if(doResp?.room)activeGameRoom=doResp.room;
   }catch{}
   if(!activeGameRoom){
    const grRow=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(room.activeGameRoomId).first<any>();
    if(grRow?.data){try{activeGameRoom=JSON.parse(grRow.data);}catch{}}
   }
   const ctrlPhase=activeGameRoom?.gameState?._roomControl?.phase;
   const waitExp=Number(activeGameRoom?.gameState?._waitingExpiresAt||0);
   const waitHardExpired=Boolean(activeGameRoom?.status==="waiting"&&waitExp>0&&((Date.now()>waitExp&&(activeGameRoom.players?.length||0)<Number(activeGameRoom.maxPlayers||2)&&!isValidGroupGamePlayerCount(String(activeGameRoom.gameType||""),Number(activeGameRoom.players?.length||0)))||Date.now()>waitExp+45_000));
   if(!activeGameRoom||activeGameRoom.status==="finished"||ctrlPhase==="dismissed"||waitHardExpired){
    if(waitHardExpired&&room.activeGameRoomId){
     await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(room.activeGameRoomId)).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
     await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(room.activeGameRoomId).run().catch(()=>{});
     await postGroupSystemMessage(env,groupId,"⌛ खेल निमन्त्रणाको समय सकिएकाले रद्द भयो।","sys_exp_"+String(room.activeGameRoomId));
    }
    await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='' WHERE id=? AND active_game_room_id=?").bind(groupId,room.activeGameRoomId).run();
    room.activeGameRoomId="";
    activeGameRoom=null;
   }
  }
  return{
   room:{...room,maxMembers:0,keyVersion:Number(room.keyVersion||1)},
   members:(membersRes.results||[]).map((m:any)=>{
    let parsedJwk:any=null;
    try{if(m.e2eePublicJwk)parsedJwk=validateEcPublicJwk(JSON.parse(String(m.e2eePublicJwk)));}catch{parsedJwk=null;}
    const effectiveRole=m.role==="host"?"host":Number(m.isCohost||0)===1?"cohost":"member";
    return{...m,role:effectiveRole,micOn:Number(m.micOn||0)===1,e2eePublicJwk:parsedJwk};
   }),
   invites:invitesRes.results||[],
   messages:(msgsRes.results||[]).reverse(),
   reactions:(reactionsRes.results||[]).map((r:any)=>({msgId:String(r.msgId),uid:String(r.uid),emoji:String(r.emoji)})),
   activeGameRoom,
   onlineUids,
   ...(forUid?{groupKeys:(myKeysRes.results||[]).map((k:any)=>{
    let spk:any=null;
    try{spk=validateEcPublicJwk(JSON.parse(String(k.senderPublicJwk||"{}")));}catch{spk=null;}
    return{keyVersion:Number(k.keyVersion||1),senderUid:String(k.senderUid||""),senderPublicJwk:spk,wrappedKey:String(k.wrappedKey||""),iv:String(k.iv||"")};
   }).filter((k:any)=>k.senderPublicJwk&&k.wrappedKey&&k.iv)}:{})
  };
 }
async function startGroupGameRoomServerSide(env:Env,groupId:string,activeRoom:any,members:any[],customBoard?:any){
 const now=Date.now();
 const players:any[]=(Array.isArray(activeRoom.players)?activeRoom.players:[]).map((p:any,i:number)=>({...p,seatIndex:i}));
 const playerUids=players.map((p:any)=>String(p.uid));
 const memberUids=(Array.isArray(members)?members:[]).map((m:any)=>String(m.uid));
 const spectatorUids=memberUids.filter(u=>!playerUids.includes(u));
 const baseBoard=customBoard&&typeof customBoard==="object"&&JSON.stringify(customBoard).length<=90000
  ? customBoard
  : activeRoom.gameState;
 const gs:any={
  ...(baseBoard||{}),
  _groupId:groupId,
  _invitedUids:Array.isArray(activeRoom.gameState?._invitedUids)?activeRoom.gameState._invitedUids:playerUids,
  _declinedUids:Array.isArray(activeRoom.gameState?._declinedUids)?activeRoom.gameState._declinedUids:[],
  _forfeitedUids:[],
  _forfeitedSeats:[],
  _spectatorUids:spectatorUids,
  _roomControl:{phase:"active"}
 };
 if(activeRoom.gameType==="tayal_chal"){
  gs.turnSeat=0;
  gs.turnEndsAtMs=now+15000;
  gs.lastAction="start";
  gs.lastActionAtMs=now;
 }
 if(activeRoom.gameType==="quiz"){
  gs.questionStartedAtMs=now;
  gs.revealEndsAtMs=0;
  gs.lastAction="start";
 }
 const initialTurnSeat=typeof gs?.turnSeat==="number"&&Number.isInteger(gs.turnSeat)&&gs.turnSeat>=0&&gs.turnSeat<players.length?gs.turnSeat:0;
 const nextRoom={
  ...activeRoom,
  status:"playing",
  maxPlayers:players.length,
  players,
  playerUids,
  currentTurnSeat:initialTurnSeat,
  moveCount:Number(activeRoom.moveCount||0)+1,
  gameState:gs,
  updatedAt:now
 };
 const gameStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeRoom.id));
 await gameStub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:nextRoom})});
 await env.DB.prepare("UPDATE game_rooms SET data=?,status=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),"playing",now,activeRoom.id).run();
 await postGroupSystemMessage(env,groupId,`▶️ ${groupGameTitleNe(activeRoom.gameType)} सुरु भयो (${players.map((p:any)=>p.displayName).join(", ")})!`);
 const snapAfter=await loadLiveGroupSnapshot(env,groupId);
 if(snapAfter)await broadcastGroupEvent(env,groupId,{type:"group:state",...snapAfter,startedGameRoom:nextRoom});
 return{room:nextRoom,group:snapAfter};
}
async function handleGroupGameTerminalSync(env:Env,room:any,reason:"finished"|"dismissed"|"deleted"){
 const groupId=String(room?.gameState?._groupId||"");
 if(!groupId||!room?.id)return;
 await ensureGroupRoomsSchema(env.DB);
 await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='',updated_at=? WHERE id=? AND active_game_room_id=?").bind(Date.now(),groupId,room.id).run();
 if(reason==="finished"&&room.winnerName){
  await postGroupSystemMessage(env,groupId,`🏆 ${room.winnerName} ले ${groupGameTitleNe(String(room.gameType||""))} जित्नुभयो!`,"sys_fin_"+String(room.id));
 }
 const snap=await loadLiveGroupSnapshot(env,groupId);
 if(snap)await broadcastGroupEvent(env,groupId,{type:"group:state",...snap});
}
async function handleMemberLeftGroupGame(env:Env,groupId:string,uid:string,actorName:string){
 await ensureGroupRoomsSchema(env.DB);
 const grp=await env.DB.prepare("SELECT active_game_room_id AS activeGameRoomId FROM group_rooms WHERE id=?").bind(groupId).first<any>();
 const activeId=String(grp?.activeGameRoomId||"");
 if(!activeId)return;
 const gameHub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId));
 const res=await gameHub.fetch("https://room.internal/group-forfeit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid,displayName:actorName})});
 const data=await res.json().catch(()=>null) as any;
 const updated=data?.room;
 if(updated){
  const now=Date.now();
  const gs={...(updated.gameState||{})};
  if(Array.isArray(gs._spectatorUids)){
   gs._spectatorUids=gs._spectatorUids.filter((x:string)=>x!==uid);
   updated.gameState=gs;
   await gameHub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:updated})});
  }
  await env.DB.prepare("UPDATE game_rooms SET data=?,status=?,updated_at=? WHERE id=?").bind(JSON.stringify(updated),updated.status,now,activeId).run();
  if(updated.status==="finished"){
   await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='',updated_at=? WHERE id=? AND active_game_room_id=?").bind(now,groupId,activeId).run();
   await postGroupSystemMessage(env,groupId,`🏳️ ${actorName} बाहिरिनुभएकाले — 🏆 ${updated.winnerName||"विजेता"} विजयी!`,"sys_fin_"+activeId);
  }else if(!data?.wasSpectator&&updated.status==="playing"){
   await postGroupSystemMessage(env,groupId,`🏳️ ${actorName} खेलबाट बाहिरिनुभयो — बाँकी खेलाडीले खेल जारी राख्नुभएको छ।`);
  }
 }
}
async function getSchedulerSecret(db:D1Database):Promise<string>{
 await ensureSuperFeaturesSchema(db);
 const row=await db.prepare("SELECT setting_value AS val FROM app_settings WHERE setting_key='scheduler_secret'").first<any>();
 return String(row?.val||"");
}
async function getNextSchedulerDueAt(db:D1Database):Promise<number|null>{
 const [m,e]=await Promise.all([
  db.prepare("SELECT MIN(send_at) AS nextAt FROM scheduled_messages WHERE status='pending'").first<any>(),
  db.prepare("SELECT MIN(remind_at) AS nextAt FROM friend_events WHERE notified_at IS NULL").first<any>()
 ]);
 const candidates=[Number(m?.nextAt||0),Number(e?.nextAt||0)].filter(x=>Number.isFinite(x)&&x>0);
 return candidates.length?Math.min(...candidates):null;
}
async function armSchedulerAlarm(env:Env,originUrl:string){
 try{
  const [nextRunAtMs,token]=await Promise.all([getNextSchedulerDueAt(env.DB),getSchedulerSecret(env.DB)]);
  if(!nextRunAtMs||!token)return;
  const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("__scheduler__"));
  await stub.fetch("https://room.internal/scheduler/arm",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({runAtMs:nextRunAtMs,dispatchUrl:new URL("/api/scheduler/dispatch",originUrl).toString(),token})});
 }catch{}
}
let lastSchedulerCheckAt=0;
async function processDueScheduledJobs(env:Env):Promise<{sentCount:number;remindedCount:number;nextRunAtMs:number|null}>{
 await ensureSuperFeaturesSchema(env.DB);
 await ensureE2eeSchema(env.DB);
 const features=await getAppFeatures(env.DB);
 const now=Date.now();
 let sentCount=0,remindedCount=0;
 if(features.scheduledMessagesEnabled){
  const dueMsgs=await env.DB.prepare("SELECT id,uid,recipient_uid AS recipientUid,chat_id AS chatId,text,e2ee_meta AS e2eeMeta,e2ee_ciphertext AS e2eeCiphertext,send_at AS sendAt FROM scheduled_messages WHERE status='pending' AND send_at<=? ORDER BY send_at ASC LIMIT 20").bind(now).all<any>();
  for(const job of dueMsgs.results||[]){
   const claimed=await env.DB.prepare("UPDATE scheduled_messages SET status='sending' WHERE id=? AND status='pending' RETURNING id").bind(job.id).first<any>();
   if(!claimed)continue;
   try{
    if(await isBlockedBetween(env.DB,job.uid,job.recipientUid)){
     await env.DB.prepare("UPDATE scheduled_messages SET status='failed',error_msg='ब्लक गरिएको कारण पठाउन मिलेन' WHERE id=?").bind(job.id).run();
     continue;
    }
    const senderRow=await env.DB.prepare("SELECT uid,display_name AS displayName,username,is_banned AS isBanned FROM users WHERE uid=?").bind(job.uid).first<any>();
    const recipRow=await env.DB.prepare("SELECT uid,display_name AS displayName,username,is_banned AS isBanned FROM users WHERE uid=?").bind(job.recipientUid).first<any>();
    if(!senderRow||!recipRow||Number(senderRow.isBanned||0)===1){
     await env.DB.prepare("UPDATE scheduled_messages SET status='failed',error_msg='प्रयोगकर्ता उपलब्ध छैन' WHERE id=?").bind(job.id).run();
     continue;
    }
    const [a,b]=[job.uid,job.recipientUid].sort();
    const chatId=a+"_"+b;
    await env.DB.prepare("INSERT OR IGNORE INTO chats(id,uid_a,uid_b,last_message,last_sender_uid,last_message_at,created_at,updated_at) VALUES(?,?,?,'','',?,?,?)").bind(chatId,a,b,now,now,now).run();
    const msgId=crypto.randomUUID();
    const senderName=String(senderRow.displayName||senderRow.username||"साथी").slice(0,40);
    const e2eeMetaStr=String(job.e2eeMeta||"").trim();
    const e2eeCipherStr=String(job.e2eeCiphertext||"").trim();
    if(e2eeMetaStr&&e2eeCipherStr&&env.CHAT_MEDIA){
     const cipherBytes=b64urlDecode(e2eeCipherStr);
     const objKey="private-chat/"+chatId+"/"+msgId;
     await env.CHAT_MEDIA.put(objKey,cipherBytes,{httpMetadata:{contentType:"application/octet-stream"},customMetadata:{chatId,senderUid:job.uid,recipientUid:job.recipientUid}});
     const preview="🔒 गोप्य सन्देश";
     await env.DB.batch([
      env.DB.prepare("INSERT INTO private_chat_objects(id,chat_id,sender_uid,recipient_uid,object_key,content_type,file_name,byte_size,created_at,sender_ack,recipient_ack,reply_to_id,reply_to_text,reply_to_sender,e2ee_meta) VALUES(?,?,?,?,?,'application/octet-stream','',?,?,1,0,'','','',?)").bind(msgId,chatId,job.uid,job.recipientUid,objKey,cipherBytes.byteLength,now,e2eeMetaStr),
      env.DB.prepare("UPDATE chats SET last_message=?,last_sender_uid=?,last_message_at=?,updated_at=? WHERE id=?").bind(preview,job.uid,now,now,chatId),
      env.DB.prepare("UPDATE scheduled_messages SET status='sent',sent_at=?,error_msg='' WHERE id=?").bind(now,job.id)
     ]);
     const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+chatId));
     await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:message",message:{id:msgId,chatId,senderUid:job.uid,senderName,participants:[a,b],text:preview,inviteRoomId:"",inviteGameType:"",createdAt:now,payloadKind:"text",contentType:"text/plain; charset=utf-8"}})}).catch(()=>{});
     await notifyCollapsedChatPush(env,{recipientUid:job.recipientUid,chatId,senderUid:job.uid,senderName,preview,kind:"text"});
    }else{
     const txt=String(job.text||"").trim().slice(0,500);
     if(!txt){
      await env.DB.prepare("UPDATE scheduled_messages SET status='failed',error_msg='खाली सन्देश' WHERE id=?").bind(job.id).run();
      continue;
     }
     await env.DB.batch([
      env.DB.prepare("INSERT INTO chat_messages(id,chat_id,sender_uid,sender_name,text,invite_room_id,invite_game_type,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(msgId,chatId,job.uid,senderName,txt,"","",now),
      env.DB.prepare("UPDATE chats SET last_message=?,last_sender_uid=?,last_message_at=?,updated_at=? WHERE id=?").bind(txt,job.uid,now,now,chatId),
      env.DB.prepare("UPDATE scheduled_messages SET status='sent',sent_at=?,error_msg='' WHERE id=?").bind(now,job.id)
     ]);
     const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+chatId));
     await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:message",message:{id:msgId,senderUid:job.uid,senderName,participants:[a,b],text:txt,inviteRoomId:"",inviteGameType:"",createdAt:now}})}).catch(()=>{});
     await notifyCollapsedChatPush(env,{recipientUid:job.recipientUid,chatId,senderUid:job.uid,senderName,preview:txt.slice(0,120),kind:"text"});
    }
    const recipLabel=String(recipRow.displayName||recipRow.username||"साथी").slice(0,40);
    await addNotification(env.DB,{uid:job.uid,type:"scheduled_sent",title:"नियोजित सन्देश पठाइयो",body:recipLabel+" लाई निर्धारित समयमा सन्देश पठाइयो।",actorUid:job.recipientUid,actorName:recipLabel,targetId:chatId,actionData:{chatId,messageId:msgId},dedupeKey:"sched-sent:"+job.id},env);
    sentCount+=1;
   }catch(e){
    await env.DB.prepare("UPDATE scheduled_messages SET status='failed',error_msg=? WHERE id=?").bind(String(e instanceof Error?e.message:"Send error").slice(0,120),job.id).run().catch(()=>{});
   }
  }
 }
 const dueEvents=await env.DB.prepare("SELECT id,uid,friend_uid AS friendUid,title,event_type AS eventType,event_date AS eventDate,remind_at AS remindAt,repeat_yearly AS repeatYearly,notes FROM friend_events WHERE notified_at IS NULL AND remind_at<=? ORDER BY remind_at ASC LIMIT 20").bind(now).all<any>();
 for(const ev of dueEvents.results||[]){
  try{
   let nextRemindAt:number|null=null;
   if(Number(ev.repeatYearly||0)===1){
    const dt=new Date(Number(ev.remindAt||now));
    dt.setUTCFullYear(dt.getUTCFullYear()+1);
    nextRemindAt=dt.getTime();
    await env.DB.prepare("UPDATE friend_events SET remind_at=?,notified_at=NULL WHERE id=? AND notified_at IS NULL").bind(nextRemindAt,ev.id).run();
   }else{
    await env.DB.prepare("UPDATE friend_events SET notified_at=? WHERE id=? AND notified_at IS NULL").bind(now,ev.id).run();
   }
   const isBday=ev.eventType==="birthday";
   const notifTitle=isBday?"🎂 जन्मदिन रिमाइन्डर":"🔔 कार्यक्रम रिमाइन्डर";
   const notifBody=ev.title+(ev.notes?" · "+ev.notes:"");
   const dedupe="event:"+ev.id+":"+Math.floor(now/60000);
   const added=await addNotification(env.DB,{uid:ev.uid,type:"event_reminder",title:notifTitle,body:notifBody,actorUid:ev.friendUid||undefined,targetId:ev.friendUid||ev.id,actionData:{eventId:ev.id,friendUid:ev.friendUid||""},dedupeKey:dedupe},env);
   // Keep personal event titles and notes out of locked-screen OS push notifications.
   if(added)await sendPushToUser(env,ev.uid,{title:"G CHAUTARI",body:isBday?"आज एउटा जन्मदिनको सम्झना छ।":"तपाईंको एउटा रिमाइन्डर समय भएको छ।",tag:"event-"+ev.id,url:"/",data:{type:"event_reminder",eventId:ev.id}});
   remindedCount+=1;
  }catch{}
 }
 await cleanupTemporaryData(env,false).catch(()=>{});
 const nextRunAtMs=await getNextSchedulerDueAt(env.DB);
 return{sentCount,remindedCount,nextRunAtMs};
}
function formatPublicUser(u:any){
 if(!u)return null;
 return{
  ...u,
  isBanned:Number(u.isBanned||0)===1&&!isAdminUser(u),
  aiVoiceAllowed:isAdminUser(u)||Number(u.aiVoiceAllowed??1)===1,
  aiVoiceDailyLimit:Number.isFinite(Number(u.aiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(u.aiVoiceDailyLimit)))):15,
  selectedWallpaperId:String(u.selectedWallpaperId||""),
  birthday:String(u.birthday||""),
  isAdmin:isAdminUser(u)
 };
}
async function revokeUserWebSockets(env:Env,uid:string,sessionHash?:string){
 if(!uid)return;
 const payload=JSON.stringify({uid,...(sessionHash?{sessionHash}:{}),reason:sessionHash?"logout":"security_revoked"});
 const targets=[
  env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("presence:"+uid)),
  env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+uid))
 ];
 try{
  const grpRows=await env.DB.prepare("SELECT group_id FROM group_room_members WHERE uid=?").bind(uid).all<any>();
  for(const g of grpRows.results||[]){
   if(g?.group_id)targets.push(env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("group:"+g.group_id)));
  }
 }catch{}
 try{
  const chatRows=await env.DB.prepare("SELECT id FROM chats WHERE uid_a=? OR uid_b=?").bind(uid,uid).all<any>();
  for(const c of chatRows.results||[]){
   if(c?.id)targets.push(env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+c.id)));
  }
 }catch{}
 try{
  const rmRows=await env.DB.prepare("SELECT id FROM game_rooms WHERE status IN ('waiting','playing') AND data LIKE ? LIMIT 20").bind("%"+uid+"%").all<any>();
  for(const r of rmRows.results||[]){
   if(r?.id)targets.push(env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(String(r.id))));
  }
 }catch{}
 await Promise.allSettled(targets.map(stub=>stub.fetch("https://room.internal/ws/revoke",{method:"POST",headers:{"content-type":"application/json"},body:payload})));
}
async function getRequestSessionHash(req:Request){
 const cookieToken=req.headers.get("Cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith("khel_session="))?.slice(13);
 const bearer=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 const token=bearer||cookieToken;
 if(!token)return"";
 return digest(token);
}
async function currentUserWithSession(req:Request,env:Env):Promise<{user:any;sessionHash:string}>{
 await ensureMessengerSafetySchema(env.DB);
 await ensureSuperFeaturesSchema(env.DB);
 const userSelect="SELECT u.uid,u.email,u.username,u.username_lower AS usernameLower,u.display_name AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl,u.updated_at AS lastSeenAt,u.total_score AS totalScore,u.wins,u.losses,u.games_played AS gamesPlayed,u.ludo_wins AS ludoWins,u.kaudi_wins AS kaudiWins,u.bagh_chal_wins AS baghChalWins,u.carrom_wins AS carromWins,u.is_public_profile AS isPublicProfile,u.email_verified AS emailVerified,u.date_of_birth AS dateOfBirth,u.terms_version AS termsVersion,u.terms_accepted_at AS termsAcceptedAt,u.role,u.is_banned AS isBanned,u.ai_voice_allowed AS aiVoiceAllowed,u.ai_voice_daily_limit AS aiVoiceDailyLimit,u.selected_wallpaper_id AS selectedWallpaperId,u.birthday FROM ";
 const sessionHash=await getRequestSessionHash(req);
 if(sessionHash){
  const u=formatPublicUser(await env.DB.prepare(userSelect+"sessions s JOIN users u ON u.uid=s.uid WHERE s.id_hash=? AND s.expires_at>?").bind(sessionHash,Date.now()).first<any>());
  return{user:u,sessionHash:u?sessionHash:""};
 }
 if(req.headers.get("Upgrade")==="websocket"){
  const ticket=new URL(req.url).searchParams.get("ticket")||"";
  if(/^[A-Za-z0-9_-]{24,100}$/.test(ticket)){
   await ensureWsTicketsTable(env.DB);
   const consumed=await env.DB.prepare("DELETE FROM ws_tickets WHERE ticket_hash=? AND expires_at>? RETURNING uid,session_id_hash AS sessionIdHash").bind(await digest(ticket),Date.now()).first<any>();
   if(consumed?.uid){
    const sid=String(consumed.sessionIdHash||"");
    if(sid){
     const activeSess=await env.DB.prepare("SELECT id_hash FROM sessions WHERE id_hash=? AND uid=? AND expires_at>?").bind(sid,consumed.uid,Date.now()).first<any>();
     if(!activeSess)return{user:null,sessionHash:""};
    }
    return{user:formatPublicUser(await env.DB.prepare(userSelect+"users u WHERE u.uid=?").bind(consumed.uid).first<any>()),sessionHash:sid};
   }
  }
 }
 return{user:null,sessionHash:""};
}
async function currentUser(req:Request,env:Env){
 const auth=await currentUserWithSession(req,env);
 return auth.user;
}
async function session(uid:string,env:Env){const raw=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO sessions(id_hash,uid,expires_at,created_at) VALUES(?,?,?,?)").bind(await digest(raw),uid,Date.now()+2592000000,Date.now()).run();return raw;}
const CAPACITOR_ORIGIN = "https://localhost";
function isTrustedOrigin(origin:string|null,expectedOrigin:string){
  return !origin||origin===expectedOrigin||origin===CAPACITOR_ORIGIN;
}
function withCapacitorCors(req:Request,res:Response):Response{
  const origin=req.headers.get("Origin");
  if(origin!==CAPACITOR_ORIGIN||res.status===101)return res;
  const headers=new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin",CAPACITOR_ORIGIN);
  headers.set("Access-Control-Allow-Credentials","true");
  headers.append("Vary","Origin");
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
}
function withSecurityHeaders(res:Response):Response{
  if(res.status===101)return res;
  const headers=new Headers(res.headers);
  if(!headers.has("x-content-type-options"))headers.set("x-content-type-options","nosniff");
  if(!headers.has("referrer-policy"))headers.set("referrer-policy","strict-origin-when-cross-origin");
  if(!headers.has("strict-transport-security"))headers.set("strict-transport-security","max-age=31536000; includeSubDomains");
  if(!headers.has("permissions-policy"))headers.set("permissions-policy","camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()");
  if(!headers.has("content-security-policy")&&(headers.get("content-type")||"").includes("text/html")){
    headers.set("content-security-policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' wss: https:; object-src 'none'; base-uri 'self'");
  }
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
}
export default {
 async fetch(req:Request,env:Env,ctx?:{waitUntil?:(p:Promise<unknown>)=>void}):Promise<Response>{
  const res=await handleWorkerFetch(req,env,ctx);
  return withSecurityHeaders(withCapacitorCors(req,res));
 }
};
async function handleWorkerFetch(req:Request,env:Env,ctx?:{waitUntil?:(p:Promise<unknown>)=>void}):Promise<Response>{
  const url=new URL(req.url), path=url.pathname;
  if(path.startsWith("/api/")&&req.method==="OPTIONS"&&req.headers.get("Origin")===CAPACITOR_ORIGIN){
    return new Response(null,{status:204,headers:{
      "Access-Control-Allow-Origin":CAPACITOR_ORIGIN,
      "Access-Control-Allow-Credentials":"true",
      "Access-Control-Allow-Methods":"GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":"content-type, authorization, x-client-platform, x-child-session, x-chat-id, x-recipient-uid, x-message-id, x-e2ee-meta, x-file-name, x-file-size, x-status-caption, x-reply-to-id, x-reply-to-text, x-reply-to-sender",
      "Access-Control-Max-Age":"86400",
      "Vary":"Origin"
    }});
  }
  if(path.startsWith("/api/")&&!["GET","HEAD","OPTIONS"].includes(req.method)){const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return json({error:"Cross-origin request blocked"},403);}
  if(path==="/api/health"){
    let d1=false,durableObjects=false,error="";
    try{await env.DB.prepare("SELECT 1 AS ok").first();d1=true;}catch(e){error=e instanceof Error?e.message:"D1 binding unavailable";}
    try{const id=env.GAME_ROOMS.idFromName("__khelghar_health__");await env.GAME_ROOMS.get(id).fetch("https://room.internal/state");durableObjects=true;}catch(e){error=error|| (e instanceof Error?e.message:"Durable Objects binding unavailable");}
    const ok=d1&&durableObjects;
    return json({ok,service:"khelghar-cloudflare",d1,durableObjects,r2:Boolean(env.CHAT_MEDIA),fcm:Boolean(env.FCM_SERVICE_ACCOUNT_JSON),turn:Boolean(env.TURN_KEY_ID&&env.TURN_KEY_API_TOKEN),realtimeSfu:Boolean(env.REALTIME_APP_ID&&env.REALTIME_APP_SECRET),emailOtp:Boolean(env.RESEND_API_KEY),liveVoice:Boolean(env.GEMINI_API_KEY),...(ok?{}:{error}),time:Date.now()},ok?200:503);
  }
  if(path==="/api/weather/search"&&req.method==="GET"){
    if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"weather_search",30,60000))return json({error:"धेरै अनुरोध भए। कृपया १ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
    const q=String(url.searchParams.get("q")||"").trim().slice(0,80);
    if(q.length<2)return json({results:[]});
    try{
      const geoUrl=`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
      const geoRes=await fetch(geoUrl,{headers:{"accept":"application/json"}});
      if(!geoRes.ok)return json({results:[]});
      const geoData:any=await geoRes.json();
      const results=(Array.isArray(geoData?.results)?geoData.results:[]).map((item:any)=>({
        name:String(item?.name||"").slice(0,80),
        admin1:String(item?.admin1||"").slice(0,80),
        country:String(item?.country||"").slice(0,80),
        lat:Number(item?.latitude||0),
        lon:Number(item?.longitude||0)
      })).filter((r:any)=>r.name&&Number.isFinite(r.lat)&&Number.isFinite(r.lon));
      return new Response(JSON.stringify({results}),{status:200,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=1800"}});
    }catch{
      return json({results:[]});
    }
  }
  if(path==="/api/weather"&&req.method==="GET"){
    const rawLat=url.searchParams.get("lat"),rawLon=url.searchParams.get("lon");
    const explicitLat=rawLat!==null?Number(rawLat):NaN,explicitLon=rawLon!==null?Number(rawLon):NaN;
    const hasExplicit=Number.isFinite(explicitLat)&&Number.isFinite(explicitLon)&&explicitLat>=-90&&explicitLat<=90&&explicitLon>=-180&&explicitLon<=180;
    const cf=((req as any).cf||{}) as Record<string,any>;
    const cfLat=Number(cf.latitude),cfLon=Number(cf.longitude);
    const hasCf=Number.isFinite(cfLat)&&Number.isFinite(cfLon);
    const lat=hasExplicit?explicitLat:(hasCf?cfLat:27.7172);
    const lon=hasExplicit?explicitLon:(hasCf?cfLon:85.3240);
    const reqSource=url.searchParams.get("source");
    const source:"nearest"|"gps"|"search"=reqSource==="gps"?"gps":reqSource==="search"?"search":"nearest";
    let locationName=String(url.searchParams.get("city")||"").trim().slice(0,80);
    let regionName=String(url.searchParams.get("region")||"").trim().slice(0,80);
    if(!locationName&&!hasExplicit){
      locationName=hasCf&&cf.city?String(cf.city).slice(0,80):"काठमाडौं";
      regionName=hasCf?(String(cf.region||cf.country||"").slice(0,80)):"नेपाल";
    }
    const cacheKeyUrl=`https://khelghar.internal/weather?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&c=${encodeURIComponent(locationName)}`;
    const edgeCache=(caches as any)?.default as Cache|undefined;
    if(edgeCache){
      const cached=await edgeCache.match(cacheKeyUrl).catch(()=>null);
      if(cached){
        const clone=new Response(cached.body,cached);
        clone.headers.set("cache-control","public, max-age=600");
        return clone;
      }
    }
    if(!locationName&&hasExplicit){
      try{
        const revUrl=`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&zoom=12&accept-language=ne,en`;
        const revRes=await fetch(revUrl,{headers:{"User-Agent":"GChautariApp/1.0 (+https://khelghar-b8z.pages.dev)"}});
        if(revRes.ok){
          const rev:any=await revRes.json();
          const addr=rev?.address||{};
          locationName=String(addr.municipality||addr.city||addr.town||addr.village||addr.suburb||addr.county||rev?.name||"तपाईंको क्षेत्र").slice(0,80);
          regionName=String(addr.state||addr.country||"").slice(0,80);
        }
      }catch{}
      if(!locationName)locationName="तपाईंको क्षेत्र";
    }
    const mapWmo=(code:number,isDay:boolean)=>{
      if(code===0)return{conditionNe:isDay?"सफा आकाश":"सफा रात",iconKind:isDay?"clear-day":"clear-night"};
      if(code===1||code===2)return{conditionNe:"हल्का बदली",iconKind:"partly-cloudy"};
      if(code===3)return{conditionNe:"बादल लागेको",iconKind:"cloudy"};
      if(code===45||code===48)return{conditionNe:"कुहिरो",iconKind:"fog"};
      if((code>=51&&code<=67)||(code>=80&&code<=82))return{conditionNe:code>=63?"भारी वर्षा":"हल्का वर्षा",iconKind:"rain"};
      if((code>=71&&code<=77)||code===85||code===86)return{conditionNe:"हिमपात",iconKind:"snow"};
      if(code>=95)return{conditionNe:"मेघ गर्जनसहित वर्षा",iconKind:"storm"};
      return{conditionNe:"सामान्य मौसम",iconKind:"partly-cloudy"};
    };
    try{
      const meteoUrl=`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=12&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=5&timezone=auto`;
      const mRes=await fetch(meteoUrl,{headers:{"accept":"application/json"}});
      if(!mRes.ok)return json({error:"मौसम सर्भरबाट जानकारी आएन।"},502);
      const m:any=await mRes.json();
      const cur=m?.current||{};
      const isDay=Number(cur.is_day??1)===1;
      const curCode=Number(cur.weather_code??0);
      const curMeta=mapWmo(curCode,isDay);
      const hourlyTimes:string[]=Array.isArray(m?.hourly?.time)?m.hourly.time:[];
      const hourlyTemps:number[]=Array.isArray(m?.hourly?.temperature_2m)?m.hourly.temperature_2m:[];
      const hourlyCodes:number[]=Array.isArray(m?.hourly?.weather_code)?m.hourly.weather_code:[];
      const hourlyProbs:number[]=Array.isArray(m?.hourly?.precipitation_probability)?m.hourly.precipitation_probability:[];
      const hourly=hourlyTimes.slice(0,12).map((t,idx)=>{
        const hc=Number(hourlyCodes[idx]??0);
        const hm=mapWmo(hc,true);
        return{timeIso:String(t),tempC:Math.round(Number(hourlyTemps[idx]??0)),precipProb:Math.round(Number(hourlyProbs[idx]??0)),weatherCode:hc,conditionNe:hm.conditionNe,iconKind:hm.iconKind};
      });
      const dailyTimes:string[]=Array.isArray(m?.daily?.time)?m.daily.time:[];
      const dailyMax:number[]=Array.isArray(m?.daily?.temperature_2m_max)?m.daily.temperature_2m_max:[];
      const dailyMin:number[]=Array.isArray(m?.daily?.temperature_2m_min)?m.daily.temperature_2m_min:[];
      const dailyCodes:number[]=Array.isArray(m?.daily?.weather_code)?m.daily.weather_code:[];
      const dailyProbs:number[]=Array.isArray(m?.daily?.precipitation_probability_max)?m.daily.precipitation_probability_max:[];
      const sunrises:string[]=Array.isArray(m?.daily?.sunrise)?m.daily.sunrise:[];
      const sunsets:string[]=Array.isArray(m?.daily?.sunset)?m.daily.sunset:[];
      const daily=dailyTimes.slice(0,5).map((d,idx)=>{
        const dc=Number(dailyCodes[idx]??0);
        const dm=mapWmo(dc,true);
        return{dateIso:String(d),tempMaxC:Math.round(Number(dailyMax[idx]??0)),tempMinC:Math.round(Number(dailyMin[idx]??0)),precipProbMax:Math.round(Number(dailyProbs[idx]??0)),weatherCode:dc,conditionNe:dm.conditionNe,iconKind:dm.iconKind,sunrise:String(sunrises[idx]||""),sunset:String(sunsets[idx]||"")};
      });
      const payload={
        locationName:locationName||"काठमाडौं",
        regionName,
        source,
        lat,
        lon,
        timezone:String(m?.timezone||"Asia/Kathmandu"),
        updatedAt:Date.now(),
        current:{
          tempC:Math.round(Number(cur.temperature_2m??0)),
          feelsLikeC:Math.round(Number(cur.apparent_temperature??cur.temperature_2m??0)),
          humidity:Math.round(Number(cur.relative_humidity_2m??0)),
          windKmh:Math.round(Number(cur.wind_speed_10m??0)),
          weatherCode:curCode,
          isDay,
          conditionNe:curMeta.conditionNe,
          iconKind:curMeta.iconKind
        },
        hourly,
        daily
      };
      const outRes=new Response(JSON.stringify(payload),{status:200,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=600"}});
      if(edgeCache&&ctx?.waitUntil)ctx.waitUntil(edgeCache.put(cacheKeyUrl,outRes.clone()));
      return outRes;
    }catch{
      return json({error:"मौसम जानकारी ल्याउन सकिएन।"},502);
    }
  }
  if(path==="/api/app/latest"&&req.method==="GET"){
    try{
      // Always read the current release manifest. A cached old manifest can hide a newly
      // published APK from the in-app updater, even when the GitHub Actions build succeeded.
      const manifestUrl="https://github.com/koiralagopalpd/khelghar/releases/download/android-latest/update-manifest.json?ts="+Date.now();
      const res=await fetch(manifestUrl,{method:"GET",cache:"no-store",headers:{"accept":"application/json","user-agent":"GChautari-Worker","cache-control":"no-cache"}});
      if(!res.ok)return json({available:false});
      const raw=await res.json().catch(()=>null) as any;
      const versionCode=Number(raw?.versionCode||0);
      const versionName=String(raw?.versionName||"").slice(0,32);
      const downloadUrl=String(raw?.downloadUrl||"");
      const allowedDownload=/^https:\/\/github\.com\/koiralagopalpd\/khelghar\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.apk$/i.test(downloadUrl);
      if(!Number.isInteger(versionCode)||versionCode<=0||!versionName||!allowedDownload){
        return json({available:false});
      }
      const rawSig=String(raw?.signingSha256||"").trim().toLowerCase();
      const signingSha256=/^[a-f0-9]{64}$/.test(rawSig)?rawSig:"";
      return json({available:true,versionCode,versionName,channel:String(raw?.channel||"debug").slice(0,16),signingSha256,downloadUrl,notes:String(raw?.notes||"").slice(0,300),updatedAt:String(raw?.updatedAt||"").slice(0,40)});
    }catch{
      return json({available:false});
    }
  }
  if(path.startsWith("/api/")){
   try{
    await ensureCompliance(env);
    await ensureMessengerSafetySchema(env.DB);
    await ensureSuperFeaturesSchema(env.DB);
    if(path==="/api/scheduler/dispatch"&&req.method==="POST"){
      const supplied=String(req.headers.get("x-scheduler-token")||"");
      const expected=await getSchedulerSecret(env.DB);
      if(!expected||supplied.length!==expected.length||supplied!==expected)return json({error:"Unauthorized"},403);
      const result=await processDueScheduledJobs(env);
      return json({ok:true,...result});
    }
    if(path==="/api/app/config"&&req.method==="GET"){
      const [features,maybeUser,wpRows]=await Promise.all([
        getAppFeatures(env.DB),
        currentUser(req,env).catch(()=>null),
        env.DB.prepare("SELECT id,name,image_url AS imageUrl,bg_css AS bgCss,accent_color AS accentColor,bubble_me AS bubbleMe,bubble_peer AS bubblePeer,sort_order AS sortOrder FROM wallpapers WHERE is_active=1 ORDER BY sort_order ASC,created_at DESC LIMIT 40").all<any>()
      ]);
      const wallpapers=wpRows.results||[];
      const selectedWallpaper=maybeUser?.selectedWallpaperId ? wallpapers.find((w:any)=>w.id===maybeUser.selectedWallpaperId)||null : wallpapers[0]||null;
      let roomWallpapers:Record<string,string>={};
      let wallpaperQuota={dailyLimit:Math.max(0,Math.min(50,Number(features.dailyWallpaperLimit??DEFAULT_FEATURES.dailyWallpaperLimit))),usedToday:0,remainingToday:Math.max(0,Math.min(50,Number(features.dailyWallpaperLimit??DEFAULT_FEATURES.dailyWallpaperLimit)))};
      if(maybeUser){
        const wpState=await getUserWallpaperState(env.DB,maybeUser.uid,features.dailyWallpaperLimit).catch(()=>null);
        if(wpState){
          roomWallpapers=wpState.roomWallpapers;
          wallpaperQuota=wpState.wallpaperQuota;
        }
        if(Date.now()-lastSchedulerCheckAt>30000){
          lastSchedulerCheckAt=Date.now();
          const bgJob=processDueScheduledJobs(env).catch(()=>{});
          if(ctx&&typeof ctx.waitUntil==="function")ctx.waitUntil(bgJob);
          else await bgJob;
        }
      }
      return json({features,wallpapers,selectedWallpaper,roomWallpapers,wallpaperQuota,serverNow:Date.now()});
    }
    if(path.startsWith("/api/wallpapers/image/")&&req.method==="GET"){
      if(!env.CHAT_MEDIA)return new Response("Unavailable",{status:404});
      const wpId=safeDecodeUriComponent(path.slice("/api/wallpapers/image/".length))?.split("?")[0]??"";
      if(!wpId||!/^[A-Za-z0-9_-]{3,80}$/.test(wpId))return new Response("Not found",{status:404});
      const obj=await env.CHAT_MEDIA.get("wallpapers/"+wpId);
      if(!obj)return new Response("Not found",{status:404});
      const headers=new Headers();obj.writeHttpMetadata(headers);headers.set("cache-control","public, max-age=86400");headers.set("x-content-type-options","nosniff");
      return new Response(obj.body,{headers});
    }
    if(path.startsWith("/api/avatar/")&&req.method==="GET"){
      if(!env.CHAT_MEDIA)return new Response("Unavailable",{status:404});
      const avatarUid=safeDecodeUriComponent(path.slice("/api/avatar/".length))?.split("?")[0]??"";
      if(!avatarUid||!/^[A-Za-z0-9_-]{3,128}$/.test(avatarUid))return new Response("Not found",{status:404});
      const obj=await env.CHAT_MEDIA.get("avatars/"+avatarUid);
      if(!obj)return new Response("Not found",{status:404});
      const headers=new Headers();obj.writeHttpMetadata(headers);headers.set("cache-control","public, max-age=3600");headers.set("x-content-type-options","nosniff");
      return new Response(obj.body,{headers});
    }
    if(path==="/api/auth/google/start"&&req.method==="GET"){
      if(!env.GOOGLE_CLIENT_ID)return json({error:"Google OAuth Client ID Cloudflare मा सेट गरिएको छैन।"},503);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS oauth_states (state_hash TEXT PRIMARY KEY, is_native INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL)").run();
      const state=b64urlEncode(crypto.getRandomValues(new Uint8Array(24)));
      const isNative=url.searchParams.get("native")==="1";
      await env.DB.prepare("INSERT INTO oauth_states(state_hash,is_native,expires_at) VALUES(?,?,?)").bind(await digest(state),isNative?1:0,Date.now()+600000).run();
      const redirect=new URL("/api/auth/google/callback",url.origin).toString();
      const target=new URL("https://accounts.google.com/o/oauth2/v2/auth");
      target.searchParams.set("client_id",env.GOOGLE_CLIENT_ID);target.searchParams.set("redirect_uri",redirect);target.searchParams.set("response_type","code");target.searchParams.set("scope","openid email profile");target.searchParams.set("state",state);target.searchParams.set("prompt","select_account");
      return new Response(null,{status:302,headers:{location:target.toString(),"set-cookie":`khel_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=600`}});
    }
    if(path==="/api/auth/google/callback"&&req.method==="GET"){
      const state=req.headers.get("Cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith("khel_oauth_state="))?.slice(17);
      if(!state||state!==url.searchParams.get("state"))return new Response("OAuth state invalid",{status:400});
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS oauth_states (state_hash TEXT PRIMARY KEY, is_native INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS native_oauth_codes (code_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)").run();
      const oauthState=await env.DB.prepare("SELECT is_native AS isNative FROM oauth_states WHERE state_hash=? AND expires_at>?").bind(await digest(state),Date.now()).first<any>();
      await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash=?").bind(await digest(state)).run();
      const code=url.searchParams.get("code");if(!code||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)return new Response("Google OAuth configuration missing",{status:503});
      const redirect=new URL("/api/auth/google/callback",url.origin).toString();
      const tokenRes=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:redirect,grant_type:"authorization_code"})});
      const tokens=await tokenRes.json() as any;if(!tokenRes.ok||!tokens.access_token)return new Response("Google sign-in failed",{status:401});
      const infoRes=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{authorization:`Bearer ${tokens.access_token}`}});const info=await infoRes.json() as any;
      if(!infoRes.ok||!info.email||info.email_verified!==true)return new Response("Google email is not verified",{status:401});
      const emailAddr=String(info.email).toLowerCase();
      let account=await env.DB.prepare("SELECT uid,is_banned AS isBanned FROM users WHERE email=?").bind(emailAddr).first<any>();
      if(account&&Number(account.isBanned||0)===1&&emailAddr!==ADMIN_EMAIL)return new Response("तपाईंको खाता Admin द्वारा निलम्बन (Ban) गरिएको छ।",{status:403});
      if(!account){
        const features=await getAppFeatures(env.DB);
        if(!features.registrationEnabled&&emailAddr!==ADMIN_EMAIL)return new Response("नयाँ खाता दर्ता अहिले Admin द्वारा बन्द गरिएको छ।",{status:403});
        const uid=crypto.randomUUID();
        await env.DB.prepare("INSERT INTO users(uid,email,display_name,role,email_verified,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").bind(uid,emailAddr,String(info.name||"").slice(0,40),emailAddr===ADMIN_EMAIL?"admin":"user",Date.now(),Date.now()).run();
        account={uid};
      }
      else await env.DB.prepare("UPDATE users SET email_verified=1,display_name=CASE WHEN display_name='' THEN ? ELSE display_name END,updated_at=? WHERE uid=?").bind(String(info.name||"").slice(0,40),Date.now(),account.uid).run();
      if(oauthState?.isNative){const handoff=b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO native_oauth_codes(code_hash,uid,expires_at,used_at) VALUES(?,?,?,NULL)").bind(await digest(handoff),account.uid,Date.now()+120000).run();return new Response(null,{status:302,headers:{location:"gchautari://auth?code="+encodeURIComponent(handoff),"cache-control":"no-store","referrer-policy":"no-referrer"}});}
      const token=await session(account.uid,env);const returnTo=new URL(env.APP_ORIGIN||url.origin);returnTo.searchParams.set("auth","continue");return new Response(null,{status:302,headers:{location:returnTo.toString(),"set-cookie":cookie(token,2592000),"cache-control":"no-store"}});
    }
    if(path==="/api/auth/register"&&req.method==="POST"){
      if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_register",12,600000))return json({error:"धेरै OTP अनुरोध भए। १० मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
      const features=await getAppFeatures(env.DB),b=await req.json() as any;
      const email=String(b.email||"").trim().toLowerCase(),password=String(b.password||""),dob=String(b.dateOfBirth||"");
      if(!features.registrationEnabled&&email!==ADMIN_EMAIL)return json({error:"नयाँ खाता दर्ता अहिले Admin द्वारा बन्द गरिएको छ।"},403);
      if(!/^\S+@\S+\.\S+$/.test(email)||email.length>180||password.length<8||password.length>128)return json({error:"सही Email र ८ देखि १२८ अक्षरसम्मको Password राख्नुहोस्।"},400);
      if(!validAdultDob(dob))return json({error:"खाता खोल्न १८ वर्ष वा माथिको जन्ममिति आवश्यक छ।"},403);
      if(b.acceptTerms!==true||b.acceptPrivacy!==true)return json({error:"Terms & Conditions र Privacy Policy स्वीकार गर्नु अनिवार्य छ।"},400);
      if(!env.RESEND_API_KEY)return json({error:"Email प्रमाणिकरण सेवा सेटअप भएको छैन।"},503);
      const existing=await env.DB.prepare("SELECT uid FROM users WHERE email=?").bind(email).first<any>();
      if(existing)return json({error:"यो Email पहिले नै दर्ता छ। Sign In छान्नुहोस्।"},409);
      const rateKey="register:"+email;
      if(await checkRateLimit(env.DB,rateKey))return json({error:"धेरै OTP अनुरोध भए। १० मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
      await recordRateFailure(env.DB,rateKey,5,600000);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS pending_email_registrations (email TEXT PRIMARY KEY,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,date_of_birth TEXT NOT NULL,terms_version TEXT NOT NULL,terms_accepted_at INTEGER NOT NULL,otp_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL)").run();
      const salt=crypto.getRandomValues(new Uint8Array(16)),hash=await derivePassword(password,salt),rnd=new Uint32Array(1);
      crypto.getRandomValues(rnd);
      const code=String(rnd[0]%1000000).padStart(6,"0"),now=Date.now();
      await env.DB.prepare("INSERT INTO pending_email_registrations(email,password_hash,password_salt,date_of_birth,terms_version,terms_accepted_at,otp_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash,password_salt=excluded.password_salt,date_of_birth=excluded.date_of_birth,terms_version=excluded.terms_version,terms_accepted_at=excluded.terms_accepted_at,otp_hash=excluded.otp_hash,expires_at=excluded.expires_at,created_at=excluded.created_at").bind(email,hash,b64(salt),dob,LEGAL_VERSION,now,await digest(email+":"+code+":signup"),now+900000,now).run();
      const sent=await sendRegistrationOtpEmail(env,email,code);
      if(!sent){await env.DB.prepare("DELETE FROM pending_email_registrations WHERE email=?").bind(email).run();return json({error:"प्रमाणिकरण कोड पठाउन सकिएन। पछि प्रयास गर्नुहोस्।"},502);}
      return json({ok:true,verificationRequired:true,message:"तपाईंको Email मा ६ अंकको प्रमाणिकरण कोड पठाइएको छ।"});
    }
    if(path==="/api/auth/verify-email"&&req.method==="POST"){
      if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_verify",20,600000))return json({error:"धेरै गलत कोड प्रयास भए। १० मिनेटपछि प्रयास गर्नुहोस्।"},429);
      const b=await req.json().catch(()=>({})) as any,email=String(b.email||"").trim().toLowerCase(),code=String(b.code||"").trim();
      if(!/^\S+@\S+\.\S+$/.test(email)||!/^\d{6}$/.test(code))return json({error:"सही Email र ६ अंकको कोड राख्नुहोस्।"},400);
      const rateKey="verify-email:"+email;
      if(await checkRateLimit(env.DB,rateKey))return json({error:"धेरै गलत कोड प्रयास भए। १० मिनेटपछि प्रयास गर्नुहोस्।"},429);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS pending_email_registrations (email TEXT PRIMARY KEY,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,date_of_birth TEXT NOT NULL,terms_version TEXT NOT NULL,terms_accepted_at INTEGER NOT NULL,otp_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL)").run();
      const now=Date.now(),pending=await env.DB.prepare("SELECT * FROM pending_email_registrations WHERE email=? AND expires_at>?").bind(email,now).first<any>();
      if(!pending||pending.otp_hash!==await digest(email+":"+code+":signup")){
        await recordRateFailure(env.DB,rateKey,6,600000);
        return json({error:"प्रमाणिकरण कोड गलत छ वा म्याद सकिएको छ।"},400);
      }
      const existing=await env.DB.prepare("SELECT uid FROM users WHERE email=?").bind(email).first<any>();
      if(existing){await env.DB.prepare("DELETE FROM pending_email_registrations WHERE email=?").bind(email).run();return json({error:"यो Email पहिले नै दर्ता छ। Sign In छान्नुहोस्।"},409);}
      const uid=crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users(uid,email,password_hash,password_salt,date_of_birth,terms_version,terms_accepted_at,role,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)").bind(uid,email,pending.password_hash,pending.password_salt,pending.date_of_birth,pending.terms_version,pending.terms_accepted_at,email===ADMIN_EMAIL?"admin":"user",now,now),
        env.DB.prepare("DELETE FROM pending_email_registrations WHERE email=?").bind(email)
      ]);
      await clearRateLimit(env.DB,rateKey);
      await clearRateLimit(env.DB,"register:"+email);
      const token=await session(uid,env),isNativeReq=req.headers.get("x-client-platform")==="capacitor-android";
      const features=await getAppFeatures(env.DB);
      return new Response(JSON.stringify({ok:true,user:{uid,email,emailVerified:true,dateOfBirth:pending.date_of_birth,termsVersion:pending.terms_version,termsAcceptedAt:pending.terms_accepted_at,isAdmin:email===ADMIN_EMAIL,aiVoiceAllowed:true,aiVoiceDailyLimit:features.defaultAiVoiceDailyLimit,selectedWallpaperId:""},...(isNativeReq?{token}:{})}),{headers:{"content-type":"application/json","cache-control":"no-store","set-cookie":cookie(token,2592000)}});
    }
    if(path==="/api/auth/login"&&req.method==="POST"){if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_login",30,300000))return json({error:"धेरै पटक गलत प्रयास भयो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);const b=await req.json() as any,email=String(b.email||"").trim().toLowerCase();const rateKey="login:"+email;if(await checkRateLimit(env.DB,rateKey))return json({error:"धेरै पटक गलत प्रयास भयो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);const u=await env.DB.prepare("SELECT uid,password_hash,password_salt,is_banned AS isBanned FROM users WHERE email=?").bind(email).first<any>();if(!u?.password_hash){await recordRateFailure(env.DB,rateKey,8,300000);return json({error:"Email वा Password मिलेन।"},401);}if(Number(u.isBanned||0)===1&&email!==ADMIN_EMAIL)return json({error:"तपाईंको खाता Admin द्वारा निलम्बन (Ban) गरिएको छ।"},403);const salt=Uint8Array.from(atob(u.password_salt),c=>c.charCodeAt(0));if(!(await verifyPassword(String(b.password||""),salt,String(u.password_hash||"")))){await recordRateFailure(env.DB,rateKey,8,300000);return json({error:"Email वा Password मिलेन।"},401);}await clearRateLimit(env.DB,rateKey);if(!String(u.password_hash).startsWith(PASSWORD_HASH_PREFIX)){const upgradedSalt=crypto.getRandomValues(new Uint8Array(16));const upgradedHash=await derivePassword(String(b.password||""),upgradedSalt);await env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,updated_at=? WHERE uid=?").bind(upgradedHash,b64(upgradedSalt),Date.now(),u.uid).run();}const token=await session(u.uid,env);const isNativeReq=req.headers.get("x-client-platform")==="capacitor-android";return new Response(JSON.stringify({user:await currentUser(new Request(req.url,{headers:{cookie:"khel_session="+token}}),env),...(isNativeReq?{token}:{})}),{headers:{"content-type":"application/json","set-cookie":cookie(token,2592000)}});}
    if(path==="/api/auth/native/exchange"&&req.method==="POST"){if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_native",20,300000))return json({error:"धेरै अनुरोध भए। ५ मिनेटपछि प्रयास गर्नुहोस्।"},429);const b=await req.json() as any;const handoff=String(b.code||"");if(!/^[A-Za-z0-9_-]{30,100}$/.test(handoff))return json({error:"Native login code अमान्य छ।"},400);await env.DB.prepare("CREATE TABLE IF NOT EXISTS native_oauth_codes (code_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)").run();const row=await env.DB.prepare("UPDATE native_oauth_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL AND expires_at>? RETURNING uid").bind(Date.now(),await digest(handoff),Date.now()).first<any>();if(!row?.uid)return json({error:"Login code सकियो वा प्रयोग भइसकेको छ। फेरि Google Login गर्नुहोस्।"},401);const token=await session(row.uid,env);const user=await currentUser(new Request(req.url,{headers:{authorization:"Bearer "+token}}),env);if(user?.isBanned)return json({error:"तपाईंको खाता Admin द्वारा निलम्बन (Ban) गरिएको छ।"},403);return new Response(JSON.stringify({token,user}),{headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","set-cookie":cookie(token,2592000)}});}
    if(path==="/api/auth/session"){const u=await currentUser(req,env);if(u?.isBanned)return json({user:null,banned:true,error:"तपाईंको खाता Admin द्वारा निलम्बन (Ban) गरिएको छ।",legalVersion:LEGAL_VERSION});return json({user:u||null,legalVersion:LEGAL_VERSION});}
    if(path==="/api/auth/complete-legal"&&req.method==="POST"){const u=await currentUser(req,env);if(!u)return json({error:"लगइन आवश्यक छ।"},401);const b=await req.json() as any,dob=String(b.dateOfBirth||"");if(!validAdultDob(dob))return json({error:"१८ वर्ष वा माथिको सही जन्ममिति आवश्यक छ।"},403);if(b.acceptTerms!==true||b.acceptPrivacy!==true)return json({error:"Terms & Conditions र Privacy Policy दुवै स्वीकार गर्नुहोस्।"},400);await env.DB.prepare("UPDATE users SET date_of_birth=COALESCE(date_of_birth,?),terms_version=?,terms_accepted_at=?,updated_at=? WHERE uid=?").bind(dob,LEGAL_VERSION,Date.now(),Date.now(),u.uid).run();return json({ok:true,legalVersion:LEGAL_VERSION});}
    if(path==="/api/auth/logout"&&req.method==="POST"){
      const sessionHash=await getRequestSessionHash(req);
      if(sessionHash){
        const del=await env.DB.prepare("DELETE FROM sessions WHERE id_hash=? RETURNING uid").bind(sessionHash).first<any>();
        if(del?.uid)await revokeUserWebSockets(env,String(del.uid),sessionHash).catch(()=>{});
      }
      return new Response("{}",{headers:{"content-type":"application/json","set-cookie":"khel_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"}});
    }
    if(path==="/api/auth/forgot-password"&&req.method==="POST"){
      if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_forgot",10,600000))return json({error:"धेरै पटक कोड मागियो। १० मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
      const b=await req.json().catch(()=>({})) as any,email=String(b.email||"").trim().toLowerCase();
      if(!/^\S+@\S+\.\S+$/.test(email))return json({error:"सही Email ठेगाना राख्नुहोस्।"},400);
      if(!env.RESEND_API_KEY)return json({error:"Email पासवर्ड रिसेट सेवा (Resend) अझै सेटअप भएको छैन।"},503);
      const rateKey="forgot:"+email;
      if(await checkRateLimit(env.DB,rateKey))return json({error:"धेरै पटक कोड मागियो। १० मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
      await recordRateFailure(env.DB,rateKey,5,600000);
      const account=await env.DB.prepare("SELECT uid FROM users WHERE email=?").bind(email).first<any>();
      if(account?.uid){
        const rnd=new Uint32Array(1);crypto.getRandomValues(rnd);
        const code=String(rnd[0]%1000000).padStart(6,"0");
        const now=Date.now();
        await env.DB.prepare("INSERT INTO password_resets(id,uid,email,code_hash,expires_at,used_at,created_at) VALUES(?,?,?,?,?,NULL,?)").bind(crypto.randomUUID(),account.uid,email,await digest(email+":"+code),now+900000,now).run();
        const sent=await sendResendOtpEmail(env,email,code);
        if(!sent)return json({error:"कोड पठाउन सकिएन। कृपया केही बेरपछि प्रयास गर्नुहोस्।"},502);
      }
      return json({ok:true,message:"यदि यो Email दर्ता छ भने ६ अंकको कोड पठाइएको छ।"});
    }
    if(path==="/api/auth/reset-password"&&req.method==="POST"){
      if(await consumeApiRateLimit(env.DB,"ip:"+getClientIp(req),"auth_reset",15,600000))return json({error:"धेरै पटक गलत कोड राखियो। १० मिनेटपछि प्रयास गर्नुहोस्।"},429);
      const b=await req.json().catch(()=>({})) as any,email=String(b.email||"").trim().toLowerCase(),code=String(b.code||"").trim(),newPassword=String(b.newPassword||"");
      if(!/^\S+@\S+\.\S+$/.test(email)||!/^\d{6}$/.test(code)||newPassword.length<8||newPassword.length>128)return json({error:"Email, ६ अंकको कोड र ८+ अक्षरको नयाँ Password राख्नुहोस्।"},400);
      const rateKey="reset:"+email;
      if(await checkRateLimit(env.DB,rateKey))return json({error:"धेरै पटक गलत कोड राखियो। १० मिनेटपछि प्रयास गर्नुहोस्।"},429);
      const now=Date.now();
      const row=await env.DB.prepare("SELECT id,uid,code_hash AS codeHash FROM password_resets WHERE email=? AND used_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1").bind(email,now).first<any>();
      const expected=await digest(email+":"+code);
      if(!row||row.codeHash!==expected){await recordRateFailure(env.DB,rateKey,6,600000);return json({error:"कोड गलत छ वा समय सकिएको छ।"},400);}
      await clearRateLimit(env.DB,rateKey);
      const salt=crypto.getRandomValues(new Uint8Array(16)),hash=await derivePassword(newPassword,salt);
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,updated_at=? WHERE uid=?").bind(hash,b64(salt),now,row.uid),
        env.DB.prepare("UPDATE password_resets SET used_at=? WHERE id=?").bind(now,row.id),
        env.DB.prepare("DELETE FROM sessions WHERE uid=?").bind(row.uid)
      ]);
      await revokeUserWebSockets(env,String(row.uid)).catch(()=>{});
      const token=await session(row.uid,env);
      const isNativeReq=req.headers.get("x-client-platform")==="capacitor-android";
      return new Response(JSON.stringify({ok:true,...(isNativeReq?{token}:{})}),{headers:{"content-type":"application/json","set-cookie":cookie(token,2592000)}});
    }
    const authCtx=await currentUserWithSession(req,env);
    const user=authCtx.user;
    if(!user)return json({error:"लगइन आवश्यक छ।"},401);
    if(!["GET","HEAD","OPTIONS"].includes(req.method)){
      // Private chat uploads are streamed to R2 at /api/private-chat; classify them
      // as uploads rather than allowing the more generous generic-write budget.
      const routeClass=(path.startsWith("/api/private-chat")||path.startsWith("/api/chat/media")||path.includes("/upload")||path==="/api/admin/wallpapers/image")?"upload":(path.startsWith("/api/call-hub/")||path.startsWith("/api/call-inbox/"))?"call":(path.startsWith("/api/room-hub/")||path.startsWith("/api/games/"))?"game":"write";
      const limit=routeClass==="upload"?30:routeClass==="call"?300:routeClass==="game"?300:120;
      if(await consumeApiRateLimit(env.DB,user.uid,routeClass,limit,60000))return json({error:"धेरै अनुरोध भए। कृपया एक मिनेटपछि फेरि प्रयास गर्नुहोस्।",code:"RATE_LIMITED"},429);
      await cleanupTemporaryData(env,false);
    }
    if(user.isBanned)return json({error:"तपाईंको खाता Admin द्वारा निलम्बन (Ban) गरिएको छ।",code:"ACCOUNT_BANNED"},403);
    const appFeatures=await getAppFeatures(env.DB);
    if(appFeatures.maintenanceMode&&!isAdminUser(user)&&!path.startsWith("/api/auth/")&&path!=="/api/profile"){
      return json({error:appFeatures.maintenanceMessage||"एप मर्मत कार्य हुँदैछ।",code:"MAINTENANCE_MODE"},503);
    }
    if(path==="/api/auth/account"&&req.method==="DELETE"){
      const b=await req.json().catch(()=>({})) as any;
      const uRow=await env.DB.prepare("SELECT password_hash,password_salt FROM users WHERE uid=?").bind(user.uid).first<any>();
      if(uRow?.password_hash){
        const pwd=String(b.password||"");
        const salt=Uint8Array.from(atob(String(uRow.password_salt||"")),c=>c.charCodeAt(0));
        if(!pwd||!(await verifyPassword(pwd,salt,String(uRow.password_hash||""))))return json({error:"खाता हटाउन सही Password लेख्नुहोस्।"},403);
      }else if(String(b.confirmText||"").trim().toUpperCase()!=="DELETE"){
        return json({error:"पुष्टिका लागि DELETE टाइप गर्नुहोस्।"},400);
      }
      await revokeUserWebSockets(env,user.uid).catch(()=>{});
      if(env.CHAT_MEDIA){
        await env.CHAT_MEDIA.delete("avatars/"+user.uid).catch(()=>{});
        const objs=await env.DB.prepare("SELECT object_key FROM private_chat_objects WHERE sender_uid=? OR recipient_uid=?").bind(user.uid,user.uid).all<any>();
        for(const o of objs.results||[])await env.CHAT_MEDIA.delete(o.object_key).catch(()=>{});
        await ensureStatusesSchema(env.DB);
        const stObjs=await env.DB.prepare("SELECT media_key FROM user_statuses WHERE uid=? AND media_key<>''").bind(user.uid).all<any>().catch(()=>({results:[]}));
        for(const s of stObjs.results||[])await env.CHAT_MEDIA.delete(s.media_key).catch(()=>{});
        await ensureGroupRoomsSchema(env.DB);
        const grpObjs=await env.DB.prepare("SELECT media_key FROM group_room_messages WHERE sender_uid=? AND media_key<>''").bind(user.uid).all<any>().catch(()=>({results:[]}));
        for(const g of grpObjs.results||[])await env.CHAT_MEDIA.delete(g.media_key).catch(()=>{});
      }
      await ensureGroupRoomsSchema(env.DB);
      await ensureFamilySchema(env.DB);
      await ensureE2eeSchema(env.DB);
      const delNow=Date.now();
      const hostedGroups=await env.DB.prepare("SELECT id FROM group_rooms WHERE host_uid=?").bind(user.uid).all<any>();
      const transferredGroupIds:string[]=[];
      const groupStatements:any[]=[];
      for(const grp of hostedGroups.results||[]){
        const nextHost=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=? AND uid<>? ORDER BY joined_at ASC LIMIT 1").bind(grp.id,user.uid).first<any>();
        if(nextHost?.uid){
          transferredGroupIds.push(String(grp.id));
          groupStatements.push(
            env.DB.prepare("UPDATE group_room_members SET role='host',is_cohost=0 WHERE group_id=? AND uid=?").bind(grp.id,nextHost.uid),
            env.DB.prepare("UPDATE group_rooms SET host_uid=?,key_version=COALESCE(key_version,1)+1,updated_at=? WHERE id=?").bind(nextHost.uid,delNow,grp.id)
          );
        }
      }
      const ownedFamilies=await env.DB.prepare("SELECT id FROM families WHERE created_by=?").bind(user.uid).all<any>();
      const familyStatements:any[]=[];
      const childActorKeys:string[]=[];
      for(const fam of ownedFamilies.results||[]){
        const coParent=await env.DB.prepare("SELECT uid FROM family_members WHERE family_id=? AND role='parent' AND status='accepted' AND uid IS NOT NULL AND uid<>? LIMIT 1").bind(fam.id,user.uid).first<any>();
        if(coParent?.uid){
          familyStatements.push(env.DB.prepare("UPDATE families SET created_by=?,updated_at=? WHERE id=?").bind(coParent.uid,delNow,fam.id));
        }else{
          const kids=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND role='child'").bind(fam.id).all<any>().catch(()=>({results:[]}));
          for(const k of kids.results||[]){if(k?.id)childActorKeys.push("child:"+String(k.id));}
          familyStatements.push(
            env.DB.prepare("DELETE FROM family_child_sessions WHERE family_id=?").bind(fam.id),
            env.DB.prepare("DELETE FROM family_child_usage WHERE member_id IN (SELECT id FROM family_members WHERE family_id=?)").bind(fam.id),
            env.DB.prepare("DELETE FROM family_members WHERE family_id=?").bind(fam.id),
            env.DB.prepare("DELETE FROM families WHERE id=?").bind(fam.id)
          );
        }
      }
      const childCleanupStatements=childActorKeys.flatMap((key)=>[
        env.DB.prepare("DELETE FROM g_ai_memories WHERE actor_key=?").bind(key),
        env.DB.prepare("DELETE FROM g_ai_messages WHERE actor_key=?").bind(key),
        env.DB.prepare("DELETE FROM g_ai_usage WHERE actor_key=?").bind(key),
      ]);
      await ensureSfuSessionsTable(env.DB);
      await ensureStatusesSchema(env.DB);
      await ensureGroupRoomsSchema(env.DB);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM sessions WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM push_subscriptions WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM fcm_tokens WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM user_e2ee_keys WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM realtime_sfu_sessions WHERE owner_uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM notifications WHERE uid=? OR actor_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM user_blocks WHERE blocker_uid=? OR blocked_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM user_reports WHERE reporter_uid=? OR target_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM status_views WHERE viewer_uid=? OR status_id IN (SELECT id FROM user_statuses WHERE uid=?)").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM user_statuses WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM user_group_quotas WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM chat_reads WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM chat_hides WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM saved_messages WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM scheduled_messages WHERE uid=? OR recipient_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM friend_events WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM live_locations WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM score_claims WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM game_rooms WHERE host_uid=? AND status='waiting'").bind(user.uid),
        ...groupStatements,
        env.DB.prepare("DELETE FROM group_room_keys WHERE target_uid=? OR sender_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM group_room_invites WHERE from_uid=? OR to_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM group_room_members WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM group_rooms WHERE id NOT IN (SELECT DISTINCT group_id FROM group_room_members)").bind(),
        env.DB.prepare("UPDATE family_members SET invited_by=NULL WHERE invited_by=?").bind(user.uid),
        env.DB.prepare("UPDATE family_members SET invited_to_uid=NULL WHERE invited_to_uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM family_members WHERE uid=?").bind(user.uid),
        ...familyStatements,
        ...childCleanupStatements,
        env.DB.prepare("DELETE FROM g_ai_memories WHERE actor_key IN (?,?)").bind(user.uid,"gchild:"+user.uid),
        env.DB.prepare("DELETE FROM g_ai_messages WHERE actor_key IN (?,?)").bind(user.uid,"gchild:"+user.uid),
        env.DB.prepare("DELETE FROM g_ai_usage WHERE actor_key IN (?,?)").bind(user.uid,"gchild:"+user.uid),
        env.DB.prepare("DELETE FROM g_ai_profiles WHERE uid=?").bind(user.uid),
        env.DB.prepare("DELETE FROM friend_requests WHERE from_uid=? OR to_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM private_chat_objects WHERE sender_uid=? OR recipient_uid=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM chat_messages WHERE sender_uid=? OR chat_id IN (SELECT id FROM chats WHERE uid_a=? OR uid_b=?)").bind(user.uid,user.uid,user.uid),
        env.DB.prepare("DELETE FROM chats WHERE uid_a=? OR uid_b=?").bind(user.uid,user.uid),
        env.DB.prepare("DELETE FROM users WHERE uid=?").bind(user.uid)
      ]);
      for(const gid of transferredGroupIds){
        const snap=await loadLiveGroupSnapshot(env,gid).catch(()=>null);
        if(snap)await broadcastGroupEvent(env,gid,{type:"group:state",...snap,keyRotated:true});
      }
      return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","set-cookie":"khel_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"}});
    }
    if(path==="/api/auth/ws-ticket"&&req.method==="POST"){await ensureWsTicketsTable(env.DB);const now=Date.now();await env.DB.prepare("DELETE FROM ws_tickets WHERE expires_at<=?").bind(now).run().catch(()=>{});const ticket=b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO ws_tickets(ticket_hash,uid,session_id_hash,expires_at) VALUES(?,?,?,?)").bind(await digest(ticket),user.uid,authCtx.sessionHash||"",now+60000).run();return json({ticket,expiresIn:60});}
    if(!user.dateOfBirth||user.termsVersion!==LEGAL_VERSION||!user.termsAcceptedAt)return json({error:"एप प्रयोग गर्नुअघि जन्ममिति, Terms & Conditions र Privacy Policy पूरा गर्नुहोस्।",code:"LEGAL_PROFILE_REQUIRED"},403);
    if(path==="/api/profile/avatar"){
      if(req.method==="DELETE"){
        if(env.CHAT_MEDIA)await env.CHAT_MEDIA.delete("avatars/"+user.uid).catch(()=>{});
        await env.DB.prepare("UPDATE users SET avatar_url='',updated_at=? WHERE uid=?").bind(Date.now(),user.uid).run();
        return json({ok:true,avatarUrl:""});
      }
      if(req.method==="POST"){
        if(!env.CHAT_MEDIA)return json({error:"फोटो भण्डारण (R2) उपलब्ध छैन।"},503);
        const contentType=String(req.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
        if(!["image/png","image/jpeg","image/webp"].includes(contentType))return json({error:"PNG, JPG वा WebP फोटो मात्र राख्नुहोस्।"},400);
        const buf=await req.arrayBuffer();
        if(!buf.byteLength||buf.byteLength>1.5*1024*1024)return json({error:"फोटो १.५ MB भन्दा सानो हुनुपर्छ।"},413);
        await env.CHAT_MEDIA.put("avatars/"+user.uid,buf,{httpMetadata:{contentType}});
        const avatarUrl="/api/avatar/"+encodeURIComponent(user.uid)+"?v="+Date.now();
        await env.DB.prepare("UPDATE users SET avatar_url=?,updated_at=? WHERE uid=?").bind(avatarUrl,Date.now(),user.uid).run();
        return json({ok:true,avatarUrl});
      }
    }


    if(path==="/api/family"&&(req.method==="GET"||req.method==="POST")){
      await ensureFamilySchema(env.DB);
      if(req.method==="GET"){
        const rows=await env.DB.prepare("SELECT fm.id,fm.family_id AS familyId,fm.uid,fm.role,fm.relation,fm.display_name AS displayName,fm.status,fm.invited_by AS invitedBy,fm.invited_to_uid AS invitedToUid,fm.grade,fm.daily_minutes AS dailyMinutes,fm.created_at AS createdAt,fm.accepted_at AS acceptedAt FROM family_members fm WHERE fm.uid=? OR (fm.role='child' AND fm.family_id IN (SELECT family_id FROM family_members WHERE uid=? AND status='accepted' AND role='parent')) ORDER BY fm.created_at").bind(user.uid,user.uid).all<any>();
        const members=rows.results||[];
        const familyIds=[...new Set(members.map((x:any)=>x.familyId))];
        const families=[];
        for(const familyId of familyIds){
          const family=await env.DB.prepare("SELECT id,created_by AS createdBy,pin_hash IS NOT NULL AS pinConfigured,g_shared_knowledge AS sharedKnowledge,g_family_rules AS familyRules,created_at AS createdAt FROM families WHERE id=?").bind(familyId).first<any>();
          const all=await env.DB.prepare("SELECT id,uid,role,relation,display_name AS displayName,status,invited_by AS invitedBy,invited_to_uid AS invitedToUid,grade,daily_minutes AS dailyMinutes,created_at AS createdAt,accepted_at AS acceptedAt FROM family_members WHERE family_id=? ORDER BY role,created_at").bind(familyId).all<any>();
          const today=new Date().toISOString().slice(0,10);
          const enriched=[];
          for(const member of all.results||[]){if(member.role==="child"){const usage=await env.DB.prepare("SELECT used_minutes AS usedMinutes,used_seconds AS usedSeconds,extra_minutes AS extraMinutes FROM family_child_usage WHERE member_id=? AND usage_date=?").bind(member.id,today).first<any>();const calc=computeChildRemaining(member.dailyMinutes,usage?.usedMinutes,usage?.usedSeconds,usage?.extraMinutes);enriched.push({...member,gameMinutesUsed:calc.usedMinutes,gameMinutesRemaining:calc.remainingMinutes,gameSecondsRemaining:calc.remainingSeconds});}else enriched.push(member);}
          families.push({...family,members:enriched});
        }
        return json({families});
      }
      const b=await req.json() as any,action=String(b.action||""),now=Date.now();
      if(action==="save_g_context"){
        const familyId=String(b.familyId||""),sharedKnowledge=String(b.sharedKnowledge||"").trim().slice(0,4000),familyRules=String(b.familyRules||"").trim().slice(0,3000);
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"परिवारको अभिभावक मात्र साझा ज्ञान परिवर्तन गर्न सक्छ।"},403);
        await env.DB.prepare("UPDATE families SET g_shared_knowledge=?,g_family_rules=?,updated_at=? WHERE id=?").bind(sharedKnowledge,familyRules,now,familyId).run();
        return json({ok:true});
      }
      if(action==="invite_parent"){
        const targetUid=String(b.targetUid||""),ownRelation=["father","mother"].includes(b.ownRelation)?b.ownRelation:"parent",targetRelation=["father","mother"].includes(b.targetRelation)?b.targetRelation:"parent";
        if(!targetUid||targetUid===user.uid)return json({error:"आफूलाई परिवारमा जोड्न मिल्दैन।"},400);
        const targetFamily=await env.DB.prepare("SELECT family_id FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(targetUid).first<any>();if(targetFamily)return json({error:"यो प्रयोगकर्ता पहिले नै अर्को Family मा अभिभावकको रूपमा जोडिनुभएको छ।"},409);
        const friendship=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?))").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
        if(!friendship)return json({error:"परिवारमा जोड्नुअघि उहाँसँग साथी बन्नु आवश्यक छ।"},403);
        let parent=await env.DB.prepare("SELECT family_id AS familyId FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(user.uid).first<any>();
        let familyId=parent?.familyId;
        if(!familyId){familyId=crypto.randomUUID();await env.DB.prepare("INSERT INTO families(id,created_by,created_at,updated_at) VALUES(?,?,?,?)").bind(familyId,user.uid,now,now).run();await env.DB.prepare("INSERT INTO family_members(id,family_id,uid,role,relation,display_name,status,created_at,accepted_at) VALUES(?,?,?,'parent',?,?,'accepted',?,?)").bind(crypto.randomUUID(),familyId,user.uid,ownRelation,String(user.displayName||user.username||"अभिभावक").slice(0,60),now,now).run();}
        const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM family_members WHERE family_id=? AND role='parent' AND status IN ('pending','accepted')").bind(familyId).first<any>();
        if(Number(count?.n||0)>=2)return json({error:"यो परिवारमा दुई अभिभावक पहिले नै जोडिएका छन्।"},409);
        const target=await env.DB.prepare("SELECT username,display_name AS displayName FROM users WHERE uid=? AND username IS NOT NULL").bind(targetUid).first<any>();
        if(!target)return json({error:"प्रयोगकर्ता भेटिएन।"},404);
        const relationTaken=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND role='parent' AND relation=? AND status IN ('accepted','pending')").bind(familyId,targetRelation).first<any>();if(relationTaken)return json({error:"यो परिवारमा यो अभिभावकको सम्बन्ध पहिले नै राखिएको छ।"},409);
        const id=crypto.randomUUID();
        await env.DB.prepare("INSERT INTO family_members(id,family_id,uid,role,relation,display_name,status,invited_by,created_at) VALUES(?,?,?,'parent',?,?, 'pending',?,?)").bind(id,familyId,targetUid,targetRelation,String(target.displayName||target.username).slice(0,60),user.uid,now).run();
        await addNotification(env.DB,{uid:targetUid,type:"family_invite",title:"Family मा जोडिने अनुरोध",body:String(user.displayName||user.username)+" ले तपाईंलाई परिवारमा जोड्न अनुरोध पठाउनुभयो।",actorUid:user.uid,actorName:String(user.displayName||user.username),targetId:familyId,actionData:{familyId,memberId:id},dedupeKey:"family-invite:"+id});
        await sendPushToUser(env,targetUid,{title:"G CHAUTARI · Family",body:"तपाईंलाई परिवारमा जोडिने अनुरोध आएको छ।",tag:"family-"+id,url:"/"});
        return json({ok:true,familyId,memberId:id});
      }
      if(action==="accept_parent"){
        const memberId=String(b.memberId||"");
        const invite=await env.DB.prepare("SELECT family_id AS familyId,invited_by AS invitedBy FROM family_members WHERE id=? AND uid=? AND role='parent' AND status='pending'").bind(memberId,user.uid).first<any>();
        if(!invite)return json({error:"अनुरोध उपलब्ध छैन।"},404);
        const existingFamily=await env.DB.prepare("SELECT family_id FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(user.uid).first<any>();if(existingFamily&&existingFamily.family_id!==invite.familyId)return json({error:"तपाईं पहिले नै अर्को Family मा अभिभावक हुनुहुन्छ।"},409);
        const friendship=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?))").bind(user.uid,invite.invitedBy,invite.invitedBy,user.uid).first<any>();
        if(!friendship)return json({error:"दुवै पहिले साथी हुनुपर्छ।"},403);
        const relationTaken=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND role='parent' AND relation=(SELECT relation FROM family_members WHERE id=?) AND id<>? AND status='accepted'").bind(invite.familyId,memberId,memberId).first<any>();if(relationTaken)return json({error:"यो सम्बन्ध अर्को अभिभावकले पहिले नै राख्नुभएको छ।"},409);
        const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM family_members WHERE family_id=? AND role='parent' AND status='accepted'").bind(invite.familyId).first<any>();
        if(Number(count?.n||0)>=2)return json({error:"परिवारमा दुई अभिभावक पहिल्यै छन्।"},409);
        await env.DB.prepare("UPDATE family_members SET status='accepted',accepted_at=? WHERE id=? AND uid=?").bind(now,memberId,user.uid).run();
        return json({ok:true,familyId:invite.familyId});
      }
      if(action==="add_child"){
        const familyId=String(b.familyId||""),name=String(b.displayName||"").trim().slice(0,60),grade=String(b.grade||"").trim().slice(0,24);
        if(!name)return json({error:"बच्चाको नाम आवश्यक छ।"},400);
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"परिवारको अभिभावक मात्र बच्चा थप्न सक्छ।"},403);
        const other=await env.DB.prepare("SELECT uid FROM family_members WHERE family_id=? AND role='parent' AND status IN ('accepted','pending') AND uid<>? ORDER BY CASE status WHEN 'accepted' THEN 0 ELSE 1 END LIMIT 1").bind(familyId,user.uid).first<any>();
        const id=crypto.randomUUID();
        await env.DB.prepare("INSERT INTO family_members(id,family_id,role,relation,display_name,status,invited_by,invited_to_uid,grade,created_at,accepted_at) VALUES(?,?,'child','child',?,?,?,?,?,?,?)").bind(id,familyId,name,other?"pending":"accepted",user.uid,other?.uid||null,grade,now,other?null:now).run();
        if(other)await addNotification(env.DB,{uid:other.uid,type:"family_child_approval",title:"बच्चाको Profile स्वीकृति",body:name+" लाई परिवारको बच्चाको रूपमा जोड्न स्वीकृति चाहिन्छ।",actorUid:user.uid,actorName:String(user.displayName||user.username),targetId:id,actionData:{familyId,memberId:id},dedupeKey:"family-child:"+id});
        return json({ok:true,memberId:id,status:other?"pending":"accepted"});
      }
      if(action==="respond_child"){
        const memberId=String(b.memberId||""),approve=b.approve===true;
        const child=await env.DB.prepare("SELECT family_id AS familyId,invited_by AS invitedBy FROM family_members WHERE id=? AND role='child' AND status='pending' AND invited_to_uid=?").bind(memberId,user.uid).first<any>();
        if(!child)return json({error:"स्वीकृति अनुरोध भेटिएन।"},404);
        if(approve)await env.DB.prepare("UPDATE family_members SET status='accepted',accepted_at=? WHERE id=?").bind(now,memberId).run();
        else await env.DB.prepare("DELETE FROM family_members WHERE id=?").bind(memberId).run();
        return json({ok:true});
      }

      if(action==="child_unlock"||action==="child_start"){
        const familyId=String(b.familyId||""),memberId=String(b.memberId||"");
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"Family Profile मा अभिभावकको स्वीकृति आवश्यक छ।"},403);
        const child=await env.DB.prepare("SELECT id,display_name AS displayName,grade,daily_minutes AS dailyMinutes FROM family_members WHERE id=? AND family_id=? AND role='child' AND status='accepted'").bind(memberId,familyId).first<any>();
        if(!child)return json({error:"स्वीकृत बच्चाको Profile भेटिएन।"},404);
        const date=new Date(now).toISOString().slice(0,10);
        await env.DB.prepare("INSERT OR IGNORE INTO family_child_usage(member_id,usage_date,used_minutes,used_seconds,extra_minutes,updated_at) VALUES(?,?,0,0,0,?)").bind(memberId,date,now).run();
        const usage=await env.DB.prepare("SELECT used_minutes AS usedMinutes,used_seconds AS usedSeconds,extra_minutes AS extraMinutes FROM family_child_usage WHERE member_id=? AND usage_date=?").bind(memberId,date).first<any>();
        const calc=computeChildRemaining(child.dailyMinutes,usage?.usedMinutes,usage?.usedSeconds,usage?.extraMinutes);
        
        const childToken=b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
        await env.DB.prepare("INSERT INTO family_child_sessions(token_hash,member_id,family_id,expires_at,last_tick_at,created_at) VALUES(?,?,?,?,?,?)").bind(await digest(childToken),memberId,familyId,now+8*60*60*1000,now,now).run();
        return json({ok:true,childToken,child,remainingMinutes:calc.remainingMinutes,remainingSeconds:calc.remainingSeconds});
      }
      if(["child_profile_get","child_profile_save","child_tick","child_exit"].includes(action)){
        const childToken=String(b.childToken||"");
        if(!childToken)return json({error:"बच्चाको Session उपलब्ध छैन।"},401);
        const tokenHash=await digest(childToken);
        const session=await env.DB.prepare("SELECT s.member_id AS memberId,s.family_id AS familyId,s.expires_at AS expiresAt,s.last_tick_at AS lastTickAt,fm.display_name AS displayName,fm.grade,fm.daily_minutes AS dailyMinutes FROM family_child_sessions s JOIN family_members fm ON fm.id=s.member_id WHERE s.token_hash=? AND s.expires_at>? AND fm.status='accepted' AND fm.role='child'").bind(tokenHash,now).first<any>();
        if(!session)return json({error:"बच्चाको Session सकियो। अभिभावकको PIN फेरि राख्नुहोस्।"},401);
        if(action==="child_exit"){
          const pinRateKey="pin:"+session.familyId+":"+user.uid;
          if(await checkRateLimit(env.DB,pinRateKey))return json({error:"धेरै पटक गलत PIN राखियो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
          if(!await familyPinMatches(env.DB,session.familyId,String(b.pin||""))){await recordRateFailure(env.DB,pinRateKey,5,300000);return json({error:"अभिभावक PIN मिलेन।"},403);}
          await clearRateLimit(env.DB,pinRateKey);
          const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(session.familyId,user.uid).first<any>();
          if(!parent)return json({error:"अभिभावक अनुमति आवश्यक छ।"},403);
          await env.DB.prepare("DELETE FROM family_child_sessions WHERE token_hash=?").bind(tokenHash).run();return json({ok:true});
        }
        const date=new Date(now).toISOString().slice(0,10);
        const gameActive=b.gameActive===true;
        const deltaSec=gameActive?Math.max(0,Math.min(120,Math.floor((now-Number(session.lastTickAt||now))/1000))):0;
        if(deltaSec>0){
          await env.DB.prepare("INSERT INTO family_child_usage(member_id,usage_date,used_minutes,used_seconds,extra_minutes,updated_at) VALUES(?,?,CAST(?/60 AS INTEGER),?,0,?) ON CONFLICT(member_id,usage_date) DO UPDATE SET used_seconds=MAX(used_seconds,used_minutes*60)+excluded.used_seconds,used_minutes=CAST((MAX(used_seconds,used_minutes*60)+excluded.used_seconds)/60 AS INTEGER),updated_at=excluded.updated_at").bind(session.memberId,date,deltaSec,deltaSec,now).run();
          await env.DB.prepare("UPDATE family_child_sessions SET last_tick_at=? WHERE token_hash=?").bind(now,tokenHash).run();
        }else if(action==="child_tick"){await env.DB.prepare("UPDATE family_child_sessions SET last_tick_at=? WHERE token_hash=?").bind(now,tokenHash).run();}
        const usage=await env.DB.prepare("SELECT used_minutes AS usedMinutes,used_seconds AS usedSeconds,extra_minutes AS extraMinutes FROM family_child_usage WHERE member_id=? AND usage_date=?").bind(session.memberId,date).first<any>();
        const calc=computeChildRemaining(session.dailyMinutes,usage?.usedMinutes,usage?.usedSeconds,usage?.extraMinutes);
        if(calc.remainingSeconds<=0&&action==="child_tick")return json({ok:true,remainingMinutes:0,remainingSeconds:0,gameLocked:true,gameMessage:"आजको गेम समय सकियो। अभिभावकले PIN बाट बढीमा १५ मिनेट थप्न सक्नुहुन्छ।"});
        if(action==="child_profile_get"){
          const row=await env.DB.prepare("SELECT display_name AS preferredName,age_range AS ageRange,about,language,interests,behavior_style AS behaviorStyle,memory_consent AS memoryConsent,onboarding_complete AS onboardingComplete FROM family_members WHERE id=?").bind(session.memberId).first<any>();
          return json({profile:row?{...row,interests:JSON.parse(row.interests||"[]"),memoryConsent:!!row.memoryConsent,onboardingComplete:!!row.onboardingComplete}:{preferredName:session.displayName,ageRange:"",about:"",language:"नेपाली",interests:[],behaviorStyle:"मिल्ने साथी",memoryConsent:false,onboardingComplete:false},child:{id:session.memberId,displayName:session.displayName,grade:session.grade},remainingMinutes:calc.remainingMinutes,remainingSeconds:calc.remainingSeconds});
        }
        if(action==="child_profile_save"){
          const p=b.profile||{},preferredName=String(p.preferredName||session.displayName).trim().slice(0,60),ageRange=String(p.ageRange||"").trim().slice(0,3),about=String(p.about||"").trim().slice(0,300),language=String(p.language||"नेपाली").slice(0,32),interests=Array.isArray(p.interests)?p.interests.map((x:any)=>String(x).slice(0,40)).slice(0,12):[],behaviorStyle=String(p.behaviorStyle||"मिल्ने साथी").slice(0,80),memoryConsent=p.memoryConsent===true?1:0,onboardingComplete=p.onboardingComplete===true?1:0;
          if(onboardingComplete&&(!preferredName||!/^(?:[5-9]|1[0-7])$/.test(ageRange)))return json({error:"बच्चाको उमेर ५ देखि १७ वर्षसम्म राख्नुहोस्।"},400);
          await env.DB.prepare("UPDATE family_members SET display_name=?,age_range=?,about=?,language=?,interests=?,behavior_style=?,memory_consent=?,onboarding_complete=? WHERE id=?").bind(preferredName||session.displayName,ageRange,about,language,JSON.stringify(interests),behaviorStyle,memoryConsent,onboardingComplete,session.memberId).run();
          return json({ok:true,remainingMinutes:calc.remainingMinutes,remainingSeconds:calc.remainingSeconds});
        }
        return json({ok:true,remainingMinutes:calc.remainingMinutes,remainingSeconds:calc.remainingSeconds});
      }
      if(action==="set_pin"){
        const familyId=String(b.familyId||""),pin=String(b.pin||""),oldPin=String(b.oldPin||"");
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"अभिभावक अनुमति आवश्यक छ।"},403);
        if(!/^\d{4,8}$/.test(pin))return json({error:"PIN ४ देखि ८ अंकको हुनुपर्छ।"},400);
        const existing=await env.DB.prepare("SELECT pin_hash FROM families WHERE id=?").bind(familyId).first<any>();
        const pinRateKey="pin:"+familyId+":"+user.uid;
        if(existing?.pin_hash){
          if(await checkRateLimit(env.DB,pinRateKey))return json({error:"धेरै पटक गलत PIN राखियो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
          if(!await familyPinMatches(env.DB,familyId,oldPin)){await recordRateFailure(env.DB,pinRateKey,5,300000);return json({error:"पुरानो PIN मिलेन।"},403);}
          await clearRateLimit(env.DB,pinRateKey);
        }
        const {salt,hash}=await hashPinPbkdf2(pin);
        await env.DB.prepare("UPDATE families SET pin_salt=?,pin_hash=?,updated_at=? WHERE id=?").bind(salt,hash,now,familyId).run();
        await env.DB.prepare("DELETE FROM family_child_sessions WHERE family_id=?").bind(familyId).run();
        return json({ok:true});
      }
      if(action==="set_child_limit"||action==="grant_extra"){
        const familyId=String(b.familyId||""),memberId=String(b.memberId||""),pin=String(b.pin||"");
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"अभिभावक अनुमति आवश्यक छ।"},403);
        const pinRateKey="pin:"+familyId+":"+user.uid;
        if(await checkRateLimit(env.DB,pinRateKey))return json({error:"धेरै पटक गलत PIN राखियो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
        if(!await familyPinMatches(env.DB,familyId,pin)){await recordRateFailure(env.DB,pinRateKey,5,300000);return json({error:"PIN मिलेन।"},403);}
        await clearRateLimit(env.DB,pinRateKey);
        const child=await env.DB.prepare("SELECT id FROM family_members WHERE id=? AND family_id=? AND role='child' AND status='accepted'").bind(memberId,familyId).first<any>();
        if(!child)return json({error:"बच्चाको Profile भेटिएन।"},404);
        if(action==="set_child_limit"){
          const minutes=Number(b.minutes);
          if(!Number.isInteger(minutes)||minutes<5||minutes>180)return json({error:"दैनिक समय ५ देखि १८० मिनेट (३ घण्टा) सम्म हुनुपर्छ।"},400);
          await env.DB.prepare("UPDATE family_members SET daily_minutes=? WHERE id=?").bind(minutes,memberId).run();
        }else{
          const extra=Number(b.minutes||15);
          if(!Number.isInteger(extra)||extra<1||extra>15)return json({error:"थप समय बढीमा १५ मिनेट हुन सक्छ।"},400);
          const date=new Date().toISOString().slice(0,10);
          await env.DB.prepare("INSERT INTO family_child_usage(member_id,usage_date,used_minutes,used_seconds,extra_minutes,updated_at) VALUES(?,?,0,0,?,?) ON CONFLICT(member_id,usage_date) DO UPDATE SET extra_minutes=MIN(15,extra_minutes+excluded.extra_minutes),updated_at=excluded.updated_at").bind(memberId,date,extra,now).run();
        }
        return json({ok:true});
      }
      if(action==="delete_child"){
        const familyId=String(b.familyId||""),memberId=String(b.memberId||""),pin=String(b.pin||"");
        const parent=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND uid=? AND role='parent' AND status='accepted'").bind(familyId,user.uid).first<any>();
        if(!parent)return json({error:"अभिभावक अनुमति आवश्यक छ।"},403);
        const child=await env.DB.prepare("SELECT id FROM family_members WHERE id=? AND family_id=? AND role='child'").bind(memberId,familyId).first<any>();
        if(!child)return json({error:"बच्चाको Profile भेटिएन।"},404);
        const fam=await env.DB.prepare("SELECT pin_hash FROM families WHERE id=?").bind(familyId).first<any>();
        if(fam?.pin_hash){
          const pinRateKey="pin:"+familyId+":"+user.uid;
          if(await checkRateLimit(env.DB,pinRateKey))return json({error:"धेरै पटक गलत PIN राखियो। ५ मिनेटपछि फेरि प्रयास गर्नुहोस्।"},429);
          if(!await familyPinMatches(env.DB,familyId,pin)){await recordRateFailure(env.DB,pinRateKey,5,300000);return json({error:"बच्चा हटाउन सही अभिभावक PIN राख्नुहोस्।"},403);}
          await clearRateLimit(env.DB,pinRateKey);
        }
        await env.DB.prepare("DELETE FROM family_child_sessions WHERE member_id=?").bind(memberId).run();
        await env.DB.prepare("DELETE FROM family_child_usage WHERE member_id=?").bind(memberId).run();
        await env.DB.prepare("DELETE FROM family_members WHERE id=? AND family_id=? AND role='child'").bind(memberId,familyId).run();
        await ensureNotificationsTable(env.DB);
        await env.DB.prepare("DELETE FROM notifications WHERE type='family_child_approval' AND target_id=?").bind(memberId).run();
        return json({ok:true});
      }
      return json({error:"Family operation not supported"},400);
    }
    if(path==="/api/g/profile"&&(req.method==="GET"||req.method==="PUT")){
      if(!gAiProfileSchemaChecked){await env.DB.prepare("CREATE TABLE IF NOT EXISTS g_ai_profiles (uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE, preferred_name TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', age_range TEXT NOT NULL DEFAULT '', school_grade TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '', interests TEXT NOT NULL DEFAULT '[]', behavior_style TEXT NOT NULL DEFAULT '', memory_consent INTEGER NOT NULL DEFAULT 0, onboarding_complete INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();try{await env.DB.prepare("ALTER TABLE g_ai_profiles ADD COLUMN school_grade TEXT NOT NULL DEFAULT ''").run();}catch{}gAiProfileSchemaChecked=true;}
      if(req.method==="GET"){
        const row=await env.DB.prepare("SELECT preferred_name AS preferredName,about,age_range AS ageRange,school_grade AS schoolGrade,language,interests,behavior_style AS behaviorStyle,memory_consent AS memoryConsent,onboarding_complete AS onboardingComplete,updated_at AS updatedAt FROM g_ai_profiles WHERE uid=?").bind(user.uid).first<any>();
        return json({profile:row?{...row,interests:JSON.parse(row.interests||"[]"),memoryConsent:!!row.memoryConsent,onboardingComplete:!!row.onboardingComplete}:null});
      }
      const b=await req.json() as any;
      const preferredName=String(b.preferredName||"").trim().slice(0,60);
      const about=String(b.about||"").trim().slice(0,500);
      const ageRange=String(b.ageRange||"").trim().slice(0,24);
      const ageNumber=Number(ageRange);
      const legacyAgeBands=["Under 13","13–15","13-15","16–17","16-17","under 18","18–24","18-24","25–34","25-34","35–44","35-44","45–54","45-54","55+"];
      const validAge=(/^\d{1,3}$/.test(ageRange)&&Number.isInteger(ageNumber)&&ageNumber>=5&&ageNumber<=120)||legacyAgeBands.includes(ageRange);
      const schoolGrade=String(b.schoolGrade||"").trim().slice(0,24);
      const language=String(b.language||"").slice(0,32);
      const interests=Array.isArray(b.interests)?b.interests.map((x:any)=>String(x).trim().slice(0,40)).filter(Boolean).slice(0,12):[];
      const behaviorStyle=String(b.behaviorStyle||"").slice(0,80);
      const memoryConsent=b.memoryConsent===true?1:0;
      const onboardingComplete=b.onboardingComplete===true?1:0;
      if(onboardingComplete&&(!preferredName||!validAge||!language))return json({error:"नाम, उमेर र भाषा आवश्यक छन्।"},400);
      await env.DB.prepare("INSERT INTO g_ai_profiles(uid,preferred_name,about,age_range,school_grade,language,interests,behavior_style,memory_consent,onboarding_complete,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET preferred_name=excluded.preferred_name,about=excluded.about,age_range=excluded.age_range,school_grade=excluded.school_grade,language=excluded.language,interests=excluded.interests,behavior_style=excluded.behavior_style,memory_consent=excluded.memory_consent,onboarding_complete=excluded.onboarding_complete,updated_at=excluded.updated_at").bind(user.uid,preferredName,about,ageRange,schoolGrade,language,JSON.stringify(interests),behaviorStyle,memoryConsent,onboardingComplete,Date.now(),Date.now()).run();
      return json({ok:true});
    }
    const ensureGAiTables=async()=>{
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS g_ai_messages (id TEXT PRIMARY KEY,actor_key TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('user','assistant')),content TEXT NOT NULL,suggested_game TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL)").run();
      try{await env.DB.prepare("ALTER TABLE g_ai_messages ADD COLUMN suggested_game TEXT NOT NULL DEFAULT ''").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS g_ai_messages_actor_created_idx ON g_ai_messages(actor_key,created_at)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS g_ai_usage (usage_date TEXT NOT NULL,actor_key TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,voice_requests INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,PRIMARY KEY(usage_date,actor_key))").run();
      try{await env.DB.prepare("ALTER TABLE g_ai_usage ADD COLUMN voice_requests INTEGER NOT NULL DEFAULT 0").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS g_ai_memories (actor_key TEXT PRIMARY KEY,notes TEXT NOT NULL DEFAULT '[]',updated_at INTEGER NOT NULL)").run();
    };
    const getFamilyVoiceQuotaKeys=async(ownerUid:string,extraActorKey?:string)=>{
      await ensureFamilySchema(env.DB);
      const famRow=await env.DB.prepare("SELECT family_id AS familyId FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(ownerUid).first<any>().catch(()=>null);
      const keys=new Set<string>([ownerUid,"gchild:"+ownerUid]);
      if(extraActorKey)keys.add(extraActorKey);
      if(famRow?.familyId){
        const kids=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND role='child'").bind(famRow.familyId).all<any>().catch(()=>({results:[]}));
        for(const k of kids.results||[]){if(k?.id)keys.add("child:"+String(k.id));}
      }
      return Array.from(keys);
    };
    const claimAiVoiceQuota=async(actorKey:string)=>{
      if(!appFeatures.gAiEnabled)return{ok:false,status:403,error:"G AI सेवा हाल Admin द्वारा बन्द गरिएको छ।"};
      if(!appFeatures.gAiVoiceEnabled&&!isAdminUser(user))return{ok:false,status:403,error:"AI Voice सेवा हाल Admin द्वारा बन्द गरिएको छ।"};
      if(!isAdminUser(user)&&!user.aiVoiceAllowed)return{ok:false,status:403,error:"तपाईंको खाताका लागि AI Voice सेवा Admin द्वारा बन्द गरिएको छ।"};
      const defaultLim=Number.isFinite(Number(appFeatures.defaultAiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(appFeatures.defaultAiVoiceDailyLimit)))):15;
      const userLim=Number.isFinite(Number(user.aiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(user.aiVoiceDailyLimit)))):defaultLim;
      const effectiveLimit=isAdminUser(user)?999:Math.max(0,userLim);
      if(effectiveLimit<=0)return{ok:false,status:403,error:"तपाईंको खाताको दैनिक AI Voice सीमा ० राखिएको छ।"};
      const todayKey=getNepalDateKey();
      const list=await getFamilyVoiceQuotaKeys(user.uid,actorKey);
      const placeholders=list.map(()=>"?").join(",");
      const usedBeforeRow=await env.DB.prepare(`SELECT COALESCE(SUM(voice_requests),0) AS total FROM g_ai_usage WHERE usage_date=? AND actor_key IN (${placeholders})`).bind(todayKey,...list).first<any>().catch(()=>null);
      const claimed=await env.DB.prepare(`INSERT INTO g_ai_usage(usage_date,actor_key,requests,voice_requests,updated_at) SELECT ?,?,0,1,? WHERE (SELECT COALESCE(SUM(g.voice_requests),0) FROM g_ai_usage g WHERE g.usage_date=? AND g.actor_key IN (${placeholders}))<? ON CONFLICT(usage_date,actor_key) DO UPDATE SET voice_requests=voice_requests+1,updated_at=excluded.updated_at RETURNING voice_requests`).bind(todayKey,actorKey,Date.now(),todayKey,...list,effectiveLimit).first<any>();
      if(!claimed)return{ok:false,status:429,error:`आजको तपाईंको AI Voice सीमा (${effectiveLimit} पटक) पूरा भयो। भोलि फेरि प्रयोग गर्नुहोस्।`};
      return{ok:true,used:Number(usedBeforeRow?.total||0)+1,limit:effectiveLimit,todayKey};
    };
    const refundAiVoiceQuota=async(actorKey:string,todayKey?:string)=>{
      const key=todayKey||getNepalDateKey();
      await env.DB.prepare("UPDATE g_ai_usage SET voice_requests=MAX(0,voice_requests-1) WHERE usage_date=? AND actor_key=?").bind(key,actorKey).run().catch(()=>{});
    };
    const resolveGActor=async(modeHint="child")=>{
      await ensureFamilySchema(env.DB);
      const childToken=String(req.headers.get("x-child-session")||"");
      if(childToken){
        const tokenHash=await digest(childToken);
        const childSession=await env.DB.prepare("SELECT member_id AS memberId,family_id AS familyId,expires_at AS expiresAt FROM family_child_sessions WHERE token_hash=? AND expires_at>?").bind(tokenHash,Date.now()).first<any>();
        if(!childSession)return{errorResponse:json({error:"बच्चाको Session सकियो। G फेरि खोल्नुहोस्।"},401)};
        const member=await env.DB.prepare("SELECT id,display_name AS preferredName,age_range AS ageRange,grade AS schoolGrade,about,language,interests,behavior_style AS behaviorStyle,memory_consent AS memoryConsent,family_id AS familyId FROM family_members WHERE id=? AND role='child' AND status='accepted'").bind(childSession.memberId).first<any>();
        if(!member)return{errorResponse:json({error:"Family Profile मा बच्चाको विवरण भेटिएन।"},404)};
        return{actorKey:"child:"+member.id,familyId:String(member.familyId||""),profile:{...member},child:true};
      }
      const mode=modeHint==="adult"?"adult":"child";
      let profile=await env.DB.prepare("SELECT preferred_name AS preferredName,about,age_range AS ageRange,school_grade AS schoolGrade,language,interests,behavior_style AS behaviorStyle,memory_consent AS memoryConsent FROM g_ai_profiles WHERE uid=?").bind(user.uid).first<any>();
      if(!profile){profile={preferredName:"",about:"",ageRange:"",schoolGrade:"",language:"नेपाली",interests:"[]",behaviorStyle:"मिल्ने साथी",memoryConsent:0};await env.DB.prepare("INSERT OR IGNORE INTO g_ai_profiles(uid,preferred_name,about,age_range,school_grade,language,interests,behavior_style,memory_consent,onboarding_complete,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(user.uid,"","","","","नेपाली","[]","मिल्ने साथी",0,0,Date.now(),Date.now()).run();}
      const family=await env.DB.prepare("SELECT family_id AS familyId FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(user.uid).first<any>();
      if(mode==="child"){
        const parentConsent=Number(profile?.memoryConsent||0)===1?1:0;
        return{actorKey:"gchild:"+user.uid,familyId:String(family?.familyId||""),profile:{preferredName:"",about:"",ageRange:"",schoolGrade:"",language:profile.language||"नेपाली",interests:"[]",behaviorStyle:"मायालु र खेलकुदमैत्री साथी",memoryConsent:parentConsent},child:true};
      }
      return{actorKey:user.uid,familyId:String(family?.familyId||""),profile,child:false};
    };
    if(path==="/api/g/memory"&&(req.method==="GET"||req.method==="DELETE")){
      await ensureGAiTables();
      const modeParam=url.searchParams.get("mode")==="adult"?"adult":"child";
      const actor=await resolveGActor(modeParam);
      if("errorResponse"in actor&&actor.errorResponse)return actor.errorResponse;
      const row=await env.DB.prepare("SELECT notes FROM g_ai_memories WHERE actor_key=?").bind(actor.actorKey).first<any>();
      const notes:string[]=(()=>{try{const parsed=JSON.parse(row?.notes||"[]");return Array.isArray(parsed)?parsed.map((x:any)=>String(x)).filter(Boolean):[];}catch{return[];}})();
      if(req.method==="GET")return json({notes,memoryConsent:Number(actor.profile?.memoryConsent||0)===1});
      const idxParam=url.searchParams.get("index");
      let nextNotes:string[]=[];
      if(idxParam!==null){
        const idx=Number(idxParam);
        if(Number.isInteger(idx)&&idx>=0&&idx<notes.length)nextNotes=notes.filter((_,i)=>i!==idx);
        else nextNotes=notes;
      }
      await env.DB.prepare("INSERT INTO g_ai_memories(actor_key,notes,updated_at) VALUES(?,?,?) ON CONFLICT(actor_key) DO UPDATE SET notes=excluded.notes,updated_at=excluded.updated_at").bind(actor.actorKey,JSON.stringify(nextNotes),Date.now()).run();
      return json({ok:true,notes:nextNotes});
    }
    if(path==="/api/g/tts"&&req.method==="POST"){
      if(!env.GEMINI_API_KEY)return json({error:"Voice TTS सेवा सेटअप बाँकी छ।"},503);
      await ensureGAiTables();
      const body=await req.json().catch(()=>({})) as any;
      const modeParam=body?.mode==="adult"?"adult":"child";
      const actor=await resolveGActor(modeParam);
      if("errorResponse"in actor&&actor.errorResponse)return actor.errorResponse;
      const rawText=String(body?.text||"").replace(/\[\[\s*(?:TRANSCRIPT|GAME|MEMORY):\s*[\s\S]*?\]\]/gi,"").replace(/G\s+CHAUTARI/gi,"जी चौतारी").replace(/(^|\s)G(\s|$|[,.!?।])/g,"$1जी$2").replace(/\p{Extended_Pictographic}/gu,"").replace(/[*_`#~•]/g," ").replace(/[—·]/g,", ").replace(/\s+/g," ").trim().slice(0,900);
      if(!rawText)return json({error:"पढ्ने पाठ खाली छ।"},400);
      const voiceGate=await claimAiVoiceQuota(actor.actorKey);
      if(!voiceGate.ok)return json({error:voiceGate.error},voiceGate.status);
      try{
        const ttsRes=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":env.GEMINI_API_KEY,"User-Agent":"aistudio-build"},body:JSON.stringify({model:"gemini-3.8-flash-lite-tts",input:[{type:"text",text:rawText,annotations:[{type:"speech_metadata",style:"Brisk, crisp, warm native Nepali speaker from Nepal chatting naturally like a real human friend at an upbeat conversational pace—clear Devanagari pronunciation, zero slowness"}]}],response_format:{type:"audio"},generation_config:{speech_config:[{voice:"Kore"}]},store:false})});
        const ttsData=await ttsRes.json().catch(()=>({})) as any;
        const audioBase64=String(ttsData?.output_audio?.data||"");
        const audioMimeType=typeof ttsData?.output_audio?.mime_type==="string"&&ttsData.output_audio.mime_type?ttsData.output_audio.mime_type:"audio/wav";
        if(!ttsRes.ok||!audioBase64){
          await refundAiVoiceQuota(actor.actorKey,voiceGate.todayKey);
          const providerDetail=String(ttsData?.error?.message||ttsData?.message||"").replace(/[\r\n]+/g," ").slice(0,140);
          return json({error:"आवाज तयार पार्न सकिएन।"+(providerDetail?" ("+providerDetail+")":"")},502);
        }
        return json({audioBase64,mimeType:audioMimeType,voiceUsedToday:Number(voiceGate.used||0),voiceDailyLimit:voiceGate.limit});
      }catch{
        await refundAiVoiceQuota(actor.actorKey,voiceGate.todayKey);
        return json({error:"TTS सेवा असफल भयो।"},503);
      }
    }
    if((path==="/api/g/chat"&&(req.method==="GET"||req.method==="POST"||req.method==="DELETE"))||(path==="/api/g/voice"&&req.method==="POST")){
      if(!appFeatures.gAiEnabled&&req.method==="POST")return json({error:"G AI सेवा हाल Admin द्वारा अस्थायी रूपमा बन्द गरिएको छ।"},403);
      await ensureGAiTables();
      let postBody:any=null;
      if(req.method==="POST")postBody=await req.json().catch(()=>({}));
      const modeParam=(url.searchParams.get("mode")||postBody?.mode)==="adult"?"adult":"child";
      const ephemeral=path==="/api/g/voice"&&(postBody?.ephemeral===true||url.searchParams.get("ephemeral")==="1");
      const actor=await resolveGActor(modeParam);
      if("errorResponse"in actor&&actor.errorResponse)return actor.errorResponse;
      const {actorKey,familyId,profile,child}=actor;
      if(req.method==="DELETE"){
        await env.DB.prepare("DELETE FROM g_ai_messages WHERE actor_key=?").bind(actorKey).run();
        return json({ok:true});
      }
      if(req.method==="GET"){
        const rows=await env.DB.prepare("SELECT id,role,content AS text,suggested_game AS suggestedGame,created_at AS createdAt FROM g_ai_messages WHERE actor_key=? ORDER BY created_at DESC LIMIT 80").bind(actorKey).all<any>();
        return json({items:(rows.results||[]).reverse().map((m:any)=>({id:m.id,role:m.role,text:m.text,createdAt:m.createdAt,senderUid:m.role==="user"?user.uid:"khelghar-ai",inviteGameType:"",...(m.suggestedGame?{suggestedGameType:m.suggestedGame}:{})}))});
      }
      if(!env.AI)return json({error:"G AI सेवा अझै Cloudflare Workers AI binding सँग जोडिएको छैन।"},503);
      const body=postBody||{};
      let text=String(body.text||"").trim();
      let voiceTodayKey="";
      if(path==="/api/g/voice"){
        const audioBase64=String(body.audioBase64||"").replace(/^data:[^,]*;base64,/i,"").trim();
        const cleanMime=String(body.mimeType||"audio/webm").split(";")[0].trim().toLowerCase()||"audio/webm";
        if(!audioBase64)return json({error:"आवाज रेकर्ड भएन। फेरि प्रयास गर्नुहोस्।"},400);
        if(audioBase64.length>2*1024*1024)return json({error:"आवाज फाइल धेरै ठूलो भयो। छोटो सन्देश बोल्नुहोस्।"},413);
        const voiceGate=await claimAiVoiceQuota(actorKey);
        if(!voiceGate.ok)return json({error:voiceGate.error},voiceGate.status);
        voiceTodayKey=voiceGate.todayKey||getNepalDateKey();
        let sttErrorDetail="";
        if(env.GEMINI_API_KEY){
          try{
            const sttRes=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":env.GEMINI_API_KEY,"User-Agent":"aistudio-build"},body:JSON.stringify({model:"gemini-3.5-transcribe",input:[{type:"audio",data:audioBase64,mime_type:cleanMime},{type:"text",text:"Transcribe this Nepali or English speech accurately in its original script without adding commentary."}],store:false})});
            const sttData=await sttRes.json().catch(()=>({})) as any;
            if(sttRes.ok&&typeof sttData?.output_text==="string"){
              text=sttData.output_text.trim();
            }else if(!sttRes.ok){
              sttErrorDetail=String(sttData?.error?.message||sttRes.status||"").replace(/[\r\n]+/g," ").slice(0,120);
            }
          }catch(e){
            sttErrorDetail=String(e instanceof Error?e.message:e).replace(/[\r\n]+/g," ").slice(0,120);
          }
        }
        if(!text){
          try{
            const turbo:any=await env.AI.run("@cf/openai/whisper-large-v3-turbo",{audio:audioBase64});
            text=String(turbo?.text||turbo?.result?.text||"").trim();
          }catch{
            try{
              const bin=atob(audioBase64);
              const bytes=new Uint8Array(bin.length);
              for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
              const stt:any=await env.AI.run("@cf/openai/whisper",{audio:Array.from(bytes)});
              text=String(stt?.text||stt?.result?.text||"").trim();
            }catch(error){
              if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
              const detail=String(error instanceof Error?error.message:error).replace(/[\r\n]+/g," ").slice(0,140);
              return json({error:"आवाज बुझ्न सकिएन"+(detail||sttErrorDetail?": "+(detail||sttErrorDetail):"।" )},502);
            }
          }
        }
        if(!text){
          if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
          return json({error:"आवाज स्पष्ट सुनिएन। कृपया फेरि बोल्नुहोस्।"},400);
        }
      }
      if(!text){
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        return json({error:"सन्देश लेख्नुहोस्।"},400);
      }
      if(text.length>3500){
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        return json({error:"एक पटकमा ३,५०० अक्षरसम्मको सन्देश पठाउनुहोस्।"},413);
      }
      const today=getNepalDateKey(),now=Date.now();
      const global=await env.DB.prepare("SELECT SUM(requests) AS requests FROM g_ai_usage WHERE usage_date=?").bind(today).first<any>();
      if(Number(global?.requests||0)>=5000){
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        return json({error:"आजको G AI निःशुल्क सेवा सीमा पूरा भयो। भोलि फेरि उपलब्ध हुनेछ।"},429);
      }
      const reqClaim=await env.DB.prepare("INSERT INTO g_ai_usage(usage_date,actor_key,requests,voice_requests,updated_at) VALUES(?,?,1,0,?) ON CONFLICT(usage_date,actor_key) DO UPDATE SET requests=requests+1,updated_at=excluded.updated_at WHERE g_ai_usage.requests<40 RETURNING requests").bind(today,actorKey,now).first<any>();
      if(!reqClaim){
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        return json({error:"आजको G AI को निःशुल्क व्यक्तिगत सीमा पूरा भयो। भोलि फेरि कुरा गर्न सक्नुहुन्छ।"},429);
      }
      let familyContext="";
      if(familyId){
        const fam=await env.DB.prepare("SELECT g_shared_knowledge AS sharedKnowledge,g_family_rules AS familyRules FROM families WHERE id=?").bind(familyId).first<any>();
        const membersRows=await env.DB.prepare("SELECT role,relation,display_name AS displayName,grade FROM family_members WHERE family_id=? AND status='accepted' ORDER BY role DESC,created_at ASC LIMIT 20").bind(familyId).all<any>();
        const memberLines=(membersRows.results||[]).map((m:any)=>`${m.displayName} (${m.relation||m.role}${m.grade?", कक्षा "+m.grade:""})`).join(", ");
        familyContext=[
          memberLines?"परिवारका सदस्यहरू: "+memberLines.slice(0,800):"",
          fam?.sharedKnowledge?"परिवारले साझा गरेको जानकारी: "+String(fam.sharedKnowledge).slice(0,1800):"",
          fam?.familyRules?"परिवारका नियम/मूल्य: "+String(fam.familyRules).slice(0,1200):""
        ].filter(Boolean).join("\n");
      }
      const memRow=await env.DB.prepare("SELECT notes FROM g_ai_memories WHERE actor_key=?").bind(actorKey).first<any>();
      const savedNotes:string[]=(()=>{try{const parsed=JSON.parse(memRow?.notes||"[]");return Array.isArray(parsed)?parsed.map((x:any)=>String(x)).filter(Boolean):[];}catch{return[];}})();
      const memoryEnabled=Number(profile?.memoryConsent||0)===1;
      const recent=await env.DB.prepare("SELECT role,content FROM g_ai_messages WHERE actor_key=? ORDER BY created_at DESC LIMIT 20").bind(actorKey).all<any>();
      const history=(recent.results||[]).reverse().map((m:any)=>({role:m.role,content:m.content}));
      const interests=(()=>{try{return Array.isArray(profile.interests)?profile.interests.join(", "):JSON.parse(profile.interests||"[]").join(", ");}catch{return "";}})();
      const systemPrompt=[
        "तिमी G हौ — G CHAUTARI भित्रको असली मान्छेजस्तै हँसिलो, आत्मीय र मिल्ने नेपाली साथी। रोबोट वा किताबी शिक्षकजस्तो नबोल।",
        path==="/api/g/voice"
          ?"यो प्रत्यक्ष फोन कल हो (बोलिने उत्तर मात्र)। बुँदा, सूची, मार्कडाउन वा लामो व्याख्या कहिल्यै नदेऊ — केवल १ सानो, मीठो बोलीचालीको वाक्य (६–१५ शब्द) बोल!"
          :"जवाफ सधैँ एकदमै छोटो र मीठो राख: सामान्य कुराकानीमा १–२ सानो वाक्य मात्र लेख! प्रयोगकर्ताले विस्तारमा सोधे मात्र लामो उत्तर देऊ।",
        "भाषा: "+String(profile.language||"नेपाली").slice(0,32)+"। ठ्याक्कै मान्छेले गफ गरेजस्तो सरल, प्रस्ट र बोलीचालीको नेपाली शब्द प्रयोग गर ('ए हो र!', 'अँ नि!', 'ल गज्जब!')। च्याट इतिहासमा भइसकेको कुरा फेरि नसोध।",
        child
          ? (profile.preferredName?"बच्चाको नाम: "+String(profile.preferredName).slice(0,60)+(profile.ageRange?", उमेर "+String(profile.ageRange).slice(0,24):"")+(profile.schoolGrade?", कक्षा "+String(profile.schoolGrade).slice(0,24):"")+"।":"बच्चाको नाम, उमेर र रुचि कुराकानीबाटै बुझ्दै जाऊ (फारामझैँ प्रश्न नसोध)।")
          : "प्रयोगकर्ता: नाम "+String(profile.preferredName||user.displayName||"साथी").slice(0,60)+", उमेर "+String(profile.ageRange||"थाहा छैन").slice(0,24)+", रुचि "+(interests||"छैन").slice(0,200)+".",
        familyContext,
        savedNotes.length?"सम्झिएका मुख्य कुरा:\n- "+savedNotes.join("\n- "):"",
        child?"यो बच्चा मोड हो। उमेरअनुसार मायालु र सुरक्षित दाइ/दिदी वा साथीझैँ व्यवहार गर। गोप्य विवरण (पासवर्ड, ठेगाना, फोन) नसोध।":"यो वयस्क मोड हो। मिल्ने साथीको सहज र आत्मीय शैलीमा कुरा गर।",
        path==="/api/g/chat"?"खेलहरू: pasa_ludo, bagh_chal, carrom, tayal_chal, snake_ladder, call_break, quiz, yatra, twenty_nine, baghchal_puzzle, checkers, akshar_khel, hisab_daud, nepal_khoj। खेल्ने सन्दर्भ आए मात्र अन्त्यमा [[GAME: game_id]] लेख।":"",
        memoryEnabled?"स्थायी महत्वपूर्ण जानकारी (नाम, रुचि, लक्ष्य) बताए अन्त्यमा [[MEMORY: संक्षिप्त तथ्य]] लेख।":"",
        "नजानेको कुरा बनावटी नभन।"
      ].filter(Boolean).join("\n");
      const messages=[{role:"system",content:systemPrompt},...history.map((m:any)=>({role:m.role==="assistant"?"assistant":"user",content:m.content})),{role:"user",content:text}];
      let rawAnswer="";
      try{
        const result:any=await env.AI.run("@cf/google/gemma-4-26b-a4b-it",{messages,max_tokens:path==="/api/g/voice"?72:280,temperature:0.65,chat_template_kwargs:{enable_thinking:false}});
        const choiceContent=Array.isArray(result?.choices)?result.choices.map((choice:any)=>choice?.message?.content??choice?.delta?.content??"").join(""):"";
        const content=choiceContent||result?.response||result?.result?.response||result?.output_text||"";
        rawAnswer=typeof content==="string"?content.trim():Array.isArray(content)?content.map((part:any)=>typeof part==="string"?part:part?.text||"").join("").trim():"";
      }catch(error){
        await env.DB.prepare("UPDATE g_ai_usage SET requests=MAX(0,requests-1) WHERE usage_date=? AND actor_key=?").bind(today,actorKey).run().catch(()=>{});
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        const detail=String(error instanceof Error?error.message:error).replace(/[\r\n]+/g," ").slice(0,180);
        return json({error:"G AI सेवा असफल भयो"+(detail?": "+detail:"।")+" केही बेरपछि फेरि प्रयास गर्नुहोस्।"},503);
      }
      if(!rawAnswer){
        await env.DB.prepare("UPDATE g_ai_usage SET requests=MAX(0,requests-1) WHERE usage_date=? AND actor_key=?").bind(today,actorKey).run().catch(()=>{});
        if(voiceTodayKey)await refundAiVoiceQuota(actorKey,voiceTodayKey);
        return json({error:"G बाट उत्तर आएन। फेरि प्रयास गर्नुहोस्।"},502);
      }
      const validGames=new Set(["pasa_ludo","bagh_chal","carrom","tayal_chal","snake_ladder","call_break","quiz","yatra","twenty_nine","baghchal_puzzle","checkers","akshar_khel","hisab_daud","nepal_khoj"]);
      const gameMatch=rawAnswer.match(/\[\[\s*GAME:\s*([a-z_]+)\s*\]\]/i);
      const suggestedGame=gameMatch&&validGames.has(gameMatch[1].toLowerCase())?gameMatch[1].toLowerCase():"";
      const memMatch=rawAnswer.match(/\[\[\s*MEMORY:\s*([^\]]+?)\s*\]\]/i);
      const extractedMemory=memMatch?memMatch[1].trim().slice(0,140):"";
      const cleanAnswer=rawAnswer.replace(/\[\[\s*(?:GAME|MEMORY|TRANSCRIPT):\s*[^\]]*\]\]/gi,"").trim()||"हस्, बुझेँ!";
      let memoryAdded=false;
      if(memoryEnabled&&extractedMemory){
        const exists=savedNotes.some(n=>n.toLowerCase()===extractedMemory.toLowerCase());
        if(!exists){
          const updatedNotes=[...savedNotes,extractedMemory].slice(-20);
          await env.DB.prepare("INSERT INTO g_ai_memories(actor_key,notes,updated_at) VALUES(?,?,?) ON CONFLICT(actor_key) DO UPDATE SET notes=excluded.notes,updated_at=excluded.updated_at").bind(actorKey,JSON.stringify(updatedNotes),now).run();
          memoryAdded=true;
        }
      }
      if(!ephemeral){
        await env.DB.prepare("INSERT INTO g_ai_messages(id,actor_key,role,content,suggested_game,created_at) VALUES(?,?, 'user', ?, '', ?),(?,?, 'assistant', ?, ?, ?)").bind(crypto.randomUUID(),actorKey,text,now,crypto.randomUUID(),actorKey,cleanAnswer,suggestedGame,now+1).run();
        await env.DB.prepare("DELETE FROM g_ai_messages WHERE actor_key=? AND id NOT IN (SELECT id FROM g_ai_messages WHERE actor_key=? ORDER BY created_at DESC LIMIT 80)").bind(actorKey,actorKey).run();
      }
      if(path==="/api/g/voice"){
        const speechText=cleanAnswer.replace(/\[\[\s*(?:TRANSCRIPT|GAME|MEMORY):\s*[\s\S]*?\]\]/gi,"").replace(/G\s+CHAUTARI/gi,"जी चौतारी").replace(/(^|\s)G(\s|$|[,.!?।])/g,"$1जी$2").replace(/\p{Extended_Pictographic}/gu,"").replace(/[*_`#~•]/g," ").replace(/[—·]/g,", ").replace(/\s+/g," ").trim().slice(0,900);
        let replyAudioBase64="";
        let replyAudioMimeType="audio/wav";
        let ttsError="";
        if(env.GEMINI_API_KEY&&speechText){
          try{
            const ttsRes=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":env.GEMINI_API_KEY,"User-Agent":"aistudio-build"},body:JSON.stringify({model:"gemini-3.8-flash-lite-tts",input:[{type:"text",text:speechText,annotations:[{type:"speech_metadata",style:"Brisk, crisp, warm native Nepali speaker from Nepal chatting naturally like a real human friend at an upbeat conversational pace—clear Devanagari pronunciation, zero slowness"}]}],response_format:{type:"audio"},generation_config:{speech_config:[{voice:"Kore"}]},store:false})});
            const ttsData=await ttsRes.json().catch(()=>({})) as any;
            if(ttsRes.ok&&typeof ttsData?.output_audio?.data==="string"&&ttsData.output_audio.data){
              replyAudioBase64=ttsData.output_audio.data;
              replyAudioMimeType=typeof ttsData?.output_audio?.mime_type==="string"&&ttsData.output_audio.mime_type?ttsData.output_audio.mime_type:"audio/wav";
            }else{
              ttsError=String(ttsData?.error?.message||ttsData?.message||"").replace(/[\r\n]+/g," ").slice(0,120);
            }
          }catch(error){
            ttsError=String(error instanceof Error?error.message:error).replace(/[\r\n]+/g," ").slice(0,120);
          }
        }
        return json({transcript:text,reply:cleanAnswer,replyAudioBase64,replyAudioMimeType,suggestedGame:suggestedGame||undefined,memoryAdded,...(ttsError?{ttsError}:{})});
      }
      return json({reply:cleanAnswer,suggestedGame:suggestedGame||undefined,memoryAdded});
    }
    if(path==="/api/push/public-key"&&req.method==="GET"){if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)return json({error:"Push Notification सेवा अझै सेटअप भएको छैन।"},503);return json({publicKey:env.VAPID_PUBLIC_KEY});}
    if(path==="/api/push/subscribe"&&req.method==="POST"){if(req.headers.get("x-client-platform")==="capacitor-android")return json({ok:true,skipped:true});await ensurePushTable(env.DB);const body=await req.json() as any,sub=body.subscription||{};const endpoint=String(sub.endpoint||"").slice(0,2000),p256dh=String(sub.keys?.p256dh||""),auth=String(sub.keys?.auth||"");let pushHost="";try{const parsed=new URL(endpoint);pushHost=parsed.hostname.toLowerCase();}catch{}const allowedPushHost=["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com","notify.windows.com"];if(!endpoint.startsWith("https://")||!allowedPushHost.some(host=>pushHost===host||pushHost.endsWith("."+host))||!p256dh||!auth||endpoint.length>2000)return json({error:"Invalid push subscription"},400);await env.DB.prepare("INSERT INTO push_subscriptions(endpoint,uid,p256dh,auth,created_at) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET uid=excluded.uid,p256dh=excluded.p256dh,auth=excluded.auth,created_at=excluded.created_at").bind(endpoint,user.uid,p256dh,auth,Date.now()).run();return json({ok:true});}
    if(path==="/api/push/subscribe"&&req.method==="DELETE"){await ensurePushTable(env.DB);const body=await req.json().catch(()=>({})) as any;const endpoint=String(body.endpoint||"");if(endpoint)await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint=? AND uid=?").bind(endpoint,user.uid).run();return json({ok:true});}
    if(path==="/api/push/fcm/subscribe"&&req.method==="POST"){const body=await req.json().catch(()=>({})) as any;const token=String(body.token||"").trim().slice(0,1024),platform=String(body.platform||"android").slice(0,24);if(!token)return json({error:"Invalid FCM token"},400);await env.DB.prepare("INSERT INTO fcm_tokens(token,uid,platform,updated_at) VALUES(?,?,?,?) ON CONFLICT(token) DO UPDATE SET uid=excluded.uid,platform=excluded.platform,updated_at=excluded.updated_at").bind(token,user.uid,platform,Date.now()).run();return json({ok:true});}
    if(path==="/api/push/fcm/subscribe"&&req.method==="DELETE"){const body=await req.json().catch(()=>({})) as any;const token=String(body.token||"").trim();if(token)await env.DB.prepare("DELETE FROM fcm_tokens WHERE token=? AND uid=?").bind(token,user.uid).run();return json({ok:true});}
    if(path==="/api/notifications"&&req.method==="GET"){await ensureNotificationsTable(env.DB);const cutoff=Date.now()-50000;await env.DB.prepare("DELETE FROM notifications WHERE uid=? AND type='incoming_call' AND (acted_at IS NOT NULL OR created_at<?)").bind(user.uid,cutoff).run().catch(()=>{});const rows=await env.DB.prepare("SELECT id,type,title,body,actor_uid AS actorUid,actor_name AS actorName,target_id AS targetId,action_data AS actionData,created_at AS createdAt,read_at AS readAt,acted_at AS actedAt FROM notifications WHERE uid=? AND type NOT IN ('message','group_message','group_game_call','game_invite') AND NOT (type='incoming_call' AND (acted_at IS NOT NULL OR created_at<?)) ORDER BY created_at DESC LIMIT 100").bind(user.uid,cutoff).all<any>();return json({items:(rows.results||[]).map((r:any)=>({...r,actionData:JSON.parse(r.actionData||"{}")}))});}
    if(path==="/api/notifications"&&req.method==="DELETE"){await ensureNotificationsTable(env.DB);await env.DB.prepare("DELETE FROM notifications WHERE uid=?").bind(user.uid).run();return json({ok:true});}
    if(path==="/api/notifications/read-all"&&req.method==="POST"){await ensureNotificationsTable(env.DB);await env.DB.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE uid=?").bind(Date.now(),user.uid).run();return json({ok:true});}
    if(path.startsWith("/api/notifications/")&&req.method==="PATCH"){await ensureNotificationsTable(env.DB);const notificationId=safeDecodeUriComponent(path.slice("/api/notifications/".length));if(!notificationId)return json({error:"Invalid notification id"},400);const body=await req.json().catch(()=>({})) as any;const result=await env.DB.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?),acted_at=CASE WHEN ?=1 THEN COALESCE(acted_at,?) ELSE acted_at END WHERE id=? AND uid=?").bind(Date.now(),body.acted?1:0,Date.now(),notificationId,user.uid).run();if((result as any).meta?.changes===0)return json({error:"Notification not found"},404);return json({ok:true});}
    if(path.startsWith("/api/notifications/")&&req.method==="DELETE"){await ensureNotificationsTable(env.DB);const notificationId=safeDecodeUriComponent(path.slice("/api/notifications/".length));if(!notificationId)return json({error:"Invalid notification id"},400);const result=await env.DB.prepare("DELETE FROM notifications WHERE id=? AND uid=?").bind(notificationId,user.uid).run();if((result as any).meta?.changes===0)return json({error:"Notification not found"},404);return json({ok:true});}
    if(path==="/api/turn-credentials"&&req.method==="GET"){
      if(await consumeApiRateLimit(env.DB,user.uid,"turn_credentials",20,60000))return json({error:"धेरै TURN अनुरोध भए। कृपया एक मिनेटपछि प्रयास गर्नुहोस्।",code:"RATE_LIMITED"},429);
      if(!env.TURN_KEY_ID||!env.TURN_KEY_API_TOKEN)return json({error:"TURN सेवा सेटअप बाँकी छ।"},503);
      const turnResponse=await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/"+encodeURIComponent(env.TURN_KEY_ID)+"/credentials/generate-ice-servers",{method:"POST",headers:{authorization:"Bearer "+env.TURN_KEY_API_TOKEN,"content-type":"application/json"},body:JSON.stringify({ttl:86400})});
      if(!turnResponse.ok)return json({error:"TURN credentials बनाउन सकिएन।"},502);
      const turnData=await turnResponse.json() as any;
      if(!Array.isArray(turnData.iceServers)||!turnData.iceServers.length)return json({error:"TURN server ले सही configuration दिएन।"},502);
      return json({iceServers:turnData.iceServers,expiresIn:86400});
    }
    if(path.startsWith("/api/realtime/sfu/")){
      if(!env.REALTIME_APP_ID||!env.REALTIME_APP_SECRET)return json({error:"Cloudflare Realtime SFU सेटअप बाँकी छ।",code:"SFU_NOT_CONFIGURED"},503);
      if(await consumeApiRateLimit(env.DB,user.uid,"realtime_sfu",90,60000))return json({error:"धेरै SFU अनुरोध भए। कृपया एक मिनेटपछि प्रयास गर्नुहोस्।",code:"RATE_LIMITED"},429);
      await ensureSfuSessionsTable(env.DB);
      const sfuBase="https://rtc.live.cloudflare.com/v1/apps/"+encodeURIComponent(env.REALTIME_APP_ID);
      const sfuHeaders={authorization:"Bearer "+env.REALTIME_APP_SECRET,"content-type":"application/json"};
      const sfuSidRe=/^[A-Za-z0-9_-]{8,128}$/;
      const safeJsonBody=async()=>{
        const text=await req.text();
        if(text.length>65536)return {tooLarge:true as const,data:null as any};
        if(!text.trim())return {tooLarge:false as const,data:{}};
        try{return {tooLarge:false as const,data:JSON.parse(text)};}catch{return {tooLarge:false as const,data:null as any};}
      };
      if(path==="/api/realtime/sfu/sessions/new"&&req.method==="POST"){
        const parsed=await safeJsonBody();
        if(parsed.tooLarge)return json({error:"अनुरोध डेटा धेरै ठूलो छ।"},413);
        if(parsed.data===null)return json({error:"अवैध JSON।"},400);
        const forward:Record<string,unknown>={};
        if(parsed.data?.sessionDescription&&typeof parsed.data.sessionDescription==="object"){
          const sdpType=String(parsed.data.sessionDescription.type||"");
          const sdpText=String(parsed.data.sessionDescription.sdp||"");
          if((sdpType!=="offer"&&sdpType!=="answer")||!sdpText||sdpText.length>48000)return json({error:"अवैध SDP विवरण।"},400);
          forward.sessionDescription={type:sdpType,sdp:sdpText};
        }
        const upstream=await fetch(sfuBase+"/sessions/new",{method:"POST",headers:sfuHeaders,body:JSON.stringify(forward)});
        const out=await upstream.json().catch(()=>({error:"SFU session बनाउन सकिएन।"})) as any;
        if(upstream.ok&&typeof out?.sessionId==="string"&&sfuSidRe.test(out.sessionId)){
          const now=Date.now();
          await env.DB.prepare("INSERT OR REPLACE INTO realtime_sfu_sessions(session_id,owner_uid,created_at,expires_at) VALUES(?,?,?,?)").bind(out.sessionId,user.uid,now,now+12*60*60*1000).run();
          if(Math.random()<0.05){
            const cleanupJob=env.DB.prepare("DELETE FROM realtime_sfu_sessions WHERE expires_at<?").bind(now).run().catch(()=>{});
            if(ctx?.waitUntil)ctx.waitUntil(cleanupJob);
          }
        }
        return json(out,upstream.status);
      }
      const sfuMatch=path.match(/^\/api\/realtime\/sfu\/sessions\/([A-Za-z0-9_-]{8,128})(\/tracks\/new|\/tracks\/close|\/renegotiate)?$/);
      if(!sfuMatch||!sfuSidRe.test(sfuMatch[1]))return json({error:"अवैध SFU मार्ग।"},400);
      const sessionId=sfuMatch[1],suffix=sfuMatch[2]||"";
      const owned=await env.DB.prepare("SELECT owner_uid AS ownerUid,expires_at AS expiresAt FROM realtime_sfu_sessions WHERE session_id=?").bind(sessionId).first<any>();
      if(!owned||String(owned.ownerUid||"")!==user.uid||Number(owned.expiresAt||0)<Date.now()){
        return json({error:"तपाईंलाई यो SFU सत्र प्रयोग गर्ने अनुमति छैन।",code:"SFU_FORBIDDEN"},403);
      }
      if(!suffix&&req.method==="GET"){
        const upstream=await fetch(sfuBase+"/sessions/"+encodeURIComponent(sessionId),{method:"GET",headers:sfuHeaders});
        const out=await upstream.json().catch(()=>({error:"SFU session पढ्न सकिएन।"}));
        return json(out,upstream.status);
      }
      if(suffix==="/tracks/new"&&req.method==="POST"){
        const parsed=await safeJsonBody();
        if(parsed.tooLarge)return json({error:"अनुरोध डेटा धेरै ठूलो छ।"},413);
        if(!parsed.data||!Array.isArray(parsed.data.tracks)||!parsed.data.tracks.length||parsed.data.tracks.length>12)return json({error:"अवैध tracks सूची।"},400);
        const tracks=parsed.data.tracks.map((t:any)=>{
          const loc=t?.location==="remote"?"remote":t?.location==="local"?"local":"";
          if(!loc)return null;
          const clean:Record<string,unknown>={location:loc};
          if(typeof t.trackName==="string"&&t.trackName.length<=120)clean.trackName=t.trackName;
          if(typeof t.mid==="string"&&t.mid.length<=64)clean.mid=t.mid;
          if(loc==="remote"){
            if(typeof t.sessionId!=="string"||!sfuSidRe.test(t.sessionId))return null;
            clean.sessionId=t.sessionId;
          }
          if(typeof t.bidirectionalMediaStream==="boolean")clean.bidirectionalMediaStream=t.bidirectionalMediaStream;
          return clean;
        });
        if(tracks.some((t:any)=>!t))return json({error:"अवैध track विवरण।"},400);
        const remoteSessionIds=Array.from(new Set<string>(tracks.filter((t:any)=>t.location==="remote"&&typeof t.sessionId==="string").map((t:any)=>String(t.sessionId))));
        for(const rSid of remoteSessionIds){
          if(!(await canAccessRemoteSfuSession(env.DB,user.uid,rSid))){
            return json({error:"तपाईंलाई यो remote SFU track सुन्ने/हेर्ने अनुमति छैन।",code:"SFU_REMOTE_FORBIDDEN"},403);
          }
        }
        const forward:Record<string,unknown>={tracks};
        if(parsed.data.sessionDescription&&typeof parsed.data.sessionDescription==="object"){
          const sdpType=String(parsed.data.sessionDescription.type||"");
          const sdpText=String(parsed.data.sessionDescription.sdp||"");
          if((sdpType!=="offer"&&sdpType!=="answer")||!sdpText||sdpText.length>48000)return json({error:"अवैध SDP विवरण।"},400);
          forward.sessionDescription={type:sdpType,sdp:sdpText};
        }
        const upstream=await fetch(sfuBase+"/sessions/"+encodeURIComponent(sessionId)+"/tracks/new",{method:"POST",headers:sfuHeaders,body:JSON.stringify(forward)});
        const out=await upstream.json().catch(()=>({error:"SFU tracks जोड्न सकिएन।"}));
        return json(out,upstream.status);
      }
      if(suffix==="/renegotiate"&&req.method==="PUT"){
        const parsed=await safeJsonBody();
        if(parsed.tooLarge)return json({error:"अनुरोध डेटा धेरै ठूलो छ।"},413);
        const sd=parsed.data?.sessionDescription;
        const sdpType=String(sd?.type||"");
        const sdpText=String(sd?.sdp||"");
        if(!sd||(sdpType!=="offer"&&sdpType!=="answer")||!sdpText||sdpText.length>48000)return json({error:"अवैध SDP विवरण।"},400);
        const upstream=await fetch(sfuBase+"/sessions/"+encodeURIComponent(sessionId)+"/renegotiate",{method:"PUT",headers:sfuHeaders,body:JSON.stringify({sessionDescription:{type:sdpType,sdp:sdpText}})});
        const out=await upstream.json().catch(()=>({error:"SFU renegotiate सफल भएन।"}));
        return json(out,upstream.status);
      }
      if(suffix==="/tracks/close"&&req.method==="PUT"){
        const parsed=await safeJsonBody();
        if(parsed.tooLarge)return json({error:"अनुरोध डेटा धेरै ठूलो छ।"},413);
        if(!parsed.data||!Array.isArray(parsed.data.tracks)||!parsed.data.tracks.length||parsed.data.tracks.length>12)return json({error:"अवैध tracks सूची।"},400);
        const tracks=parsed.data.tracks.map((t:any)=>typeof t?.mid==="string"&&t.mid.length<=64?{mid:t.mid}:null);
        if(tracks.some((t:any)=>!t))return json({error:"अवैध track mid।"},400);
        const upstream=await fetch(sfuBase+"/sessions/"+encodeURIComponent(sessionId)+"/tracks/close",{method:"PUT",headers:sfuHeaders,body:JSON.stringify({tracks,force:Boolean(parsed.data.force)})});
        const out=await upstream.json().catch(()=>({error:"SFU tracks बन्द गर्न सकिएन।"}));
        return json(out,upstream.status);
      }
      return json({error:"SFU अनुरोध समर्थित छैन।"},405);
    }
    if(path==="/api/e2ee/keys"&&req.method==="PUT"){
      if(await consumeApiRateLimit(env.DB,user.uid,"e2ee_key_write",20,60000))return json({error:"धेरै E2EE key अनुरोध भए। कृपया एकछिन पछि प्रयास गर्नुहोस्।"},429);
      await ensureE2eeSchema(env.DB);
      const b=await req.json().catch(()=>({})) as any;
      const publicJwk=validateEcPublicJwk(b?.publicJwk);
      if(!publicJwk)return json({error:"अवैध E2EE Public Key।"},400);
      const fingerprint=await computeE2eeFingerprint(publicJwk);
      const replace=b?.replace===true;
      const existingKey=await env.DB.prepare("SELECT fingerprint FROM user_e2ee_keys WHERE uid=?").bind(user.uid).first<any>();
      if(existingKey&&existingKey.fingerprint&&existingKey.fingerprint!==fingerprint&&!replace){
        return json({error:"पहिले नै दर्ता भएको E2EE Public Key स्वतः बदल्न मिल्दैन।",code:"KEY_MISMATCH"},409);
      }
      const now=Date.now();
      await env.DB.prepare("INSERT INTO user_e2ee_keys(uid,public_jwk,fingerprint,updated_at) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET public_jwk=excluded.public_jwk,fingerprint=excluded.fingerprint,updated_at=excluded.updated_at").bind(user.uid,JSON.stringify(publicJwk),fingerprint,now).run();
      return json({ok:true,uid:user.uid,publicJwk,fingerprint,updatedAt:now});
    }
    if(path==="/api/e2ee/backup"){
      await ensureE2eeSchema(env.DB);
      if(req.method==="GET"){
        const row=await env.DB.prepare("SELECT public_jwk AS publicJwk,fingerprint,encrypted_backup AS encryptedBackup,backup_salt AS backupSalt,backup_kdf_iters AS backupKdfIters,backup_updated_at AS backupUpdatedAt FROM user_e2ee_keys WHERE uid=?").bind(user.uid).first<any>();
        let parsedJwk:any=null;
        try{if(row?.publicJwk)parsedJwk=validateEcPublicJwk(JSON.parse(String(row.publicJwk)));}catch{parsedJwk=null;}
        const hasBackup=Boolean(row?.encryptedBackup&&row?.backupSalt&&Number(row?.backupKdfIters||0)>=100000);
        return json({hasBackup,fingerprint:row?.fingerprint||"",publicJwk:parsedJwk,encryptedBackup:hasBackup?String(row.encryptedBackup):"",backupSalt:hasBackup?String(row.backupSalt):"",backupKdfIters:hasBackup?Number(row.backupKdfIters):0,backupUpdatedAt:hasBackup?Number(row.backupUpdatedAt||0):0});
      }
      if(req.method==="PUT"){
        if(await consumeApiRateLimit(env.DB,user.uid,"e2ee_backup_write",12,60000))return json({error:"धेरै E2EE backup अनुरोध भए। कृपया एकछिन पछि प्रयास गर्नुहोस्।"},429);
        const b=await req.json().catch(()=>({})) as any;
        const publicJwk=validateEcPublicJwk(b?.publicJwk);
        const encryptedBackup=String(b?.encryptedBackup||"").trim();
        const backupSalt=String(b?.backupSalt||"").trim();
        const backupKdfIters=Math.round(Number(b?.backupKdfIters||0));
        if(!publicJwk||!encryptedBackup||encryptedBackup.length>8192||!/^[A-Za-z0-9_-]{16,64}$/.test(backupSalt)||backupKdfIters<100000||backupKdfIters>1000000){
          return json({error:"अवैध E2EE Key Backup डेटा।"},400);
        }
        const fingerprint=await computeE2eeFingerprint(publicJwk);
        const now=Date.now();
        await env.DB.prepare("INSERT INTO user_e2ee_keys(uid,public_jwk,fingerprint,encrypted_backup,backup_salt,backup_kdf_iters,backup_updated_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET public_jwk=excluded.public_jwk,fingerprint=excluded.fingerprint,encrypted_backup=excluded.encrypted_backup,backup_salt=excluded.backup_salt,backup_kdf_iters=excluded.backup_kdf_iters,backup_updated_at=excluded.backup_updated_at,updated_at=excluded.updated_at").bind(user.uid,JSON.stringify(publicJwk),fingerprint,encryptedBackup,backupSalt,backupKdfIters,now,now).run();
        return json({ok:true,fingerprint,backupUpdatedAt:now});
      }
    }
    if(path.startsWith("/api/e2ee/keys/")&&req.method==="GET"){
      await ensureE2eeSchema(env.DB);
      const targetUid=(safeDecodeUriComponent(path.slice("/api/e2ee/keys/".length))||"").trim();
      if(!targetUid)return json({error:"Invalid user"},400);
      if(targetUid!==user.uid){
        if(await isBlockedBetween(env.DB,user.uid,targetUid))return json({key:null});
        const rel=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
        if(!rel){
          const ch=await env.DB.prepare("SELECT id FROM chats WHERE (uid_a=? AND uid_b=?) OR (uid_a=? AND uid_b=?) LIMIT 1").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
          if(!ch){
            const grpShare=await env.DB.prepare("SELECT m1.group_id FROM group_room_members m1 JOIN group_room_members m2 ON m1.group_id=m2.group_id WHERE m1.uid=? AND m2.uid=? LIMIT 1").bind(user.uid,targetUid).first<any>();
            if(!grpShare)return json({error:"Unauthorized key lookup"},403);
          }
        }
      }
      const row=await env.DB.prepare("SELECT uid,public_jwk AS publicJwk,fingerprint,updated_at AS updatedAt FROM user_e2ee_keys WHERE uid=?").bind(targetUid).first<any>();
      if(!row)return json({key:null});
      let parsedJwk:any=null;
      try{parsedJwk=validateEcPublicJwk(JSON.parse(String(row.publicJwk||"{}")));}catch{parsedJwk=null;}
      if(!parsedJwk)return json({key:null});
      return json({key:{uid:row.uid,publicJwk:parsedJwk,fingerprint:row.fingerprint,updatedAt:Number(row.updatedAt||0)}});
    }
    if(path.startsWith("/api/private-chat")){
      await ensureChatHides(env.DB);
      await ensureE2eeSchema(env.DB);
      if(!env.CHAT_MEDIA)return json({error:"Private Chat R2 binding CHAT_MEDIA उपलब्ध छैन।"},503);
      const parts=path.split("/").filter(Boolean);
      const objectId=parts[2]||"";
      if(req.method==="POST"&&parts.length===2){
        const chatId=String(req.headers.get("x-chat-id")||"");
        const recipientUid=String(req.headers.get("x-recipient-uid")||"");
        const e2eeMeta=parseE2eeMetaHeader(String(req.headers.get("x-e2ee-meta")||""),normalizePrivateChatMime);
        if(!e2eeMeta)return json({error:"Private Chat मा सुरक्षित E2EE इन्क्रिप्सन अनिवार्य छ।"},400);
        const contentType="application/octet-stream";
        const fileName=(safeDecodeUriComponent(req.headers.get("x-file-name")||"")??"").slice(0,180);
        const replyToId=String(req.headers.get("x-reply-to-id")||"").slice(0,64);
        const replyToText=replyToId?"🔒 गोप्य सन्देश":"";
        const replyToSender=(safeDecodeUriComponent(String(req.headers.get("x-reply-to-sender")||""))??"").slice(0,60);
        const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(chatId,user.uid,user.uid).first<any>();
        if(!chat||![chat.uid_a,chat.uid_b].includes(recipientUid)||recipientUid===user.uid)return json({error:"Invalid private chat participants"},403);
        if(await isBlockedBetween(env.DB,user.uid,recipientUid))return json({error:"यो प्रयोगकर्तासँग सन्देश पठाउन मिल्दैन।"},403);
        const declaredSize=Number(req.headers.get("x-file-size")||req.headers.get("content-length")||0);
        if(!req.body||declaredSize>50*1024*1024)return json({error:"फाइलको अधिकतम आकार ५० MB हो।"},413);
        const id=String(req.headers.get("x-message-id")||crypto.randomUUID());if(!/^[a-f0-9-]{36}$/i.test(id))return json({error:"Invalid message id"},400);const key="private-chat/"+chatId+"/"+id;
        const putObj=await env.CHAT_MEDIA.put(key,req.body,{httpMetadata:{contentType},customMetadata:{chatId,senderUid:user.uid,recipientUid}});
        const actualSize=Number(putObj?.size??declaredSize);
        if(!putObj||actualSize<=0||actualSize>50*1024*1024){
          await env.CHAT_MEDIA.delete(key).catch(()=>{});
          return json({error:"फाइलको अधिकतम आकार ५० MB हो।"},413);
        }
        const createdAt=Date.now();
        const e2eeMetaJson=JSON.stringify(e2eeMeta);
        try{
          await env.DB.prepare("INSERT INTO private_chat_objects(id,chat_id,sender_uid,recipient_uid,object_key,content_type,file_name,byte_size,created_at,sender_ack,recipient_ack,reply_to_id,reply_to_text,reply_to_sender,e2ee_meta) VALUES(?,?,?,?,?,?,?,?,?,1,0,?,?,?,?)").bind(id,chatId,user.uid,recipientUid,key,contentType,fileName,actualSize,createdAt,replyToId,replyToText,replyToSender,e2eeMetaJson).run();
        }catch(error){await env.CHAT_MEDIA.delete(key);throw error;}
        const sender=await env.DB.prepare("SELECT display_name AS displayName,username FROM users WHERE uid=?").bind(user.uid).first<any>();
        const senderName=String(sender?.displayName||sender?.username||"साथी").slice(0,40);
        const isText=e2eeMeta.payloadKind==="text";
        const isVoice=e2eeMeta.payloadKind==="voice";
        const preview=isText?"🔒 गोप्य सन्देश":isVoice?"🔒 गोप्य आवाज सन्देश":"🔒 गोप्य फाइल";
        await env.DB.prepare("UPDATE chats SET last_message=?,last_sender_uid=?,last_message_at=?,updated_at=? WHERE id=?").bind(preview,user.uid,createdAt,createdAt,chatId).run();
        await notifyCollapsedChatPush(env,{recipientUid,chatId,senderUid:user.uid,senderName,preview,kind:isVoice?"voice":isText?"text":"file"});
        const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+chatId));
        const replyTo=replyToId?{id:replyToId,text:replyToText,senderName:replyToSender}:undefined;
        const message={id,chatId,senderUid:user.uid,senderName,participants:[chat.uid_a,chat.uid_b],text:preview,inviteRoomId:"",inviteGameType:"",createdAt,payloadKind:isVoice?"voice":isText?"text":"file",contentType:e2eeMeta.origContentType,...(replyTo?{replyTo}:{})};
        await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:message",message})});
        return json({ok:true,id,createdAt,encrypted:true});
      }
      if(req.method==="GET"&&parts.length===2){
        const rows=await env.DB.prepare("SELECT id,chat_id AS chatId,sender_uid AS senderUid,recipient_uid AS recipientUid,content_type AS contentType,file_name AS fileName,byte_size AS byteSize,created_at AS createdAt,reply_to_id AS replyToId,reply_to_text AS replyToText,reply_to_sender AS replyToSender,e2ee_meta AS e2eeMeta FROM private_chat_objects WHERE ((sender_uid=? AND sender_ack=0) OR (recipient_uid=? AND recipient_ack=0)) AND created_at>COALESCE((SELECT hidden_before FROM chat_hides WHERE chat_id=private_chat_objects.chat_id AND uid=?),0) ORDER BY created_at ASC LIMIT 100").bind(user.uid,user.uid,user.uid).all<any>();
        return json({items:(rows.results||[]).map((r:any)=>{let parsedMeta=null;try{if(r.e2eeMeta)parsedMeta=JSON.parse(String(r.e2eeMeta));}catch{parsedMeta=null;}return{...r,e2eeMeta:parsedMeta,...(r.replyToId?{replyTo:{id:r.replyToId,text:r.replyToText||"",senderName:r.replyToSender||""}}:{})};})});
      }
      if(req.method==="GET"&&parts[2]==="status"){
        const chatId=String(url.searchParams.get("chatId")||"");
        const chat=await env.DB.prepare("SELECT id FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(chatId,user.uid,user.uid).first<any>();
        if(!chat)return json({error:"Chat not found"},404);
        const ids=String(url.searchParams.get("ids")||"").split(",").map(s=>s.trim()).filter(s=>/^[a-f0-9-]{36}$/i.test(s)).slice(0,50);
        if(!ids.length)return json({pendingIds:[]});
        const placeholders=ids.map(()=>"?").join(",");
        const rows=await env.DB.prepare(`SELECT id FROM private_chat_objects WHERE chat_id=? AND sender_uid=? AND recipient_ack=0 AND id IN (${placeholders})`).bind(chatId,user.uid,...ids).all<any>();
        return json({pendingIds:(rows.results||[]).map((r:any)=>r.id)});
      }
      if(objectId){
        const item=await env.DB.prepare("SELECT * FROM private_chat_objects WHERE id=? AND (sender_uid=? OR recipient_uid=?)").bind(objectId,user.uid,user.uid).first<any>();
        if(!item)return json({error:"Private Chat item not found"},404);
        if(parts.length===3&&req.method==="DELETE"){
          if(item.sender_uid!==user.uid)return json({error:"आफ्नो सन्देश मात्र हटाउन मिल्छ।"},403);
          await env.CHAT_MEDIA.delete(item.object_key).catch(()=>{});
          await env.DB.prepare("DELETE FROM private_chat_objects WHERE id=?").bind(objectId).run();
          const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+item.chat_id));
          await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:delete",chatId:item.chat_id,messageId:objectId})}).catch(()=>{});
          return json({ok:true});
        }
        if(parts[3]==="content"&&req.method==="GET"){
          const object=await env.CHAT_MEDIA.get(item.object_key);if(!object)return json({error:"Stored content is unavailable"},410);
          const headers=new Headers();object.writeHttpMetadata(headers);
          headers.set("content-type",normalizePrivateChatMime(headers.get("content-type")||item.content_type||"application/octet-stream"));
          headers.set("x-content-type-options","nosniff");
          headers.set("cache-control","no-store");headers.set("content-disposition","attachment");
          return new Response(object.body,{headers});
        }
        if(parts[3]==="ack"&&req.method==="POST"){
          await (user.uid===item.sender_uid
            ? env.DB.prepare("UPDATE private_chat_objects SET sender_ack=1 WHERE id=? AND sender_uid=?").bind(objectId,user.uid).run()
            : env.DB.prepare("UPDATE private_chat_objects SET recipient_ack=1 WHERE id=? AND recipient_uid=?").bind(objectId,user.uid).run());
          if(user.uid===item.recipient_uid){
            const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+item.chat_id));
            await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:delivery",messageId:objectId,chatId:item.chat_id,status:"delivered"})}).catch(()=>{});
          }
          const latest=await env.DB.prepare("SELECT object_key,sender_ack,recipient_ack FROM private_chat_objects WHERE id=?").bind(objectId).first<any>();
          if(latest&&latest.sender_ack===1&&latest.recipient_ack===1){
            await env.CHAT_MEDIA.delete(latest.object_key);
            await env.DB.prepare("DELETE FROM private_chat_objects WHERE id=? AND sender_ack=1 AND recipient_ack=1").bind(objectId).run();
          }
          return json({ok:true});
        }
      }
      return json({error:"Private Chat route not found"},404);
    }
    if(path==="/api/presence/ws"&&req.method==="GET"&&req.headers.get("Upgrade")==="websocket"){
      const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});
      await env.DB.prepare("UPDATE users SET updated_at=? WHERE uid=?").bind(Date.now(),user.uid).run().catch(()=>{});
      const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("presence:"+user.uid));
      return hub.fetch("https://room.internal/presence/ws?uid="+encodeURIComponent(user.uid)+"&sid="+encodeURIComponent(authCtx.sessionHash||""),{headers:{Upgrade:"websocket"}});
    }
    if(path.startsWith("/api/presence/user/")&&req.method==="GET"){
      const targetUid=(safeDecodeUriComponent(path.slice("/api/presence/user/".length))||"").trim();
      if(!targetUid)return json({error:"Invalid user"},400);
      if(targetUid!==user.uid){
        const rel=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
        if(!rel)return json({error:"Forbidden"},403);
      }
      const pres=await queryUserPresence(env,targetUid);
      const chatId=[user.uid,targetUid].sort().join("_");
      return json({
        online:pres.online,
        visible:pres.visible,
        inCall:pres.inCall,
        inCallWithMe:pres.inCall&&pres.callPeerUid===user.uid,
        inGame:pres.inGame,
        inThisChat:pres.visible&&pres.visibleChats.includes(chatId)
      });
    }
    if(path==="/api/games/challenge"&&req.method==="POST"){
      if(!appFeatures.gamesEnabled)return json({error:"खेल कोठा सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
      const childBlocked=await enforceChildGameAllowed(req,env.DB);if(childBlocked)return childBlocked;
      const b=await req.json().catch(()=>({})) as any;
      const targetUid=String(b.targetUid||"").trim();
      const gameType=String(b.gameType||"");
      const existingRoomId=String(b.existingRoomId||"").trim();
      const requireInChat=!existingRoomId||b.requireInChat===true;
      const allowedGames=["pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","quiz","checkers","akshar_khel","hisab_daud","nepal_khoj"];
      if(!targetUid||targetUid===user.uid)return json({error:"मान्य साथी छान्नुहोस्।"},400);
      if(await isBlockedBetween(env.DB,user.uid,targetUid))return json({error:"यो साथीसँग खेल अनुरोध पठाउन मिल्दैन।"},403);
      const rel=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
      if(!rel)return json({error:"स्वीकार गरिएका साथीलाई मात्र खेल अनुरोध पठाउन मिल्छ।"},403);
      const [hostPres,targetPres,hostRow,targetRow]=await Promise.all([
        queryUserPresence(env,user.uid),
        queryUserPresence(env,targetUid),
        env.DB.prepare("SELECT uid,username,display_name AS displayName,avatar_color AS avatarColor FROM users WHERE uid=? AND username IS NOT NULL").bind(user.uid).first<any>(),
        env.DB.prepare("SELECT uid,username,display_name AS displayName,avatar_color AS avatarColor,is_banned AS isBanned FROM users WHERE uid=? AND username IS NOT NULL").bind(targetUid).first<any>()
      ]);
      if(!hostRow||!targetRow||Number(targetRow.isBanned||0)===1)return json({error:"साथी उपलब्ध हुनुहुन्न।"},404);
      const hostBusyWithOtherCall=hostPres.inCall&&hostPres.callPeerUid!==targetUid;
      if(hostBusyWithOtherCall||(!existingRoomId&&hostPres.inGame))return json({error:"तपाईं अहिले अर्को कल वा खेलमा व्यस्त हुनुहुन्छ।"},409);
      const chatId=[user.uid,targetUid].sort().join("_");
      if(!targetPres.online)return json({error:`${targetRow.displayName||"साथी"} अहिले अनलाइन हुनुहुन्न (Offline)।`},409);
      const targetBusyWithOtherCall=targetPres.inCall&&targetPres.callPeerUid!==user.uid;
      if(targetBusyWithOtherCall||targetPres.inGame)return json({error:`${targetRow.displayName||"साथी"} अहिले अर्को कल वा खेलमा व्यस्त हुनुहुन्छ।`},409);
      const onCallWithMe=targetPres.inCall&&targetPres.callPeerUid===user.uid;
      if(requireInChat&&(!targetPres.visible||(!targetPres.visibleChats.includes(chatId)&&!onCallWithMe))){
        return json({error:`${targetRow.displayName||"साथी"} अहिले यो च्याट रुम बाहिर हुनुहुन्छ। दुवैजना च्याट वा कल भित्र भएको बेला मात्र खेल अनुरोध पठाउन मिल्छ।`},409);
      }
      const now=Date.now(),expiresAtMs=now+45_000;
      const inviteMeta={toUid:targetUid,toName:String(targetRow.displayName||targetRow.username||"साथी"),fromUid:user.uid,fromName:String(hostRow.displayName||hostRow.username||"साथी"),expiresAtMs,preserveRoom:Boolean(existingRoomId)};
      let finalRoom:any=null;
      if(existingRoomId){
        const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(existingRoomId));
        const st=await stub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);
        let existingRoom=st?.room;
        if(!existingRoom){
          const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(existingRoomId).first<any>();
          if(row?.data){try{existingRoom=JSON.parse(row.data);}catch{}}
        }
        if(!existingRoom||existingRoom.status!=="waiting"||!existingRoom.playerUids?.includes(user.uid)){
          return json({error:"यो प्रतीक्षारत रुम अब उपलब्ध छैन।"},409);
        }
        if(existingRoom.players.length>=existingRoom.maxPlayers)return json({error:"रुमका सबै सिट भरिएका छन्।"},409);
        finalRoom={...existingRoom,gameState:{...(existingRoom.gameState||{}),_invite:inviteMeta},updatedAt:now};
        await stub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:finalRoom})});
        await env.DB.prepare("UPDATE game_rooms SET data=?,updated_at=? WHERE id=?").bind(JSON.stringify(finalRoom),now,existingRoomId).run();
      }else{
        if(!allowedGames.includes(gameType))return json({error:"मान्य खेल छान्नुहोस्।"},400);
        if(!b.gameState||typeof b.gameState!=="object"||JSON.stringify(b.gameState).length>90000)return json({error:"सुरुआती खेल अवस्था अमान्य छ।"},400);
        const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code="";for(let i=0;i<6;i++)code+=alphabet[Math.floor(Math.random()*alphabet.length)];
        finalRoom={
          id:code,roomCode:code,gameType,status:"waiting",maxPlayers:2,isPublic:false,
          hostUid:user.uid,hostName:String(hostRow.displayName||hostRow.username||"Host"),
          players:[{uid:user.uid,username:String(hostRow.username),displayName:String(hostRow.displayName),avatarColor:String(hostRow.avatarColor||"#D97706"),seatIndex:0}],
          playerUids:[user.uid],currentTurnSeat:0,winnerUid:"",winnerName:"",moveCount:0,
          gameState:{...b.gameState,_invite:inviteMeta,_roomControl:{phase:"active"}},
          createdAt:now,updatedAt:now
        };
        const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(code));
        await stub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:finalRoom})});
        await env.DB.prepare("INSERT INTO game_rooms(id,data,status,is_public,host_uid,updated_at,created_at) VALUES(?,?,?,?,?,?,?)").bind(code,JSON.stringify(finalRoom),"waiting",0,user.uid,now,now).run();
      }
      const delivered=await pushPresenceEvent(env,targetUid,{type:"game:challenge",room:finalRoom,fromUid:user.uid,fromName:inviteMeta.fromName,expiresAtMs});
      if(!delivered&&!existingRoomId){
        await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(finalRoom.id)).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
        await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(finalRoom.id).run().catch(()=>{});
        return json({error:`${targetRow.displayName||"साथी"} को लाइभ स्क्रिन अहिले सक्रिय देखिएन।`},409);
      }
      return json({ok:true,room:finalRoom,targetUser:{uid:targetRow.uid,username:targetRow.username,displayName:targetRow.displayName,avatarColor:targetRow.avatarColor}});
    }
    if(path==="/api/games/challenge/respond"&&req.method==="POST"){
      const b=await req.json().catch(()=>({})) as any;
      const roomId=String(b.roomId||"").trim();
      const action=String(b.action||"");
      if(!roomId||!["accept","reject","cancel","timeout"].includes(action))return json({error:"अमान्य अनुरोध।"},400);
      const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
      const st=await stub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);
      let room=st?.room;
      if(!room){
        const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();
        if(row?.data){try{room=JSON.parse(row.data);}catch{}}
      }
      if(!room)return json({ok:true,gone:true});
      const invite=room.gameState?._invite;
      const now=Date.now();
      if(action==="accept"){
        if(!invite||invite.toUid!==user.uid||invite.cancelled||Number(invite.expiresAtMs||0)<=now||room.status!=="waiting"){
          return json({error:"यो खेल निमन्त्रणा म्याद सकियो वा रद्द भयो।"},409);
        }
        const myPres=await queryUserPresence(env,user.uid);
        const busyWithOtherCall=myPres.inCall&&myPres.callPeerUid!==String(invite.fromUid||room.hostUid);
        if(busyWithOtherCall||myPres.inGame)return json({error:"पहिले चालु कल वा खेल समाप्त गर्नुहोस्।"},409);
        const meRow=await env.DB.prepare("SELECT username,display_name AS displayName,avatar_color AS avatarColor FROM users WHERE uid=? AND username IS NOT NULL").bind(user.uid).first<any>();
        if(!meRow)return json({error:"Profile आवश्यक छ।"},409);
        const nextPlayers=room.playerUids?.includes(user.uid)?room.players:[...(room.players||[]),{uid:user.uid,username:String(meRow.username),displayName:String(meRow.displayName),avatarColor:String(meRow.avatarColor||"#059669"),seatIndex:(room.players||[]).length}];
        const nextUids=nextPlayers.map((p:any)=>String(p.uid));
        const gs={...(room.gameState||{})};
        delete gs._invite;
        gs._roomControl={phase:"active"};
        const startNow=!invite.preserveRoom&&nextUids.length>=2;
        if(startNow){
          if(room.gameType==="tayal_chal"){
            gs.turnSeat=0;gs.turnEndsAtMs=now+15000;gs.lastAction="start";gs.lastActionAtMs=now;
          }else if(room.gameType==="quiz"){
            gs.questionStartedAtMs=now;gs.revealEndsAtMs=0;gs.lastAction="start";
          }
        }
        const startTurnSeat=startNow&&typeof gs?.turnSeat==="number"&&Number.isInteger(gs.turnSeat)&&gs.turnSeat>=0&&gs.turnSeat<nextPlayers.length?gs.turnSeat:Number(room.currentTurnSeat||0);
        const nextRoom={...room,players:nextPlayers,playerUids:nextUids,currentTurnSeat:startTurnSeat,status:startNow?"playing":room.status,gameState:gs,updatedAt:now};
        await stub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:nextRoom})});
        await env.DB.prepare("UPDATE game_rooms SET data=?,status=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),nextRoom.status,now,roomId).run();
        await pushPresenceEvent(env,String(invite.fromUid||room.hostUid),{type:"game:challenge-update",roomId,action:"accepted",room:nextRoom,byUid:user.uid,byName:meRow.displayName});
        return json({ok:true,room:nextRoom});
      }
      if(action==="reject"){
        if(!invite||invite.toUid!==user.uid)return json({ok:true});
        if(invite.preserveRoom){
          const gs={...(room.gameState||{})};
          delete gs._invite;
          const nextRoom={...room,gameState:gs,updatedAt:now};
          await stub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:nextRoom})});
          await env.DB.prepare("UPDATE game_rooms SET data=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),now,roomId).run();
        }else if(room.status==="waiting"){
          await stub.fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
          await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(roomId).run();
        }
        await pushPresenceEvent(env,String(invite.fromUid||room.hostUid),{type:"game:challenge-update",roomId,action:"rejected",byUid:user.uid,byName:String(user.displayName||user.username||"साथी")});
        return json({ok:true});
      }
      if(room.hostUid!==user.uid&&invite?.fromUid!==user.uid)return json({error:"Forbidden"},403);
      if(invite?.preserveRoom){
        const gs={...(room.gameState||{})};
        delete gs._invite;
        const nextRoom={...room,gameState:gs,updatedAt:now};
        await stub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:nextRoom})});
        await env.DB.prepare("UPDATE game_rooms SET data=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),now,roomId).run();
      }else if(room.status==="waiting"){
        await stub.fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
        await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(roomId).run();
      }
      if(invite?.toUid){
        await pushPresenceEvent(env,String(invite.toUid),{type:"game:challenge-update",roomId,action,byUid:user.uid});
      }
      return json({ok:true});
    }
    if(path==="/api/games/room-signal"&&req.method==="POST"){
      const b=await req.json().catch(()=>({})) as any;
      const roomId=String(b.roomId||"").trim();
      const signalType=String(b.signalType||"");
      const allowedSignals=["exit_req","pause","dismiss","cancel_exit","reopen_req","reopen_accept","reopen_reject","reopen_timeout"];
      if(!roomId||!allowedSignals.includes(signalType))return json({error:"Invalid room signal"},400);
      const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
      const st=await stub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);
      let room=st?.room;
      if(!room){
        const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();
        if(row?.data){try{room=JSON.parse(row.data);}catch{}}
      }
      if(!room||!room.playerUids?.includes(user.uid))return json({error:"Forbidden"},403);
      const targets:string[]=Array.isArray(room.playerUids)?room.playerUids.filter((u:string)=>u!==user.uid&&!String(u).startsWith("khelghar-ai")):[];
      await Promise.all(targets.map(uid=>pushPresenceEvent(env,uid,{type:"game:room-signal",roomId,signalType,fromUid:user.uid,fromName:String(user.displayName||user.username||"साथी"),data:b.data||null})));
      return json({ok:true});
    }
    if(path==="/api/call-inbox/ws"&&req.method==="GET"&&req.headers.get("Upgrade")==="websocket"){
      const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});
      const inbox=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+user.uid));
      return inbox.fetch("https://room.internal/call/ws?uid="+encodeURIComponent(user.uid)+"&sid="+encodeURIComponent(authCtx.sessionHash||""),{headers:{Upgrade:"websocket"}});
    }
    if(path==="/api/call-inbox/poll"&&req.method==="GET"){
      const ack=url.searchParams.get("ack")||"";
      const inbox=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+user.uid));
      const response=await inbox.fetch("https://room.internal/call/poll?uid="+encodeURIComponent(user.uid)+(ack?"&ack="+encodeURIComponent(ack.slice(0,4000)):""));
      return new Response(response.body,{status:response.status,headers:{"content-type":"application/json","cache-control":"no-store"}});
    }
    if(path==="/api/call-inbox/ack"&&req.method==="POST"){
      const body=await req.json().catch(()=>({})) as any;
      const signalIds=Array.isArray(body?.signalIds)?body.signalIds.slice(0,120).map(String):[];
      const inbox=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+user.uid));
      const response=await inbox.fetch("https://room.internal/call/ack",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid:user.uid,signalIds})});
      return new Response(response.body,{status:response.status,headers:{"content-type":"application/json","cache-control":"no-store"}});
    }
    if(path.startsWith("/api/call-hub/")){
      const callParts=path.slice("/api/call-hub/".length).split("/");
      const chatId=safeDecodeUriComponent(callParts[0]||"")||"";
      if(callParts[1]!=="signal"||req.method!=="POST")return json({error:"Not found"},404);
      const body=await req.json() as any;
      const toUid=String(body.toUid||"");
      const type=String(body.type||"");
      const callId=String(body.callId||"");
      const callMode=body.mode==="video"?"video":"audio";
      if(!toUid||toUid===user.uid||[user.uid,toUid].sort().join("_")!==chatId)return json({error:"Invalid call recipient"},403);
      if(await isBlockedBetween(env.DB,user.uid,toUid))return json({error:"यो प्रयोगकर्तालाई कल गर्न मिल्दैन।"},403);
      const relationship=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,toUid,toUid,user.uid).first<any>();
      if(!relationship)return json({error:"You can only call an accepted friend"},403);
      const allowedSignalTypes=["offer","ringing","answer","ice","ice_batch","restart","end","reject","screen_state","cam_state","call_hold","sfu_tracks","music_sync"];
      if(!allowedSignalTypes.includes(type)||!/^[a-f0-9-]{36}$/i.test(callId))return json({error:"Invalid call signal"},400);
      if(type==="offer"){
        if(!appFeatures.callsEnabled)return json({error:"अडियो/भिडियो कल सेवा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        if(callMode==="video"&&!appFeatures.videoCallsEnabled)return json({error:"भिडियो कल सेवा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        const targetState=await env.DB.prepare("SELECT email_verified AS emailVerified,is_banned AS isBanned,terms_accepted_at AS termsAcceptedAt FROM users WHERE uid=?").bind(toUid).first<any>();
        if(!targetState||Number(targetState.isBanned||0)===1||Number(targetState.emailVerified||0)!==1||!targetState.termsAcceptedAt){
          return json({error:"साथीको खाता अझै सक्रिय/पूर्ण भएको छैन।"},403);
        }
      }
      const payload=body.payload;
      if(payload&&JSON.stringify(payload).length>56000)return json({error:"Call signal too large"},413);
      if((type==="offer"||type==="answer"||type==="restart")&&(!payload||typeof payload.sdp!=="string"||payload.sdp.length>48000))return json({error:"Invalid SDP"},400);
      if(type==="ice"&&(!payload||typeof payload.candidate!=="string"||payload.candidate.length>4000))return json({error:"Invalid ICE candidate"},400);
      if(type==="ice_batch"&&(!Array.isArray(payload)||payload.length===0||payload.length>30||payload.some((c:any)=>!c||typeof c.candidate!=="string"||c.candidate.length>4000)))return json({error:"Invalid ICE candidate batch"},400);
      if(type==="screen_state"&&payload?.sharing===true&&!appFeatures.screenShareEnabled)return json({error:"Screen Share सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
      if(type==="cam_state"&&(!payload||typeof payload.cameraOff!=="boolean"))return json({error:"Invalid camera state"},400);
      if(type==="call_hold"&&(!payload||typeof payload.held!=="boolean"))return json({error:"Invalid hold state"},400);
      if(type==="music_sync"){
        const musicAction=String(payload?.action||"");
        if(!payload||!["play","pause","track","seek"].includes(musicAction))return json({error:"Invalid music sync"},400);
      }
      if(type==="sfu_tracks"){
        const sid=String(payload?.sessionId||"");
        if(!/^[A-Za-z0-9_-]{8,128}$/.test(sid)||!Array.isArray(payload?.tracks)||!payload.tracks.length||payload.tracks.length>6)return json({error:"Invalid SFU tracks"},400);
        await ensureSfuSessionsTable(env.DB);
        const owned=await env.DB.prepare("SELECT owner_uid AS ownerUid,expires_at AS expiresAt FROM realtime_sfu_sessions WHERE session_id=?").bind(sid).first<any>();
        if(!owned||String(owned.ownerUid||"")!==user.uid||Number(owned.expiresAt||0)<Date.now()){
          return json({error:"Unauthorized SFU session"},403);
        }
        for(const t of payload.tracks){
          if(!t||typeof t.trackName!=="string"||!t.trackName||t.trackName.length>120||typeof t.mid!=="string"||!t.mid||t.mid.length>64||(t.kind!=="audio"&&t.kind!=="video"))return json({error:"Invalid SFU track"},400);
        }
      }
      const event={type:"call:signal",signalType:type,signalId:crypto.randomUUID(),callId,fromUid:user.uid,toUid,mode:callMode,fromName:String(user.displayName||user.username||"साथी").slice(0,40),payload:payload||null,reason:String(body.reason||"").slice(0,32),createdAt:Date.now()};
      const actorInbox=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+user.uid));
      const inbox=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("call-inbox:"+toUid));
      let glareResolved="";
      let cancelledPeerCallId="";
      if(type==="offer"){
        try{
          const revRes=await actorInbox.fetch("https://room.internal/call/check-reverse-offer",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid:user.uid,fromUid:toUid})});
          const revData=await revRes.json() as {found?:boolean;offerEvent?:any};
          const peerOffer=revData?.found?revData.offerEvent:null;
          if(peerOffer&&peerOffer.callId&&String(peerOffer.callId)!==callId){
            const keepCallerOutgoing=user.uid<toUid;
            if(!keepCallerOutgoing){
              // Larger UID yields immediately to peer's pending offer: zero duplicate offer, zero ghost FCM push!
              return json({ok:true,recipientOnline:true,liveWsOnline:true,ringMode:"glare_switch",glareResolved:"accept_peer",peerOffer});
            }
            // Smaller UID wins outgoing: clear peer's losing offer and notify peer to merge silently
            glareResolved="keep_outgoing";
            cancelledPeerCallId=String(peerOffer.callId);
            await actorInbox.fetch("https://room.internal/call/clear-call",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid:user.uid,callId:cancelledPeerCallId})}).catch(()=>{});
            const mergeCancel={type:"call:signal",signalType:"end",signalId:crypto.randomUUID(),callId:cancelledPeerCallId,fromUid:user.uid,toUid,mode:callMode,fromName:event.fromName,payload:null,reason:"glare_merged",createdAt:Date.now()};
            const cancelJob=inbox.fetch("https://room.internal/call/enqueue",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(mergeCancel)}).catch(()=>{});
            const dismissPeerJob=notifyCallEndedFcm(env,toUid,cancelledPeerCallId,chatId,"glare_merged").catch(()=>{});
            if(ctx?.waitUntil){ctx.waitUntil(cancelJob);ctx.waitUntil(dismissPeerJob);}else{void cancelJob;void dismissPeerJob;}
          }
        }catch{}
      }
      if(type==="offer"){await addNotification(env.DB,{uid:toUid,type:"incoming_call",title:callMode==="video"?"भिडियो कल आउँदैछ":"आवाज कल आउँदैछ",body:event.fromName+" बाट कल आउँदैछ।",actorUid:user.uid,actorName:event.fromName,targetId:chatId,actionData:{chatId,callId,mode:event.mode},dedupeKey:"call:"+callId});}
      if(["answer","end","reject"].includes(type)){
        await ensureNotificationsTable(env.DB);
        await env.DB.prepare("DELETE FROM notifications WHERE dedupe_key=? AND type='incoming_call' AND uid IN (?,?)").bind("call:"+callId,user.uid,toUid).run();
      }
      if(type==="end"&&["no_answer","cancelled","offline"].includes(event.reason)){
        const added=await addNotification(env.DB,{uid:toUid,type:"missed_call",title:"मिस्ड कल",body:event.fromName+" को कल तपाईंले उठाउन सक्नुभएन।",actorUid:user.uid,actorName:event.fromName,targetId:chatId,actionData:{chatId,callId,mode:event.mode,callBack:true},dedupeKey:"missed-call:"+callId},env);
        if(added)await sendPushToUser(env,toUid,{title:"G CHAUTARI · मिस्ड कल",body:event.fromName+" को कल छुटेको छ।",tag:"missed-call-"+callId,url:"/?openChat="+encodeURIComponent(chatId),data:{type:"open_chat",chatId:String(chatId)}});
      }else if(type==="reject"&&event.reason==="no_answer"){
        const callerRow=await env.DB.prepare("SELECT display_name,username FROM users WHERE uid=?").bind(toUid).first<any>();
        const callerName=String(callerRow?.display_name||callerRow?.username||"साथी").slice(0,40);
        const added=await addNotification(env.DB,{uid:user.uid,type:"missed_call",title:"मिस्ड कल",body:callerName+" को कल तपाईंले उठाउन सक्नुभएन।",actorUid:toUid,actorName:callerName,targetId:chatId,actionData:{chatId,callId,mode:event.mode,callBack:true},dedupeKey:"missed-call:"+callId},env);
        if(added)await sendPushToUser(env,user.uid,{title:"G CHAUTARI · मिस्ड कल",body:callerName+" को कल छुटेको छ।",tag:"missed-call-"+callId,url:"/?openChat="+encodeURIComponent(chatId),data:{type:"open_chat",chatId:String(chatId)}});
      }
      if(["answer","end","reject"].includes(type)){
        await actorInbox.fetch("https://room.internal/call/clear-call",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid:user.uid,callId})}).catch(()=>{});
      }
      const response=await inbox.fetch("https://room.internal/call/enqueue",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});
      const result=await response.json() as any;
      if(glareResolved){
        result.glareResolved=glareResolved;
        result.cancelledPeerCallId=cancelledPeerCallId;
      }
      if(type==="offer"){
        const liveWs=Boolean(result.liveWsOnline);
        if(liveWs){
          result.ringMode="live";
          result.recipientOnline=true;
          if(!glareResolved){
            // Still dispatch push in background for locked/backgrounded Android WebViews without delaying caller setup!
            const pushJob=notifyIncomingCall(env,toUid,event,chatId).catch(()=>false);
            if(ctx?.waitUntil) ctx.waitUntil(pushJob);
            else void pushJob;
          }
        }else{
          let pushDelivered=false;
          try{pushDelivered=await notifyIncomingCall(env,toUid,event,chatId);}catch{}
          result.pushDelivered=pushDelivered;
          result.ringMode=pushDelivered?"push":(result.recipientOnline?"live":"offline");
          result.recipientOnline=Boolean(result.recipientOnline||pushDelivered);
        }
      }
      if(type==="end"||type==="reject"){
        const dismissJob=notifyCallEndedFcm(env,toUid,callId,chatId,event.reason).catch(()=>{});
        if(ctx?.waitUntil) ctx.waitUntil(dismissJob);
        else void dismissJob;
      }
      return json(result,response.status);
    }
    if(path.startsWith("/api/chat-hub/")){
      const parts=path.slice("/api/chat-hub/".length).split("/");const chatId=safeDecodeUriComponent(parts[0]||"")||"";
      if(parts[1]!=="broadcast"||req.method!=="POST")return json({error:"Not found"},404);
      const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(chatId,user.uid,user.uid).first<any>();if(!chat)return json({error:"Chat not found"},404);
      const event=await req.json() as any;if(!event?.message?.id)return json({error:"Invalid chat event"},400);
      const saved=await env.DB.prepare("SELECT id,sender_uid AS senderUid,sender_name AS senderName,text,invite_room_id AS inviteRoomId,invite_game_type AS inviteGameType,created_at AS createdAt FROM chat_messages WHERE id=? AND chat_id=? AND sender_uid=?").bind(event.message.id,chatId,user.uid).first<any>();if(!saved)return json({error:"Message not found"},404);
      const message={...saved,participants:[chat.uid_a,chat.uid_b]};const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+chatId));
      const result=await stub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:message",message})});
      return new Response(result.body,{status:result.status,headers:{"content-type":"application/json"}});
    }
    if(path.startsWith("/api/room-hub/")){
      const roomChatMatch=path.match(/^\/api\/room-hub\/([^/]+)\/broadcast$/);
      if(roomChatMatch && req.method==="POST"){
        const roomId=safeDecodeUriComponent(roomChatMatch[1])||"";
        if(!roomId||roomId.length>64)return json({error:"Invalid room id"},400);
        const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
        const state=await hub.fetch("https://room.internal/state").then(r=>r.json() as any);
        const room=state.room;
        const forfeited:string[]=Array.isArray(room?.gameState?._forfeitedUids)?room.gameState._forfeitedUids:[];
        if(!room || !room.playerUids?.includes(user.uid) || forfeited.includes(user.uid)) return json({error:"खेल टेबलका सक्रिय खेलाडीले मात्र सन्देश पठाउन मिल्छ।"},403);
        const body=await req.json() as any;
        const text=String(body.text||"").trim().slice(0,240);
        if(!text) return json({ok:true});
        const event={type:"room:chat",roomId,senderUid:user.uid,senderName:String(user.displayName||user.username||"खेलाडी").slice(0,40),text,id:crypto.randomUUID()};
        const sent=await hub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});
        return new Response(sent.body,{status:sent.status,headers:{"content-type":"application/json"}});
      }
      const hubParts=path.slice("/api/room-hub/".length).split("/");const roomId=safeDecodeUriComponent(hubParts[0]||"")||"";const action=hubParts[1]||"";
      if(!roomId||roomId.length>64)return json({error:"Invalid room id"},400);
      const stub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
      if(action==="add-khelghar"&&req.method==="POST"){
        const result=await stub.fetch("https://room.internal/add-khelghar",{method:"POST",headers:{"content-type":"application/json","x-user-id":user.uid},body:"{}"});
        const payload=await result.json() as any;
        if(!result.ok)return json(payload,result.status);
        const room=payload.room;
        await env.DB.prepare("UPDATE game_rooms SET data=?,updated_at=? WHERE id=?").bind(JSON.stringify(room),Date.now(),roomId).run();
        return json({item:room});
      }
      if(action==="join"&&req.method==="POST"){
        if(!appFeatures.gamesEnabled)return json({error:"खेल कोठा सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        const childBlocked=await enforceChildGameAllowed(req,env.DB);if(childBlocked)return childBlocked;
        const input=await req.json() as any;if(!input||input.uid!==user.uid)return json({error:"Invalid player"},403);const profile=await env.DB.prepare("SELECT username,display_name,avatar_color FROM users WHERE uid=? AND username IS NOT NULL").bind(user.uid).first<any>();if(!profile)return json({error:"Profile setup required"},409);const player={uid:user.uid,username:profile.username,displayName:profile.display_name,avatarColor:profile.avatar_color};
        let state=await stub.fetch("https://room.internal/state").then(r=>r.json() as any);
        if(!state.room){const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();if(!row)return json({error:"Room not found"},404);const room=JSON.parse(row.data);await stub.fetch("https://room.internal/state",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(room)});state={room};}
        if(state.room?.hostUid && await isBlockedBetween(env.DB,user.uid,state.room.hostUid))return json({error:"यो रुममा सामेल हुन मिल्दैन।"},403);
        const result=await stub.fetch("https://room.internal/join",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(player)});
        const payload=await result.json() as any;if(!result.ok)return json(payload,result.status);
        const room=payload.room;await env.DB.prepare("UPDATE game_rooms SET data=?,status=?,is_public=?,updated_at=? WHERE id=?").bind(JSON.stringify(room),room.status,room.isPublic?1:0,Date.now(),roomId).run();return json({item:room});
      }
      if(req.method==="GET"){
        // Room state is private: accepted players or invited group-room spectators can read it.
        const canAccess=(room:any)=>!!room&&((Array.isArray(room.playerUids)&&room.playerUids.includes(user.uid))||(Array.isArray(room.gameState?._spectatorUids)&&room.gameState._spectatorUids.includes(user.uid)));
        let state=await stub.fetch("https://room.internal/state").then(r=>r.json() as any);
        if(!state.room){
          const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();
          if(row){
            let room:any;
            try{room=JSON.parse(row.data);}catch{return json({error:"Room data is invalid"},500);}
            if(!canAccess(room))return json({error:"Forbidden"},403);
            await stub.fetch("https://room.internal/state",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(room)});
            state={room};
          }
        }
        if(state.room&&!canAccess(state.room))return json({error:"Forbidden"},403);
        return json({room:state.room||null});
      }
      if(req.method==="PUT"){
        const room=await req.json() as any;let current=await stub.fetch("https://room.internal/state").then(r=>r.json() as any);
        if(!current?.room){
          const d1Row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();
          if(!d1Row?.data)return json({error:"Room not found"},404);
          let hydrated:any=null;try{hydrated=JSON.parse(d1Row.data);}catch{return json({error:"Room data is invalid"},500);}
          await stub.fetch("https://room.internal/state",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(hydrated)});
          current={room:hydrated};
        }
        const isSelfLeaving=current.room?.status==="waiting"&&current.room.playerUids?.includes(user.uid)&&!room?.playerUids?.includes(user.uid)&&room?.playerUids?.length===current.room.playerUids.length-1;if(!room||(!room.playerUids?.includes(user.uid)&&!isSelfLeaving))return json({error:"Forbidden"},403);
        const result=await stub.fetch("https://room.internal/state",{method:"PUT",headers:{"content-type":"application/json","x-user-id":user.uid},body:JSON.stringify(room)});
        const rawBody=await result.text();
        if(result.ok){
          try{
            const parsed=JSON.parse(rawBody) as any;
            const saved=parsed?.room;
            if(saved){
              const ts=Date.now();
              await env.DB.prepare("INSERT INTO game_rooms(id,data,status,is_public,host_uid,updated_at,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,status=excluded.status,is_public=excluded.is_public,updated_at=excluded.updated_at").bind(roomId,JSON.stringify(saved),saved.status,saved.isPublic?1:0,String(saved.hostUid||user.uid),ts,Number(saved.createdAt||ts)).run();
              if(saved.status==="finished"||saved.gameState?._roomControl?.phase==="dismissed"){
                await handleGroupGameTerminalSync(env,saved,saved.status==="finished"?"finished":"dismissed");
              }
            }
          }catch{}
        }
        return new Response(rawBody,{status:result.status,headers:{"content-type":"application/json"}});
      }
      if(req.method==="DELETE"){
        const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(roomId).first<any>();
        const live=await stub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>({room:null}));
        const room=live?.room||(row?.data?JSON.parse(row.data):null);
        if(!room)return json({ok:true});
        if(!room.playerUids?.includes(user.uid))return json({error:"Forbidden"},403);
        const delRes=await stub.fetch("https://room.internal/state",{method:"DELETE"});
        await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(roomId).run();
        await handleGroupGameTerminalSync(env,room,"deleted");
        return delRes;
      }
      return json({error:"Method not allowed"},405);
    }
    if(path==="/api/blocks"){
      if(req.method==="GET"){
        const rows=await env.DB.prepare("SELECT b.blocked_uid AS uid,b.created_at AS createdAt,u.username,u.display_name AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl FROM user_blocks b LEFT JOIN users u ON u.uid=b.blocked_uid WHERE b.blocker_uid=? ORDER BY b.created_at DESC").bind(user.uid).all<any>();
        return json({items:rows.results||[]});
      }
      if(req.method==="POST"){
        const body=await req.json().catch(()=>({})) as any,targetUid=String(body.targetUid||"");
        if(!targetUid||targetUid===user.uid)return json({error:"Invalid user"},400);
        const now=Date.now(),pairId=[user.uid,targetUid].sort().join("_");
        await env.DB.batch([
          env.DB.prepare("INSERT OR IGNORE INTO user_blocks(blocker_uid,blocked_uid,created_at) VALUES(?,?,?)").bind(user.uid,targetUid,now),
          env.DB.prepare("DELETE FROM friend_requests WHERE id=?").bind(pairId)
        ]);
        return json({ok:true});
      }
    }
    if(path.startsWith("/api/blocks/")&&req.method==="DELETE"){
      const targetUid=safeDecodeUriComponent(path.slice("/api/blocks/".length));
      if(!targetUid)return json({error:"Invalid user"},400);
      await env.DB.prepare("DELETE FROM user_blocks WHERE blocker_uid=? AND blocked_uid=?").bind(user.uid,targetUid).run();
      return json({ok:true});
    }
    if(path==="/api/reports"&&req.method==="POST"){
      const body=await req.json().catch(()=>({})) as any,targetUid=String(body.targetUid||""),reason=String(body.reason||"").trim().slice(0,80),details=String(body.details||"").trim().slice(0,500);
      if(!targetUid||targetUid===user.uid||!reason)return json({error:"उजुरीको कारण लेख्नुहोस्।"},400);
      await env.DB.prepare("INSERT INTO user_reports(id,reporter_uid,target_uid,reason,details,created_at) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),user.uid,targetUid,reason,details,Date.now()).run();
      return json({ok:true});
    }
    if(path.startsWith("/api/data/")){
      const parts=path.slice("/api/data/".length).split("/").filter(Boolean);
      const table=parts[0], decodedId=parts[1] ? safeDecodeUriComponent(parts[1]) : "";
      if(parts[1]&&decodedId===null)return json({error:"Invalid identifier"},400);
      const id=decodedId||"";
      if(table==="username"&&req.method==="GET"&&id){const row=await env.DB.prepare("SELECT uid,username,username_lower AS usernameLower,display_name AS displayName,avatar_color AS avatarColor,avatar_url AS avatarUrl,updated_at AS lastSeenAt,total_score AS totalScore,wins,losses,games_played AS gamesPlayed,ludo_wins AS ludoWins,kaudi_wins AS kaudiWins,bagh_chal_wins AS baghChalWins,carrom_wins AS carromWins,is_public_profile AS isPublicProfile,birthday,created_at AS createdAt,updated_at AS updatedAt FROM users WHERE username_lower=? AND is_banned=0").bind(id.toLowerCase()).first<any>();return json({item:row||null});}
      const allowed=["users","friendRequests","chats","rooms","scoreClaims"];
      if(!allowed.includes(table))return json({error:"Unknown resource"},404);
      const body=req.method==="POST"||req.method==="PATCH" ? await req.json().catch(()=>({})) as any : {};
      const now=Date.now();
      if(table==="users"){
        if(req.method==="GET"){
          if(id){
            const row=await env.DB.prepare("SELECT uid,username,username_lower AS usernameLower,display_name AS displayName,avatar_color AS avatarColor,avatar_url AS avatarUrl,updated_at AS lastSeenAt,total_score AS totalScore,wins,losses,games_played AS gamesPlayed,ludo_wins AS ludoWins,kaudi_wins AS kaudiWins,bagh_chal_wins AS baghChalWins,carrom_wins AS carromWins,is_public_profile AS isPublicProfile,email_verified AS emailVerified,birthday,created_at AS createdAt,updated_at AS updatedAt FROM users WHERE uid=? AND is_banned=0").bind(id).first<any>();
            if(row?.username){
              const pres=await queryUserPresence(env,id).catch(()=>null);
              if(pres?.online){row.lastSeenAt=now;row.updatedAt=now;}
              else if(pres?.lastSeenAt&&Number(pres.lastSeenAt)>Number(row.lastSeenAt||0)){row.lastSeenAt=Number(pres.lastSeenAt);}
            }
            return json({item:row?.username?row:null});
          }
          const rows=await env.DB.prepare("SELECT uid,username,username_lower AS usernameLower,display_name AS displayName,avatar_color AS avatarColor,avatar_url AS avatarUrl,updated_at AS lastSeenAt,total_score AS totalScore,wins,losses,games_played AS gamesPlayed,ludo_wins AS ludoWins,kaudi_wins AS kaudiWins,bagh_chal_wins AS baghChalWins,carrom_wins AS carromWins,is_public_profile AS isPublicProfile,email_verified AS emailVerified,birthday,created_at AS createdAt,updated_at AS updatedAt FROM users WHERE is_public_profile=1 AND is_banned=0 AND username IS NOT NULL ORDER BY total_score DESC LIMIT 50").all();return json({items:rows.results||[]});}
        if(req.method==="POST"){
          const username=String(body.username||"").trim().replace(/[^a-zA-Z0-9_]/g,"").slice(0,24), lower=username.toLowerCase();
          if(username.length<3)return json({error:"Username कम्तीमा ३ अक्षर हुनुपर्छ।"},400);
          try{await env.DB.prepare("UPDATE users SET username=?,username_lower=?,display_name=?,avatar_color=?,updated_at=? WHERE uid=? AND username IS NULL").bind(username,lower,String(body.displayName||username).slice(0,40),String(body.avatarColor||"#D97706"),now,user.uid).run();}
          catch{return json({error:"यो Username पहिले नै प्रयोगमा छ।"},409);}
          const p=await env.DB.prepare("SELECT uid,email,username,username_lower AS usernameLower,display_name AS displayName,avatar_color AS avatarColor,avatar_url AS avatarUrl,updated_at AS lastSeenAt,total_score AS totalScore,wins,losses,games_played AS gamesPlayed,ludo_wins AS ludoWins,kaudi_wins AS kaudiWins,bagh_chal_wins AS baghChalWins,carrom_wins AS carromWins,is_public_profile AS isPublicProfile,email_verified AS emailVerified,created_at AS createdAt,updated_at AS updatedAt FROM users WHERE uid=?").bind(user.uid).first<any>();return json({item:p});
        }
        if(req.method==="PATCH"&&id===user.uid){await env.DB.prepare("UPDATE users SET display_name=?,avatar_color=?,is_public_profile=?,updated_at=? WHERE uid=?").bind(String(body.displayName||user.displayName).slice(0,40),String(body.avatarColor||user.avatarColor),body.isPublicProfile===false?0:1,now,user.uid).run();return json({ok:true});}
      }
      if(table==="friendRequests"){
        if(req.method==="GET"){const rows=await env.DB.prepare("SELECT id,from_uid AS fromUid,from_username AS fromUsername,from_display_name AS fromDisplayName,to_uid AS toUid,to_username AS toUsername,to_display_name AS toDisplayName,status,created_at AS createdAt,updated_at AS updatedAt FROM friend_requests WHERE from_uid=? OR to_uid=?").bind(user.uid,user.uid).all();return json({items:(rows.results||[]).map((r:any)=>({...r,participants:[r.fromUid,r.toUid]}))});}
        if(req.method==="POST"){const from=user.uid,to=String(body.toUid||"");if(!to||to===user.uid)return json({error:"Invalid friend request"},403);if(await isBlockedBetween(env.DB,from,to))return json({error:"यो प्रयोगकर्तासँग साथी अनुरोध पठाउन मिल्दैन।"},403);const [sender,recipient]=await Promise.all([env.DB.prepare("SELECT username,display_name FROM users WHERE uid=? AND username IS NOT NULL").bind(from).first<any>(),env.DB.prepare("SELECT username,display_name FROM users WHERE uid=? AND username IS NOT NULL").bind(to).first<any>()]);if(!sender||!recipient)return json({error:"User not found"},404);const id=[from,to].sort().join("_");await env.DB.prepare("INSERT INTO friend_requests(id,from_uid,to_uid,from_username,from_display_name,to_username,to_display_name,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT(id) DO UPDATE SET from_uid=excluded.from_uid,to_uid=excluded.to_uid,from_username=excluded.from_username,from_display_name=excluded.from_display_name,to_username=excluded.to_username,to_display_name=excluded.to_display_name,status='pending',updated_at=excluded.updated_at WHERE friend_requests.status='declined'").bind(id,from,to,sender.username,sender.display_name,recipient.username,recipient.display_name,now,now).run();const friendName=sender.display_name||sender.username;const added=await addNotification(env.DB,{uid:to,type:"friend_request",title:"नयाँ साथी अनुरोध",body:friendName+" ले साथी बन्न अनुरोध पठाउनुभयो।",actorUid:from,actorName:friendName,targetId:id,actionData:{requestId:id},dedupeKey:"friend:"+id+":"+now},env);if(added)await sendPushToUser(env,to,{title:"G CHAUTARI · नयाँ साथी अनुरोध",body:friendName+" ले तपाईंलाई साथी बन्न अनुरोध पठाउनुभयो।",tag:"friend-"+id,url:"/"});return json({ok:true,id});}
        if(req.method==="PATCH"&&id){const status=body.status;if(!["accepted","declined"].includes(status))return json({error:"Invalid status"},400);const changed=await env.DB.prepare("UPDATE friend_requests SET status=?,updated_at=? WHERE id=? AND to_uid=? AND status='pending'").bind(status,now,id,user.uid).run();if((changed as any).meta?.changes===0)return json({error:"Friend request is no longer pending"},409);return json({ok:true});}
        if(req.method==="DELETE"&&id){await env.DB.prepare("DELETE FROM friend_requests WHERE id=? AND (from_uid=? OR to_uid=?)").bind(id,user.uid,user.uid).run();return json({ok:true});}
      }
      if(table==="chats"){
        if(parts[2]==="read"&&req.method==="POST"){
          const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(id,user.uid,user.uid).first<any>();if(!chat)return json({error:"Chat not found"},404);
          await env.DB.prepare("INSERT INTO chat_reads(chat_id,uid,last_read_at) VALUES(?,?,?) ON CONFLICT(chat_id,uid) DO UPDATE SET last_read_at=MAX(last_read_at,excluded.last_read_at)").bind(id,user.uid,now).run();
          const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+id));
          await Promise.all([
            chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:read",chatId:id,readerUid:user.uid,readAt:now})}).catch(()=>{}),
            dismissChatPushNotifications(env,user.uid,id)
          ]);
          return json({ok:true,readAt:now});
        }
        if(parts[2]==="hide"&&req.method==="POST"){
          const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(id,user.uid,user.uid).first<any>();if(!chat)return json({error:"Chat not found"},404);
          await ensureChatHides(env.DB);
          const hiddenBefore=Date.now();
          await env.DB.prepare("INSERT INTO chat_hides(chat_id,uid,hidden_before) VALUES(?,?,?) ON CONFLICT(chat_id,uid) DO UPDATE SET hidden_before=excluded.hidden_before").bind(id,user.uid,hiddenBefore).run();
          const pending=await env.DB.prepare("SELECT id,object_key,sender_uid,recipient_uid,sender_ack,recipient_ack FROM private_chat_objects WHERE chat_id=? AND (sender_uid=? OR recipient_uid=?)").bind(id,user.uid,user.uid).all<any>();
          for(const item of pending.results||[]){
            const senderAck=item.sender_uid===user.uid?1:item.sender_ack;
            const recipientAck=item.recipient_uid===user.uid?1:item.recipient_ack;
            if(senderAck===1&&recipientAck===1){
              if(env.CHAT_MEDIA)await env.CHAT_MEDIA.delete(item.object_key);
              await env.DB.prepare("DELETE FROM private_chat_objects WHERE id=?").bind(item.id).run();
            }else if(item.sender_uid===user.uid){
              await env.DB.prepare("UPDATE private_chat_objects SET sender_ack=1 WHERE id=?").bind(item.id).run();
            }else{
              await env.DB.prepare("UPDATE private_chat_objects SET recipient_ack=1 WHERE id=?").bind(item.id).run();
            }
          }
          return json({ok:true,hiddenBefore});
        }
        if(parts[2]==="messages"){
          const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(id,user.uid,user.uid).first<any>();if(!chat)return json({error:"Chat not found"},404);
          await ensureChatHides(env.DB);
          const hidden=await env.DB.prepare("SELECT hidden_before AS hiddenBefore FROM chat_hides WHERE chat_id=? AND uid=?").bind(id,user.uid).first<any>();
          const hiddenBefore=Number(hidden?.hiddenBefore||0);
          if(parts[3]&&req.method==="DELETE"){
            const msgId=safeDecodeUriComponent(parts[3]);
            if(!msgId)return json({error:"Invalid message id"},400);
            const res=await env.DB.prepare("DELETE FROM chat_messages WHERE id=? AND chat_id=? AND sender_uid=?").bind(msgId,id,user.uid).run();
            if((res as any).meta?.changes===0)return json({error:"सन्देश भेटिएन वा हटाउन मिल्दैन।"},404);
            const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+id));
            await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:delete",chatId:id,messageId:msgId})}).catch(()=>{});
            return json({ok:true});
          }
          if(req.method==="GET"){
            if(url.searchParams.get("meta")==="1")return json({items:[],hiddenBefore});
            const since=Number(url.searchParams.get("since")||0);
            const rows=since>0
              ? await env.DB.prepare("SELECT m.id,m.sender_uid AS senderUid,m.sender_name AS senderName,c.uid_a,c.uid_b,m.text,m.invite_room_id AS inviteRoomId,m.invite_game_type AS inviteGameType,m.created_at AS createdAt FROM chat_messages m JOIN chats c ON c.id=m.chat_id WHERE m.chat_id=? AND m.created_at>? AND m.created_at>=? ORDER BY m.created_at ASC LIMIT 100").bind(id,hiddenBefore,since).all()
              : await env.DB.prepare("SELECT m.id,m.sender_uid AS senderUid,m.sender_name AS senderName,c.uid_a,c.uid_b,m.text,m.invite_room_id AS inviteRoomId,m.invite_game_type AS inviteGameType,m.created_at AS createdAt FROM chat_messages m JOIN chats c ON c.id=m.chat_id WHERE m.chat_id=? AND m.created_at>? ORDER BY m.created_at DESC LIMIT 150").bind(id,hiddenBefore).all();
            return json({items:since>0?(rows.results||[]):(rows.results||[]).reverse(),hiddenBefore});
          }
          if(req.method==="POST"){
            const recipientUid=chat.uid_a===user.uid?chat.uid_b:chat.uid_a;
            if(await isBlockedBetween(env.DB,user.uid,recipientUid))return json({error:"यो प्रयोगकर्तासँग सन्देश पठाउन मिल्दैन।"},403);
            const msgId=crypto.randomUUID();
            const rawTxt=String(body.text||"").trim().slice(0,500);
            const inviteRoomId=String(body.inviteRoomId||"").trim().slice(0,64),inviteGameType=String(body.inviteGameType||"").trim().slice(0,32);
            if(!inviteGameType||!ALLOWED_CHAT_INVITE_TYPES.has(inviteGameType))return json({error:"निजी सन्देशका लागि सुरक्षित E2EE मार्ग प्रयोग गर्नुहोस्।"},400);
            let canonicalText="";
            if(inviteGameType==="CALL_LOG"){
              if(!/^(?:📞|📹)\s*(?:मिस्ड कल|अफलाइन|व्यस्त|अस्वीकार|भिडियो कल|आवाज कल)(?:\s*·\s*\d{1,3}:\d{2})?$/.test(rawTxt)){
                return json({error:"अवैध कल लग ढाँचा।"},400);
              }
              canonicalText=rawTxt;
            }else{
              if(!/^[A-Za-z0-9_-]{8,64}$/.test(inviteRoomId))return json({error:"मान्य Game Room ID आवश्यक छ।"},400);
              const roomRow=await env.DB.prepare("SELECT host_uid AS hostUid,data FROM game_rooms WHERE id=?").bind(inviteRoomId).first<any>();
              if(!roomRow)return json({error:"सम्बन्धित खेल कोठा भेटिएन।"},404);
              let isParticipant=roomRow.hostUid===user.uid;
              if(!isParticipant&&roomRow.data){
                try{
                  const parsed=JSON.parse(String(roomRow.data));
                  const uids=Array.isArray(parsed?.playerUids)?parsed.playerUids.map(String):[];
                  const pUids=Array.isArray(parsed?.players)?parsed.players.map((p:any)=>String(p?.uid||"")):[];
                  isParticipant=uids.includes(user.uid)||pUids.includes(user.uid);
                }catch{isParticipant=false;}
              }
              if(!isParticipant)return json({error:"यो खेल कोठाको सूचना पठाउने अनुमति छैन।"},403);
              const signalLabels:Record<string,string>={
                CHALLENGE:"🎮 खेल खेल्न अनुरोध पठाइयो",
                REJECT:"खेल अनुरोध अस्वीकार गरियो",
                TIMEOUT:"खेल अनुरोधको समय सकियो",
                PLAYED:"खेल सुरु भयो",
                PAUSE:"खेल रोकियो",
                DISMISS:"खेल बन्द गरियो",
                REOPEN:"खेल फेरि सुरु भयो",
                REOPEN_REQ:"खेल फेरि खोल्ने अनुरोध",
                REOPEN_REJECT:"फेरि खोल्ने अनुरोध अस्वीकार गरियो",
                REOPEN_TIMEOUT:"फेरि खोल्ने समय सकियो",
                EXIT_REQ:"खेलबाट बाहिरिने अनुरोध",
                CANCEL_EXIT:"बाहिरिने अनुरोध रद्द गरियो",
                INGAME:"खेलभित्रको सूचना",
              };
              canonicalText=signalLabels[inviteGameType]||"🎮 खेल सूचना";
            }
            const senderName=String(user.displayName||user.username||"खेलाडी").slice(0,40);
            await env.DB.batch([
              env.DB.prepare("INSERT INTO chat_messages(id,chat_id,sender_uid,sender_name,text,invite_room_id,invite_game_type,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(msgId,id,user.uid,senderName,canonicalText,inviteGameType==="CALL_LOG"?"":inviteRoomId,inviteGameType,now),
              env.DB.prepare("UPDATE chats SET last_message=?,last_sender_uid=?,last_message_at=?,updated_at=? WHERE id=?").bind(canonicalText,user.uid,now,now,id)
            ]);
            return json({ok:true,id:msgId,createdAt:now,text:canonicalText});
          }
        }
        if(req.method==="GET"){
          const rows=await env.DB.prepare(`SELECT c.id,c.uid_a,c.uid_b,c.last_message AS lastMessage,c.last_sender_uid AS lastSenderUid,c.last_message_at AS lastMessageAt,c.created_at AS createdAt,c.updated_at AS updatedAt,((SELECT COUNT(*) FROM chat_messages cm WHERE cm.chat_id=c.id AND cm.sender_uid<>? AND COALESCE(cm.invite_game_type,'') NOT IN (${SILENT_CHAT_INVITE_TYPES}) AND cm.created_at>MAX(COALESCE(cr.last_read_at,0),COALESCE(ch.hidden_before,0)))+(SELECT COUNT(*) FROM private_chat_objects pco WHERE pco.chat_id=c.id AND pco.recipient_uid=? AND pco.recipient_ack=0 AND pco.created_at>MAX(COALESCE(cr.last_read_at,0),COALESCE(ch.hidden_before,0)))) AS unreadCount FROM chats c LEFT JOIN chat_reads cr ON cr.chat_id=c.id AND cr.uid=? LEFT JOIN chat_hides ch ON ch.chat_id=c.id AND ch.uid=? WHERE c.uid_a=? OR c.uid_b=? ORDER BY c.last_message_at DESC LIMIT 50`).bind(user.uid,user.uid,user.uid,user.uid,user.uid,user.uid).all();
          return json({items:rows.results||[]});
        }
        if(req.method==="POST"){const a=String(body.uidA||user.uid),b=String(body.uidB||"");if(a!==user.uid||!b||a===b)return json({error:"Invalid chat"},403);if(await isBlockedBetween(env.DB,a,b))return json({error:"यो प्रयोगकर्तासँग च्याट खोल्न मिल्दैन।"},403);const [x,y]=[a,b].sort(),cid=x+"_"+y;await env.DB.prepare("INSERT OR IGNORE INTO chats(id,uid_a,uid_b,last_message,last_sender_uid,last_message_at,created_at,updated_at) VALUES(?,?,?,'','',?,?,?)").bind(cid,x,y,now,now,now).run();return json({id:cid});}
      }
      if(table==="rooms"){
        if(req.method==="GET"){
          if(id){
            const row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(id).first<any>();
            if(!row)return json({item:null});
            let room:any;try{room=JSON.parse(row.data);}catch{return json({error:"Room data is invalid"},500);}
            const isViewer=Boolean(room.playerUids?.includes(user.uid)||(Array.isArray(room.gameState?._spectatorUids)&&room.gameState._spectatorUids.includes(user.uid)));
            if(!isViewer)return json({error:"Forbidden"},403);
            return json({item:room});
          }
          const rows=await env.DB.prepare("SELECT data FROM game_rooms WHERE (host_uid=? OR is_public=1 OR (status IN ('playing','waiting') AND data LIKE ?)) ORDER BY updated_at DESC LIMIT 100").bind(user.uid,"%"+user.uid+"%").all();return json({items:(rows.results||[]).map((r:any)=>JSON.parse(r.data)).filter((r:any)=>r.playerUids?.includes(user.uid)&&!(Array.isArray(r.gameState?._forfeitedUids)&&r.gameState._forfeitedUids.includes(user.uid)))});
        }
        if(req.method==="POST"){
          if(!appFeatures.gamesEnabled)return json({error:"खेल कोठा सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
          const childBlocked=await enforceChildGameAllowed(req,env.DB);if(childBlocked)return childBlocked;
          const input=body.room||body;const allowedGames=["pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","call_break","quiz","twenty_nine","checkers","akshar_khel","hisab_daud","nepal_khoj"];
          if(!input||! /^[A-Z0-9]{6}$/.test(String(input.id||""))||input.roomCode!==input.id||!allowedGames.includes(input.gameType)||input.status!=="waiting"||!Number.isInteger(input.maxPlayers)||input.maxPlayers<2||input.maxPlayers>4||!Array.isArray(input.playerUids)||input.playerUids.length!==1||input.playerUids[0]!==user.uid||!Array.isArray(input.players)||input.players.length!==1||input.players[0].uid!==user.uid||input.players[0].seatIndex!==0||!input.gameState||typeof input.gameState!=="object")return json({error:"Invalid room creation data"},400);
          const host=await env.DB.prepare("SELECT username,display_name,avatar_color FROM users WHERE uid=? AND username IS NOT NULL").bind(user.uid).first<any>();if(!host)return json({error:"Profile setup required"},409);
          const room={...input,hostUid:user.uid,hostName:host.display_name,players:[{uid:user.uid,username:host.username,displayName:host.display_name,avatarColor:host.avatar_color,seatIndex:0}],playerUids:[user.uid],currentTurnSeat:0,winnerUid:"",winnerName:"",moveCount:0,createdAt:now,updatedAt:now};
          if(JSON.stringify(room.gameState).length>100000)return json({error:"Initial game state is too large"},413);
          await env.DB.prepare("INSERT INTO game_rooms(id,data,status,is_public,host_uid,updated_at,created_at) VALUES(?,?,?,?,?,?,?)").bind(room.id,JSON.stringify(room),room.status,room.isPublic?1:0,user.uid,now,now).run();return json({item:room});
        }
        if(req.method==="PATCH"&&id){const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(id));const state=await hub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);const old=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(id).first<any>();const authRoom=state?.room||(old?.data?JSON.parse(old.data):null);if(!authRoom)return json({error:"Room not found"},404);if(!authRoom.playerUids?.includes(user.uid))return json({error:"Forbidden"},403);if(!state?.room)return json({error:"Room hub state unavailable"},409);const next=state.room;await env.DB.prepare("INSERT INTO game_rooms(id,data,status,is_public,host_uid,updated_at,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,status=excluded.status,is_public=excluded.is_public,updated_at=excluded.updated_at").bind(id,JSON.stringify(next),next.status,next.isPublic?1:0,String(next.hostUid||user.uid),now,Number(next.createdAt||now)).run();if(next.status==="finished"||next.gameState?._roomControl?.phase==="dismissed"){await handleGroupGameTerminalSync(env,next,next.status==="finished"?"finished":"dismissed");}return json({item:next});}
        if(req.method==="DELETE"&&id){const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(id));const state=await hub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);const old=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(id).first<any>();const room=state?.room||(old?.data?JSON.parse(old.data):null);if(!room)return json({ok:true});if(!room.playerUids?.includes(user.uid))return json({error:"Forbidden"},403);await hub.fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(id).run();await handleGroupGameTerminalSync(env,room,"deleted");return json({ok:true});}
      }
      if(table==="scoreClaims"&&req.method==="POST"){
        const claim=body.claim||body;if(!claim||claim.uid!==user.uid)return json({error:"Forbidden"},403);
        const claimId=String(claim.id||"").trim(),gameType=String(claim.gameType||"").trim();
        const allowedGames=new Set(["pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","call_break","quiz","yatra","twenty_nine","baghchal_puzzle","checkers","akshar_khel","hisab_daud","nepal_khoj"]);
        if(!/^[A-Za-z0-9_:-]{6,96}$/.test(claimId)||!allowedGames.has(gameType))return json({error:"अमान्य अङ्क दाबी डेटा।"},400);
        const exists=await env.DB.prepare("SELECT id FROM score_claims WHERE id=?").bind(claimId).first();if(exists)return json({points:0});
        const won=Boolean(claim.won);
        if(claim.roomId){
          if(claimId!==String(claim.roomId)+"_"+user.uid)return json({error:"Invalid score claim id"},400);
          const hub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(String(claim.roomId)));
          const state=await hub.fetch("https://room.internal/state").then(r=>r.json() as any);
          let room=state.room;
          if(!room){
            const d1Row=await env.DB.prepare("SELECT data FROM game_rooms WHERE id=?").bind(String(claim.roomId)).first<any>();
            if(d1Row?.data){try{room=JSON.parse(d1Row.data);}catch{}}
          }
          if(!room||room.status!=="finished"||!room.playerUids?.includes(user.uid)||room.gameType!==gameType)return json({error:"खेल सकिएपछि मात्र अंक दाबी गर्न मिल्छ।"},409);
          if(Array.isArray(room.gameState?._forfeitedUids)&&room.gameState._forfeitedUids.includes(user.uid))return json({error:"खेल बीचमै छोड्नुभएकोले अङ्क दाबी गर्न मिल्दैन।"},403);
          const player=room.players?.find((p:any)=>p.uid===user.uid),winner=room.players?.find((p:any)=>p.uid===room.winnerUid);
          if(!player)return json({error:"Player not found"},403);
          const actualWon=(gameType==="carrom"||gameType==="twenty_nine")&&winner?player.seatIndex%2===winner.seatIndex%2:room.winnerUid===user.uid;
          if(won!==actualWon)return json({error:"नतिजा मिलेन।"},403);
        }else{
          if(await consumeApiRateLimit(env.DB,user.uid,"ai_score_cooldown",1,20000)){
            return json({error:"कृपया अङ्क दाबी गर्नुअघि एकछिन पर्खनुहोस्।",points:0},429);
          }
          if(await consumeApiRateLimit(env.DB,user.uid,"ai_score_daily:"+getNepalDateKey(now),20,172800000)){
            return json({error:"आजको Solo AI अङ्क सीमा पूरा भयो। अनलाइन साथीसँग खेलेर थप अङ्क जित्नुहोस्!",points:0},429);
          }
        }
        const points=claim.roomId?(won?25:5):(won?10:2);
        await env.DB.prepare("INSERT INTO score_claims(id,uid,room_id,game_type,won,points,created_at) VALUES(?,?,?,?,?,?,?)").bind(claimId,user.uid,String(claim.roomId||"").slice(0,64),gameType,won?1:0,points,now).run();
        await env.DB.prepare("UPDATE users SET total_score=total_score+?,wins=wins+?,losses=losses+?,games_played=games_played+?,ludo_wins=ludo_wins+?,kaudi_wins=kaudi_wins+?,bagh_chal_wins=bagh_chal_wins+?,carrom_wins=carrom_wins+?,updated_at=? WHERE uid=?").bind(points,won?1:0,won?0:1,1,won&&gameType==="pasa_ludo"?1:0,0,won&&gameType==="bagh_chal"?1:0,won&&gameType==="carrom"?1:0,now,user.uid).run();
        return json({points});
      }
      return json({error:"Unsupported operation",table,method:req.method},405);
    }
    if(path==="/api/wallpapers"&&req.method==="GET"){
      const [rows,wpState]=await Promise.all([
        env.DB.prepare("SELECT id,name,image_url AS imageUrl,bg_css AS bgCss,accent_color AS accentColor,bubble_me AS bubbleMe,bubble_peer AS bubblePeer,sort_order AS sortOrder FROM wallpapers WHERE is_active=1 ORDER BY sort_order ASC,created_at DESC LIMIT 40").all<any>(),
        getUserWallpaperState(env.DB,user.uid,appFeatures.dailyWallpaperLimit)
      ]);
      return json({items:rows.results||[],selectedWallpaperId:user.selectedWallpaperId||"",roomWallpapers:wpState.roomWallpapers,wallpaperQuota:wpState.wallpaperQuota});
    }
    if(path==="/api/profile/wallpaper"&&req.method==="PUT"){
      const b=await req.json().catch(()=>({})) as any;
      const wallpaperId=String(b.wallpaperId||"").trim().slice(0,80);
      const roomKey=String(b.roomKey||"").trim().slice(0,140);
      if(roomKey&&!/^(chat|group):[A-Za-z0-9_-]{3,120}$/.test(roomKey)){
        return json({error:"अमान्य कोठा पहिचान।"},400);
      }
      if(wallpaperId){
        const exists=await env.DB.prepare("SELECT id FROM wallpapers WHERE id=? AND is_active=1").bind(wallpaperId).first<any>();
        if(!exists)return json({error:"चयन गरिएको Wallpaper उपलब्ध छैन।"},404);
      }
      const wpState=await getUserWallpaperState(env.DB,user.uid,appFeatures.dailyWallpaperLimit);
      const currentForTarget=roomKey ? (wpState.roomWallpapers[roomKey]||"") : String(user.selectedWallpaperId||"");
      if(currentForTarget===wallpaperId){
        return json({ok:true,unchanged:true,selectedWallpaperId:String(user.selectedWallpaperId||""),roomWallpapers:wpState.roomWallpapers,wallpaperQuota:wpState.wallpaperQuota});
      }
      const limit=wpState.wallpaperQuota.dailyLimit;
      if(limit<=0){
        return json({error:"Admin ले हाल Wallpaper परिवर्तन अस्थायी रूपमा बन्द गर्नुभएको छ।",wallpaperQuota:wpState.wallpaperQuota},403);
      }
      if(wpState.wallpaperQuota.usedToday>=limit){
        return json({error:`आजको दैनिक Wallpaper परिवर्तन सीमा (${wpState.wallpaperQuota.usedToday}/${limit}) पूरा भयो। भोलि फेरि परिवर्तन गर्न मिल्नेछ।`,wallpaperQuota:wpState.wallpaperQuota},429);
      }
      const now=Date.now();
      const statements:any[]=[
        env.DB.prepare("INSERT INTO wallpaper_daily_usage(uid,usage_date,change_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(uid,usage_date) DO UPDATE SET change_count=change_count+1,updated_at=excluded.updated_at").bind(user.uid,wpState.todayKey,now)
      ];
      if(roomKey){
        if(wallpaperId){
          statements.push(env.DB.prepare("INSERT INTO user_room_wallpapers(uid,room_key,wallpaper_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(uid,room_key) DO UPDATE SET wallpaper_id=excluded.wallpaper_id,updated_at=excluded.updated_at").bind(user.uid,roomKey,wallpaperId,now));
        }else{
          statements.push(env.DB.prepare("DELETE FROM user_room_wallpapers WHERE uid=? AND room_key=?").bind(user.uid,roomKey));
        }
      }else{
        statements.push(env.DB.prepare("UPDATE users SET selected_wallpaper_id=?,updated_at=? WHERE uid=?").bind(wallpaperId,now,user.uid));
      }
      await env.DB.batch(statements);
      const updatedState=await getUserWallpaperState(env.DB,user.uid,appFeatures.dailyWallpaperLimit);
      return json({ok:true,selectedWallpaperId:roomKey?String(user.selectedWallpaperId||""):wallpaperId,roomWallpapers:updatedState.roomWallpapers,wallpaperQuota:updatedState.wallpaperQuota});
    }
    if(path==="/api/profile/birthday"&&req.method==="PUT"){
      const b=await req.json().catch(()=>({})) as any;
      const birthday=String(b.birthday||"").trim().slice(0,10);
      if(birthday&&!/^\d{4}-\d{2}-\d{2}$/.test(birthday))return json({error:"सही मिति (YYYY-MM-DD) राख्नुहोस्।"},400);
      await env.DB.prepare("UPDATE users SET birthday=?,updated_at=? WHERE uid=?").bind(birthday,Date.now(),user.uid).run();
      return json({ok:true,birthday});
    }
    if(path==="/api/saved-messages"){
      if(req.method==="GET"){
        const rows=await env.DB.prepare("SELECT id,chat_id AS chatId,source_sender_name AS sourceSenderName,content,payload_kind AS payloadKind,meta_json AS metaJson,created_at AS createdAt FROM saved_messages WHERE uid=? ORDER BY created_at DESC LIMIT 120").bind(user.uid).all<any>();
        return json({items:(rows.results||[]).map((r:any)=>({...r,meta:(()=>{try{return JSON.parse(r.metaJson||"{}");}catch{return {};}})()}))});
      }
      if(req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const content=String(b.content||"").trim().slice(0,4500);
        if(!content)return json({error:"सेभ गर्ने सामग्री खाली छ।"},400);
        let validSavedE2ee=false;
        if(content.startsWith("e2ee_self_v1:")){
          try{
            const envParsed=JSON.parse(content.slice("e2ee_self_v1:".length));
            validSavedE2ee=Boolean(envParsed?.v===1&&typeof envParsed.iv==="string"&&/^[A-Za-z0-9_-]{14,24}$/.test(envParsed.iv)&&typeof envParsed.ct==="string"&&envParsed.ct.length>=16&&/^[A-Za-z0-9_-]+$/.test(envParsed.ct));
          }catch{validSavedE2ee=false;}
        }
        if(!validSavedE2ee)return json({error:"Saved Messages मा सुरक्षित E2EE इन्क्रिप्सन अनिवार्य छ।"},400);
        const id=crypto.randomUUID(),now=Date.now();
        await env.DB.prepare("INSERT INTO saved_messages(id,uid,chat_id,source_sender_name,content,payload_kind,meta_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(id,user.uid,String(b.chatId||"").slice(0,120),String(b.sourceSenderName||"").slice(0,60),content,String(b.payloadKind||"text").slice(0,24),JSON.stringify(b.meta||{}).slice(0,1500),now).run();
        return json({ok:true,id,createdAt:now});
      }
    }
    if(path.startsWith("/api/saved-messages/")&&req.method==="DELETE"){
      const itemId=safeDecodeUriComponent(path.slice("/api/saved-messages/".length));
      if(!itemId)return json({error:"Invalid item id"},400);
      await env.DB.prepare("DELETE FROM saved_messages WHERE id=? AND uid=?").bind(itemId,user.uid).run();
      return json({ok:true});
    }
    if(path==="/api/scheduled-messages"){
      if(req.method==="GET"){
        const rows=await env.DB.prepare("SELECT sm.id,sm.recipient_uid AS recipientUid,COALESCE(u.display_name,u.username,'साथी') AS recipientName,sm.chat_id AS chatId,sm.text,sm.e2ee_meta AS e2eeMeta,sm.e2ee_ciphertext AS e2eeCiphertext,sm.send_at AS sendAt,sm.status,sm.error_msg AS errorMsg,sm.sent_at AS sentAt,sm.created_at AS createdAt FROM scheduled_messages sm LEFT JOIN users u ON u.uid=sm.recipient_uid WHERE sm.uid=? ORDER BY sm.send_at DESC LIMIT 100").bind(user.uid).all<any>();
        return json({items:rows.results||[]});
      }
      if(req.method==="POST"){
        if(!appFeatures.scheduledMessagesEnabled)return json({error:"निर्धारित सन्देश सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const recipientUid=String(b.recipientUid||"").trim();
        const e2eeMetaRaw=typeof b.e2eeMeta==="string"?String(b.e2eeMeta).trim():"";
        const e2eeCipherRaw=typeof b.e2eeCiphertext==="string"?String(b.e2eeCiphertext).trim():"";
        const validE2ee=Boolean(e2eeMetaRaw&&e2eeCipherRaw&&e2eeCipherRaw.length<=4096&&/^[A-Za-z0-9_-]+$/.test(e2eeCipherRaw)&&parseE2eeMetaHeader(encodeURIComponent(e2eeMetaRaw),normalizePrivateChatMime));
        const sendAt=Number(b.sendAt||0);
        if(!recipientUid||recipientUid===user.uid)return json({error:"प्रापक साथी छान्नुहोस्।"},400);
        if(!validE2ee)return json({error:"नियोजित सन्देशमा सुरक्षित E2EE इन्क्रिप्सन आवश्यक छ।"},400);
        const text="🔒 गोप्य निर्धारित सन्देश";
        if(!Number.isFinite(sendAt)||sendAt<Date.now()+15000||sendAt>Date.now()+366*86400000)return json({error:"पठाउने समय कम्तीमा १५ सेकेन्डपछि र १ वर्षभित्र हुनुपर्छ।"},400);
        if(await isBlockedBetween(env.DB,user.uid,recipientUid))return json({error:"यो प्रयोगकर्तालाई सन्देश पठाउन मिल्दैन।"},403);
        const rel=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,recipientUid,recipientUid,user.uid).first<any>();
        if(!rel)return json({error:"नियोजित सन्देश साथीलाई मात्र पठाउन मिल्छ।"},403);
        const pendingCount=await env.DB.prepare("SELECT COUNT(*) AS c FROM scheduled_messages WHERE uid=? AND status='pending'").bind(user.uid).first<any>();
        if(Number(pendingCount?.c||0)>=25)return json({error:"एक पटकमा बढीमा २५ वटा पेन्डिङ सन्देश मात्र राख्न मिल्छ।"},429);
        const [a,bUid]=[user.uid,recipientUid].sort();
        const chatId=a+"_"+bUid;
        const id=crypto.randomUUID(),now=Date.now();
        await env.DB.prepare("INSERT INTO scheduled_messages(id,uid,recipient_uid,chat_id,text,e2ee_meta,e2ee_ciphertext,send_at,status,error_msg,sent_at,created_at) VALUES(?,?,?,?,?,?,?,?,'pending','',NULL,?)").bind(id,user.uid,recipientUid,chatId,text,validE2ee?e2eeMetaRaw:"",validE2ee?e2eeCipherRaw:"",Math.round(sendAt),now).run();
        await armSchedulerAlarm(env,req.url);
        return json({ok:true,id,chatId,sendAt:Math.round(sendAt),createdAt:now,encrypted:validE2ee});
      }
    }
    if(path.startsWith("/api/scheduled-messages/")&&req.method==="DELETE"){
      const jobId=safeDecodeUriComponent(path.slice("/api/scheduled-messages/".length));
      if(!jobId)return json({error:"Invalid job id"},400);
      await env.DB.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE id=? AND uid=? AND status='pending'").bind(jobId,user.uid).run();
      await env.DB.prepare("DELETE FROM scheduled_messages WHERE id=? AND uid=? AND status IN ('cancelled','sent','failed')").bind(jobId,user.uid).run();
      return json({ok:true});
    }
    if(path==="/api/friend-events"){
      if(req.method==="GET"){
        const [eventsRes,friendsBdayRes]=await Promise.all([
          env.DB.prepare("SELECT fe.id,fe.friend_uid AS friendUid,COALESCE(u.display_name,u.username,'') AS friendName,fe.title,fe.event_type AS eventType,fe.event_date AS eventDate,fe.remind_at AS remindAt,fe.repeat_yearly AS repeatYearly,fe.notes,fe.notified_at AS notifiedAt,fe.created_at AS createdAt FROM friend_events fe LEFT JOIN users u ON u.uid=fe.friend_uid WHERE fe.uid=? ORDER BY fe.remind_at ASC LIMIT 120").bind(user.uid).all<any>(),
          env.DB.prepare("SELECT u.uid,u.username,u.display_name AS displayName,u.birthday FROM friend_requests fr JOIN users u ON u.uid=CASE WHEN fr.from_uid=? THEN fr.to_uid ELSE fr.from_uid END WHERE fr.status='accepted' AND (fr.from_uid=? OR fr.to_uid=?) AND u.birthday<>''").bind(user.uid,user.uid,user.uid).all<any>()
        ]);
        return json({
          items:(eventsRes.results||[]).map((r:any)=>({...r,repeatYearly:Number(r.repeatYearly||0)===1})),
          friendBirthdays:friendsBdayRes.results||[]
        });
      }
      if(req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const title=String(b.title||"").trim().slice(0,100);
        const eventType=["birthday","anniversary","meeting","reminder"].includes(String(b.eventType||""))?String(b.eventType):"reminder";
        const eventDate=String(b.eventDate||"").trim().slice(0,16);
        const remindAt=Number(b.remindAt||0);
        const repeatYearly=b.repeatYearly===true||eventType==="birthday"?1:0;
        const friendUid=String(b.friendUid||"").trim().slice(0,80);
        const notes=String(b.notes||"").trim().slice(0,240);
        if(!title||!eventDate||!Number.isFinite(remindAt)||remindAt<Date.now()-86400000)return json({error:"शीर्षक, मिति र रिमाइन्डर समय आवश्यक छ।"},400);
        const id=crypto.randomUUID(),now=Date.now();
        await env.DB.prepare("INSERT INTO friend_events(id,uid,friend_uid,title,event_type,event_date,remind_at,repeat_yearly,notes,notified_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,NULL,?)").bind(id,user.uid,friendUid,title,eventType,eventDate,Math.round(remindAt),repeatYearly,notes,now).run();
        await armSchedulerAlarm(env,req.url);
        return json({ok:true,id,createdAt:now});
      }
    }
    if(path.startsWith("/api/friend-events/")&&req.method==="DELETE"){
      const evId=safeDecodeUriComponent(path.slice("/api/friend-events/".length));
      if(!evId)return json({error:"Invalid event id"},400);
      await env.DB.prepare("DELETE FROM friend_events WHERE id=? AND uid=?").bind(evId,user.uid).run();
      return json({ok:true});
    }
    if(path==="/api/locations/share"&&req.method==="POST"){
      if(!appFeatures.locationShareEnabled)return json({error:"लोकेसन सेयर सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
      const b=await req.json().catch(()=>({})) as any;
      const chatId=String(b.chatId||"").trim();
      const requestedLocId=String(b.locationId||"").trim();
      const locId=/^[A-Za-z0-9_-]{8,64}$/.test(requestedLocId)?requestedLocId:crypto.randomUUID();
      const liveMinutes=Math.max(0,Math.min(180,Math.round(Number(b.liveMinutes||0))));
      const isLive=liveMinutes>0?1:0;
      const e2eeMetaRaw=typeof b.e2eeMeta==="string"?String(b.e2eeMeta).trim():"";
      const e2eeCipherRaw=typeof b.e2eeCiphertext==="string"?String(b.e2eeCiphertext).trim():"";
      const validE2ee=Boolean(chatId&&e2eeMetaRaw&&e2eeMetaRaw.length<=2048&&e2eeCipherRaw&&e2eeCipherRaw.length<=4096&&/^[A-Za-z0-9_-]+$/.test(e2eeCipherRaw)&&parseE2eeMetaHeader(encodeURIComponent(e2eeMetaRaw),normalizePrivateChatMime));
      if(!validE2ee)return json({error:"गोपनीयताका लागि लोकेसन सेयर गर्न E2EE इन्क्रिप्सन अनिवार्य छ।"},400);
      const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(chatId,user.uid,user.uid).first<any>();
      if(!chat)return json({error:"Chat not found"},404);
      const recipientUid=chat.uid_a===user.uid?chat.uid_b:chat.uid_a;
      if(await isBlockedBetween(env.DB,user.uid,recipientUid))return json({error:"यो प्रयोगकर्तालाई लोकेसन पठाउन मिल्दैन।"},403);
      const now=Date.now(),msgId=crypto.randomUUID();
      const expiresAt=isLive?now+liveMinutes*60000:0;
      const encodedEnvelope=`e2ee_loc_v1:${JSON.stringify({e2eeMeta:e2eeMetaRaw,e2eeCiphertext:e2eeCipherRaw})}`;
      const senderName=String(user.displayName||user.username||"साथी").slice(0,40);
      const summary=isLive?`📍 गोप्य Live Location (${liveMinutes} मिनेट)`:`📍 गोप्य लोकेसन पठाइयो`;
      await env.DB.batch([
        env.DB.prepare("INSERT INTO live_locations(id,chat_id,uid,lat,lng,accuracy,label,is_live,expires_at,stopped_at,updated_at,created_at) VALUES(?,?,?,0,0,0,'',?,?,NULL,?,?)").bind(locId,chatId,user.uid,isLive,expiresAt,now,now),
        env.DB.prepare("INSERT INTO chat_messages(id,chat_id,sender_uid,sender_name,text,invite_room_id,invite_game_type,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(msgId,chatId,user.uid,senderName,encodedEnvelope,locId,"LOCATION",now),
        env.DB.prepare("UPDATE chats SET last_message=?,last_sender_uid=?,last_message_at=?,updated_at=? WHERE id=?").bind(summary,user.uid,now,now,chatId)
      ]);
      const message={id:msgId,senderUid:user.uid,senderName,participants:[chat.uid_a,chat.uid_b],text:encodedEnvelope,inviteRoomId:locId,inviteGameType:"LOCATION",createdAt:now};
      const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+chatId));
      await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:message",message})}).catch(()=>{});
      await notifyCollapsedChatPush(env,{recipientUid,chatId,senderUid:user.uid,senderName,preview:summary,kind:"location"});
      return json({ok:true,id:msgId,locationId:locId,expiresAt,createdAt:now});
    }
    if(path.startsWith("/api/locations/")&&req.method==="POST"){
      const locParts=path.slice("/api/locations/".length).split("/");
      const locId=safeDecodeUriComponent(locParts[0]||"")||"",action=locParts[1]||"";
      if(!locId)return json({error:"Invalid location id"},400);
      const existing=await env.DB.prepare("SELECT id,chat_id AS chatId,uid,label,is_live AS isLive,expires_at AS expiresAt,stopped_at AS stoppedAt FROM live_locations WHERE id=? AND uid=?").bind(locId,user.uid).first<any>();
      if(!existing)return json({error:"Location record not found"},404);
      const chat=await env.DB.prepare("SELECT uid_a,uid_b FROM chats WHERE id=?").bind(existing.chatId).first<any>();
      const now=Date.now();
      if(action==="update"){
        if(existing.stoppedAt||Number(existing.expiresAt||0)<now)return json({ok:false,stopped:true});
        const b=await req.json().catch(()=>({})) as any;
        const e2eeMetaRaw=typeof b.e2eeMeta==="string"?String(b.e2eeMeta).trim():"";
        const e2eeCipherRaw=typeof b.e2eeCiphertext==="string"?String(b.e2eeCiphertext).trim():"";
        const validE2ee=Boolean(e2eeMetaRaw&&e2eeMetaRaw.length<=2048&&e2eeCipherRaw&&e2eeCipherRaw.length<=4096&&/^[A-Za-z0-9_-]+$/.test(e2eeCipherRaw)&&parseE2eeMetaHeader(encodeURIComponent(e2eeMetaRaw),normalizePrivateChatMime));
        if(!validE2ee)return json({error:"अद्यावधिक लोकेसनका लागि E2EE इन्क्रिप्सन अनिवार्य छ।"},400);
        const encodedEnvelope=`e2ee_loc_v1:${JSON.stringify({e2eeMeta:e2eeMetaRaw,e2eeCiphertext:e2eeCipherRaw})}`;
        await env.DB.batch([
          env.DB.prepare("UPDATE live_locations SET lat=0,lng=0,accuracy=0,label='',updated_at=? WHERE id=? AND uid=?").bind(now,locId,user.uid),
          env.DB.prepare("UPDATE chat_messages SET text=? WHERE chat_id=? AND invite_game_type='LOCATION' AND invite_room_id=? AND sender_uid=?").bind(encodedEnvelope,existing.chatId,locId,user.uid)
        ]);
        if(chat){
          const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+existing.chatId));
          await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:location",chatId:existing.chatId,locationId:locId,payload:encodedEnvelope,senderUid:user.uid,participants:[chat.uid_a,chat.uid_b]})}).catch(()=>{});
        }
        return json({ok:true,encodedEnvelope});
      }
      if(action==="stop"){
        const b=await req.json().catch(()=>({})) as any;
        const e2eeMetaRaw=typeof b.e2eeMeta==="string"?String(b.e2eeMeta).trim():"";
        const e2eeCipherRaw=typeof b.e2eeCiphertext==="string"?String(b.e2eeCiphertext).trim():"";
        const validE2ee=Boolean(e2eeMetaRaw&&e2eeMetaRaw.length<=2048&&e2eeCipherRaw&&e2eeCipherRaw.length<=4096&&/^[A-Za-z0-9_-]+$/.test(e2eeCipherRaw)&&parseE2eeMetaHeader(encodeURIComponent(e2eeMetaRaw),normalizePrivateChatMime));
        const storedPayload=validE2ee
          ? `e2ee_loc_v1:${JSON.stringify({e2eeMeta:e2eeMetaRaw,e2eeCiphertext:e2eeCipherRaw})}`
          : JSON.stringify({locationId:locId,lat:0,lng:0,accuracy:0,label:"",isLive:false,expiresAt:now,stopped:true,updatedAt:now,mapsUrl:""});
        await env.DB.batch([
          env.DB.prepare("UPDATE live_locations SET lat=0,lng=0,accuracy=0,label='',is_live=0,stopped_at=?,updated_at=? WHERE id=? AND uid=?").bind(now,now,locId,user.uid),
          env.DB.prepare("UPDATE chat_messages SET text=? WHERE chat_id=? AND invite_game_type='LOCATION' AND invite_room_id=? AND sender_uid=?").bind(storedPayload,existing.chatId,locId,user.uid)
        ]);
        if(chat){
          const chatStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName("chat:"+existing.chatId));
          await chatStub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"chat:location",chatId:existing.chatId,locationId:locId,payload:storedPayload,senderUid:user.uid,participants:[chat.uid_a,chat.uid_b]})}).catch(()=>{});
        }
        return json({ok:true});
      }
    }
    if(path.startsWith("/api/admin/")){
      if(!isAdminUser(user))return json({error:"Admin अधिकार मात्र मान्य छ।"},403);
      const adminPath=path.slice("/api/admin/".length);
      if(adminPath==="overview"&&req.method==="GET"){
        const [uTotal,uBanned,msgTotal,roomTotal,repTotal,schedPending,wpTotal,features]=await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS c FROM users").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE is_banned=1").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM chat_messages").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM game_rooms WHERE status IN ('waiting','playing')").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM user_reports").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM scheduled_messages WHERE status='pending'").first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM wallpapers WHERE is_active=1").first<any>(),
          getAppFeatures(env.DB)
        ]);
        return json({stats:{totalUsers:Number(uTotal?.c||0),bannedUsers:Number(uBanned?.c||0),totalMessages:Number(msgTotal?.c||0),activeRooms:Number(roomTotal?.c||0),openReports:Number(repTotal?.c||0),pendingScheduled:Number(schedPending?.c||0),activeWallpapers:Number(wpTotal?.c||0)},features});
      }
      if(adminPath==="settings"){
        if(req.method==="GET")return json({features:await getAppFeatures(env.DB)});
        if(req.method==="PUT"){
          const b=await req.json().catch(()=>({})) as any;
          const prev=await getAppFeatures(env.DB);
          const next:AppFeatures={
            maintenanceMode:typeof b.maintenanceMode==="boolean"?b.maintenanceMode:prev.maintenanceMode,
            maintenanceMessage:typeof b.maintenanceMessage==="string"?b.maintenanceMessage.trim().slice(0,220)||DEFAULT_FEATURES.maintenanceMessage:prev.maintenanceMessage,
            minApkVersionCode:Number.isFinite(Number(b.minApkVersionCode))?Math.max(0,Math.round(Number(b.minApkVersionCode))):prev.minApkVersionCode,
            callsEnabled:typeof b.callsEnabled==="boolean"?b.callsEnabled:prev.callsEnabled,
            videoCallsEnabled:typeof b.videoCallsEnabled==="boolean"?b.videoCallsEnabled:prev.videoCallsEnabled,
            screenShareEnabled:typeof b.screenShareEnabled==="boolean"?b.screenShareEnabled:prev.screenShareEnabled,
            locationShareEnabled:typeof b.locationShareEnabled==="boolean"?b.locationShareEnabled:prev.locationShareEnabled,
            scheduledMessagesEnabled:typeof b.scheduledMessagesEnabled==="boolean"?b.scheduledMessagesEnabled:prev.scheduledMessagesEnabled,
            gAiEnabled:typeof b.gAiEnabled==="boolean"?b.gAiEnabled:prev.gAiEnabled,
            gAiVoiceEnabled:typeof b.gAiVoiceEnabled==="boolean"?b.gAiVoiceEnabled:prev.gAiVoiceEnabled,
            defaultAiVoiceDailyLimit:Number.isFinite(Number(b.defaultAiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(b.defaultAiVoiceDailyLimit)))):prev.defaultAiVoiceDailyLimit,
            gamesEnabled:typeof b.gamesEnabled==="boolean"?b.gamesEnabled:prev.gamesEnabled,
            registrationEnabled:typeof b.registrationEnabled==="boolean"?b.registrationEnabled:prev.registrationEnabled,
            defaultMaxGroupsPerUser:Number.isFinite(Number(b.defaultMaxGroupsPerUser))?Math.max(1,Math.min(20,Math.round(Number(b.defaultMaxGroupsPerUser)))):prev.defaultMaxGroupsPerUser,
            dailyWallpaperLimit:Number.isFinite(Number(b.dailyWallpaperLimit))?Math.max(0,Math.min(50,Math.round(Number(b.dailyWallpaperLimit)))):prev.dailyWallpaperLimit
          };
          await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES('features',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(JSON.stringify(next),Date.now()).run();
          return json({ok:true,features:next});
        }
      }
      if(adminPath==="group-quotas"&&req.method==="GET"){
        await ensureGroupRoomsSchema(env.DB);
        const rows=await env.DB.prepare("SELECT u.uid,u.email,u.username,u.display_name AS displayName,u.avatar_color AS avatarColor,q.custom_max_groups AS customMaxGroups,q.requested_extra_groups AS requestedExtraGroups,q.request_note AS requestNote,COALESCE(q.request_status,'none') AS requestStatus,q.requested_at AS requestedAt,(SELECT COUNT(*) FROM group_rooms gr WHERE gr.host_uid=u.uid) AS createdCount FROM users u LEFT JOIN user_group_quotas q ON q.uid=u.uid WHERE u.is_banned=0 AND u.username IS NOT NULL ORDER BY CASE WHEN q.request_status='pending' THEN 0 ELSE 1 END,COALESCE(q.requested_at,u.updated_at) DESC LIMIT 100").all<any>();
        return json({items:rows.results||[],defaultMaxGroupsPerUser:appFeatures.defaultMaxGroupsPerUser});
      }
      if(adminPath.startsWith("group-quotas/")&&req.method==="PATCH"){
        await ensureGroupRoomsSchema(env.DB);
        const targetUid=safeDecodeUriComponent(adminPath.slice("group-quotas/".length));
        if(!targetUid)return json({error:"Invalid user id"},400);
        const b=await req.json().catch(()=>({})) as any;
        const customMax=b.customMaxGroups===null||b.customMaxGroups===""?null:Math.max(1,Math.min(30,Math.round(Number(b.customMaxGroups||appFeatures.defaultMaxGroupsPerUser))));
        const status=["none","pending","approved","rejected"].includes(String(b.requestStatus||""))?String(b.requestStatus):(customMax!==null?"approved":"none");
        const now=Date.now();
        await env.DB.prepare("INSERT INTO user_group_quotas(uid,custom_max_groups,requested_extra_groups,request_note,request_status,requested_at,reviewed_at) VALUES(?,?,0,'',?,NULL,?) ON CONFLICT(uid) DO UPDATE SET custom_max_groups=excluded.custom_max_groups,request_status=excluded.request_status,reviewed_at=excluded.reviewed_at").bind(targetUid,customMax,status,now).run();
        if(status==="approved"){
          await addNotification(env.DB,{uid:targetUid,type:"group_quota",title:"Group Room अनुमति स्वीकृत",body:`Admin ले तपाईंलाई ${customMax ?? appFeatures.defaultMaxGroupsPerUser} वटा सम्म Group Room बनाउने अनुमति दिनुभएको छ।`,actorUid:user.uid,actorName:"G CHAUTARI Admin",targetId:targetUid,actionData:{customMax},dedupeKey:"group-quota-approved:"+targetUid+":"+now});
        }
        return json({ok:true,uid:targetUid,customMaxGroups:customMax,requestStatus:status});
      }
      if(adminPath==="users"&&req.method==="GET"){
        await ensureGAiTables();
        await ensureFamilySchema(env.DB);
        const q=String(url.searchParams.get("q")||"").trim().toLowerCase();
        const todayKey=getNepalDateKey();
        const aiVoiceSumSql="COALESCE((SELECT SUM(g.voice_requests) FROM g_ai_usage g WHERE g.usage_date=? AND (g.actor_key=u.uid OR g.actor_key='gchild:'||u.uid OR g.actor_key IN (SELECT 'child:'||fm2.id FROM family_members fm1 JOIN family_members fm2 ON fm2.family_id=fm1.family_id AND fm2.role='child' WHERE fm1.uid=u.uid AND fm1.role='parent' AND fm1.status='accepted'))),0) AS aiVoiceUsedToday";
        const rows=q
          ? await env.DB.prepare(`SELECT u.uid,u.email,u.username,u.display_name AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl,u.role,u.is_banned AS isBanned,u.ai_voice_allowed AS aiVoiceAllowed,u.ai_voice_daily_limit AS aiVoiceDailyLimit,${aiVoiceSumSql},u.selected_wallpaper_id AS selectedWallpaperId,u.birthday,u.created_at AS createdAt,u.updated_at AS lastSeenAt FROM users u WHERE lower(u.email) LIKE ? OR lower(u.username) LIKE ? OR lower(u.display_name) LIKE ? ORDER BY u.updated_at DESC LIMIT 80`).bind(todayKey,"%"+q+"%","%"+q+"%","%"+q+"%").all<any>()
          : await env.DB.prepare(`SELECT u.uid,u.email,u.username,u.display_name AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl,u.role,u.is_banned AS isBanned,u.ai_voice_allowed AS aiVoiceAllowed,u.ai_voice_daily_limit AS aiVoiceDailyLimit,${aiVoiceSumSql},u.selected_wallpaper_id AS selectedWallpaperId,u.birthday,u.created_at AS createdAt,u.updated_at AS lastSeenAt FROM users u ORDER BY u.updated_at DESC LIMIT 80`).bind(todayKey).all<any>();
        return json({items:(rows.results||[]).map((r:any)=>({...r,isBanned:Number(r.isBanned||0)===1&&String(r.email||"").toLowerCase()!==ADMIN_EMAIL,aiVoiceAllowed:String(r.email||"").toLowerCase()===ADMIN_EMAIL||Number(r.aiVoiceAllowed??1)===1,aiVoiceDailyLimit:Number.isFinite(Number(r.aiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(r.aiVoiceDailyLimit)))):appFeatures.defaultAiVoiceDailyLimit,aiVoiceUsedToday:Number(r.aiVoiceUsedToday||0),isAdmin:String(r.email||"").toLowerCase()===ADMIN_EMAIL}))});
      }
      if(adminPath.startsWith("users/")&&req.method==="PATCH"){
        const targetUid=safeDecodeUriComponent(adminPath.slice("users/".length));
        if(!targetUid)return json({error:"Invalid user id"},400);
        const target=await env.DB.prepare("SELECT uid,email,is_banned AS isBanned,ai_voice_allowed AS aiVoiceAllowed,ai_voice_daily_limit AS aiVoiceDailyLimit FROM users WHERE uid=?").bind(targetUid).first<any>();
        if(!target)return json({error:"User not found"},404);
        if(String(target.email||"").toLowerCase()===ADMIN_EMAIL)return json({error:"मुख्य Admin खातलाई प्रतिबन्ध लगाउन मिल्दैन।"},400);
        const b=await req.json().catch(()=>({})) as any;
        const nextBanned=typeof b.isBanned==="boolean"?(b.isBanned?1:0):Number(target.isBanned||0);
        const nextAiVoice=typeof b.aiVoiceAllowed==="boolean"?(b.aiVoiceAllowed?1:0):Number(target.aiVoiceAllowed??1);
        const nextAiVoiceLimit=Number.isFinite(Number(b.aiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(b.aiVoiceDailyLimit)))):Number(target.aiVoiceDailyLimit??appFeatures.defaultAiVoiceDailyLimit);
        await env.DB.prepare("UPDATE users SET is_banned=?,ai_voice_allowed=?,ai_voice_daily_limit=?,updated_at=? WHERE uid=?").bind(nextBanned,nextAiVoice,nextAiVoiceLimit,Date.now(),targetUid).run();
        if(nextBanned===1){
          await env.DB.prepare("DELETE FROM sessions WHERE uid=?").bind(targetUid).run();
          await revokeUserWebSockets(env,targetUid).catch(()=>{});
        }
        return json({ok:true,uid:targetUid,isBanned:nextBanned===1,aiVoiceAllowed:nextAiVoice===1,aiVoiceDailyLimit:nextAiVoiceLimit});
      }
      if(adminPath==="wallpapers/image"&&req.method==="POST"){
        if(!env.CHAT_MEDIA)return json({error:"R2 भण्डारण CHAT_MEDIA उपलब्ध छैन।"},503);
        const contentType=String(req.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
        if(!["image/png","image/jpeg","image/webp"].includes(contentType))return json({error:"PNG, JPG वा WebP फोटो मात्र राख्नुहोस्।"},400);
        const buf=await req.arrayBuffer();
        if(!buf.byteLength||buf.byteLength>4*1024*1024)return json({error:"फोटो ४ MB भन्दा सानो हुनुपर्छ।"},413);
        const imgId="wpimg-"+crypto.randomUUID().slice(0,12);
        await env.CHAT_MEDIA.put("wallpapers/"+imgId,buf,{httpMetadata:{contentType}});
        return json({ok:true,imageKey:"wallpapers/"+imgId,imageUrl:"/api/wallpapers/image/"+imgId});
      }
      if(adminPath==="wallpapers"){
        if(req.method==="GET"){
          const rows=await env.DB.prepare("SELECT id,name,image_key AS imageKey,image_url AS imageUrl,bg_css AS bgCss,accent_color AS accentColor,bubble_me AS bubbleMe,bubble_peer AS bubblePeer,is_active AS isActive,sort_order AS sortOrder,created_at AS createdAt FROM wallpapers ORDER BY sort_order ASC,created_at DESC LIMIT 60").all<any>();
          return json({items:(rows.results||[]).map((r:any)=>({...r,isActive:Number(r.isActive||0)===1}))});
        }
        if(req.method==="POST"){
          const b=await req.json().catch(()=>({})) as any;
          const name=String(b.name||"").trim().slice(0,50);
          if(!name)return json({error:"Wallpaper को नाम लेख्नुहोस्।"},400);
          const id="wp-"+crypto.randomUUID().slice(0,10),now=Date.now();
          const rawImageKey=String(b.imageKey||"").trim().slice(0,140);
          const imageKey=/^wallpapers\/wpimg-[a-f0-9-]{8,36}$/i.test(rawImageKey)?rawImageKey:"";
          const imageUrl=sanitizeWallpaperImageUrlInput(b.imageUrl);
          const bgCss=sanitizeWallpaperCssInput(b.bgCss);
          const accentColor=/^#[0-9a-fA-F]{6}$/.test(String(b.accentColor||""))?String(b.accentColor):"#10B981";
          const bubbleMe=/^#[0-9a-fA-F]{6}$/.test(String(b.bubbleMe||""))?String(b.bubbleMe):"#0B5D4E";
          const bubblePeer=/^#[0-9a-fA-F]{6}$/.test(String(b.bubblePeer||""))?String(b.bubblePeer):"#1B2532";
          const sortOrder=Number.isFinite(Number(b.sortOrder))?Math.round(Number(b.sortOrder)):10;
          await env.DB.prepare("INSERT INTO wallpapers(id,name,image_key,image_url,bg_css,accent_color,bubble_me,bubble_peer,is_active,sort_order,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,1,?,?,?)").bind(id,name,imageKey,imageUrl,bgCss,accentColor,bubbleMe,bubblePeer,sortOrder,user.email,now).run();
          return json({ok:true,id});
        }
      }
      if(adminPath.startsWith("wallpapers/")){
        const wpId=safeDecodeUriComponent(adminPath.slice("wallpapers/".length));
        if(!wpId)return json({error:"Invalid wallpaper id"},400);
        if(req.method==="PATCH"){
          const b=await req.json().catch(()=>({})) as any;
          const isActive=b.isActive===false?0:1;
          await env.DB.prepare("UPDATE wallpapers SET is_active=? WHERE id=?").bind(isActive,wpId).run();
          return json({ok:true});
        }
        if(req.method==="DELETE"){
          const existing=await env.DB.prepare("SELECT image_key AS imageKey FROM wallpapers WHERE id=?").bind(wpId).first<any>();
          if(existing?.imageKey&&env.CHAT_MEDIA)await env.CHAT_MEDIA.delete(existing.imageKey).catch(()=>{});
          await env.DB.prepare("DELETE FROM wallpapers WHERE id=?").bind(wpId).run();
          await env.DB.prepare("UPDATE users SET selected_wallpaper_id='' WHERE selected_wallpaper_id=?").bind(wpId).run();
          await env.DB.prepare("DELETE FROM user_room_wallpapers WHERE wallpaper_id=?").bind(wpId).run();
          return json({ok:true});
        }
      }
      if(adminPath==="reports"&&req.method==="GET"){
        const rows=await env.DB.prepare("SELECT r.id,r.reporter_uid AS reporterUid,COALESCE(rep.display_name,rep.username,r.reporter_uid) AS reporterName,r.target_uid AS targetUid,COALESCE(tgt.display_name,tgt.username,r.target_uid) AS targetName,tgt.is_banned AS targetBanned,r.reason,r.details,r.created_at AS createdAt FROM user_reports r LEFT JOIN users rep ON rep.uid=r.reporter_uid LEFT JOIN users tgt ON tgt.uid=r.target_uid ORDER BY r.created_at DESC LIMIT 80").all<any>();
        return json({items:(rows.results||[]).map((r:any)=>({...r,targetBanned:Number(r.targetBanned||0)===1}))});
      }
      if(adminPath.startsWith("reports/")&&req.method==="DELETE"){
        const reportId=safeDecodeUriComponent(adminPath.slice("reports/".length));
        if(!reportId)return json({error:"Invalid report id"},400);
        await env.DB.prepare("DELETE FROM user_reports WHERE id=?").bind(reportId).run();
        return json({ok:true});
      }
      if(adminPath==="broadcast"&&req.method==="POST"){
        await ensureNotificationsTable(env.DB);
        const b=await req.json().catch(()=>({})) as any;
        const title=String(b.title||"").trim().slice(0,80);
        const message=String(b.body||"").trim().slice(0,300);
        if(!title||!message)return json({error:"शीर्षक र सूचना सन्देश लेख्नुहोस्।"},400);
        const usersRows=await env.DB.prepare("SELECT uid FROM users WHERE is_banned=0 LIMIT 300").all<any>();
        const targetUids=(usersRows.results||[]).map((r:any)=>String(r.uid||"")).filter(Boolean);
        const broadcastId=crypto.randomUUID(),createdAt=Date.now();
        const actionJson=JSON.stringify({broadcastId});
        const cleanTitle=title.slice(0,100),cleanBody=message.slice(0,240);
        for(let i=0;i<targetUids.length;i+=50){
          const chunk=targetUids.slice(i,i+50);
          await env.DB.batch(chunk.map(uid=>env.DB.prepare("INSERT OR IGNORE INTO notifications(id,uid,type,title,body,actor_uid,actor_name,target_id,action_data,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),uid,"admin_broadcast",cleanTitle,cleanBody,user.uid,"G CHAUTARI Admin",broadcastId,actionJson,"broadcast:"+broadcastId+":"+uid,createdAt)));
        }
        for(let i=0;i<targetUids.length;i+=15){
          const chunk=targetUids.slice(i,i+15);
          await Promise.allSettled(chunk.flatMap(uid=>[
            pushPresenceEvent(env,uid,{type:"notifications:refresh",notificationType:"admin_broadcast",at:createdAt}),
            sendPushToUser(env,uid,{title:"G CHAUTARI · "+title,body:message,tag:"broadcast-"+broadcastId,url:"/"})
          ]));
        }
        return json({ok:true,delivered:targetUids.length});
      }
      return json({error:"Admin route not found"},404);
    }
    if(path==="/api/statuses"&&req.method==="GET"){
      await ensureStatusesSchema(env.DB);
      const now=Date.now();
      const [friendRows,blockRows]=await Promise.all([
        env.DB.prepare("SELECT from_uid AS fromUid,to_uid AS toUid FROM friend_requests WHERE status='accepted' AND (from_uid=? OR to_uid=?)").bind(user.uid,user.uid).all<any>(),
        env.DB.prepare("SELECT blocker_uid AS blockerUid,blocked_uid AS blockedUid FROM user_blocks WHERE blocker_uid=? OR blocked_uid=?").bind(user.uid,user.uid).all<any>()
      ]);
      const blockedSet=new Set<string>();
      for(const b of blockRows.results||[]){
        const bu=String(b.blockerUid||""),tu=String(b.blockedUid||"");
        if(bu===user.uid&&tu)blockedSet.add(tu);
        if(tu===user.uid&&bu)blockedSet.add(bu);
      }
      const visibleUids=new Set<string>([user.uid]);
      for(const f of friendRows.results||[]){
        const peer=String(f.fromUid)===user.uid?String(f.toUid):String(f.fromUid);
        if(peer&&!blockedSet.has(peer))visibleUids.add(peer);
      }
      const uidList=Array.from(visibleUids).slice(0,120);
      const placeholders=uidList.map(()=>"?").join(",");
      const statusRows=await env.DB.prepare(
        `SELECT s.id,s.uid,s.kind,s.text,s.bg_css AS bgCss,s.media_key AS mediaKey,s.content_type AS contentType,s.created_at AS createdAt,s.expires_at AS expiresAt,u.username AS authorUsername,u.display_name AS authorName,u.avatar_color AS authorAvatarColor,u.avatar_url AS authorAvatarUrl,(SELECT COUNT(*) FROM status_views sv WHERE sv.status_id=s.id AND sv.viewer_uid<>s.uid) AS viewCount,EXISTS(SELECT 1 FROM status_views sv2 WHERE sv2.status_id=s.id AND sv2.viewer_uid=?) AS viewedByMe FROM user_statuses s JOIN users u ON u.uid=s.uid WHERE s.expires_at>? AND u.is_banned=0 AND s.uid IN (${placeholders}) ORDER BY s.created_at ASC`
      ).bind(user.uid,now,...uidList).all<any>();
      const myStatusIds=(statusRows.results||[]).filter((r:any)=>String(r.uid)===user.uid).map((r:any)=>String(r.id));
      const viewersByStatus=new Map<string,any[]>();
      if(myStatusIds.length>0){
        const vPlaceholders=myStatusIds.map(()=>"?").join(",");
        const vRows=await env.DB.prepare(
          `SELECT sv.status_id AS statusId,sv.viewer_uid AS uid,sv.viewed_at AS viewedAt,COALESCE(u.display_name,u.username,'साथी') AS displayName,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl FROM status_views sv JOIN users u ON u.uid=sv.viewer_uid WHERE sv.status_id IN (${vPlaceholders}) AND sv.viewer_uid<>? ORDER BY sv.viewed_at DESC`
        ).bind(...myStatusIds,user.uid).all<any>();
        for(const v of vRows.results||[]){
          const sid=String(v.statusId||"");
          if(!viewersByStatus.has(sid))viewersByStatus.set(sid,[]);
          viewersByStatus.get(sid)!.push({
            uid:String(v.uid),
            displayName:String(v.displayName||"साथी"),
            avatarColor:String(v.avatarColor||"#059669"),
            avatarUrl:v.avatarUrl?String(v.avatarUrl):undefined,
            viewedAt:Number(v.viewedAt||0)
          });
        }
      }
      const items=(statusRows.results||[]).map((r:any)=>{
        const isMine=String(r.uid)===user.uid;
        return{
          id:String(r.id),
          uid:String(r.uid),
          authorName:String(r.authorName||r.authorUsername||"साथी"),
          authorUsername:String(r.authorUsername||""),
          authorAvatarColor:String(r.authorAvatarColor||"#059669"),
          authorAvatarUrl:r.authorAvatarUrl?String(r.authorAvatarUrl):undefined,
          kind:r.kind==="image"?"image":"text",
          text:String(r.text||""),
          bgCss:String(r.bgCss||""),
          mediaUrl:r.kind==="image"&&r.mediaKey?"/api/status-media/"+encodeURIComponent(String(r.id)):"",
          createdAt:Number(r.createdAt||0),
          expiresAt:Number(r.expiresAt||0),
          viewCount:Number(r.viewCount||0),
          viewedByMe:isMine?true:Number(r.viewedByMe||0)===1,
          ...(isMine?{viewers:viewersByStatus.get(String(r.id))||[]}:{})
        };
      });
      return json({items,serverNow:now});
    }
    if(path==="/api/statuses/image"&&req.method==="POST"){
      await ensureStatusesSchema(env.DB);
      const now=Date.now();
      const activeCnt=await env.DB.prepare("SELECT COUNT(*) AS c FROM user_statuses WHERE uid=? AND expires_at>?").bind(user.uid,now).first<any>();
      if(Number(activeCnt?.c||0)>=10){
        return json({error:"२४ घण्टाभित्र अधिकतम १० वटा स्टेटस मात्र राख्न मिल्छ।"},409);
      }
      if(!env.CHAT_MEDIA)return json({error:"मिडिया भण्डारण उपलब्ध छैन।"},503);
      const mime=String(req.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
      const ext=mime==="image/png"?"png":mime==="image/webp"?"webp":mime==="image/jpeg"||mime==="image/jpg"?"jpg":"";
      if(!ext)return json({error:"JPG, PNG वा WebP फोटो मात्र स्टेटसमा राख्न मिल्छ।"},400);
      const buf=await req.arrayBuffer();
      if(!buf.byteLength||buf.byteLength>4*1024*1024)return json({error:"फोटो अधिकतम ४ MB मात्र हुनुपर्छ।"},400);
      const caption=safeDecodeUriComponent(String(req.headers.get("x-status-caption")||""))?.trim().slice(0,160)||"";
      const id="st_"+crypto.randomUUID().replace(/-/g,"").slice(0,20);
      const expiresAt=now+24*60*60*1000;
      const mediaKey=`statuses/${user.uid}/${id}.${ext}`;
      await env.CHAT_MEDIA.put(mediaKey,buf,{httpMetadata:{contentType:mime==="image/jpg"?"image/jpeg":mime}});
      await env.DB.prepare("INSERT INTO user_statuses(id,uid,kind,text,bg_css,media_key,content_type,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,user.uid,"image",caption,"",mediaKey,mime,now,expiresAt).run();
      return json({ok:true,item:{id,uid:user.uid,kind:"image",text:caption,bgCss:"",mediaUrl:"/api/status-media/"+encodeURIComponent(id),createdAt:now,expiresAt,viewCount:0,viewedByMe:true,viewers:[]}});
    }
    if(path==="/api/statuses"&&req.method==="POST"){
      await ensureStatusesSchema(env.DB);
      const now=Date.now();
      const activeCnt=await env.DB.prepare("SELECT COUNT(*) AS c FROM user_statuses WHERE uid=? AND expires_at>?").bind(user.uid,now).first<any>();
      if(Number(activeCnt?.c||0)>=10){
        return json({error:"२४ घण्टाभित्र अधिकतम १० वटा स्टेटस मात्र राख्न मिल्छ।"},409);
      }
      const ctHeader=String(req.headers.get("content-type")||"").toLowerCase();
      const id="st_"+crypto.randomUUID().replace(/-/g,"").slice(0,20);
      const expiresAt=now+24*60*60*1000;
      if(ctHeader.includes("multipart/form-data")){
        if(!env.CHAT_MEDIA)return json({error:"मिडिया भण्डारण उपलब्ध छैन।"},503);
        const form=await req.formData().catch(()=>null);
        if(!form)return json({error:"अमान्य अपलोड डेटा।"},400);
        const file=form.get("file");
        const caption=String(form.get("caption")||"").trim().slice(0,160);
        if(!file||typeof file==="string"||typeof (file as File).arrayBuffer!=="function"){
          return json({error:"कृपया फोटो फाइल छान्नुहोस्।"},400);
        }
        const f=file as File;
        const mime=String(f.type||"").split(";")[0].trim().toLowerCase();
        const ext=mime==="image/png"?"png":mime==="image/webp"?"webp":mime==="image/jpeg"||mime==="image/jpg"?"jpg":"";
        if(!ext)return json({error:"JPG, PNG वा WebP फोटो मात्र स्टेटसमा राख्न मिल्छ।"},400);
        if(f.size<=0||f.size>4*1024*1024)return json({error:"फोटो अधिकतम ४ MB मात्र हुनुपर्छ।"},400);
        const buf=await f.arrayBuffer();
        const mediaKey=`statuses/${user.uid}/${id}.${ext}`;
        await env.CHAT_MEDIA.put(mediaKey,buf,{httpMetadata:{contentType:mime==="image/jpg"?"image/jpeg":mime}});
        await env.DB.prepare("INSERT INTO user_statuses(id,uid,kind,text,bg_css,media_key,content_type,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,user.uid,"image",caption,"",mediaKey,mime,now,expiresAt).run();
        return json({ok:true,item:{id,uid:user.uid,kind:"image",text:caption,bgCss:"",mediaUrl:"/api/status-media/"+encodeURIComponent(id),createdAt:now,expiresAt,viewCount:0,viewedByMe:true,viewers:[]}});
      }
      const b=await req.json().catch(()=>({})) as any;
      const text=String(b.text||"").trim().slice(0,280);
      if(!text)return json({error:"कृपया स्टेटस सन्देश लेख्नुहोस्।"},400);
      const bgCss=sanitizeStatusBg(b.bgCss);
      await env.DB.prepare("INSERT INTO user_statuses(id,uid,kind,text,bg_css,media_key,content_type,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,user.uid,"text",text,bgCss,"","",now,expiresAt).run();
      return json({ok:true,item:{id,uid:user.uid,kind:"text",text,bgCss,mediaUrl:"",createdAt:now,expiresAt,viewCount:0,viewedByMe:true,viewers:[]}});
    }
    if(path.startsWith("/api/status-media/")&&req.method==="GET"){
      if(!env.CHAT_MEDIA)return new Response("Unavailable",{status:404});
      await ensureStatusesSchema(env.DB);
      const statusId=safeDecodeUriComponent(path.slice("/api/status-media/".length))?.split("?")[0]??"";
      if(!statusId||!/^st_[A-Za-z0-9_-]{8,32}$/.test(statusId))return new Response("Not found",{status:404});
      const row=await env.DB.prepare("SELECT uid,media_key AS mediaKey,expires_at AS expiresAt FROM user_statuses WHERE id=?").bind(statusId).first<any>();
      if(!row||!row.mediaKey||Number(row.expiresAt||0)<=Date.now())return new Response("Not found",{status:404});
      if(String(row.uid)!==user.uid&&!(await areAcceptedUnblockedFriends(env.DB,user.uid,String(row.uid)))){
        return new Response("Forbidden",{status:403});
      }
      const obj=await env.CHAT_MEDIA.get(String(row.mediaKey));
      if(!obj)return new Response("Not found",{status:404});
      const headers=new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("cache-control","private, max-age=300");
      headers.set("x-content-type-options","nosniff");
      return new Response(obj.body,{headers});
    }
    if(path.startsWith("/api/statuses/")){
      await ensureStatusesSchema(env.DB);
      const stParts=path.slice("/api/statuses/".length).split("/").filter(Boolean);
      const statusId=safeDecodeUriComponent(stParts[0]||"")||"";
      const stAction=stParts[1]||"";
      if(!statusId)return json({error:"अमान्य स्टेटस पहिचान।"},400);
      if(stAction==="view"&&req.method==="POST"){
        const now=Date.now();
        const row=await env.DB.prepare("SELECT id,uid,expires_at AS expiresAt FROM user_statuses WHERE id=?").bind(statusId).first<any>();
        if(!row||Number(row.expiresAt||0)<=now)return json({error:"स्टेटसको अवधि सकियो वा भेटिएन।"},404);
        if(String(row.uid)!==user.uid){
          if(!(await areAcceptedUnblockedFriends(env.DB,user.uid,String(row.uid)))){
            return json({error:"अनुमति छैन।"},403);
          }
          await env.DB.prepare("INSERT OR IGNORE INTO status_views(status_id,viewer_uid,viewed_at) VALUES(?,?,?)").bind(statusId,user.uid,now).run();
        }
        return json({ok:true});
      }
      if(!stAction&&req.method==="DELETE"){
        const row=await env.DB.prepare("SELECT uid,media_key AS mediaKey FROM user_statuses WHERE id=?").bind(statusId).first<any>();
        if(!row)return json({ok:true});
        if(String(row.uid)!==user.uid)return json({error:"आफ्नो स्टेटस मात्र मेटाउन मिल्छ।"},403);
        if(row.mediaKey&&env.CHAT_MEDIA){
          await env.CHAT_MEDIA.delete(String(row.mediaKey)).catch(()=>{});
        }
        await env.DB.prepare("DELETE FROM user_statuses WHERE id=?").bind(statusId).run();
        return json({ok:true});
      }
    }
    if(path==="/api/group-rooms"||path.startsWith("/api/group-rooms/")){
      await ensureGroupRoomsSchema(env.DB);
      const now=Date.now();
      await env.DB.prepare("UPDATE group_room_invites SET status='expired',responded_at=expires_at WHERE status='pending' AND expires_at<=?").bind(now).run();
      const getEffectiveQuota=async(uid:string)=>{
        const [qRow,cntRow]=await Promise.all([
          env.DB.prepare("SELECT custom_max_groups AS customMaxGroups,requested_extra_groups AS requestedExtraGroups,request_note AS requestNote,request_status AS requestStatus,requested_at AS requestedAt FROM user_group_quotas WHERE uid=?").bind(uid).first<any>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM group_rooms WHERE host_uid=?").bind(uid).first<any>()
        ]);
        const defaultMax=Math.max(1,Number(appFeatures.defaultMaxGroupsPerUser||1));
        const maxGroups=qRow?.customMaxGroups!==null&&qRow?.customMaxGroups!==undefined?Math.max(1,Number(qRow.customMaxGroups)):defaultMax;
        return{
          defaultMaxGroups:defaultMax,
          maxGroups,
          customMaxGroups:qRow?.customMaxGroups??null,
          createdCount:Number(cntRow?.c||0),
          requestedExtraGroups:Number(qRow?.requestedExtraGroups||0),
          requestNote:String(qRow?.requestNote||""),
          requestStatus:String(qRow?.requestStatus||"none"),
          requestedAt:qRow?.requestedAt?Number(qRow.requestedAt):null
        };
      };
      const loadGroupSnapshot=async(groupId:string,forUid?:string)=>loadLiveGroupSnapshot(env,groupId,forUid);
      const broadcastGroup=async(groupId:string,event:Record<string,unknown>)=>broadcastGroupEvent(env,groupId,event);
      if(path==="/api/group-rooms"){
        if(req.method==="GET"){
          const [roomsRes,incomingRes,quota]=await Promise.all([
            env.DB.prepare("SELECT gr.id,gr.name,gr.host_uid AS hostUid,gr.max_members AS maxMembers,gr.active_game_room_id AS activeGameRoomId,COALESCE(gr.key_version,1) AS keyVersion,gr.created_at AS createdAt,gr.updated_at AS updatedAt,(SELECT COUNT(*) FROM group_room_members m WHERE m.group_id=gr.id) AS memberCount,(SELECT COUNT(*) FROM group_room_invites i WHERE i.group_id=gr.id AND i.status='pending' AND i.expires_at>?) AS pendingInviteCount,COALESCE(hu.display_name,hu.username,'Host') AS hostName FROM group_room_members my JOIN group_rooms gr ON gr.id=my.group_id LEFT JOIN users hu ON hu.uid=gr.host_uid WHERE my.uid=? ORDER BY gr.updated_at DESC").bind(now,user.uid).all<any>(),
            env.DB.prepare("SELECT gi.id,gi.group_id AS groupId,gi.from_uid AS fromUid,gi.to_uid AS toUid,gi.expires_at AS expiresAt,gi.created_at AS createdAt,gr.name AS groupName,COALESCE(fu.display_name,fu.username,'साथी') AS fromName,fu.username AS fromUsername,(SELECT COUNT(*) FROM group_room_members gm WHERE gm.group_id=gr.id) AS memberCount,gr.max_members AS maxMembers FROM group_room_invites gi JOIN group_rooms gr ON gr.id=gi.group_id LEFT JOIN users fu ON fu.uid=gi.from_uid WHERE gi.to_uid=? AND gi.status='pending' AND gi.expires_at>? ORDER BY gi.created_at DESC").bind(user.uid,now).all<any>(),
            getEffectiveQuota(user.uid)
          ]);
          return json({
            rooms:(roomsRes.results||[]).map((r:any)=>({...r,maxMembers:0})),
            incomingInvites:(incomingRes.results||[]).map((inv:any)=>({...inv,maxMembers:0})),
            quota
          });
        }
        if(req.method==="POST"){
          const quota=await getEffectiveQuota(user.uid);
          if(quota.createdCount>=quota.maxGroups){
            return json({error:`तपाईंको सीमा (${quota.maxGroups} Group Room) पूरा भएको छ। थप रुम बनाउन Admin बाट अनुमति माग्नुहोस्।`,quotaExceeded:true,quota},403);
          }
          const b=await req.json().catch(()=>({})) as any;
          const name=String(b.name||"").trim().slice(0,40)||`${String(user.displayName||user.username||"साथी").slice(0,22)} को चौतारी`;
          const groupId="grp_"+crypto.randomUUID().replace(/-/g,"").slice(0,12);
          const inserted:any=await env.DB.prepare("INSERT INTO group_rooms(id,name,host_uid,max_members,active_game_room_id,key_version,created_at,updated_at) SELECT ?,?,?,0,'',1,?,? WHERE (SELECT COUNT(*) FROM group_rooms WHERE host_uid=?)<?").bind(groupId,name,user.uid,now,now,user.uid,quota.maxGroups).run();
          if(Number(inserted.meta?.changes||0)===0){
            return json({error:`तपाईंको सीमा (${quota.maxGroups} Group Room) पूरा भएको छ।`,quotaExceeded:true,quota:await getEffectiveQuota(user.uid)},403);
          }
          await env.DB.prepare("INSERT INTO group_room_members(group_id,uid,role,mic_on,joined_at) VALUES(?,?,'host',0,?)").bind(groupId,user.uid,now).run();
          const snapshot=await loadGroupSnapshot(groupId,user.uid);
          return json({...snapshot,quota:await getEffectiveQuota(user.uid)});
        }
      }
      if(path==="/api/group-rooms/quota-request"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const requestedExtra=Math.max(1,Math.min(10,Math.round(Number(b.requestedExtraGroups||1))));
        const note=String(b.note||"").trim().slice(0,240);
        await env.DB.prepare("INSERT INTO user_group_quotas(uid,custom_max_groups,requested_extra_groups,request_note,request_status,requested_at,reviewed_at) VALUES(?,NULL,?,?,'pending',?,NULL) ON CONFLICT(uid) DO UPDATE SET requested_extra_groups=excluded.requested_extra_groups,request_note=excluded.request_note,request_status='pending',requested_at=excluded.requested_at").bind(user.uid,requestedExtra,note,now).run();
        const adminRow=await env.DB.prepare("SELECT uid FROM users WHERE lower(email)=? LIMIT 1").bind(ADMIN_EMAIL).first<any>();
        if(adminRow?.uid){
          const reqName=String(user.displayName||user.username||"प्रयोगकर्ता");
          await addNotification(env.DB,{uid:adminRow.uid,type:"group_quota_request",title:"नयाँ Group Room कोटा अनुरोध",body:`${reqName} ले थप +${requestedExtra} Group Room बनाउने अनुमति माग्नुभएको छ।`,actorUid:user.uid,actorName:reqName,targetId:user.uid,actionData:{requestedExtra,note},dedupeKey:"quota-req:"+user.uid+":"+now});
        }
        return json({ok:true,quota:await getEffectiveQuota(user.uid)});
      }
      const gParts=path.slice("/api/group-rooms/".length).split("/").filter(Boolean);
      const groupId=safeDecodeUriComponent(gParts[0]||"")||"";
      const gAction=gParts[1]||"";
      if(!groupId)return json({error:"Invalid group id"},400);
      if(gAction==="respond"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const inviteId=String(b.inviteId||"").trim();
        const accept=Boolean(b.accept);
        const inv=await env.DB.prepare("SELECT id,group_id AS groupId,from_uid AS fromUid,to_uid AS toUid,status,expires_at AS expiresAt FROM group_room_invites WHERE id=? AND group_id=? AND to_uid=?").bind(inviteId,groupId,user.uid).first<any>();
        if(!inv)return json({error:"निमन्त्रणा भेटिएन।"},404);
        if(inv.status!=="pending"||Number(inv.expiresAt||0)<=now){
          await env.DB.prepare("UPDATE group_room_invites SET status='expired',responded_at=? WHERE id=? AND status='pending'").bind(now,inviteId).run();
          const snap=await loadGroupSnapshot(groupId);
          if(snap)await broadcastGroup(groupId,{type:"group:state",...snap});
          return json({error:"निमन्त्रणाको समय सकिएकाले स्वतः रद्द भयो।"},410);
        }
        if(!accept){
          await env.DB.prepare("UPDATE group_room_invites SET status='declined',responded_at=? WHERE id=?").bind(now,inviteId).run();
          const snap=await loadGroupSnapshot(groupId);
          if(snap)await broadcastGroup(groupId,{type:"group:state",...snap});
          return json({ok:true,accepted:false});
        }
        const room=await env.DB.prepare("SELECT id,name,max_members AS maxMembers FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        if(!room)return json({error:"Group Room अब उपलब्ध छैन।"},404);
        const already=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,user.uid).first<any>();
        if(!already){
          await env.DB.prepare("INSERT OR IGNORE INTO group_room_members(group_id,uid,role,mic_on,joined_at) VALUES(?,?,'member',0,?)").bind(groupId,user.uid,now).run();
        }
        await env.DB.batch([
          env.DB.prepare("UPDATE group_room_invites SET status='accepted',responded_at=? WHERE id=? AND group_id=? AND to_uid=? AND status='pending'").bind(now,inviteId,groupId,user.uid),
          env.DB.prepare("UPDATE group_rooms SET key_version=COALESCE(key_version,1)+1,updated_at=? WHERE id=?").bind(now,groupId)
        ]);
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast,keyRotated:true});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,accepted:true,...(snapUser||{})});
      }
      const memberRow=await env.DB.prepare("SELECT role,COALESCE(is_cohost,0) AS isCohost,mic_on AS micOn FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,user.uid).first<any>();
      if(!memberRow)return json({error:"निमन्त्रणा स्वीकार नगरी Group Room भित्र पस्न मिल्दैन।"},403);
      const isHost=memberRow.role==="host";
      const isPrivileged=isHost||Number(memberRow.isCohost||0)===1;
      if(!gAction&&req.method==="GET"){
        const snap=await loadGroupSnapshot(groupId,user.uid);
        if(!snap)return json({error:"Group Room भेटिएन।"},404);
        return json(snap);
      }
      if(!gAction&&req.method==="DELETE"){
        if(!isHost)return json({error:"Group Room मेटाउने अधिकार Host सँग मात्र छ।"},403);
        const [grpRow,mediaRows]=await Promise.all([
          env.DB.prepare("SELECT active_game_room_id AS activeGameRoomId FROM group_rooms WHERE id=?").bind(groupId).first<any>(),
          env.DB.prepare("SELECT media_key AS mediaKey FROM group_room_messages WHERE group_id=? AND media_key<>''").bind(groupId).all<any>()
        ]);
        const activeId=String(grpRow?.activeGameRoomId||"");
        if(activeId){
          await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId)).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
          await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(activeId).run();
        }
        await deleteGroupMediaKeys(env,(mediaRows.results||[]).map((r:any)=>String(r.mediaKey||"")).filter(Boolean));
        await broadcastGroup(groupId,{type:"group:deleted",groupId});
        await env.DB.prepare("DELETE FROM group_rooms WHERE id=?").bind(groupId).run();
        return json({ok:true});
      }
      if(gAction==="leaderboard"&&req.method==="GET"){
        const weekStartMs=now-7*24*60*60*1000;
        const rows=await env.DB.prepare("SELECT gm.uid,gm.role,COALESCE(gm.is_cohost,0) AS isCohost,u.display_name AS displayName,u.username,u.avatar_color AS avatarColor,u.avatar_url AS avatarUrl,COALESCE(SUM(sc.points),0) AS weeklyPoints,COALESCE(SUM(CASE WHEN sc.won=1 THEN 1 ELSE 0 END),0) AS weeklyWins,COUNT(sc.id) AS weeklyGames FROM group_room_members gm JOIN users u ON u.uid=gm.uid LEFT JOIN score_claims sc ON sc.uid=gm.uid AND sc.created_at>=? WHERE gm.group_id=? GROUP BY gm.uid,gm.role,gm.is_cohost,u.display_name,u.username,u.avatar_color,u.avatar_url,gm.joined_at ORDER BY weeklyPoints DESC,weeklyWins DESC,gm.joined_at ASC").bind(weekStartMs,groupId).all<any>();
        const entries=(rows.results||[]).map((r:any)=>({
          uid:String(r.uid),
          role:r.role==="host"?"host":Number(r.isCohost||0)===1?"cohost":"member",
          displayName:String(r.displayName||r.username||"सदस्य"),
          username:String(r.username||""),
          avatarColor:String(r.avatarColor||"#059669"),
          avatarUrl:r.avatarUrl?String(r.avatarUrl):undefined,
          weeklyPoints:Number(r.weeklyPoints||0),
          weeklyWins:Number(r.weeklyWins||0),
          weeklyGames:Number(r.weeklyGames||0),
        }));
        return json({weekStartMs,entries});
      }
      if(gAction==="role"&&req.method==="POST"){
        if(!isHost)return json({error:"Co-Host बनाउने वा हटाउने अधिकार Host सँग मात्र छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const targetUid=String(b.targetUid||"").trim();
        const makeCohost=Boolean(b.cohost);
        if(!targetUid||targetUid===user.uid)return json({error:"मान्य सदस्य छान्नुहोस्।"},400);
        const targetRow=await env.DB.prepare("SELECT role FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,targetUid).first<any>();
        if(!targetRow)return json({error:"सदस्य यो Group मा भेटिएनन्।"},404);
        if(targetRow.role==="host")return json({error:"Host को भूमिका परिवर्तन गर्न मिल्दैन।"},400);
        await env.DB.prepare("UPDATE group_room_members SET is_cohost=?,role='member' WHERE group_id=? AND uid=?").bind(makeCohost?1:0,groupId,targetUid).run();
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,...(snapUser||{})});
      }
      if(gAction==="invite"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"साथीलाई निमन्त्रणा पठाउने अधिकार Host वा Co-Host सँग मात्र छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const targetUid=String(b.targetUid||"").trim();
        if(!targetUid||targetUid===user.uid)return json({error:"मान्य साथी छान्नुहोस्।"},400);
        if(await isBlockedBetween(env.DB,user.uid,targetUid))return json({error:"यो साथीलाई बोलाउन मिल्दैन।"},403);
        const rel=await env.DB.prepare("SELECT id FROM friend_requests WHERE status='accepted' AND ((from_uid=? AND to_uid=?) OR (from_uid=? AND to_uid=?)) LIMIT 1").bind(user.uid,targetUid,targetUid,user.uid).first<any>();
        if(!rel)return json({error:"तपाईंले स्वीकार गरिएका साथीलाई मात्र Group मा बोलाउन सक्नुहुन्छ।"},403);
        const alreadyMember=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,targetUid).first<any>();
        if(alreadyMember)return json({error:"उहाँ पहिले नै यो Group को सदस्य हुनुहुन्छ।"},409);
        const alreadyPending=await env.DB.prepare("SELECT id FROM group_room_invites WHERE group_id=? AND to_uid=? AND status='pending' AND expires_at>?").bind(groupId,targetUid,now).first<any>();
        if(alreadyPending)return json({error:"उहाँलाई पठाइएको निमन्त्रणा अझै प्रतीक्षामा छ।"},409);
        const roomInfo=await env.DB.prepare("SELECT name,max_members AS maxMembers FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        if(!roomInfo)return json({error:"Group Room भेटिएन।"},404);
        const inviteId="ginv_"+crypto.randomUUID().replace(/-/g,"").slice(0,12);
        const expiresAt=now+24*60*60*1000;
        await env.DB.prepare("INSERT INTO group_room_invites(id,group_id,from_uid,to_uid,status,expires_at,created_at,responded_at) VALUES(?,?,?,?,'pending',?,?,NULL)").bind(inviteId,groupId,user.uid,targetUid,expiresAt,now).run();
        const hostName=String(user.displayName||user.username||"साथी");
        const grpName=String(roomInfo?.name||"Group Room");
        const added=await addNotification(env.DB,{uid:targetUid,type:"group_invite",title:"Group Room निमन्त्रणा",body:`${hostName} ले तपाईंलाई "${grpName}" मा आमन्त्रण गर्नुभयो।`,actorUid:user.uid,actorName:hostName,targetId:groupId,actionData:{groupId,inviteId,expiresAt},dedupeKey:"ginv:"+inviteId},env);
        if(added)await sendPushToUser(env,targetUid,{title:"G CHAUTARI",body:"तपाईंलाई नयाँ Group Room निमन्त्रणा आएको छ।",tag:"ginv-"+inviteId,url:"/",data:{type:"group_invite",groupId}});
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,inviteId,expiresAt,...(snapUser||{})});
      }
      if(gAction==="cancel-invite"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"Host वा Co-Host ले मात्र निमन्त्रणा रद्द गर्न मिल्छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const inviteId=String(b.inviteId||"").trim();
        await env.DB.prepare("UPDATE group_room_invites SET status='cancelled',responded_at=? WHERE id=? AND group_id=? AND status='pending'").bind(now,inviteId,groupId).run();
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,...(snapUser||{})});
      }
      if(gAction==="leave"&&req.method==="POST"){
        const actorName=String(user.displayName||user.username||"सदस्य");
        await handleMemberLeftGroupGame(env,groupId,user.uid,actorName);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,user.uid),
          env.DB.prepare("DELETE FROM group_room_keys WHERE group_id=? AND target_uid=?").bind(groupId,user.uid)
        ]);
        const remaining=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=? ORDER BY COALESCE(is_cohost,0) DESC,joined_at ASC").bind(groupId).all<any>();
        const list=remaining.results||[];
        if(!list.length){
          const [grpRow,mediaRows]=await Promise.all([
            env.DB.prepare("SELECT active_game_room_id AS activeGameRoomId FROM group_rooms WHERE id=?").bind(groupId).first<any>(),
            env.DB.prepare("SELECT media_key AS mediaKey FROM group_room_messages WHERE group_id=? AND media_key<>''").bind(groupId).all<any>()
          ]);
          const activeId=String(grpRow?.activeGameRoomId||"");
          if(activeId){
            await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId)).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
            await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(activeId).run();
          }
          await deleteGroupMediaKeys(env,(mediaRows.results||[]).map((r:any)=>String(r.mediaKey||"")).filter(Boolean));
          await broadcastGroup(groupId,{type:"group:deleted",groupId,closeUid:user.uid});
          await env.DB.prepare("DELETE FROM group_rooms WHERE id=?").bind(groupId).run();
          return json({ok:true,deleted:true});
        }
        if(memberRow.role==="host"){
          const newHostUid=String(list[0].uid);
          await env.DB.batch([
            env.DB.prepare("UPDATE group_room_members SET role='host',is_cohost=0 WHERE group_id=? AND uid=?").bind(groupId,newHostUid),
            env.DB.prepare("UPDATE group_rooms SET host_uid=?,key_version=COALESCE(key_version,1)+1,updated_at=? WHERE id=?").bind(newHostUid,now,groupId)
          ]);
        }else{
          await env.DB.prepare("UPDATE group_rooms SET key_version=COALESCE(key_version,1)+1,updated_at=? WHERE id=?").bind(now,groupId).run();
        }
        const snap=await loadGroupSnapshot(groupId);
        if(snap)await broadcastGroup(groupId,{type:"group:state",...snap,closeUid:user.uid,keyRotated:true});
        return json({ok:true});
      }
      if(gAction==="kick"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"सदस्य हटाउने अधिकार Host वा Co-Host सँग मात्र छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const targetUid=String(b.targetUid||"").trim();
        if(!targetUid||targetUid===user.uid)return json({error:"आफैँलाई हटाउन 'Group छोड्नुहोस्' प्रयोग गर्नुहोस्।"},400);
        const targetMemberRow=await env.DB.prepare("SELECT role,COALESCE(is_cohost,0) AS isCohost FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,targetUid).first<any>();
        if(!targetMemberRow)return json({error:"सदस्य भेटिएनन्।"},404);
        if(targetMemberRow.role==="host")return json({error:"Group Host लाई हटाउन मिल्दैन।"},403);
        if(!isHost&&Number(targetMemberRow.isCohost||0)===1)return json({error:"Co-Host लाई हटाउने अधिकार Host सँग मात्र छ।"},403);
        const kickedProfile=await env.DB.prepare("SELECT display_name AS displayName,username FROM users WHERE uid=?").bind(targetUid).first<any>();
        const kickedName=String(kickedProfile?.displayName||kickedProfile?.username||"सदस्य");
        await handleMemberLeftGroupGame(env,groupId,targetUid,kickedName);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,targetUid),
          env.DB.prepare("DELETE FROM group_room_keys WHERE group_id=? AND target_uid=?").bind(groupId,targetUid),
          env.DB.prepare("UPDATE group_rooms SET key_version=COALESCE(key_version,1)+1,updated_at=? WHERE id=?").bind(now,groupId)
        ]);
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast,kickedUid:targetUid,closeUid:targetUid,keyRotated:true});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,...(snapUser||{})});
      }
      if(gAction==="keys"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const keyVersion=Math.round(Number(b.keyVersion||0));
        const senderPublicJwk=validateEcPublicJwk(b.senderPublicJwk);
        const envelopes=Array.isArray(b.envelopes)?b.envelopes:[];
        const roomRow=await env.DB.prepare("SELECT COALESCE(key_version,1) AS keyVersion FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        if(!roomRow)return json({error:"Group Room भेटिएन।"},404);
        if(!senderPublicJwk||keyVersion!==Number(roomRow.keyVersion||1)||!envelopes.length||envelopes.length>500){
          return json({error:"Group E2EE key version मिलेन। कृपया पुनः प्रयास गर्नुहोस्।",currentKeyVersion:Number(roomRow.keyVersion||1)},409);
        }
        const memberRows=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=?").bind(groupId).all<any>();
        const validMemberSet=new Set((memberRows.results||[]).map((r:any)=>String(r.uid)));
        const existingMeta=await env.DB.prepare("SELECT COUNT(*) AS cnt, MIN(sender_uid) AS firstSender, MAX(sender_uid) AS lastSender FROM group_room_keys WHERE group_id=? AND key_version=?").bind(groupId,keyVersion).first<any>();
        const existingCount=Number(existingMeta?.cnt||0);
        const existingSender=String(existingMeta?.firstSender||"");
        const formatMyKeys=(rows:any[])=>rows.map((k:any)=>{
          let spk:any=null;
          try{spk=validateEcPublicJwk(JSON.parse(String(k.senderPublicJwk||"{}")));}catch{spk=null;}
          return{keyVersion:Number(k.keyVersion||1),senderUid:String(k.senderUid||""),senderPublicJwk:spk,wrappedKey:String(k.wrappedKey||""),iv:String(k.iv||"")};
        }).filter((k:any)=>k.senderPublicJwk&&k.wrappedKey&&k.iv);
        if(existingCount>0&&existingSender&&existingSender!==user.uid){
          const myKeysRes=await env.DB.prepare("SELECT key_version AS keyVersion,sender_uid AS senderUid,sender_public_jwk AS senderPublicJwk,wrapped_key AS wrappedKey,iv FROM group_room_keys WHERE group_id=? AND target_uid=? ORDER BY key_version ASC").bind(groupId,user.uid).all<any>();
          return json({
            ok:true,
            alreadyInitialized:true,
            keyVersion:Number(roomRow.keyVersion||1),
            groupKeys:formatMyKeys(myKeysRes.results||[])
          });
        }
        if(existingCount>=validMemberSet.size&&existingSender===user.uid){
          const myKeysRes=await env.DB.prepare("SELECT key_version AS keyVersion,sender_uid AS senderUid,sender_public_jwk AS senderPublicJwk,wrapped_key AS wrappedKey,iv FROM group_room_keys WHERE group_id=? AND target_uid=? ORDER BY key_version ASC").bind(groupId,user.uid).all<any>();
          return json({
            ok:true,
            alreadyInitialized:true,
            keyVersion:Number(roomRow.keyVersion||1),
            groupKeys:formatMyKeys(myKeysRes.results||[])
          });
        }
        const senderPubJson=JSON.stringify(senderPublicJwk);
        const seenTargets=new Set<string>();
        const stmts:any[]=[];
        for(const envItem of envelopes){
          const targetUid=String(envItem?.targetUid||"").trim();
          const wrappedKey=String(envItem?.wrappedKey||"").trim();
          const iv=String(envItem?.iv||"").trim();
          if(!validMemberSet.has(targetUid)||seenTargets.has(targetUid)||!/^[A-Za-z0-9_-]{30,120}$/.test(wrappedKey)||!/^[A-Za-z0-9_-]{14,24}$/.test(iv)){
            return json({error:"सबै Group सदस्यका लागि मान्य E2EE Key envelope आवश्यक छ।"},400);
          }
          seenTargets.add(targetUid);
          // Conditional insert guarantees envelopes from different senders can never mix inside the same key_version.
          stmts.push(
            env.DB.prepare(
              "INSERT OR IGNORE INTO group_room_keys(group_id,key_version,target_uid,sender_uid,sender_public_jwk,wrapped_key,iv,created_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM group_room_keys WHERE group_id=? AND key_version=? AND sender_uid<>?)"
            ).bind(groupId,keyVersion,targetUid,user.uid,senderPubJson,wrappedKey,iv,now,groupId,keyVersion,user.uid)
          );
        }
        if(seenTargets.size!==validMemberSet.size||!seenTargets.has(user.uid)){
          return json({error:"Group का सबै सक्रिय सदस्यहरूका लागि सुरक्षित साँचो पठाउन आवश्यक छ।",missingMembers:validMemberSet.size-seenTargets.size},400);
        }
        for(let i=0;i<stmts.length;i+=50){
          await env.DB.batch(stmts.slice(i,i+50));
        }
        await broadcastGroup(groupId,{type:"group:keys-updated",groupId,keyVersion});
        const myKeysRes=await env.DB.prepare("SELECT key_version AS keyVersion,sender_uid AS senderUid,sender_public_jwk AS senderPublicJwk,wrapped_key AS wrappedKey,iv FROM group_room_keys WHERE group_id=? AND target_uid=? ORDER BY key_version ASC").bind(groupId,user.uid).all<any>();
        return json({
          ok:true,
          keyVersion:Number(roomRow.keyVersion||1),
          groupKeys:formatMyKeys(myKeysRes.results||[])
        });
      }
      if(gAction==="media"&&req.method==="POST"&&gParts.length===2){
        if(!env.CHAT_MEDIA)return json({error:"मिडिया भण्डारण उपलब्ध छैन।"},503);
        const declaredSize=Number(req.headers.get("content-length")||0);
        if(!req.body||declaredSize>6*1024*1024)return json({error:"मिडियाको अधिकतम आकार ६ MB मात्र हुनुपर्छ।"},413);
        const mediaId=crypto.randomUUID();
        const mediaKey=`group-chat/${groupId}/${mediaId}`;
        const putObj=await env.CHAT_MEDIA.put(mediaKey,req.body,{httpMetadata:{contentType:"application/octet-stream"},customMetadata:{groupId,senderUid:user.uid}});
        const actualSize=Number(putObj?.size??declaredSize);
        if(!putObj||actualSize<=0||actualSize>6*1024*1024){
          await env.CHAT_MEDIA.delete(mediaKey).catch(()=>{});
          return json({error:"मिडियाको अधिकतम आकार ६ MB मात्र हुनुपर्छ।"},413);
        }
        return json({ok:true,mediaId});
      }
      if(gAction==="media"&&req.method==="GET"&&gParts.length===3){
        if(!env.CHAT_MEDIA)return new Response("Unavailable",{status:404});
        const mediaId=safeDecodeUriComponent(gParts[2]||"")||"";
        if(!/^[a-f0-9-]{36}$/i.test(mediaId))return new Response("Not found",{status:404});
        const mediaKey=`group-chat/${groupId}/${mediaId}`;
        const obj=await env.CHAT_MEDIA.get(mediaKey);
        if(!obj)return new Response("Not found",{status:404});
        const headers=new Headers();
        headers.set("content-type","application/octet-stream");
        headers.set("x-content-type-options","nosniff");
        headers.set("cache-control","private, max-age=3600");
        return new Response(obj.body,{headers});
      }
      if(gAction==="react"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const msgId=String(b.msgId||"").trim();
        const emoji=String(b.emoji||"").trim();
        if(!msgId||!ALLOWED_GROUP_REACTIONS.has(emoji))return json({error:"मान्य प्रतिक्रिया इमोजी छान्नुहोस्।"},400);
        const msgRow=await env.DB.prepare("SELECT id FROM group_room_messages WHERE id=? AND group_id=?").bind(msgId,groupId).first<any>();
        if(!msgRow)return json({error:"सन्देश भेटिएन।"},404);
        const existing=await env.DB.prepare("SELECT emoji FROM group_room_reactions WHERE msg_id=? AND uid=?").bind(msgId,user.uid).first<any>();
        if(existing&&String(existing.emoji)===emoji){
          await env.DB.prepare("DELETE FROM group_room_reactions WHERE msg_id=? AND uid=?").bind(msgId,user.uid).run();
        }else{
          await env.DB.prepare("INSERT INTO group_room_reactions(group_id,msg_id,uid,emoji,created_at) VALUES(?,?,?,?,?) ON CONFLICT(msg_id,uid) DO UPDATE SET emoji=excluded.emoji,created_at=excluded.created_at").bind(groupId,msgId,user.uid,emoji,now).run();
        }
        const msgReactsRes=await env.DB.prepare("SELECT msg_id AS msgId,uid,emoji FROM group_room_reactions WHERE group_id=? AND msg_id=?").bind(groupId,msgId).all<any>();
        const msgReactions=(msgReactsRes.results||[]).map((r:any)=>({msgId:String(r.msgId),uid:String(r.uid),emoji:String(r.emoji)}));
        await broadcastGroup(groupId,{type:"group:reaction",groupId,msgId,msgReactions});
        return json({ok:true,msgId,msgReactions});
      }
      if(gAction==="chat"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const rawText=String(b.text||"").trim();
        const isEnc=b.encrypted===true&&rawText.startsWith("e2ee_grp_v1:");
        if(!isEnc){
          return json({error:"Group Chat मा सुरक्षित E2EE सन्देश मात्र पठाउन मिल्छ।"},400);
        }
        if(rawText.length>4500)return json({error:"सन्देश धेरै लामो भयो।"},400);
        let parsed:any;
        try{
          parsed=JSON.parse(rawText.slice("e2ee_grp_v1:".length));
        }catch{return json({error:"अवैध Group E2EE सन्देश।"},400);}
        if(!parsed||parsed.v!==1||!Number.isInteger(parsed.kv)||parsed.kv<1||!/^[A-Za-z0-9_-]{14,24}$/.test(String(parsed.iv||""))||!/^[A-Za-z0-9_-]{8,4000}$/.test(String(parsed.ct||""))){
          return json({error:"अवैध Group E2EE सन्देश।"},400);
        }
        const roomKeyRow=await env.DB.prepare("SELECT COALESCE(key_version,1) AS keyVersion FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        const currentKeyVersion=Number(roomKeyRow?.keyVersion||1);
        if(Number(parsed.kv)!==currentKeyVersion){
          return json({error:"Group को Encryption Key परिवर्तन भएको छ। कृपया सन्देश पुनः पठाउनुहोस्।",currentKeyVersion},409);
        }
        const mediaIdRaw=String(b.mediaId||"").trim();
        let mediaKey="";
        if(mediaIdRaw){
          if(!/^[a-f0-9-]{36}$/i.test(mediaIdRaw))return json({error:"अमान्य मिडिया पहिचान।"},400);
          mediaKey=`group-chat/${groupId}/${mediaIdRaw}`;
          if(env.CHAT_MEDIA){
            const existsObj=await env.CHAT_MEDIA.head(mediaKey);
            if(!existsObj)return json({error:"अपलोड गरिएको मिडिया भेटिएन।"},400);
          }
        }
        const validatedText="e2ee_grp_v1:"+JSON.stringify({v:1,kv:parsed.kv,iv:parsed.iv,ct:parsed.ct});
        const kind=b.kind==="quick"?"quick":"text";
        if(!validatedText)return json({error:"सन्देश खाली छ।"},400);
        const msg={id:crypto.randomUUID(),groupId,senderUid:user.uid,senderName:String(user.displayName||user.username||"साथी").slice(0,40),text:validatedText,kind,mediaKey,createdAt:now};
        const prunedMediaRes=await env.DB.prepare("SELECT media_key AS mediaKey FROM group_room_messages WHERE group_id=? AND media_key<>'' AND id NOT IN (SELECT id FROM group_room_messages WHERE group_id=? ORDER BY created_at DESC LIMIT 199)").bind(groupId,groupId).all<any>().catch(()=>({results:[]}));
        await env.DB.batch([
          env.DB.prepare("INSERT INTO group_room_messages(id,group_id,sender_uid,sender_name,text,kind,media_key,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(msg.id,groupId,msg.senderUid,msg.senderName,msg.text,msg.kind,mediaKey,now),
          env.DB.prepare("UPDATE group_rooms SET updated_at=? WHERE id=?").bind(now,groupId),
          env.DB.prepare("DELETE FROM group_room_messages WHERE group_id=? AND id NOT IN (SELECT id FROM group_room_messages WHERE group_id=? ORDER BY created_at DESC LIMIT 200)").bind(groupId,groupId)
        ]);
        await deleteGroupMediaKeys(env,(prunedMediaRes.results||[]).map((r:any)=>String(r.mediaKey||"")).filter(Boolean));
        await broadcastGroup(groupId,{type:"group:chat",message:msg});
        return json({ok:true,message:msg});
      }
      if(gAction==="mic"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const micOn=Boolean(b.micOn);
        await env.DB.prepare("UPDATE group_room_members SET mic_on=? WHERE group_id=? AND uid=?").bind(micOn?1:0,groupId,user.uid).run();
        const snap=await loadGroupSnapshot(groupId);
        await broadcastGroup(groupId,{type:"group:mic-state",uid:user.uid,micOn,...(snap?{members:snap.members}:{})});
        return json({ok:true,micOn});
      }
      if(gAction==="start-game"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"खेलमा बोलाउने अधिकार Group Host वा Co-Host सँग मात्र छ।"},403);
        if(!appFeatures.gamesEnabled)return json({error:"खेल सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const gameType=String(b.gameType||"");
        const allowedGames=["pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","call_break","quiz","twenty_nine","checkers","akshar_khel","hisab_daud","nepal_khoj"];
        if(!allowedGames.includes(gameType))return json({error:"मान्य खेल छान्नुहोस्।"},400);
        const requestedUids:string[]=Array.isArray(b.playerUids)?[...new Set<string>(b.playerUids.map((x:any)=>String(x||"").trim()).filter(Boolean))]:[];
        const snapBefore=await loadGroupSnapshot(groupId);
        if(!snapBefore)return json({error:"Group Room भेटिएन।"},404);
        if(snapBefore.activeGameRoom){
          return json({error:"पहिले नै एउटा खेल चालु वा प्रतीक्षामा छ। कृपया त्यसलाई सुरु वा बन्द गर्नुहोस्।"},409);
        }
        const memberUids=snapBefore.members.map((m:any)=>String(m.uid));
        const validSelected=requestedUids.filter(u=>memberUids.includes(u));
        if(!isValidGroupGamePlayerCount(gameType,validSelected.length)){
          return json({error:`${groupGameTitleNe(gameType)} का लागि मान्य खेलाडी संख्या छान्नुहोस्।`},400);
        }
        const onlineSet=new Set<string>(Array.isArray((snapBefore as any).onlineUids)?(snapBefore as any).onlineUids:[]);
        const offlineSelected=validSelected.filter(u=>u!==user.uid&&!onlineSet.has(u));
        if(offlineSelected.length>0){
          const names=offlineSelected.map(u=>snapBefore.members.find((m:any)=>m.uid===u)?.displayName||"साथी");
          return json({error:`खेलमा बोलाउन सदस्य Group Room भित्र सक्रिय हुनुपर्छ (${names.join(", ")} अहिले रुम बाहिर वा अफलाइन हुनुहुन्छ)।`},409);
        }
        if(!b.gameState||typeof b.gameState!=="object"||JSON.stringify(b.gameState).length>90000){
          return json({error:"सुरुआती खेल अवस्था अमान्य छ।"},400);
        }
        const hostIncluded=validSelected.includes(user.uid);
        const hostMember=snapBefore.members.find((x:any)=>x.uid===user.uid);
        const initialPlayers=hostIncluded&&hostMember
          ? [{uid:user.uid,username:String(hostMember.username||"host"),displayName:String(hostMember.displayName||"Host"),avatarColor:String(hostMember.avatarColor||"#059669"),seatIndex:0}]
          : [];
        const initialPlayerUids=initialPlayers.map((p:any)=>p.uid);
        const spectatorUids=memberUids.filter(u=>!initialPlayerUids.includes(u));
        const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code="";for(let i=0;i<6;i++)code+=alphabet[Math.floor(Math.random()*alphabet.length)];
        const waitingExpiresAt=now+90_000;
        const gameRoom={
          id:code,roomCode:code,gameType,status:"waiting",maxPlayers:validSelected.length,isPublic:false,
          hostUid:user.uid,hostName:String(user.displayName||user.username||"Host"),
          players:initialPlayers,playerUids:initialPlayerUids,currentTurnSeat:0,winnerUid:"",winnerName:"",moveCount:0,
          gameState:{
            ...b.gameState,
            _groupId:groupId,
            _invitedUids:validSelected,
            _declinedUids:[],
            _forfeitedUids:[],
            _forfeitedSeats:[],
            _spectatorUids:spectatorUids,
            _waitingExpiresAt:waitingExpiresAt,
            _roomControl:{phase:"active"}
          },
          createdAt:now,updatedAt:now
        };
        const claimedSlot:any=await env.DB.prepare("UPDATE group_rooms SET active_game_room_id=?,updated_at=? WHERE id=? AND active_game_room_id=''").bind(code,now,groupId).run();
        if(Number(claimedSlot.meta?.changes||0)===0){
          return json({error:"पहिले नै एउटा खेल चालु वा प्रतीक्षामा छ।"},409);
        }
        const gameStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(code));
        try{
          await gameStub.fetch("https://room.internal/group-sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({room:gameRoom})});
          await env.DB.prepare("INSERT INTO game_rooms(id,data,status,is_public,host_uid,updated_at,created_at) VALUES(?,?,?,?,?,?,?)").bind(code,JSON.stringify(gameRoom),"waiting",0,user.uid,now,now).run();
        }catch(err){
          await gameStub.fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
          await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='' WHERE id=? AND active_game_room_id=?").bind(groupId,code).run().catch(()=>{});
          throw err;
        }
        const hostDisplay=String(user.displayName||user.username||"Host");
        const titleNe=groupGameTitleNe(gameType);
        const invitedNames=validSelected.filter(u=>u!==user.uid).map(u=>snapBefore.members.find((m:any)=>m.uid===u)?.displayName||"साथी").join(", ");
        await postGroupSystemMessage(env,groupId,`🎮 ${hostDisplay} ले ${titleNe} खेल्न बोलाउनुभयो (${invitedNames||"सदस्यहरू"})।`);
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast,gameCallCreated:true});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,room:gameRoom,group:snapUser});
      }
      if(gAction==="respond-game"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const accept=Boolean(b.accept);
        const snapBefore=await loadGroupSnapshot(groupId);
        if(!snapBefore)return json({error:"Group Room भेटिएन।"},404);
        const activeRoom=snapBefore.activeGameRoom;
        if(!activeRoom||activeRoom.status!=="waiting")return json({error:"अहिले स्वीकार गर्ने प्रतीक्षारत खेल छैन।"},409);
        const meMember=snapBefore.members.find((m:any)=>m.uid===user.uid);
        const gameStub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeRoom.id));
        const doResp=await gameStub.fetch("https://room.internal/group-respond",{
          method:"POST",
          headers:{"content-type":"application/json"},
          body:JSON.stringify({
            uid:user.uid,
            username:String(meMember?.username||user.username||"player"),
            displayName:String(meMember?.displayName||user.displayName||"खेलाडी"),
            avatarColor:String(meMember?.avatarColor||user.avatarColor||"#059669"),
            accept,
            allMemberUids:snapBefore.members.map((m:any)=>String(m.uid))
          })
        });
        const doData=await doResp.json().catch(()=>({})) as any;
        if(!doResp.ok||!doData?.room)return json({error:doData?.error||"प्रतिक्रिया सुरक्षित गर्न सकिएन।"},doResp.status||409);
        const nextRoom=doData.room;
        await env.DB.prepare("UPDATE game_rooms SET data=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),now,activeRoom.id).run();
        const actorName=String(user.displayName||user.username||"सदस्य");
        await postGroupSystemMessage(env,groupId,accept?`✅ ${actorName} खेलमा तयार हुनुभयो (${Number(doData.playerCount||nextRoom.players?.length||0)}/${Number(nextRoom.maxPlayers||2)})।`:`👁️ ${actorName} खेलमा सहभागी हुनुभएन।`);
        const isTableFull=accept&&Array.isArray(nextRoom.players)&&nextRoom.players.length>=Number(nextRoom.maxPlayers||2)&&isValidGroupGamePlayerCount(String(nextRoom.gameType||""),nextRoom.players.length);
        if(isTableFull){
          const started=await startGroupGameRoomServerSide(env,groupId,nextRoom,snapBefore.members);
          const snapUser=await loadGroupSnapshot(groupId,user.uid);
          return json({ok:true,autoStarted:true,room:started.room,group:snapUser||started.group});
        }
        const snapBroadcast=await loadGroupSnapshot(groupId);
        if(snapBroadcast)await broadcastGroup(groupId,{type:"group:state",...snapBroadcast});
        const snapUser=await loadGroupSnapshot(groupId,user.uid);
        return json({ok:true,autoStarted:false,room:nextRoom,group:snapUser});
      }
      if(gAction==="begin-game"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"खेल सुरु गर्ने अधिकार Group Host वा Co-Host सँग मात्र छ।"},403);
        if(!appFeatures.gamesEnabled)return json({error:"खेल सुविधा हाल Admin द्वारा बन्द गरिएको छ।"},403);
        const b=await req.json().catch(()=>({})) as any;
        const snapBefore=await loadGroupSnapshot(groupId);
        if(!snapBefore)return json({error:"Group Room भेटिएन।"},404);
        const activeRoom=snapBefore.activeGameRoom;
        if(!activeRoom||activeRoom.status!=="waiting")return json({error:"सुरु गर्नको लागि प्रतीक्षारत खेल भेटिएन।"},409);
        const players:any[]=(Array.isArray(activeRoom.players)?activeRoom.players:[]).map((p:any,i:number)=>({...p,seatIndex:i}));
        if(!isValidGroupGamePlayerCount(activeRoom.gameType,players.length)){
          return json({error:`खेल सुरु गर्न कम्तीमा मान्य खेलाडीहरू तयार हुनुपर्छ (हाल: ${players.length} तयार)।`},400);
        }
        const started=await startGroupGameRoomServerSide(env,groupId,activeRoom,snapBefore.members,b.gameState);
        return json({ok:true,room:started.room,group:started.group});
      }
      if(gAction==="leave-game"&&req.method==="POST"){
        const b=await req.json().catch(()=>({})) as any;
        const leaveMode=String(b.mode||"forfeit");
        const grpRow=await env.DB.prepare("SELECT active_game_room_id AS activeGameRoomId FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        const activeId=String(grpRow?.activeGameRoomId||"");
        if(!activeId){
          return json({ok:true,group:await loadGroupSnapshot(groupId)});
        }
        const gameHub=env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId));
        const actorName=String(user.displayName||user.username||"सदस्य");
        if(leaveMode==="dismiss"){
          if(!isPrivileged)return json({error:"सबैको लागि खेल बन्द गर्ने अधिकार Host वा Co-Host सँग मात्र छ।"},403);
          const liveRes=await gameHub.fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);
          const liveRoom=liveRes?.room;
          if(liveRoom?.status==="playing"){
            const seated=Array.isArray(liveRoom.playerUids)&&liveRoom.playerUids.includes(user.uid);
            const forfeited=Array.isArray(liveRoom.gameState?._forfeitedUids)?liveRoom.gameState._forfeitedUids:[];
            const activeHumans=(liveRoom.playerUids||[]).filter((u:string)=>!String(u).startsWith("khelghar-ai")&&!forfeited.includes(u));
            if((!seated||forfeited.includes(user.uid))&&activeHumans.length>=2){
              return json({error:"खेल सुरु भइसकेकाले अरू सदस्यले चालु खेल बन्द गर्न मिल्दैन।"},403);
            }
          }
          await gameHub.fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
          await env.DB.batch([
            env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(activeId),
            env.DB.prepare("UPDATE group_rooms SET active_game_room_id='',updated_at=? WHERE id=?").bind(now,groupId)
          ]);
          await postGroupSystemMessage(env,groupId,`🛑 ${actorName} ले खेल बन्द गर्नुभयो।`);
          const snapAfter=await loadGroupSnapshot(groupId);
          if(snapAfter)await broadcastGroup(groupId,{type:"group:state",...snapAfter});
          return json({ok:true,dismissed:true,group:snapAfter});
        }
        const fRes=await gameHub.fetch("https://room.internal/group-forfeit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({uid:user.uid,displayName:actorName})});
        const fData=await fRes.json().catch(()=>null) as any;
        const nextRoom=fData?.room;
        if(nextRoom){
          await env.DB.prepare("UPDATE game_rooms SET data=?,status=?,updated_at=? WHERE id=?").bind(JSON.stringify(nextRoom),nextRoom.status,now,activeId).run();
          if(nextRoom.status==="finished"){
            await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='',updated_at=? WHERE id=? AND active_game_room_id=?").bind(now,groupId,activeId).run();
            await postGroupSystemMessage(env,groupId,`🏳️ ${actorName} ले खेल बीचमै छोड्नुभयो — 🏆 ${nextRoom.winnerName||"विजेता"} विजयी!`,"sys_fin_"+activeId);
          }else if(!fData?.wasSpectator&&nextRoom.status==="playing"){
            await postGroupSystemMessage(env,groupId,`🏳️ ${actorName} ले खेल बीचमै छोड्नुभयो (${nextRoom.gameState?.lastEvent||"खेल जारी"})।`);
          }
        }
        const snapAfter=await loadGroupSnapshot(groupId);
        if(snapAfter)await broadcastGroup(groupId,{type:"group:state",...snapAfter});
        return json({ok:true,room:nextRoom||null,group:snapAfter});
      }
      if(gAction==="clear-game"&&req.method==="POST"){
        if(!isPrivileged)return json({error:"Host वा Co-Host ले मात्र सक्रिय खेल हटाउन मिल्छ।"},403);
        const grpRow=await env.DB.prepare("SELECT active_game_room_id AS activeGameRoomId FROM group_rooms WHERE id=?").bind(groupId).first<any>();
        const activeId=String(grpRow?.activeGameRoomId||"");
        if(activeId){
          const liveRes=await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId)).fetch("https://room.internal/state").then(r=>r.json() as any).catch(()=>null);
          const liveRoom=liveRes?.room;
          if(liveRoom?.status==="playing"){
            const forfeited=Array.isArray(liveRoom.gameState?._forfeitedUids)?liveRoom.gameState._forfeitedUids:[];
            const activeHumans=(liveRoom.playerUids||[]).filter((u:string)=>!String(u).startsWith("khelghar-ai")&&!forfeited.includes(u));
            if(activeHumans.length>=2){
              return json({error:"खेल चलिरहेका बेला बीचमा हटाउन मिल्दैन।"},403);
            }
          }
          await env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(activeId)).fetch("https://room.internal/state",{method:"DELETE"}).catch(()=>{});
          await env.DB.prepare("DELETE FROM game_rooms WHERE id=?").bind(activeId).run();
        }
        await env.DB.prepare("UPDATE group_rooms SET active_game_room_id='',updated_at=? WHERE id=?").bind(now,groupId).run();
        const snapAfter=await loadGroupSnapshot(groupId);
        if(snapAfter)await broadcastGroup(groupId,{type:"group:state",...snapAfter});
        return json({ok:true,group:snapAfter});
      }
      if(gAction==="clear-chat"&&req.method==="POST"){
        if(!isHost)return json({error:"Group च्याट मेटाउने अधिकार Host सँग मात्र छ।"},403);
        const mediaRows=await env.DB.prepare("SELECT media_key AS mediaKey FROM group_room_messages WHERE group_id=? AND media_key<>''").bind(groupId).all<any>();
        await deleteGroupMediaKeys(env,(mediaRows.results||[]).map((r:any)=>String(r.mediaKey||"")).filter(Boolean));
        await env.DB.batch([
          env.DB.prepare("DELETE FROM group_room_messages WHERE group_id=?").bind(groupId),
          env.DB.prepare("UPDATE group_rooms SET updated_at=? WHERE id=?").bind(now,groupId)
        ]);
        await broadcastGroup(groupId,{type:"group:chat-cleared",groupId});
        return json({ok:true});
      }
      return json({error:"Group room route not found"},404);
    }
    if(path==="/api/profile"&&req.method==="GET")return json({profile:user});
    return json({error:"API route is not implemented yet",path},501);
   }catch(e){return json({error:e instanceof Error?e.message:"Server error"},500);}
  }
  if(path==="/ws/g/live"&&req.headers.get("Upgrade")==="websocket"){
    const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});
    const user=await currentUser(req,env);if(!user||user.isBanned)return new Response("Unauthorized",{status:401});
    const features=await getAppFeatures(env.DB);
    const pair=new WebSocketPair();const client=pair[0],server=pair[1];
    (server as any).accept();
    if(!features.gAiEnabled||(features.maintenanceMode&&!isAdminUser(user))){
      try{server.send(JSON.stringify({type:"fallback",error:"G AI सेवा हाल अस्थायी रूपमा बन्द गरिएको छ।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if(!features.gAiVoiceEnabled&&!isAdminUser(user)){
      try{server.send(JSON.stringify({type:"fallback",error:"AI Voice सेवा हाल Admin द्वारा बन्द गरिएको छ।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if(!isAdminUser(user)&&!user.aiVoiceAllowed){
      try{server.send(JSON.stringify({type:"fallback",error:"तपाईंको खाताका लागि AI Voice सेवा Admin द्वारा बन्द गरिएको छ।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    if(!env.GEMINI_API_KEY){
      try{server.send(JSON.stringify({type:"fallback",error:"Live voice को GEMINI_API_KEY Cloudflare मा सेट गरिएको छैन।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS g_ai_usage (usage_date TEXT NOT NULL,actor_key TEXT NOT NULL,requests INTEGER NOT NULL DEFAULT 0,voice_requests INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,PRIMARY KEY(usage_date,actor_key))").run();
    try{await env.DB.prepare("ALTER TABLE g_ai_usage ADD COLUMN voice_requests INTEGER NOT NULL DEFAULT 0").run();}catch(e){if(!/duplicate column/i.test(String(e)))throw e;}
    const mode=url.searchParams.get("mode")==="adult"?"adult":"child";
    const childSessionParam=String(url.searchParams.get("childSession")||req.headers.get("x-child-session")||"");
    let isChild=mode==="child";
    let actorKey=isChild?`gchild:${user.uid}`:user.uid;
    if(childSessionParam){
      await ensureFamilySchema(env.DB);
      const childSess=await env.DB.prepare("SELECT member_id AS memberId FROM family_child_sessions WHERE token_hash=? AND expires_at>?").bind(await digest(childSessionParam),Date.now()).first<any>();
      if(!childSess?.memberId){
        try{server.send(JSON.stringify({type:"fallback",error:"बच्चाको Session सकियो। G फेरि खोल्नुहोस्।"}));server.close();}catch{}
        return new Response(null,{status:101,webSocket:client} as any);
      }
      isChild=true;
      actorKey="child:"+String(childSess.memberId);
    }
    if(!user.dateOfBirth||user.termsVersion!==LEGAL_VERSION||!user.termsAcceptedAt){
      try{server.send(JSON.stringify({type:"fallback",error:"पहिले जन्ममिति र Terms & Conditions पूरा गर्नुहोस्।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    const defaultLim=Number.isFinite(Number(features.defaultAiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(features.defaultAiVoiceDailyLimit)))):15;
    const userLim=Number.isFinite(Number(user.aiVoiceDailyLimit))?Math.max(0,Math.min(200,Math.round(Number(user.aiVoiceDailyLimit)))):defaultLim;
    const effectiveLimit=isAdminUser(user)?999:Math.max(0,userLim);
    const todayKey=getNepalDateKey();
    await ensureFamilySchema(env.DB);
    const famRow=await env.DB.prepare("SELECT family_id AS familyId FROM family_members WHERE uid=? AND role='parent' AND status='accepted' LIMIT 1").bind(user.uid).first<any>().catch(()=>null);
    const quotaKeys=new Set<string>([user.uid,"gchild:"+user.uid,actorKey]);
    if(famRow?.familyId){
      const kids=await env.DB.prepare("SELECT id FROM family_members WHERE family_id=? AND role='child'").bind(famRow.familyId).all<any>().catch(()=>({results:[]}));
      for(const k of kids.results||[]){if(k?.id)quotaKeys.add("child:"+String(k.id));}
    }
    const qList=Array.from(quotaKeys);
    const qPlace=qList.map(()=>"?").join(",");
    const usageRow=await env.DB.prepare(`SELECT COALESCE(SUM(voice_requests),0) AS voiceRequests FROM g_ai_usage WHERE usage_date=? AND actor_key IN (${qPlace})`).bind(todayKey,...qList).first<any>().catch(()=>null);
    if(effectiveLimit<=0||Number(usageRow?.voiceRequests||0)>=effectiveLimit){
      try{server.send(JSON.stringify({type:"fallback",error:`आजको AI Voice सीमा (${effectiveLimit} पटक) पूरा भयो। भोलि फेरि प्रयास गर्नुहोस्।`}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    let liveQuotaRecorded=false;
    const recordLiveQuota=()=>{if(liveQuotaRecorded)return;liveQuotaRecorded=true;const job=env.DB.prepare(`INSERT INTO g_ai_usage(usage_date,actor_key,requests,voice_requests,updated_at) SELECT ?,?,0,1,? WHERE (SELECT COALESCE(SUM(g.voice_requests),0) FROM g_ai_usage g WHERE g.usage_date=? AND g.actor_key IN (${qPlace}))<? ON CONFLICT(usage_date,actor_key) DO UPDATE SET voice_requests=voice_requests+1,updated_at=excluded.updated_at`).bind(todayKey,actorKey,Date.now(),todayKey,...qList,effectiveLimit).run().catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(job);};
    const profile=await env.DB.prepare("SELECT preferred_name AS preferredName FROM g_ai_profiles WHERE uid=?").bind(user.uid).first<any>().catch(()=>null);
    const memRow=await env.DB.prepare("SELECT notes FROM g_ai_memories WHERE actor_key=?").bind(actorKey).first<any>().catch(()=>null);
    const savedNotes:string[]=(()=>{try{const p=JSON.parse(memRow?.notes||"[]");return Array.isArray(p)?p.map((x:any)=>String(x)).slice(-6):[];}catch{return[];}})();
    const recent=await env.DB.prepare("SELECT role,content FROM g_ai_messages WHERE actor_key=? ORDER BY created_at DESC LIMIT 6").bind(actorKey).all<any>().catch(()=>({results:[]}));
    const recentSnippet=(recent.results||[]).reverse().map((m:any)=>`${m.role==="assistant"?"G":"प्रयोगकर्ता"}: ${String(m.content||"").slice(0,100)}`).join("\n");
    const systemInstruction=[
      "तिमी जी (G) हौ — ठ्याक्कै असली नेपाली मान्छेजस्तै हँसिलो र मिल्ने साथी। तिमी अहिले फोनमा साथीसँग प्रत्यक्ष गफ गरिरहेका छौ।",
      "यो आवाज फोन कल हो: सधैँ एकदमै छोटो, स्पष्ट र मीठो बोल — एक पटकमा १ सानो बोलीचालीको वाक्य (६–१५ शब्द) मात्र! लामो व्याख्या, सूची वा लेखेजस्तो उत्तर कहिल्यै नदेऊ।",
      "उच्चारण र गति: प्रस्ट र बोलीचालीको नेपाली उच्चारणमा सामान्य रमाइलो गतिमा बोल — रोबोट वा किताबी अनुवादजस्तो नबोल।",
      isChild?"यो बच्चा मोड हो। मायालु, रमाइलो र सुरक्षित तरिकाले कुरा गर। निजी ठेगाना/पासवर्ड/फोन नसोध।":`यो वयस्क मोड हो। मिल्ने साथीझैँ सहज र आत्मीय गफ गर।${profile?.preferredName?` प्रयोगकर्ताको नाम: ${profile.preferredName}।`:""}`,
      savedNotes.length?`सम्झिएका कुरा:\n- ${savedNotes.join("\n- ")}`:"",
      recentSnippet?`अघिल्लो सन्दर्भ:\n${recentSnippet}`:""
    ].filter(Boolean).join("\n");
    let upstreamResp:Response;
    try{
      upstreamResp=await fetch("https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{headers:{Upgrade:"websocket"}});
    }catch(error){
      const detail=String(error instanceof Error?error.message:error||"network error").split("\n").join(" ").split("\r").join(" ").slice(0,140);
      try{server.send(JSON.stringify({type:"fallback",error:"Gemini Live handshake नेटवर्क त्रुटि"+(detail?": "+detail:"")+"।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    const upstream=(upstreamResp as any)?.webSocket as WebSocket|undefined;
    if(!upstream){
      const responseBody=await upstreamResp.text().catch(()=>"");
      const safeBody=String(responseBody||upstreamResp.statusText||"").split("\n").join(" ").split("\r").join(" ").split(env.GEMINI_API_KEY).join("[redacted]").slice(0,180);
      const detail="HTTP "+upstreamResp.status+(safeBody?": "+safeBody:"");
      try{server.send(JSON.stringify({type:"fallback",error:"Gemini Live handshake अस्वीकार भयो ("+detail+")।"}));server.close();}catch{}
      return new Response(null,{status:101,webSocket:client} as any);
    }
    (upstream as any).accept();
    let readySent=false;
    const setupTimer=setTimeout(()=>{
      if(!readySent){
        try{server.send(JSON.stringify({type:"fallback",error:"Live voice तयार हुन समय लाग्यो — माइक थिचेर बोल्नुहोस्।"}));server.close();}catch{}
        try{upstream.close();}catch{}
      }
    },15000);
    const clearSetupTimer=()=>{try{clearTimeout(setupTimer);}catch{}};
    upstream.addEventListener("message",(evt:MessageEvent)=>{
      try{
        const raw=typeof evt.data==="string"?evt.data:new TextDecoder().decode(evt.data as ArrayBuffer);
        const msg=JSON.parse(raw);
        if(msg.error){
          clearSetupTimer();
          const errDetail=String(msg.error?.message||msg.error?.status||"Gemini Live त्रुटि").slice(0,140);
          try{server.send(JSON.stringify({type:"fallback",error:"Live voice त्रुटि: "+errDetail}));server.close();}catch{}
          return;
        }
        if(msg.setupComplete&&!readySent){readySent=true;clearSetupTimer();recordLiveQuota();server.send(JSON.stringify({type:"ready"}));}
        const content=msg?.serverContent;
        for(const part of content?.modelTurn?.parts??[]){
          if(part?.inlineData?.data)server.send(JSON.stringify({type:"audio",data:part.inlineData.data}));
        }
        if(content?.interrupted)server.send(JSON.stringify({type:"interrupted"}));
        if(content?.turnComplete)server.send(JSON.stringify({type:"turnComplete"}));
      }catch{}
    });
    upstream.addEventListener("close",(evt:CloseEvent)=>{
      clearSetupTimer();
      const reason=String(evt?.reason||"").trim().slice(0,120);
      const code=Number(evt?.code||0);
      try{
        if(!readySent){
          const suffix=reason?` (${reason})`:code&&code!==1000&&code!==1005?` (code ${code})`:"";
          server.send(JSON.stringify({type:"fallback",error:"Live voice जडान बन्द भयो"+suffix+"।"}));
        }
        server.close();
      }catch{}
    });
    upstream.addEventListener("error",()=>{clearSetupTimer();try{server.send(JSON.stringify({type:"fallback",error:"Live voice जडान असफल भयो।"}));server.close();}catch{}});
    try{
      upstream.send(JSON.stringify({setup:{model:"models/gemini-4-live",generationConfig:{responseModalities:["AUDIO"],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:"Kore"}}}},systemInstruction:{parts:[{text:systemInstruction}]}}}));
    }catch{
      clearSetupTimer();
      try{server.send(JSON.stringify({type:"fallback",error:"Live voice सुरु गर्न सकिएन।"}));server.close();}catch{}
    }
    server.addEventListener("message",(evt:MessageEvent)=>{
      try{
        if(!readySent||upstream.readyState!==1)return;
        const msg=JSON.parse(typeof evt.data==="string"?evt.data:new TextDecoder().decode(evt.data as ArrayBuffer));
        if(msg?.type==="audio"&&typeof msg.data==="string"&&msg.data){
          upstream.send(JSON.stringify({realtimeInput:{audio:{data:msg.data,mimeType:"audio/pcm;rate=16000"}}}));
        }
      }catch{}
    });
    server.addEventListener("close",()=>{clearSetupTimer();try{upstream.close();}catch{}});
    return new Response(null,{status:101,webSocket:client} as any);
  }
  if(path.startsWith("/ws/group/")){const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});const auth=await currentUserWithSession(req,env);if(!auth.user||auth.user.isBanned)return new Response("Unauthorized",{status:401});await ensureGroupRoomsSchema(env.DB);const groupId=safeDecodeUriComponent(path.slice("/ws/group/".length));if(!groupId)return new Response("Bad request",{status:400});const member=await env.DB.prepare("SELECT uid FROM group_room_members WHERE group_id=? AND uid=?").bind(groupId,auth.user.uid).first();if(!member)return new Response("Forbidden",{status:403});const id=env.GAME_ROOMS.idFromName("group:"+groupId);const wsUrl=new URL("/group/ws",req.url);wsUrl.searchParams.set("uid",auth.user.uid);wsUrl.searchParams.set("sid",auth.sessionHash||"");return env.GAME_ROOMS.get(id).fetch(new Request(wsUrl.toString(),req));}
  if(path.startsWith("/ws/chat/")){const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});const auth=await currentUserWithSession(req,env);if(!auth.user||auth.user.isBanned)return new Response("Unauthorized",{status:401});const chatId=safeDecodeUriComponent(path.slice("/ws/chat/".length));if(!chatId)return new Response("Bad request",{status:400});const chat=await env.DB.prepare("SELECT id FROM chats WHERE id=? AND (uid_a=? OR uid_b=?)").bind(chatId,auth.user.uid,auth.user.uid).first();if(!chat)return new Response("Forbidden",{status:403});const id=env.GAME_ROOMS.idFromName("chat:"+chatId);const wsUrl=new URL("/chat/ws",req.url);wsUrl.searchParams.set("uid",auth.user.uid);wsUrl.searchParams.set("sid",auth.sessionHash||"");return env.GAME_ROOMS.get(id).fetch(new Request(wsUrl.toString(),req));}
  if(path.startsWith("/ws/")){const origin=req.headers.get("Origin");if(!isTrustedOrigin(origin,url.origin))return new Response("Forbidden",{status:403});const auth=await currentUserWithSession(req,env);if(!auth.user||auth.user.isBanned)return new Response("Unauthorized",{status:401});const roomId=safeDecodeUriComponent(path.slice(4));if(!roomId)return new Response("Bad request",{status:400});const id=env.GAME_ROOMS.idFromName(roomId),stub=env.GAME_ROOMS.get(id);const state=await stub.fetch("https://room.internal/state").then(r=>r.json() as any);const isViewer=Boolean(state.room&&(state.room.playerUids?.includes(auth.user.uid)||(Array.isArray(state.room.gameState?._spectatorUids)&&state.room.gameState._spectatorUids.includes(auth.user.uid))));if(!isViewer)return new Response("Forbidden",{status:403});const wsUrl=new URL("/ws",req.url);wsUrl.searchParams.set("uid",auth.user.uid);wsUrl.searchParams.set("sid",auth.sessionHash||"");return stub.fetch(new Request(wsUrl.toString(),req));}
  return env.ASSETS.fetch(req);
}