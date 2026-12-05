/* BinBuddy v22: one trash can, live.
   The ESP32 + HC-SR04 posts distance readings to Supabase (bin_sensor_report in
   supabase/schema_patch_9.sql). This panel draws the newest reading as a filling
   trash can, with three thresholds you can set (empty / getting full / full) and a
   Calibrate button that teaches the sensor the height of the empty can. */
window.BBLive=(()=>{
const POLL_MS=500, STALE_MS=5000, TH_KEY='bb3:live:th';   // sensor reports every 500 ms
const LOCAL_MS=250;                                     // direct LAN poll (see below)
const CAN_TOP=56, CAN_BOTTOM=164, CAN_H=CAN_BOTTOM-CAN_TOP;   // svg interior, in svg units
const DEF={empty:20,warn:60,full:85};
const C={empty:'#17a574',filling:'#22d3ee',warn:'#ffc533',full:'#e5484d',off:'#5b6573',cal:'#3b82f6'};
let row=null, note='', fail='', noTable=false, loading=false, zone='';
const box=()=>document.getElementById('liveBins');
const isAdmin=()=>!!(typeof S!=='undefined'&&S&&S.perms&&S.perms.admin);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const yOf=v=>+(CAN_BOTTOM-(CAN_H*v/100)).toFixed(1);   // svg y for a percentage
const ago=t=>{if(!t)return'never';const s=Math.max(0,Math.round((Date.now()-Date.parse(t))/1000));return s<3?'just now':s+'s ago'};

/* ---------- thresholds (demo: kept on this device) ---------- */
function fix(t){
 t.empty=clamp(Math.round(t.empty),0,97);
 t.warn=clamp(Math.round(t.warn),t.empty+1,98);
 t.full=clamp(Math.round(t.full),t.warn+1,100);
 return t;
}
function th(){
 try{
  const v=JSON.parse(localStorage.getItem(TH_KEY))||{}, t={empty:+v.empty,warn:+v.warn,full:+v.full};
  if(!isFinite(t.empty)||!isFinite(t.warn)||!isFinite(t.full))return{...DEF};
  return fix(t);
 }catch(e){return{...DEF}}
}
const saveTh=t=>{try{localStorage.setItem(TH_KEY,JSON.stringify(t))}catch(e){}};

/* ---------- direct LAN link (optional, much faster) ----------
   The sensor also answers on your network at http://binbuddy.local/live with
   CORS open: {"cm":37.4,"ok":true}. When that responds, its reading is folded
   into the row a few times a second and Supabase is left to carry only the
   name, the calibrated bin height and the Calibrate button.
   Set BB_CONFIG.local (js/config.js) to the sensor's IP if .local doesn't resolve.
   A page served over https can't call http:// on the LAN (mixed content), so this
   path needs the app opened at http://localhost or from a file. */
const LOCAL_FRESH_MS=2000;
let localBase='', localCm=null, localT=0, probing=false, probedAt=0, holdPaint=0;
let polling=false, localFails=0;

/* ---------- sensor device controls (light, buzzer) ----------
   These talk to the ESP32 itself: /light, /beep, /search, /tunes (see the sketch).
   They only work while the direct link is up, i.e. the page opened over http.
   The chosen sounds are also kept in this browser, so they survive a wiped chip. */
const TUNE_KEY='bb3:dev:tunes';
const DEV={s:['Off','Sonar','Heartbeat','Rising'],c:['Off','Victory','Ding','Trill'],p:['Sonar','Reply','Sweep','Victory']};
/* The sensor's own http:// address, for networks where binbuddy.local doesn't
   resolve. Kept in this browser only. */
const ADDR_KEY='bb3:dev:addr';
const SECURE=location.protocol==='https:';   // an https page can't talk to http:// on the LAN
let addrDraft=null, addrErr='';
function savedAddr(){try{return localStorage.getItem(ADDR_KEY)||''}catch(e){return''}}
function normAddr(v){
 let s=String(v||'').trim();
 if(!s)return'';
 if(!/^https?:\/\//i.test(s))s='http://'+s;
 if(/^https:/i.test(s)||!/^http:\/\/[^\s/]+/i.test(s))return'';   // the sensor only speaks http
 return s.replace(/\/+$/,'');
}
async function connectAddr(v){
 try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur()}catch(e){}   // release the paint hold
 const a=normAddr(v);
 if(!a){addrErr='Use an address like http://192.168.1.50';paint();return}
 addrErr='';addrDraft=a;
 const j=await getJSON(a+'/live',2500);
 if(!j||typeof j.cm!=='number'){addrErr='No answer from '+a+' — copy the ip from the sensor’s serial monitor.';paint();return}
 try{localStorage.setItem(ADDR_KEY,a)}catch(e){}
 localBase=a;probedAt=Date.now();addrDraft=null;addrErr='';pollLocal();
}
let dev={light:0,beep:0,f:0,s:1,c:1,p:1,up:0}, emptySentAt=0, prefsPushed=false;
function devPrefs(){
 try{
  const v=JSON.parse(localStorage.getItem(TUNE_KEY));
  if(!v)return null;
  return{s:clamp(+(v.s||0),0,3),c:clamp(+(v.c||0),0,3),p:clamp(+(v.p||0),0,3)};
 }catch(e){return null}
}
function saveDev(){
 try{localStorage.setItem(TUNE_KEY,JSON.stringify({s:dev.s,c:dev.c,p:dev.p}))}catch(e){}
}
const preDev=devPrefs();
if(preDev){dev.s=preDev.s;dev.c=preDev.c;dev.p=preDev.p}
function devUrl(path,q){return localBase?localBase+path+(q?'?'+q:''):''}
async function devCmd(path,q){
 if(!localBase)return null;
 return getJSON(devUrl(path,q),2500);
}
function syncEmpty(){   // keep the beeper's bin height current; calibration can change it
 if(!localBase||!row||row.empty_cm==null||Date.now()-emptySentAt<15000)return;
 emptySentAt=Date.now();
 devCmd('/beep','on='+(dev.beep?1:0)+'&empty='+Math.round(row.empty_cm));
}
const freshCm=()=>localCm!=null&&Date.now()-localT<LOCAL_FRESH_MS?localCm:null;
function pctOf(cm){
 if(cm==null||!row||row.empty_cm==null)return null;
 return clamp(Math.round(((row.empty_cm-cm)/row.empty_cm)*100),0,100);
}
async function getJSON(url,ms){
 const c=new AbortController(), timer=setTimeout(()=>c.abort(),ms);
 try{const r=await fetch(url,{cache:'no-store',signal:c.signal});return r.ok?await r.json():null}
 catch(e){return null}
 finally{clearTimeout(timer)}
}
function localBases(){
 const u=(typeof BB_CONFIG!=='undefined'&&BB_CONFIG&&BB_CONFIG.local)?String(BB_CONFIG.local).replace(/\/+$/,''):'';
 const out=[];
 for(const b of [savedAddr(),u,'http://binbuddy.local']){const n=normAddr(b);if(n&&!out.includes(n))out.push(n)}
 return out;
}
async function probeLocal(){
 if(localBase||probing||!box())return;
 probing=true;
 try{
  for(const b of localBases()){
   const j=await getJSON(b+'/live',5000);   // first contact can be slow (mDNS + a busy sensor)
   if(j&&typeof j.cm==='number'){localBase=b;probedAt=Date.now();pollLocal();return}
  }
 }finally{probing=false;probedAt=Date.now()}
}
async function pollLocal(){
 if(!localBase||polling)return;   // one request in flight: the sensor handles them one at a time
 polling=true;
 let j=null;
 try{j=await getJSON(localBase+'/live',3000)}finally{polling=false}
 if(!j||typeof j.cm!=='number'){
  if(++localFails<3)return;                                        // one slow read isn't a dead sensor
  localFails=0;localBase='';localCm=null;probedAt=Date.now()-5000;  // gone: back to the cloud, look again soon
  return;
 }
 localFails=0;
 localCm=j.cm>=0?j.cm:null; localT=Date.now();
 dev={light:+j.light||0,beep:+j.beep||0,f:+j.f||0,
      s:j.s!=null?+j.s:dev.s,c:j.c!=null?+j.c:dev.c,p:j.p!=null?+j.p:dev.p,up:+j.up||0};
 if(!prefsPushed&&preDev){                 // first contact: restore this browser's choices
  prefsPushed=true;
  devCmd('/tunes','s='+preDev.s+'&c='+preDev.c+'&p='+preDev.p);
 }
 syncEmpty();
 const el=box();
 if(!row||!el||Date.now()<holdPaint)return;   // don't rebuild while a control is in use
 row={...row,distance_cm:localCm,fill_pct:pctOf(localCm),updated_at:new Date().toISOString()};
 paint();
}
document.addEventListener('pointerdown',e=>{const b=box();if(b&&e.target&&b.contains(e.target))holdPaint=Date.now()+800},true);

/* ---------- state ---------- */
function stateOf(r,t){
 if(!r)return{k:'off',c:C.off,label:'No sensor'};
 const age=r.updated_at?Date.now()-Date.parse(r.updated_at):1e9;
 if(age>STALE_MS)return{k:'off',c:C.off,label:'No signal'};
 if(r.calibrating)return{k:'cal',c:C.cal,label:'Calibrating…'};
 if(r.fill_pct==null)return{k:'raw',c:C.off,label:'Needs calibration'};
 const p=r.fill_pct;
 if(p>=t.full)return{k:'full',c:C.full,label:'Full'};
 if(p>=t.warn)return{k:'warn',c:C.warn,label:'Getting full'};
 if(p<=t.empty)return{k:'empty',c:C.empty,label:'Empty'};
 return{k:'filling',c:C.filling,label:'Filling up'};
}
const legend=t=>`<span><i class="d" style="background:${C.empty}"></i>Empty ≤ ${t.empty}%</span>`
 +`<span><i class="d" style="background:${C.warn}"></i>Getting full ≥ ${t.warn}%</span>`
 +`<span><i class="d" style="background:${C.full}"></i>Full ≥ ${t.full}%</span>`;

/* ---------- draw ---------- */
function can(r,s,pct,t){
 const fillY=yOf(pct), fillH=+(CAN_H*pct/100).toFixed(1);
 return `<svg viewBox="0 0 150 180" class="tc" aria-hidden="true">
  <defs>
   <clipPath id="tcClip"><path d="M32 56h80l-7 98a11 11 0 0 1-11 10H50a11 11 0 0 1-11-10z"/></clipPath>
   <pattern id="tcTex" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(18)">
    <line x1="0" y1="0" x2="0" y2="14" stroke="#000" stroke-opacity=".12" stroke-width="6"/></pattern>
  </defs>
  <rect x="62" y="29" width="20" height="12" rx="5" class="tc-lid"/>
  <rect x="26" y="40" width="92" height="16" rx="8" class="tc-lid"/>
  <path d="M32 56h80l-7 98a11 11 0 0 1-11 10H50a11 11 0 0 1-11-10z" class="tc-body"/>
  <g clip-path="url(#tcClip)">
   <rect class="tc-fill" x="32" y="${fillY}" width="80" height="${fillH}" style="fill:${s.c}"/>
   <rect class="tc-fill-tex" x="32" y="${fillY}" width="80" height="${fillH}"/>
  </g>
  <line class="tc-mk m-empty" x1="32" x2="112" y1="${yOf(t.empty)}" y2="${yOf(t.empty)}"/>
  <line class="tc-mk m-warn" x1="32" x2="112" y1="${yOf(t.warn)}" y2="${yOf(t.warn)}"/>
  <line class="tc-mk m-full" x1="32" x2="112" y1="${yOf(t.full)}" y2="${yOf(t.full)}"/>
 </svg>`;
}
function paint(){
 const el=box(); if(!el)return;
 if(document.activeElement&&el.contains(document.activeElement)&&document.activeElement.matches('input[type=text]'))return;   // don't wipe the address while it's being typed
 if(!row){
  if(noTable){el.hidden=false;el.innerHTML=`<div class="note bad">Live fullness isn’t set up yet. Run <b>supabase/schema_patch_9.sql</b> in the Supabase SQL editor, then reload.</div>`;return}
  if(fail){el.hidden=false;el.innerHTML=`<div class="note bad">${esc(fail)}</div>`;return}
  if(isAdmin()){el.hidden=false;el.innerHTML=`<div class="card"><p class="msg" style="margin:0">No sensor yet. Add one row to <b>bin_sensors</b> in Supabase (name + device_key) and it shows up here.</p></div>`;return}
  el.hidden=true;return;
 }
 const t=th(), s=stateOf(row,t), pct=row.fill_pct==null?0:clamp(row.fill_pct,0,100);
 const depth=(row.empty_cm!=null&&row.distance_cm!=null)?Math.max(0,Math.round(row.empty_cm-row.distance_cm)):null;
 const info=row.calibrating?'Waiting for the next reading (about half a second)…'
  :row.fill_pct==null?'Tap Calibrate with the can empty.'
  :`${depth!=null?depth+' cm of trash · ':''}${row.empty_cm!=null?Math.round(row.empty_cm)+' cm bin · ':''}${ago(row.updated_at)}`;
 el.hidden=false;
 el.innerHTML=`<div class="card live-panel">
  <div class="live-head"><div><b>Trash can</b><small>${esc(row.name||'Sensor')}</small></div>
   <span class="live-chip" style="background:${s.c}22;color:${s.c}">${esc(s.label)}</span></div>
  <div class="live-hero">${can(row,s,pct,t)}
   <div class="live-num"><b style="color:${s.c}">${row.fill_pct==null?'—':pct}</b><span>% full</span><p class="msg">${esc(info)}</p></div></div>
  <div class="live-legend">${legend(t)}</div>
  <div class="live-marks">
   <label class="mk k-empty"><span>Empty below</span><b>${t.empty}%</b><input type="range" min="0" max="100" step="1" value="${t.empty}" data-k="empty" aria-label="Empty below percent"></label>
   <label class="mk k-warn"><span>Getting full at</span><b>${t.warn}%</b><input type="range" min="0" max="100" step="1" value="${t.warn}" data-k="warn" aria-label="Getting full at percent"></label>
   <label class="mk k-full"><span>Full at</span><b>${t.full}%</b><input type="range" min="0" max="100" step="1" value="${t.full}" data-k="full" aria-label="Full at percent"></label>
  </div>
  <button class="btn sun" data-cal="${row.id}" data-on="${row.calibrating?'0':'1'}">${row.calibrating?'Cancel calibration':'Calibrate'}</button>
  <p class="msg" style="text-align:center;margin-top:8px">${row.calibrating?'Calibration waiting: hold the sensor at the top of the empty can.':'Empty the can, hold the sensor at the top of it, then tap Calibrate.'}</p>
  ${devBlock()}
 </div>`;
 el.querySelectorAll('input[type=range]').forEach(inp=>{
  inp.addEventListener('input',()=>{
   const t2=th(); t2[inp.dataset.k]=+inp.value; const nt=fix(t2); saveTh(nt);
   el.querySelectorAll('input[type=range]').forEach(i=>{i.value=nt[i.dataset.k];i.closest('.mk').querySelector('b').textContent=nt[i.dataset.k]+'%'});
   ['empty','warn','full'].forEach((k,i)=>{const l=el.querySelector('.m-'+k);if(l){l.setAttribute('y1',yOf(nt[k]));l.setAttribute('y2',yOf(nt[k]))}});
   el.querySelector('.live-legend').innerHTML=legend(nt);
  });
  inp.addEventListener('change',()=>paint());
 });
 el.querySelector('[data-cal]').onclick=function(){calibrate(+this.dataset.cal,this.dataset.on==='1')};
 const dv=el.querySelector('.dev');
 if(dv){
  const ai=dv.querySelector('.dev-addr input');
  if(ai){
   ai.addEventListener('input',()=>{addrDraft=ai.value});
   ai.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();connectAddr(ai.value)}});
   const ab=dv.querySelector('[data-dev="addr"]');
   if(ab)ab.addEventListener('click',()=>connectAddr(ai.value));
  }
 }
 if(dv&&localBase){
  dv.querySelectorAll('[data-dev]').forEach(node=>{
   const k=node.dataset.dev;
   if(k==='addr')return;
   if(node.tagName==='SELECT'){
    node.addEventListener('change',async()=>{
     dev[k]=clamp(+node.value,0,3); saveDev();
     await devCmd('/tunes','s='+dev.s+'&c='+dev.c+'&p='+dev.p);
    });
    return;
   }
   node.addEventListener('click',async()=>{
    if(k==='light'){dev.light=dev.light?0:1;await devCmd('/light','on='+dev.light)}
    else if(k==='beep'){
     dev.beep=dev.beep?0:1;
     emptySentAt=Date.now();
     await devCmd('/beep','on='+dev.beep+(row&&row.empty_cm!=null?'&empty='+Math.round(row.empty_cm):''));
    }
    else if(k==='find'){dev.f=dev.f?0:1;await devCmd('/search','on='+dev.f)}
    paint();
   });
  });
 }
}

