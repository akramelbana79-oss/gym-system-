const C='gym-v1';
const SHELL=['/','/manifest.json','/icon-512.png','/icon-192.png'];
self.addEventListener('install',function(e){self.skipWaiting();e.waitUntil(caches.open(C).then(function(c){return c.addAll(SHELL).catch(function(){});}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==C}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){
  var req=e.request;
  if(req.method!=='GET')return;
  var u=new URL(req.url);
  if(u.origin!==location.origin)return;
  if(u.pathname.indexOf('/api/')===0)return;
  if(req.mode==='navigate'){
    e.respondWith(fetch(req).then(function(r){var cp=r.clone();caches.open(C).then(function(c){c.put('/index.html',cp)});return r}).catch(function(){return caches.match('/index.html').then(function(r){return r||caches.match('/')})}));
    return;
  }
  e.respondWith(fetch(req).then(function(r){try{caches.open(C).then(function(c){c.put(req,r.clone())})}catch(x){}return r}).catch(function(){return caches.match(req)}));
});
