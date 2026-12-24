/* cloud.js: cuenta, sincronización, IA y notificaciones push para las apps web (Forja y Mástil).
   Necesita window.APP_CONFIG (config.js) y supabase-js. Si falta algo, Cloud.enabled = false y la app funciona sola en el dispositivo. */
(()=>{
const C=window.APP_CONFIG||{},APP=C.app;
const enabled=!!(C.supabaseUrl&&C.supabaseKey&&window.supabase&&APP);
const sb=enabled?window.supabase.createClient(C.supabaseUrl,C.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,storageKey:'mesteban-auth'}}):null;
const PKEY='cloud.prefs.'+APP;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let saveT=null,saving=false,again=null,lastRem='';
const Cloud={enabled,user:null,onRemote:null,start,save,ai,openSettings,syncReminders,prefs};

function prefs(){let p={};try{p=JSON.parse(localStorage.getItem(PKEY)||'{}')}catch(e){}const out={};for(const d of(window.APP_REMINDER_PREFS||[]))out[d.k]=Object.assign({on:d.on,t:d.t},p[d.k]||{});return out}
function setPrefs(p){try{localStorage.setItem(PKEY,JSON.stringify(p))}catch(e){}}

async function start(){if(!enabled)return;const{data}=await sb.auth.getSession();Cloud.user=data.session?data.session.user:null;
 sb.auth.onAuthStateChange((ev,session)=>{const was=Cloud.user;Cloud.user=session?session.user:null;if(!was&&Cloud.user)pull()});
 if(Cloud.user)pull();else{let sk=null;try{sk=localStorage.getItem('cloud.skip')}catch(e){}if(!sk)setTimeout(openSettings,500)}}
async function pull(){try{const{data,error}=await sb.from('app_state').select('json,at').eq('app',APP).maybeSingle();if(error)throw error;Cloud.onRemote&&Cloud.onRemote(data?{json:data.json,at:Number(data.at)}:null);setTimeout(()=>syncReminders(),2500)}catch(e){console.warn('cloud pull',e)}}
function save(S){if(!Cloud.user)return;again=S;clearTimeout(saveT);saveT=setTimeout(flush,1200)}
async function flush(){if(saving||!again)return;saving=true;const S=again;again=null;
 try{await sb.from('app_state').upsert({user_id:Cloud.user.id,app:APP,json:S,at:S.at||Date.now(),updated_at:new Date().toISOString()})}catch(e){console.warn('cloud save',e)}
 saving=false;if(again)flush();else syncReminders()}
async function syncReminders(force){if(!Cloud.user||!window.APP_REMINDERS)return;let list=[];try{list=window.APP_REMINDERS(prefs())||[]}catch(e){console.warn(e);return}
 const sig=JSON.stringify(list);if(!force&&sig===lastRem)return;lastRem=sig;
 try{await sb.from('reminders').delete().eq('app',APP).eq('sent',false);if(list.length)await sb.from('reminders').insert(list.map(r=>({user_id:Cloud.user.id,app:APP,at:r.at,title:r.title,body:r.body||'',url:r.url||'./',tag:r.tag||null})))}catch(e){console.warn('reminders',e)}}

async function ai(messages,opts={}){if(!enabled)throw{code:'not_granted'};const{data}=await sb.auth.getSession();if(!data.session){openSettings();throw{code:'not_logged'}}
 const r=await fetch(C.supabaseUrl+'/functions/v1/ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token,apikey:C.supabaseKey},body:JSON.stringify({app:APP,messages})});
 if(r.status===429)throw{code:'rate_limited'};if(!r.ok){const t=await r.text().catch(()=>'');throw{code:'error',message:'HTTP '+r.status+': '+t.slice(0,200)}}const j=await r.json();if(opts.onText)opts.onText({text:j.text,delta:j.text});return{text:j.text,truncated:false}}

/* ---------- notificaciones ---------- */
const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const b64=s=>{const p='='.repeat((4-s.length%4)%4),r=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(r,c=>c.charCodeAt(0))};
async function enablePush(){if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window))throw new Error(isIOS&&!standalone()?'install':'unsupported');
 const perm=await Notification.requestPermission();if(perm!=='granted')throw new Error('denied');
 const reg=await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(C.vapidPublicKey)});
 const j=sub.toJSON();const{error}=await sb.from('push_subs').upsert({user_id:Cloud.user.id,app:APP,endpoint:j.endpoint,sub:j,ua:navigator.userAgent.slice(0,200)},{onConflict:'endpoint'});if(error)throw error;await syncReminders(true)}
