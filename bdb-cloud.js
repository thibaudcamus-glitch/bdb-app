/* Application BDB, version en ligne (bêta).
   Connexion par identifiant et mot de passe vérifiés par le serveur (Supabase Auth).
   Le code de l'application est chiffré dans ce dépôt : la clé n'est remise qu'aux bêta-testeurs connectés.
   Ce script fournit ensuite à la page les services de stockage partagé, d'identité et de planning embarqué. */
(function(){
'use strict';
const URL_SB='https://bbvjcbmqroebkpmzkojd.supabase.co';
const KEY_SB='sb_publishable_U0XQJ5GQN9csdSiunIbREw_gXu3t7ML';
const DOMAIN='@bdb-app.fr';
const APP=document.currentScript.dataset.app; /* 'app' ou 'plan' */
const SB=window.supabase.createClient(URL_SB,KEY_SB,{auth:{persistSession:true,storageKey:'bdb-auth',autoRefreshToken:true}});
const inFrame=window.parent!==window;
const $=id=>document.getElementById(id);
let PROFIL=null,UID=null;

/* ---------- Écran de connexion ---------- */
function gate(html){$('gate-box').innerHTML=html;$('gate').hidden=false}
function msg(t){const e=$('g-err');if(e)e.textContent=t}
function loginForm(){
 gate(`<h2>Connexion</h2><p class="g-sub">Version bêta réservée au personnel autorisé.</p>
 <form id="g-f" autocomplete="on"><label for="g-u">Identifiant</label><input id="g-u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
 <label for="g-p">Mot de passe</label><input id="g-p" name="password" type="password" autocomplete="current-password" required>
 <button type="submit">Se connecter</button><p id="g-err" role="alert"></p></form>`);
 $('g-u').focus();
 $('g-f').addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;msg('');
  const login=$('g-u').value.trim().toLowerCase().replace(/@.*$/,'');
  const {error}=await SB.auth.signInWithPassword({email:login+DOMAIN,password:$('g-p').value});
  b.disabled=false;
  if(error){msg(/invalid/i.test(error.message)?'Identifiant ou mot de passe incorrect.':'Connexion impossible pour le moment. Réessayez dans un instant.');return}
  start()});
}
function pwForm(){
 gate(`<h2>Nouveau mot de passe</h2><p class="g-sub">Bonjour ${esc(PROFIL.nom)}. Choisissez votre mot de passe personnel : 10 caractères au moins, avec un chiffre.</p>
 <form id="g-f"><input type="text" name="username" autocomplete="username" value="${esc(PROFIL.login)}" hidden>
 <label for="g-p1">Nouveau mot de passe</label><input id="g-p1" type="password" autocomplete="new-password" minlength="10" required>
 <label for="g-p2">Confirmez</label><input id="g-p2" type="password" autocomplete="new-password" minlength="10" required>
 <button type="submit">Enregistrer</button><p id="g-err" role="alert"></p></form>`);
 $('g-p1').focus();
 $('g-f').addEventListener('submit',async e=>{e.preventDefault();const a=$('g-p1').value,b=$('g-p2').value;
  if(a.length<10||!/\d/.test(a)){msg('10 caractères au moins, avec un chiffre.');return}
  if(a!==b){msg('Les deux mots de passe sont différents.');return}
  const {error}=await SB.auth.updateUser({password:a});
  if(error){msg(/same|different/i.test(error.message)?'Choisissez un mot de passe différent du mot de passe provisoire.':'Enregistrement impossible : '+error.message);return}
  await SB.rpc('pw_changed');PROFIL.must_change_pw=false;start()});
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- Démarrage ---------- */
async function start(){
 const {data:{session}}=await SB.auth.getSession();
 if(!session){if(inFrame){gate('<p>Session expirée : reconnectez-vous dans l\'application.</p>');return}loginForm();return}
 UID=session.user.id;
 const {data:p}=await SB.from('profils').select('*').eq('id',UID).maybeSingle();
 if(!p||!p.beta){await SB.auth.signOut();loginForm();msg('Votre compte n\'a pas accès à la version bêta.');return}
 PROFIL=p;
 if(p.must_change_pw&&!inFrame){pwForm();return}
 gate('<p>Chargement de l\'application…</p>');
 const {data:s,error}=await SB.from('app_secret').select('k').eq('name','code').maybeSingle();
 if(error||!s){gate('<p>Clé de l\'application introuvable. Prévenez Thibaud Camus.</p>');return}
 const html=await decrypt(APP,s.k);
 if(!html){gate('<p>Chargement impossible. Rechargez la page.</p>');return}
 installClaude();
 document.open();document.write(html);document.close();setTimeout(afterWrite,0);
}
async function decrypt(name,k64){
 try{const r=await fetch('code/'+name+'.enc?v='+(window.BDB_V||''),{cache:'no-cache'});if(!r.ok)return null;
  const buf=Uint8Array.from(atob((await r.text()).trim()),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(k64),c=>c.charCodeAt(0)),'AES-GCM',false,['decrypt']);
  const out=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12));
  return new TextDecoder().decode(out)}catch(e){return null}
}

