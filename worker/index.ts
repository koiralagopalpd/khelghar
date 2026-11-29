import { GameRoomHub } from "./room";
export { GameRoomHub };
interface Env { DB:D1Database; GAME_ROOMS:DurableObjectNamespace; ASSETS:Fetcher; SESSION_SECRET:string; GOOGLE_CLIENT_ID?:string; GOOGLE_CLIENT_SECRET?:string; APP_ORIGIN?:string; }
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const cookie=(value:string,maxAge:number)=>`khel_session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
async function digest(value:string){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function derive(password:string,salt:Uint8Array){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},key,256);return btoa(String.fromCharCode(...new Uint8Array(bits)));}
function b64(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes));}
async function currentUser(req:Request,env:Env){const token=req.headers.get("Cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith("khel_session="))?.slice(13);if(!token)return null;const hash=await digest(token);return env.DB.prepare("SELECT u.uid,u.email,u.username,u.username_lower AS usernameLower,u.display_name AS displayName,u.avatar_color AS avatarColor,u.total_score AS totalScore,u.wins,u.losses,u.games_played AS gamesPlayed,u.ludo_wins AS ludoWins,u.kaudi_wins AS kaudiWins,u.bagh_chal_wins AS baghChalWins,u.carrom_wins AS carromWins,u.is_public_profile AS isPublicProfile,u.email_verified AS emailVerified FROM sessions s JOIN users u ON u.uid=s.uid WHERE s.id_hash=? AND s.expires_at>?").bind(hash,Date.now()).first<any>();}
async function session(uid:string,env:Env){const raw=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO sessions(id_hash,uid,expires_at,created_at) VALUES(?,?,?,?)").bind(await digest(raw),uid,Date.now()+2592000000,Date.now()).run();return raw;}
export default {
 async fetch(req:Request,env:Env):Promise<Response>{
  const url=new URL(req.url), path=url.pathname;
  if(path==="/api/health")return json({ok:true,service:"khelghar-cloudflare",time:Date.now()});
  if(path.startsWith("/api/")){
   try{
    if(path==="/api/auth/register"&&req.method==="POST"){const b=await req.json<any>(),email=String(b.email||"").trim().toLowerCase(),password=String(b.password||"");if(!/^\S+@\S+\.\S+$/.test(email)||password.length<8)return json({error:"सही Email र कम्तीमा ८ अक्षरको Password राख्नुहोस्।"},400);const uid=crypto.randomUUID(),salt=crypto.getRandomValues(new Uint8Array(16)),hash=await derive(password,salt);await env.DB.prepare("INSERT INTO users(uid,email,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,?,?,?)").bind(uid,email,hash,b64(salt),Date.now(),Date.now()).run();const token=await session(uid,env);return new Response(JSON.stringify({user:{uid,email,emailVerified:false}}),{headers:{"content-type":"application/json","set-cookie":cookie(token,2592000)}});}
    if(path==="/api/auth/login"&&req.method==="POST"){const b=await req.json<any>(),email=String(b.email||"").trim().toLowerCase(),u=await env.DB.prepare("SELECT uid,password_hash,password_salt FROM users WHERE email=?").bind(email).first<any>();if(!u?.password_hash)return json({error:"Email वा Password मिलेन।"},401);const salt=Uint8Array.from(atob(u.password_salt),c=>c.charCodeAt(0));if(await derive(String(b.password||""),salt)!==u.password_hash)return json({error:"Email वा Password मिलेन।"},401);const token=await session(u.uid,env);return new Response(JSON.stringify({user:await currentUser(new Request(req.url,{headers:{cookie:"khel_session="+token}}),env)}),{headers:{"content-type":"application/json","set-cookie":cookie(token,2592000)}});}
    if(path==="/api/auth/session"){const u=await currentUser(req,env);return json({user:u||null});}
    if(path==="/api/auth/logout"&&req.method==="POST"){const token=req.headers.get("Cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith("khel_session="))?.slice(13);if(token)await env.DB.prepare("DELETE FROM sessions WHERE id_hash=?").bind(await digest(token)).run();return new Response("{}",{headers:{"content-type":"application/json","set-cookie":"khel_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"}});}
    const user=await currentUser(req,env);if(!user)return json({error:"लगइन आवश्यक छ।"},401);
    if(path==="/api/profile"&&req.method==="GET")return json({profile:user});
    return json({error:"API route is not implemented yet",path},501);
   }catch(e){return json({error:e instanceof Error?e.message:"Server error"},500);}
  }
  if(path.startsWith("/ws/")){const user=await currentUser(req,env);if(!user)return new Response("Unauthorized",{status:401});const id=env.GAME_ROOMS.idFromName(path.slice(4));return env.GAME_ROOMS.get(id).fetch(req);}
  return env.ASSETS.fetch(req);
 }
};