async function testPush(){const{data}=await sb.auth.getSession();const r=await fetch(C.supabaseUrl+'/functions/v1/send-reminders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token,apikey:C.supabaseKey},body:JSON.stringify({test:true,app:APP})});const t=await r.text();if(!r.ok)throw new Error('HTTP '+r.status+': '+t.slice(0,180));return JSON.parse(t)}

/* ---------- panel ---------- */
let email='',msg='';
function openSettings(){if(!enabled)return;const L=document.createElement('div');L.className='cl-ovl';document.body.appendChild(L);
 const close=()=>L.remove();L.addEventListener('click',e=>{if(e.target===L)close()});
 const draw=async()=>{const u=Cloud.user,P=prefs();const perm=('Notification' in window)?Notification.permission:'unsupported';let subOk=false;
  try{if(u&&'serviceWorker' in navigator){const reg=await navigator.serviceWorker.getRegistration();const s=reg&&await reg.pushManager.getSubscription();subOk=!!s&&perm==='granted'}}catch(e){}
  L.innerHTML=`<div class="cl-sheet" role="dialog" aria-modal="true"><div class="cl-row cl-sp"><h2>Cuenta y avisos</h2><button class="cl-btn cl-ghost" data-c="close">Cerrar</button></div>
  ${msg?`<p class="cl-msg">${esc(msg)}</p>`:''}
  <section><h3>Tu cuenta</h3>${u?`<p>Conectado como <b>${esc(u.email)}</b>. Tus datos se sincronizan entre el móvil y el ordenador.</p><button class="cl-btn cl-ghost" data-c="logout">Cerrar sesión</button>`:
   `<p>Entra con tu email y contraseña para guardar tus datos en la nube y activar el coach y los avisos. Así tu progreso queda guardado aunque cambies de móvil.</p><form data-f="login" class="cl-col"><input type="email" name="e" required autocomplete="email" placeholder="tu@email.com" value="${esc(email)}" aria-label="Email"><input type="password" name="p" required minlength="6" autocomplete="current-password" placeholder="Contraseña (mín. 6)" aria-label="Contraseña"><div class="cl-row"><button class="cl-btn" name="a" value="in">Entrar</button><button class="cl-btn cl-ghost" name="a" value="up">Crear cuenta</button></div></form>`}${u?'':'<p><button class="cl-link" data-c="skip">Usar sin cuenta en este dispositivo</button></p>'}</section>
  ${u?`<section><h3>Notificaciones</h3>${isIOS&&!standalone()?`<p class="cl-warn">En iPhone, las notificaciones solo funcionan con la app instalada: pulsa <b>Compartir</b> en Safari → <b>Añadir a pantalla de inicio</b>, ábrela desde el icono y vuelve aquí.</p>`:
   subOk?`<p>Activadas en este dispositivo.</p><div class="cl-row"><button class="cl-btn cl-ghost" data-c="test">Enviar una de prueba</button><button class="cl-btn cl-ghost" data-c="push">Volver a registrar</button></div>`:perm==='denied'?`<p class="cl-warn">Las notificaciones están bloqueadas. Actívalas en Ajustes del sistema → Notificaciones → esta app.</p>`:`<button class="cl-btn" data-c="push">Activar notificaciones</button>`}
   <div class="cl-list">${(window.APP_REMINDER_PREFS||[]).map(d=>`<label class="cl-pref"><input type="checkbox" data-k="${d.k}" ${P[d.k].on?'checked':''}><span>${esc(d.l)}</span><input type="time" data-t="${d.k}" value="${esc(P[d.k].t)}" aria-label="Hora"></label>`).join('')}</div>
   <p class="cl-small">Los avisos se programan para las próximas 2 semanas cada vez que abres la app.</p></section>`:''}</div>`;
 };
 L.addEventListener('click',async e=>{const b=e.target.closest('[data-c]');if(!b)return;const c=b.dataset.c;msg='';
  if(c==='close'){close();return}
  if(c==='skip'){try{localStorage.setItem('cloud.skip','1')}catch(x){}close();return}
  if(c==='logout'){await sb.auth.signOut();Cloud.user=null}
  if(c==='push'){b.disabled=true;try{await enablePush();msg='Notificaciones activadas.'}catch(x){msg=x.message==='install'?'Primero instala la app en la pantalla de inicio.':x.message==='denied'?'Has denegado el permiso. Puedes cambiarlo en Ajustes del sistema.':'No se pudieron activar en este navegador.'}}
  if(c==='test'){try{const j=await testPush();msg=j.sent?'Enviada. Debería llegarte en unos segundos.':'El servidor no encontró este dispositivo. Pulsa Activar notificaciones otra vez.'}catch(x){msg='No se pudo enviar la prueba ('+(x.message||'sin conexión')+').'}}
  draw()});
 L.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,act=(e.submitter&&e.submitter.value)||'in';email=f.e.value.trim();const pw=f.p.value;msg='';
  const r=act==='up'?await sb.auth.signUp({email,password:pw}):await sb.auth.signInWithPassword({email,password:pw});
  if(r.error){msg=act==='up'?'No se pudo crear la cuenta: '+r.error.message:(/confirm/i.test(r.error.message)?'Confirma tu email con el enlace que te enviamos y vuelve a entrar.':'Email o contraseña incorrectos. Si es tu primera vez, pulsa Crear cuenta.')}
  else if(!r.data.session){msg='Cuenta creada. Confirma tu email con el enlace que te hemos enviado y después entra aquí con tu contraseña.'}
  else{Cloud.user=r.data.session.user;try{localStorage.removeItem('cloud.skip')}catch(x){}await pull();msg='Listo. Ya estás dentro.'}
  draw()});
 L.addEventListener('change',e=>{const P=prefs();const k=e.target.dataset.k||e.target.dataset.t;if(!k)return;if(e.target.dataset.k)P[k].on=e.target.checked;else P[k].t=e.target.value;setPrefs(P);syncReminders(true)});
 draw()}

