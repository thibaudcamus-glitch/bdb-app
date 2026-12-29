/* Service worker minimal : rend l'application installable. Toujours le réseau d'abord (pas de version périmée) ; la page de connexion reste disponible hors ligne. */
const C='bdb-v1',SHELL=['./','index.html','img/icone.svg','img/icon-192.png','manifest.webmanifest'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)).catch(()=>{}));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
 if(r.mode==='navigate')e.respondWith(fetch(r).catch(()=>caches.match('index.html')));});
