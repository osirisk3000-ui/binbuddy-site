/* BinBuddy v21: live bin fullness.
   An ESP32 + HC-SR04 posts distance readings to Supabase (bin_sensor_report in
   supabase/schema_patch_9.sql). This panel shows each sensor's newest reading as
   "% full" and lets the admin calibrate one: press Calibrate with the sensor over
   an EMPTY can, and the next reading sets that bin's height. */
window.BBLive=(()=>{
const POLL_MS=2500, STALE_MS=20000, RING=213.6; // RING = 2*pi*34
let rows=[], note='', fail='', noTable=false, loading=false;
const box=()=>document.getElementById('liveBins');
const isAdmin=()=>!!(typeof S!=='undefined'&&S&&S.perms&&S.perms.admin);
const stateOf=r=>{
 const age=r.updated_at?Date.now()-Date.parse(r.updated_at):1e9;
 if(age>STALE_MS)return{k:'off',t:'No signal',c:'#5b6573'};
 if(r.calibrating)return{k:'cal',t:'Calibrating…',c:'#3b82f6'};
 if(r.fill_pct==null)return{k:'raw',t:'Needs calibration',c:'#5b6573'};
 if(r.fill_pct>=r.full_pct)return{k:'full',t:'Full · swap the bag',c:'#e5484d'};
 if(r.fill_pct>=Math.round(r.full_pct*.6))return{k:'mid',t:'Filling up',c:'#ffc533'};
 return{k:'ok',t:'Plenty of room',c:'#17a574'};
};
const ago=t=>{if(!t)return'never';const s=Math.max(0,Math.round((Date.now()-Date.parse(t))/1000));return s<3?'just now':s+'s ago'};
function card(r){
 const s=stateOf(r), pct=r.fill_pct==null?0:Math.max(0,Math.min(100,r.fill_pct));
 const depth=(r.empty_cm!=null&&r.distance_cm!=null)?Math.max(0,Math.round(r.empty_cm-r.distance_cm)):null;
 const sub=r.calibrating?'Waiting for the next reading (about 3 s).'
  :r.fill_pct==null?'Calibrate with the can empty to start measuring.'
  :pct+'% full'+(depth!=null?' · '+depth+' cm of trash':'');
 return `<div class="live-card">
  <div class="live-gauge" role="img" aria-label="${esc(r.name)}: ${r.fill_pct==null?'not calibrated':pct+'% full'}">
   <svg viewBox="0 0 84 84" aria-hidden="true"><circle class="gt" cx="42" cy="42" r="34"/><circle class="gv" cx="42" cy="42" r="34" style="stroke:${s.c};stroke-dasharray:${(pct/100*RING).toFixed(1)} ${RING}"/></svg>
   <b>${r.fill_pct==null?'—':pct+'%'}</b></div>
  <div class="grow"><b>${esc(r.name)}</b>
   <div class="msg" style="margin-top:2px">${esc(sub)}</div>
   <span class="live-chip" style="background:${s.c}22;color:${s.c}">${esc(s.t)}</span>
   <span class="msg" style="margin-left:6px">${esc(ago(r.updated_at))}</span></div>
  ${isAdmin()?`<button class="btn out sm" data-cal="${r.id}" data-on="${r.calibrating?'0':'1'}" style="flex:none;padding:8px 14px">${r.calibrating?'Cancel':'Calibrate'}</button>`:''}
 </div>`;
}
function paint(){
 const el=box(); if(!el)return;
 if(!rows.length){
  if(noTable){el.hidden=false;el.innerHTML=`<div class="note bad">Live bins aren’t set up yet. Run <b>supabase/schema_patch_9.sql</b> in the Supabase SQL editor, then reload.</div>`;return}
  if(fail){el.hidden=false;el.innerHTML=`<div class="note bad">${esc(fail)}</div>`;return}
  if(isAdmin()){el.hidden=false;el.innerHTML=`<div class="card"><p class="msg" style="margin:0">No sensors yet. Add one in Supabase (<b>bin_sensors</b>) and it shows up here with its fill level.</p></div>`;return}
  el.hidden=true;return}
 el.hidden=false;
 el.innerHTML=`<h2 style="font-size:16px;margin:14px 0 8px">Live bins <span class="msg" style="font-weight:400">esp32 · updates every 3 s</span></h2>`
  +rows.map(card).join('')
  +(note?`<div class="note ok">${esc(note)}</div>`:'')
  +(fail?`<div class="note bad">${esc(fail)}</div>`:'');
 el.querySelectorAll('[data-cal]').forEach(b=>b.onclick=()=>calibrate(+b.dataset.cal,b.dataset.on==='1'));
}
async function load(){
 if(loading||!sb||noTable)return;
 const el=box(); if(!el)return;
 loading=true;
 try{
  const {data,error}=await sb.from('bin_sensors')
   .select('id,name,empty_cm,distance_cm,fill_pct,full_pct,calibrating,calibrated_at,updated_at')
   .order('name');
  if(error)throw error;
  rows=data||[]; fail='';
 }catch(e){
  const m=(e&&(e.code||'')+' '+(e&&e.message||''))||'';
  rows=[];
  if(/42P01|PGRST205|does not exist|schema cache/i.test(m))noTable=true;
  else fail='Couldn’t load live bins. Check your connection.';
 }finally{loading=false;paint()}
}
async function calibrate(id,on){
 try{
  const {error}=await sb.rpc('bin_sensor_calibrate',{p_id:id,p_on:on});
  if(error)throw error;
  SFX.ok();
  if(on){note='Hold the sensor at the top of the empty can. The next reading (about 3 s) sets the bin height.';setTimeout(()=>{note='';paint()},9000)}
  else note='';
  await load();
 }catch(e){
  const m=(e&&e.message)||'';
  SFX.bad();
  fail(/not_allowed|42501/.test(m)?'Only the admin account can calibrate a bin.':'Couldn’t change calibration. Check your connection.');
  paint();setTimeout(()=>{fail='';paint()},6000);
 }
}
const visible=()=>{const v=document.getElementById('v-map');return !!v&&v.classList.contains('on')&&!document.hidden};
setInterval(()=>{if(visible())load()},POLL_MS);
document.querySelectorAll('nav button[data-v=map],[data-go=map]').forEach(b=>b.addEventListener('click',()=>setTimeout(load,80)));
return{load,refresh:load};
})();
