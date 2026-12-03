/* BinBuddy fullness: live sensor data for the map (Fullness mode), the fullness list, and the admin tools
   (calibrate, levels, device key). Data comes from the bin_fullness() database function; the app asks again every 10 seconds. */
window.BBFill=(()=>{
const ST={empty:{n:'Empty',c:'#64748b'},normal:{n:'Normal',c:'#17a574'},warn:{n:'Getting full',c:'#f59e0b'},full:{n:'Full',c:'#ef4444'},off:{n:'Offline',c:'#6b7280'}};
const STALE=15*60*1000,TABS=[['all','All'],['full','Needs emptying'],['warn','Getting full'],['normal','Normal'],['empty','Empty'],['off','Offline']];
let sensors=[],byBin=new Map(),byId=new Map(),skew=0,tmr=0,loaded=false,err='',tab='all',sortK='fullest',spark={},adm=null;
const nowMs=()=>Date.now()+skew;
const name=id=>{const b=window.BBMap&&BBMap.bins().find(x=>x.id===id);return b?b.n:'Trash can'};
const typeOf=id=>{const b=window.BBMap&&BBMap.bins().find(x=>x.id===id);return b?b.t:''};
function stateOf(s){if(!s||s.pct==null||!s.seen||nowMs()-new Date(s.seen).getTime()>STALE)return'off';return s.pct>=s.f?'full':s.pct>=s.w?'warn':s.pct<=s.e?'empty':'normal'}
function ago(t){if(!t)return'never';const m=Math.max(0,Math.round((nowMs()-new Date(t).getTime())/60000));if(m<1)return'just now';if(m<60)return m+' min ago';const h=Math.round(m/60);if(h<48)return h+' h ago';return Math.round(h/24)+' d ago'}
const pctTxt=s=>s&&s.pct!=null?Math.round(s.pct)+'%':'–';
/* ---- what the map needs ---- */
const sOf=id=>byBin.get(id);
const pinColor=id=>ST[stateOf(sOf(id))].c;
const pinLabel=id=>{const s=sOf(id);return stateOf(s)==='off'?'?':String(Math.round(s.pct))};
const isFull=id=>stateOf(sOf(id))==='full';
const anyFull=()=>sensors.some(s=>stateOf(s)==='full');
const pass=id=>{const s=sOf(id);return !!s&&(tab==='all'||stateOf(s)===tab)};
const count=()=>sensors.length;
/* ---- loading ---- */
async function load(){if(!sb)return;
 try{const{data,error}=await sb.rpc('bin_fullness');if(error)throw error;
  skew=data.now?new Date(data.now).getTime()-Date.now():0;sensors=data.sensors||[];byBin=new Map(sensors.map(s=>[s.bin_id,s]));byId=new Map(sensors.map(s=>[s.id,s]));err='';loaded=true}
 catch(e){err=/find the function|PGRST202/.test(((e&&e.message)||'')+((e&&e.code)||''))?'Fullness sensors need the latest database update (schema_patch_9.sql).':'Couldn’t load fullness data.';sensors=[];byBin=new Map();byId=new Map()}
 if(window.BBMap)BBMap.refreshFill();renderPanel();liveUpdate()}
function start(){load();clearInterval(tmr);tmr=setInterval(()=>{if(!document.hidden)load()},10000)}
function stop(){clearInterval(tmr);tmr=0}
/* ---- shared pieces ---- */
function barHtml(s,small){const c=ST[stateOf(s)].c,p=s.pct==null?0:s.pct;return`<div class="fl-bar${small?' sm':''}"><i style="width:${p}%;background:${c}"></i><u style="left:${s.e}%"></u><u style="left:${s.w}%"></u><u style="left:${s.f}%"></u></div>`}
function sparkSvg(pts,c){if(!pts||pts.length<2)return'<small class="msg">Not enough history yet.</small>';
 const W=300,H=46,t0=new Date(pts[0].t).getTime(),t1=new Date(pts[pts.length-1].t).getTime()||t0+1,X=t=>((new Date(t).getTime()-t0)/Math.max(1,t1-t0))*W,Y=p=>H-2-(p/100)*(H-4);
 const d=pts.map((p,i)=>(i?'L':'M')+X(p.t).toFixed(1)+' '+Y(p.pct).toFixed(1)).join('');
 return`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Fullness over the last 24 hours"><path d="${d}L${W} ${H}L0 ${H}Z" fill="${c}" opacity=".18"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`}
async function history(s){const c=spark[s.id];if(c&&Date.now()-c.at<60000)return c.pts;
 try{const{data,error}=await sb.rpc('sensor_history',{p_sensor:s.id,p_hours:24});if(error)throw error;spark[s.id]={at:Date.now(),pts:data||[]};return spark[s.id].pts}catch(e){return null}}
/* ---- map info card ---- */
function infoHtml(b){const s=sOf(b.id),a=adminOn();
 if(!s)return a?`<button class="btn out sm" data-fl-admin="${b.id}" style="margin-top:8px;width:100%">Add fullness sensor</button>`:'';
 const k=stateOf(s),st=ST[k];
 return`<div class="fl"><div class="fl-top"><b class="fl-pct" style="color:${st.c}">${pctTxt(s)}</b><span class="fl-chip" style="--c:${st.c}">${st.n}</span></div>${barHtml(s)}<small class="msg">${k==='off'?'No recent reading · last seen ':'Updated '}${k==='off'?ago(s.seen):ago(s.seen)}</small><div class="fl-spark" id="flSpark" data-sid="${s.id}"></div>${a?`<button class="btn out sm" data-fl-admin="${b.id}" style="margin-top:8px;width:100%">Calibrate and levels</button>`:''}</div>`}
async function bindInfo(b){const s=sOf(b.id),el=$('flSpark');if(!s||!el)return;const pts=await history(s);if(el.isConnected&&pts)el.innerHTML='<small class="msg">Last 24 hours</small>'+sparkSvg(pts,ST[stateOf(s)].c)}
/* ---- Fullness panel under the map ---- */
function counts(){const c={all:sensors.length,full:0,warn:0,normal:0,empty:0,off:0};sensors.forEach(s=>c[stateOf(s)]++);return c}
function sorted(){const me=window.BBMap&&BBMap.me(),bn=window.BBMap?BBMap.bins():[];
 const L=sensors.filter(s=>tab==='all'||stateOf(s)===tab).map(s=>({s,b:bn.find(x=>x.id===s.bin_id)})).filter(o=>o.b&&o.b.area==='outside');
 const pv=o=>o.s.pct==null?-1:o.s.pct;
 const dist=o=>me&&window.BBMap?BBMap.dist(me.lat,me.lng,o.b.lat,o.b.lng):1e12;
 L.sort(sortK==='fullest'?(a,c)=>pv(c)-pv(a):sortK==='emptiest'?(a,c)=>(pv(a)<0?999:pv(a))-(pv(c)<0?999:pv(c)):sortK==='name'?(a,c)=>a.b.n.localeCompare(c.b.n):sortK==='updated'?(a,c)=>new Date(c.s.seen||0)-new Date(a.s.seen||0):(a,c)=>dist(a)-dist(c));
 return L}
function renderPanel(){const p=$('fillPanel');if(!p||p.hidden)return;
 if(err){p.innerHTML=`<p class="msg">${esc(err)}</p>`;return}
 if(!loaded){p.innerHTML='<p class="msg">Loading sensors…</p>';return}
 if(!sensors.length){p.innerHTML=`<div style="text-align:center">${typeof mascot==='function'?mascot(80):''}<p class="msg">No fullness sensors yet.${adminOn()?' Tap a bin on the map, then “Add fullness sensor”.':''}</p></div>`;return}
 const c=counts(),L=sorted();
 p.innerHTML=`<div class="chips" id="fpTabs" role="tablist">${TABS.map(([k,n])=>`<button role="tab" class="chip${k===tab?' on':''}" data-t="${k}" aria-selected="${k===tab}">${n}<span>${c[k]}</span></button>`).join('')}</div>
 <div class="fp-sort"><label for="fpSort">Sort by</label><select id="fpSort"><option value="fullest">Fullest first</option><option value="emptiest">Emptiest first</option><option value="nearest">Nearest to me</option><option value="updated">Recently updated</option><option value="name">Name</option></select></div>
 <div id="fpList">${L.length?L.map(({s,b})=>{const k=stateOf(s),st=ST[k];return`<button class="fr" data-b="${b.id}"><span class="fr-dot" style="background:${st.c}"></span><div class="grow"><b>${esc(b.n)}</b><br><small>${esc(b.t)} · ${st.n} · ${ago(s.seen)}</small>${barHtml(s,true)}</div><b class="fr-pct" style="color:${st.c}">${pctTxt(s)}</b></button>`}).join(''):'<p class="msg">Nothing in this group right now.</p>'}</div>`;
 $('fpSort').value=sortK;$('fpSort').onchange=e=>{sortK=e.target.value;renderPanel()};
 p.querySelectorAll('#fpTabs .chip').forEach(x=>x.onclick=()=>{tab=x.dataset.t;renderPanel();if(window.BBMap)BBMap.refreshFill()});
 p.querySelectorAll('.fr').forEach(x=>x.onclick=()=>{BBMap.select(+x.dataset.b,true);$('mapWrap').scrollIntoView({behavior:'smooth',block:'center'})})}
/* ---- admin: calibrate, levels, device ---- */
const aerr=e=>{const m=((e&&e.message)||'')+((e&&e.code)||'');
 if(/not_allowed|42501/.test(m))return'Only the admin account can do that.';
 if(/find the function|PGRST202/.test(m))return'Run schema_patch_9.sql in Supabase first.';
 if(/no_recent_reading/.test(m))return'No reading in the last 5 minutes. Check the sensor is powered and online, then try again.';
 if(/invalid_calibration/.test(m))return'That doesn’t work: the empty distance must be larger than the full distance.';
 if(/bad_levels/.test(m))return'Levels must go Empty, Getting full, Full with at least 3% between each.';
 if(/sensor_exists/.test(m))return'This bin already has a sensor.';
 return'Something went wrong. Check your connection and try again.'};
const sOfAdm=()=>adm&&byBin.get(adm.bin);
function openAdmin(binId){adm={bin:binId,tab:byBin.has(binId)?'levels':'device',key:null,draft:null};$('mSensor').classList.add('on');renderAdmin()}
function renderAdmin(){const s=sOfAdm(),box=$('snBody');$('snT').textContent=name(adm.bin);
 const tabs=s?[['levels','Levels'],['cal','Calibrate'],['dev','Device']]:[['device','Device']];
 const tb=`<div class="seg" id="snTabs">${tabs.map(([k,n])=>`<button data-k="${k}" class="${(adm.tab===k||(k==='dev'&&adm.tab==='device'))?'on':''}">${n}</button>`).join('')}</div>`;
 let body='';
 if(!s)body=devHtml(null);else if(adm.tab==='levels')body=lvHtml(s);else if(adm.tab==='cal')body=calHtml(s);else body=devHtml(s);
 box.innerHTML=tb+`<div id="snPane">${body}</div><p class="msg" id="snMsg" role="status"></p>`;
 box.querySelectorAll('#snTabs button').forEach(b=>b.onclick=()=>{adm.tab=b.dataset.k;adm.draft=null;renderAdmin()});
 if(!s)bindDev(null);else if(adm.tab==='levels')bindLv(s);else if(adm.tab==='cal')bindCal(s);else bindDev(s)}
const snMsg=t=>{const e=$('snMsg');if(e)e.textContent=t||''};
/* levels: a virtual can with draggable markers */
function lvHtml(s){const d=adm.draft||(adm.draft={e:s.e,w:s.w,f:s.f});
 return`<p class="msg" style="margin-top:0">Drag the markers on the can, or use the + and − buttons, to decide what counts as empty, getting full and full.</p>
 <div class="vc-wrap"><div class="vc" id="vc"><div class="vc-can"><div class="vc-zone z4" id="z4"></div><div class="vc-zone z3" id="z3"></div><div class="vc-zone z2" id="z2"></div><div class="vc-zone z1" id="z1"></div><div class="vc-now" id="vcNow"></div></div>
 <div class="vc-h" id="hf" data-k="f" tabindex="0" role="slider" aria-label="Full level"><span>Full</span></div><div class="vc-h" id="hw" data-k="w" tabindex="0" role="slider" aria-label="Getting full level"><span>Getting full</span></div><div class="vc-h" id="he" data-k="e" tabindex="0" role="slider" aria-label="Empty level"><span>Empty</span></div></div>
 <div class="vc-side">${[['f','Full from',ST.full.c],['w','Getting full from',ST.warn.c],['e','Empty up to',ST.empty.c]].map(([k,n,c])=>`<div class="vc-row"><i style="background:${c}"></i><span>${n}</span><button class="x2" data-st="${k}" data-d="-1" aria-label="Lower ${n}">−</button><b id="v_${k}">${d[k]}%</b><button class="x2" data-st="${k}" data-d="1" aria-label="Raise ${n}">+</button></div>`).join('')}
 <p class="msg" style="margin:8px 0 0">In between is <b style="color:${ST.normal.c}">Normal</b>. Right now: <b id="vcCur" style="color:${ST[stateOf(s)].c}">${pctTxt(s)}</b></p></div></div>
 <label class="vc-all"><input type="checkbox" id="lvAll"> Use these levels for every sensor</label><button class="btn" id="lvSave" style="margin-top:10px">Save levels</button>`}
function paintLv(s){const d=adm.draft;if(!d)return;const set=(id,css)=>{const e=$(id);if(e)Object.assign(e.style,css)};
 set('z1',{bottom:'0',height:d.e+'%'});set('z2',{bottom:d.e+'%',height:(d.w-d.e)+'%'});set('z3',{bottom:d.w+'%',height:(d.f-d.w)+'%'});set('z4',{bottom:d.f+'%',height:(100-d.f)+'%'});
 ['e','w','f'].forEach(k=>{set('h'+k,{bottom:d[k]+'%'});const v=$('v_'+k);if(v)v.textContent=d[k]+'%';const h=$('h'+k);if(h)h.setAttribute('aria-valuenow',d[k])});
 const n=$('vcNow');if(n&&s.pct!=null)n.style.height=s.pct+'%'}
function bindLv(s){paintLv(s);const vc=$('vc');let drag=null;
 const setK=(k,v)=>{const d=adm.draft;v=Math.round(v);if(k==='e')v=Math.max(0,Math.min(v,d.w-3));if(k==='w')v=Math.max(d.e+3,Math.min(v,d.f-3));if(k==='f')v=Math.max(d.w+3,Math.min(v,100));d[k]=v;paintLv(s)};
 vc.querySelectorAll('.vc-h').forEach(h=>{h.onpointerdown=e=>{drag=h.dataset.k;h.setPointerCapture(e.pointerId);e.preventDefault()};
  h.onpointermove=e=>{if(drag!==h.dataset.k)return;const r=vc.querySelector('.vc-can').getBoundingClientRect();setK(drag,100*(1-(e.clientY-r.top)/r.height))};
  h.onpointerup=h.onpointercancel=()=>{drag=null};
  h.onkeydown=e=>{const dl=e.key==='ArrowUp'||e.key==='ArrowRight'?1:e.key==='ArrowDown'||e.key==='ArrowLeft'?-1:0;if(dl){e.preventDefault();setK(h.dataset.k,adm.draft[h.dataset.k]+dl)}}});
 $('snPane').querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>setK(b.dataset.st,adm.draft[b.dataset.st]+ +b.dataset.d));
 $('lvSave').onclick=async()=>{const d=adm.draft;snMsg('Saving…');
  try{const{error}=await sb.rpc('admin_set_sensor_levels',{p_id:s.id,p_empty:d.e,p_warn:d.w,p_full:d.f,p_all:$('lvAll').checked});if(error)throw error;adm.draft=null;await load();snMsg('');toast('Levels saved');SFX.ok();renderAdmin()}
  catch(e){snMsg(aerr(e));SFX.bad()}}}
/* calibrate */
function calHtml(s){const old=s.seen&&nowMs()-new Date(s.seen).getTime()>5*60000;
 return`<div class="cb-live"><span>Live reading</span><b id="cbLive">${s.cm!=null?s.cm+' cm':'–'}</b><small class="msg" id="cbAge">${s.seen?'updated '+ago(s.seen):'no reading yet'}</small></div>
 ${old?'<p class="msg" style="color:var(--sun)">This sensor hasn’t reported in the last few minutes, so calibrating is paused.</p>':''}
 <div class="cb-grid"><div><small>Empty distance</small><b id="cbE">${s.empty_cm} cm</b></div><div><small>Full distance</small><b id="cbF">${s.full_cm} cm</b></div></div>
 <button class="btn" id="cbEmpty">Set as EMPTY now</button><p class="msg" style="margin:6px 2px 12px">Empty the can first. The reading right now becomes 0%. Do this when you move the sensor to a taller or shorter can.</p>
 <button class="btn out" id="cbFull">Set as FULL now</button><p class="msg" style="margin:6px 2px 12px">Fill the can to the line you call full. The reading right now becomes 100%. Skip this to keep the current full distance.</p>
 <details class="cb-manual"><summary>Type the distances instead</summary><div class="stack two"><label class="msg">Empty (cm)<input type="text" inputmode="decimal" id="cbEi" value="${s.empty_cm}"></label><label class="msg">Full (cm)<input type="text" inputmode="decimal" id="cbFi" value="${s.full_cm}"></label></div><button class="btn out sm" id="cbSave" style="width:100%">Save distances</button></details>
 <p class="msg">Everything, including the history graph, re-scales as soon as you save.</p>`}
function bindCal(s){const go=async(point)=>{snMsg('Working…');try{const{error}=await sb.rpc('admin_calibrate_sensor',{p_id:s.id,p_point:point});if(error)throw error;spark={};await load();snMsg('');toast(point==='empty'?'Empty point set':'Full point set');SFX.ok();renderAdmin()}catch(e){snMsg(aerr(e));SFX.bad()}};
 $('cbEmpty').onclick=()=>go('empty');$('cbFull').onclick=()=>go('full');
 $('cbSave').onclick=async()=>{const a=parseFloat(String($('cbEi').value).replace(',','.')),b=parseFloat(String($('cbFi').value).replace(',','.'));snMsg('Saving…');
  try{const{error}=await sb.rpc('admin_set_sensor_calibration',{p_id:s.id,p_empty:a,p_full:b});if(error)throw error;spark={};await load();snMsg('');toast('Distances saved');SFX.ok();renderAdmin()}catch(e){snMsg(aerr(e));SFX.bad()}}}
/* device */
function devHtml(s){
 if(!s)return`<p class="msg" style="margin-top:0">This bin has no sensor yet. Add one to get a secret device key for the ESP32, then paste the key into the sketch.</p><button class="btn sun" id="dvAdd">Add sensor to this bin</button>`+keyHtml();
 const k=stateOf(s);
 return`<div class="cb-live"><span>Status</span><b style="color:${ST[k].c}">${k==='off'?'Offline':'Online'}</b><small class="msg">last reading ${ago(s.seen)}${s.cm!=null?' · '+s.cm+' cm':''}</small></div>${keyHtml()}
 <div class="stack two" style="margin-top:12px"><button class="btn out" id="dvKey">New device key</button><button class="btn danger" id="dvDel">Remove sensor</button></div>
 <p class="msg">A new key stops the old one working, so update the ESP32 sketch after making one.</p>`}
function keyHtml(){if(!adm.key)return'';return`<div class="keybox"><p class="msg" style="margin:0 0 6px"><b>Device key</b> (shown once, copy it now)</p><input type="text" readonly id="dvKeyIn" value="${esc(adm.key)}" aria-label="Device key"><div class="stack two" style="margin-top:8px"><button class="btn out sm" id="dvCopy" style="width:100%">Copy key</button><button class="btn out sm" id="dvCopyLine" style="width:100%">Copy sketch line</button></div></div>`}
function bindDev(s){const cp=async(t)=>{try{await navigator.clipboard.writeText(t);toast('Copied')}catch(e){const i=$('dvKeyIn');if(i){i.select()}}};
 const a=$('dvAdd');if(a)a.onclick=async()=>{snMsg('Creating…');try{const{data,error}=await sb.rpc('admin_create_sensor',{p_bin_id:adm.bin});if(error)throw error;adm.key=data.key;adm.tab='device';await load();SFX.ok();renderAdmin();snMsg('Sensor added. Copy the key, it will not be shown again.')}catch(e){snMsg(aerr(e));SFX.bad()}};
 const k=$('dvKey');if(k)k.onclick=async()=>{if(!confirm('Make a new key? The current one stops working.'))return;try{const{data,error}=await sb.rpc('admin_rotate_sensor_key',{p_id:s.id});if(error)throw error;adm.key=data.key;renderAdmin();snMsg('New key made. Copy it now.')}catch(e){snMsg(aerr(e))}};
 const d=$('dvDel');if(d)d.onclick=async()=>{if(!confirm('Remove this sensor and its history from the bin?'))return;try{const{error}=await sb.rpc('admin_delete_sensor',{p_id:s.id});if(error)throw error;adm.key=null;spark={};await load();toast('Sensor removed');renderAdmin()}catch(e){snMsg(aerr(e))}};
 const c1=$('dvCopy');if(c1)c1.onclick=()=>cp(adm.key);const c2=$('dvCopyLine');if(c2)c2.onclick=()=>cp('const char* DEVICE_KEY = "'+adm.key+'";')}
/* keep open admin screens fresh when new data arrives */
function liveUpdate(){if(!adm||!$('mSensor').classList.contains('on'))return;const s=sOfAdm();if(!s)return;
 const L=$('cbLive');if(L){L.textContent=s.cm!=null?s.cm+' cm':'–';const a=$('cbAge');if(a)a.textContent=s.seen?'updated '+ago(s.seen):'no reading yet'}
 if(adm.tab==='levels'){paintLv(s);const c=$('vcCur');if(c){c.textContent=pctTxt(s);c.style.color=ST[stateOf(s)].c}}}
document.addEventListener('click',e=>{const x=e.target.closest('[data-fl-admin]');if(x){e.preventDefault();openAdmin(+x.dataset.flAdmin)}});
return{start,stop,load,pinColor,pinLabel,isFull,anyFull,pass,count,infoHtml,bindInfo,renderPanel,openAdmin,has:id=>byBin.has(id)}})();