/* device card: light switch, beeper mode, find-box button, three sound pickers */
function devBlock(){
 const on=!!localBase;
 const opt=(slot,sel)=>DEV[slot].map((n,i)=>`<option value="${i}"${i===sel?' selected':''}>${n}</option>`).join('');
 const off=on?'':`<p class="msg">${SECURE
   ?'This page is loaded over <b>https</b>, so the browser won’t let it call the sensor’s <b>http://</b> address on your Wi-Fi. Two ways to use these controls: join the sensor’s own <b>BinBuddy</b> Wi-Fi hotspot and open <b>http://192.168.4.1</b> (no computer needed), or open BinBuddy from a local <b>http://</b> address.'
   :'The sensor hasn’t answered yet. Check it is on the same Wi-Fi, then paste the address from its serial monitor (the <b>ip 192.168.1.50</b> part).'}</p>
  ${SECURE?'':`<div class="dev-addr">
   <input type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="http://192.168.1.50" value="${esc(addrDraft!=null?addrDraft:savedAddr())}" aria-label="Sensor address">
   <button class="btn out sm" data-dev="addr">Connect</button></div>`}
  ${addrErr?`<p class="msg" style="color:#e5484d">${esc(addrErr)}</p>`:''}`;
 return `<div class="dev">
  <div class="dev-head"><b>Sensor device</b><small>${on?'Direct Wi-Fi':(SECURE?'Blocked by https':'Not reachable')}</small></div>
  ${off}
  <div class="dev-row">
   <button class="btn out sm${dev.light?' on':''}" data-dev="light"${on?'':' disabled'}>${dev.light?'Light on':'Light off'}</button>
   <button class="btn out sm${dev.beep?' on':''}" data-dev="beep"${on?'':' disabled'}>Beep mode ${dev.beep?'on':'off'}</button>
   <button class="btn out sm${dev.f?' on':''}" data-dev="find"${on?'':' disabled'}>${dev.f?'Stop find':'Find box'}</button>
  </div>
  <label class="dev-sel"><span>Searching sound</span><select data-dev="s"${on?'':' disabled'}>${opt('s',dev.s)}</select></label>
  <label class="dev-sel"><span>Connected sound</span><select data-dev="c"${on?'':' disabled'}>${opt('c',dev.c)}</select></label>
  <label class="dev-sel"><span>Find-box sound</span><select data-dev="p"${on?'':' disabled'}>${opt('p',dev.p)}</select></label>
  <p class="msg">Sounds and beep mode are saved on the sensor.</p>
 </div>`;
}