const st=document.createElement('style');st.textContent=`.cl-ovl{position:fixed;inset:0;z-index:100;background:#0008;display:flex;align-items:flex-end;justify-content:center}
.cl-sheet{background:var(--bg,#fff);color:var(--ink,#111);width:100%;max-width:560px;max-height:90vh;overflow:auto;border-radius:22px 22px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom));font:16px/1.5 inherit}
@media(min-width:700px){.cl-ovl{align-items:center}.cl-sheet{border-radius:22px}}
.cl-sheet h2{margin:0;font-size:24px}.cl-sheet h3{margin:18px 0 6px;font-size:17px}.cl-sheet section{border-top:1px solid var(--line,#ddd);margin-top:12px}
.cl-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cl-col{display:grid;gap:8px}.cl-sp{justify-content:space-between}
.cl-sheet input[type=email],.cl-sheet input[type=password]{flex:1;min-width:0;min-height:46px;border:1.5px solid var(--line,#ccc);border-radius:12px;padding:8px 12px;font-size:16px;background:var(--card,#fff);color:inherit}
.cl-btn{border:0;border-radius:12px;min-height:46px;padding:0 16px;font-weight:700;background:var(--acc,var(--red,#d33));color:#fff;font:inherit;font-weight:700;cursor:pointer}
.cl-ghost{background:transparent;color:inherit;border:1.5px solid var(--line,#ccc)}.cl-link{background:none;border:0;color:inherit;text-decoration:underline;padding:8px 0;font:inherit;cursor:pointer}
.cl-msg{background:var(--card,#f4f4f4);border:1px solid var(--line,#ddd);border-radius:12px;padding:10px 12px}.cl-warn{background:color-mix(in srgb,var(--acc,var(--red,#d33)) 12%,transparent);border-radius:12px;padding:10px 12px}
.cl-pref{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line,#ddd)}
.cl-pref input[type=checkbox]{width:22px;height:22px}.cl-pref input[type=time]{min-height:40px;border:1.5px solid var(--line,#ccc);border-radius:10px;padding:4px 8px;background:var(--card,#fff);color:inherit;font-size:16px}
.cl-small{font-size:13px;opacity:.7}`;document.head.appendChild(st);
window.Cloud=Cloud;
})();