/* ---------- Services fournis à la page ---------- */
function dbAdapter(){
 const snap=rows=>({docs:rows.map(r=>({id:r.k,exists:true,data:()=>r.v,metadata:{fromCache:false,hasPendingWrites:false}})),size:rows.length,empty:!rows.length,docChanges:()=>[],metadata:{fromCache:false,hasPendingWrites:false}});
 const all=async ns=>{const {data,error}=await SB.from('app_state').select('k,v').eq('ns',ns);if(error)throw {code:'unavailable',message:error.message};return data||[]};
 const err=e=>({code:e?.code==='42501'?'invalid_argument':'unavailable',message:e?.message||''});
 return {collection:ns=>({path:ns,
  doc:id=>({id,path:ns+'/'+id,
   set:async v=>{const {error}=await SB.from('app_state').upsert({ns,k:id,v,updated_at:new Date().toISOString(),updated_by:PROFIL.login});if(error)throw err(error)},
   update:async v=>{const {error}=await SB.from('app_state').update({v,updated_at:new Date().toISOString(),updated_by:PROFIL.login}).eq('ns',ns).eq('k',id);if(error)throw err(error)},
   delete:async()=>{const {error}=await SB.from('app_state').delete().eq('ns',ns).eq('k',id);if(error)throw err(error)},
   get:async()=>{const {data}=await SB.from('app_state').select('v').eq('ns',ns).eq('k',id).maybeSingle();return {id,exists:!!data,data:()=>data?.v,metadata:{fromCache:false,hasPendingWrites:false}}}}),
  get:async()=>snap(await all(ns)),
  onSnapshot:(next,onErr)=>{let t=null,stop=false;
   const pull=async()=>{if(stop)return;try{next(snap(await all(ns)))}catch(e){}};
   pull();
   const ch=SB.channel('st-'+ns+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'app_state',filter:'ns=eq.'+ns},()=>{clearTimeout(t);t=setTimeout(pull,250)}).subscribe();
   const iv=setInterval(pull,30000);
   return ()=>{stop=true;clearInterval(iv);SB.removeChannel(ch)}}})};
}
function userAdapter(){
 return {isOwner:async()=>!!PROFIL.is_admin,canEdit:async()=>!!PROFIL.is_admin,can:async()=>true,
  id:async()=>UID,me:async()=>({id:UID,name:PROFIL.nom,email:PROFIL.login+DOMAIN}),profiles:async()=>({}),search:async()=>[]};
}
function embedAdapter(){
 if(inFrame){ /* planning embarqué dans l'application */
  let last=null;const subs=[];
  addEventListener('message',e=>{if(e.origin!==location.origin||e.source!==window.parent)return;const d=e.data;if(d&&d.t==='bdb-input'){last=d.input;subs.forEach(f=>f(last))}});
  window.parent.postMessage({t:'bdb-ready'},location.origin);
  return {input:()=>last,onInput:f=>{subs.push(f)},emit:o=>window.parent.postMessage({t:'bdb-emit',o},location.origin),fit:()=>{}};
 }
 return {render:async(el,call)=>{
  const slug=String(call?.input?.slug||''),h=slug.includes('#')?slug.slice(slug.indexOf('#')):'';
  let input=call?.input?.input||null;const subs=[];
  const f=document.createElement('iframe');f.src='planning.html?inapp'+h;f.title='Planning';f.style.cssText='width:100%;height:82vh;border:0;display:block;background:transparent';
  el.innerHTML='';el.appendChild(f);
  const send=()=>{try{f.contentWindow.postMessage({t:'bdb-input',input},location.origin)}catch(e){}};
  addEventListener('message',e=>{if(e.origin!==location.origin||e.source!==f.contentWindow)return;const d=e.data;if(!d)return;if(d.t==='bdb-ready')send();if(d.t==='bdb-h'&&d.h>0)f.style.height=Math.max(420,Math.min(d.h,20000))+'px';if(d.t==='bdb-emit')subs.forEach(fn=>fn(d.o))});
  return {status:'live',update:c=>{input=c?.input?.input||null;send()},onMessage:fn=>{subs.push(fn)},onStatus:()=>{},remove:()=>f.remove()};
 }};
}
const downloads={save:async({filename,data})=>{const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');a.href=u;a.download=filename||'export';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);return true}};
/* document.open() efface les écouteurs : les services sont créés à la demande, après l'écriture de la page */
function installClaude(){
 const make={db:dbAdapter,user:userAdapter,embed:embedAdapter,downloads:()=>downloads},cache={};
 window.claude={use:async n=>make[n]?(cache[n]??=make[n]()):null};
 window.BDB_CLOUD={signOut:async()=>{await SB.auth.signOut();location.reload()},profil:()=>PROFIL,
  upload:async(blob,path)=>{const {data,error}=await SB.storage.from('photos').upload(path,blob,{contentType:'image/jpeg',upsert:false});if(error)throw error;return data.path},
  url:async path=>{const {data,error}=await SB.storage.from('photos').createSignedUrl(path,3600);if(error)throw error;return data.signedUrl},
  download:async path=>{const {data,error}=await SB.storage.from('photos').download(path);if(error)throw error;return data},
  upFile:async(blob,path,type)=>{const {data,error}=await SB.storage.from('livrables').upload(path,blob,{contentType:type||blob.type||'application/octet-stream',upsert:false});if(error)throw error;return data.path},
  dlFile:async path=>{const {data,error}=await SB.storage.from('livrables').download(path);if(error)throw error;return data},
  /* Connecteur Claude : demandes d'analyse traitées par le Claude de l'utilisateur */
  iaAsk:async(kind,titre,prompt)=>{const {data,error}=await SB.from('ia_demandes').insert({kind,titre,prompt:String(prompt).slice(0,120000)}).select('id').single();if(error)throw error;return data.id},
  iaCancel:async id=>{await SB.from('ia_demandes').update({statut:'annule'}).eq('id',id)},
  iaWait:(id,ms)=>new Promise((res,rej)=>{let done=false,ch=null,t=null;const end=(f,v)=>{if(done)return;done=true;clearInterval(t);clearTimeout(to);try{ch&&SB.removeChannel(ch)}catch(e){}f(v)};
   const look=async()=>{const {data}=await SB.from('ia_demandes').select('statut,resultat').eq('id',id).maybeSingle();if(!data)return;if(data.statut==='fait')end(res,data.resultat);else if(data.statut==='annule')end(rej,new Error('annule'))};
   try{ch=SB.channel('ia-'+id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ia_demandes',filter:'id=eq.'+id},()=>look()).subscribe()}catch(e){}
   t=setInterval(look,5000);const to=setTimeout(()=>end(rej,new Error('delai')),ms||45*60000)}),
  mcpInfo:async()=>{const {data}=await SB.rpc('mcp_token_info');return data||null},
  mcpNew:async()=>{const {data,error}=await SB.rpc('mcp_new_token');if(error)throw error;return URL_SB+'/functions/v1/bdb-mcp/'+data}};
}
function afterWrite(){
 /* Installation sur l'écran d'accueil : la page écrite remplace l'en-tête, on y remet manifeste et icônes */
 try{const h=document.head;if(h&&!document.querySelector('link[rel=manifest]')){[['link',{rel:'manifest',href:'manifest.webmanifest'}],['link',{rel:'apple-touch-icon',href:'img/apple-touch-icon.png'}],['meta',{name:'theme-color',content:'#EDE3D0',media:'(max-width:760px)'}],['meta',{name:'theme-color',content:'#2A2B2D'}],['meta',{name:'apple-mobile-web-app-capable',content:'yes'}],['meta',{name:'mobile-web-app-capable',content:'yes'}],['meta',{name:'apple-mobile-web-app-status-bar-style',content:'default'}],['meta',{name:'apple-mobile-web-app-title',content:'BDB'}]].forEach(([t,a])=>{const e=document.createElement(t);Object.assign(e,a);for(const k in a)e.setAttribute(k,a[k]);h.appendChild(e)})}}catch(x){}
 /* Déconnexion : le bouton de l'application ferme aussi la session serveur */
 document.addEventListener('click',e=>{if(!PROFIL.is_admin&&PROFIL.uv!=='direction'&&e.target.closest&&e.target.closest('#logout')){e.stopImmediatePropagation();e.preventDefault();try{sessionStorage.removeItem('bdb-user')}catch(x){}window.BDB_CLOUD.signOut()}},true);
 SB.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT')location.reload()});
}
start();
})();
