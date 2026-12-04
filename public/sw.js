const CACHE_NAME = "g-chautari-shell-v2";
const APP_SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.svg", "/icons/icon-512.svg"];
self.addEventListener("install", (event) => event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (event) => {
 const req=event.request, url=new URL(req.url);
 if(req.method!=="GET"||url.origin!==self.location.origin||url.pathname.startsWith("/api/")) return;
 event.respondWith(fetch(req).then((res)=>{if(res.ok&&(req.mode==="navigate"||/\.(?:js|css|svg|png|woff2?)$/.test(url.pathname))){const copy=res.clone();void caches.open(CACHE_NAME).then((cache)=>cache.put(req,copy));}return res;}).catch(async()=> (await caches.match(req))||(await caches.match("/"))));
});
self.addEventListener("push",(event)=>{let data={};try{data=event.data?event.data.json():{};}catch{data={body:event.data?.text()||"तपाईंलाई नयाँ सूचना आएको छ।"};}event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then((clients)=>{if(clients.some((client)=>client.visibilityState==="visible"))return;return self.registration.showNotification(data.title||"G CHAUTARI",{body:data.body||"तपाईंलाई नयाँ सूचना आएको छ।",icon:"/icons/icon-192.svg",badge:"/icons/icon-192.svg",tag:data.tag||"g-chautari-notice",renotify:true,data:{url:data.url||"/"}});}));});
self.addEventListener("notificationclick",(event)=>{event.notification.close();const target=new URL(event.notification.data?.url||"/",self.location.origin).href;event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then((clients)=>{const existing=clients.find((client)=>client.url.startsWith(self.location.origin));if(existing)return existing.navigate(target).then(()=>existing.focus());return self.clients.openWindow(target);}));});