/* ---------- data ---------- */
async function load(){
 if(loading||!sb||noTable)return;
 if(!box())return;
 loading=true;
 try{
  const {data,error}=await sb.from('bin_sensors')
   .select('id,name,empty_cm,distance_cm,fill_pct,full_pct,calibrating,updated_at')
   .order('name');
  if(error)throw error;
  row=(data&&data[0])||null;
  if(row&&freshCm()!=null)row={...row,distance_cm:freshCm(),fill_pct:pctOf(freshCm())};
  fail=''; note='';
 }catch(e){
  const m=((e&&e.code)||'')+' '+((e&&e.message)||'');
  row=null;
  if(/42P01|PGRST205|does not exist|schema cache/i.test(m))noTable=true;
  else fail='Couldn’t load the sensor. Check your connection.';
 }finally{loading=false;paint()}
 if(row){
  const z=stateOf(row,th()).k;
  if(zone&&z==='full'&&zone!=='full'){toast('Trash can is full — time to empty it')}
  zone=z;
 }
}
async function calibrate(id,on){
 try{
  const {error}=await sb.rpc('bin_sensor_calibrate',{p_id:id,p_on:on});
  if(error)throw error;
  SFX.ok();
  await load();
 }catch(e){
  const m=(e&&e.message)||'';
  SFX.bad();
  fail(/not_allowed|42501/.test(m)?'Only the admin account can calibrate.':'Couldn’t change calibration. Check your connection.');
  paint();setTimeout(()=>{fail='';paint()},6000);
 }
}
/* ---------- Map / Fullness tabs ---------- */
const view=document.getElementById('v-map');
document.querySelectorAll('#mapSeg button').forEach(b=>b.addEventListener('click',()=>{
 view.dataset.tab=b.dataset.t;
 document.querySelectorAll('#mapSeg button').forEach(x=>x.classList.toggle('on',x===b));
 if(window.BBMap){b.dataset.t==='map'?BBMap.open():BBMap.close()}
 if(b.dataset.t==='full')load();
}));
const visible=()=>{const v=document.getElementById('v-map');return !!v&&v.classList.contains('on')&&!document.hidden};
setInterval(()=>{if(visible())load()},POLL_MS);
setInterval(()=>{
 if(!visible())return;
 if(localBase)return pollLocal();
 if(Date.now()-probedAt>8000)probeLocal();
},LOCAL_MS);
document.querySelectorAll('nav button[data-v=map],[data-go=map]').forEach(b=>b.addEventListener('click',()=>setTimeout(load,80)));
return{load,refresh:load};
})();
