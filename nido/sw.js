/* Nido · service worker: funciona sin conexión y muestra los avisos */
const V='nido-202612252227';
const CORE=['./','./index.html','./manifest.webmanifest','./config.js','./supabase.js','./icons/icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('nido-')&&k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 if(u.origin===location.origin){e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('./'))));return}
 if(/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{const cp=res.clone();caches.open(V).then(c=>c.put(r,cp));return res})))}});
self.addEventListener('push',e=>{let d={};try{d=e.data?e.data.json():{}}catch(x){d={title:'Nido',body:e.data&&e.data.text()}}
 /* iOS exige mostrar siempre un aviso por cada push */
 e.waitUntil(self.registration.showNotification(d.title||'Nido',{body:d.body||'',icon:'icons/icon-192.png',badge:'icons/icon-192.png',tag:d.tag||undefined,renotify:!!d.tag,requireInteraction:!!d.call,vibrate:d.call?[500,250,500,250,500,250,500]:undefined,data:{url:d.url||'./',chat:d.chat,call:d.call}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const d=e.notification.data||{};const url=new URL(d.url||'./',self.registration.scope).href;
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if(c.url.startsWith(self.registration.scope)&&'focus' in c){if(d.call)c.postMessage({call:d.call});else if(d.chat)c.postMessage({chat:d.chat});else if(/#yo/.test(d.url||''))c.postMessage({tab:'me'});return c.focus()}}return self.clients.openWindow(url)}))});
