/* BinBuddy QR verification.
   Each bin gets a unique QR token. Points require a fresh QR scan plus a nearby GPS fix.
   GPS is a deterrent, not cryptographic proof: device location can be spoofed. */
window.BBQR=(()=>{
const CODE=/[?&]nfc=([a-f0-9]{32})/i,RAW=/^[a-f0-9]{32}$/i;
const baseUrl=()=>location.origin+location.pathname.replace(/index\.html$/,'');
const tagUrl=c=>baseUrl()+'?nfc='+c;
const hex=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('');
function checkinErr(e){const m=(e&&e.message)||'';if(e&&e.code===1)return'Allow location access to verify that you are near the bin.';if(e&&e.code===2)return'Could not get a location fix. Try again outdoors.';if(e&&e.code===3)return'Location took too long. Try again.';
 if(/unknown_tag/.test(m))return'That QR code is not registered to a campus bin.';
 if(/too_far|outside_radius/.test(m))return'You appear to be too far from that bin. Stand nearby and try again.';
 if(/poor_accuracy/.test(m))return'Your location is not accurate enough yet. Try again outdoors.';
 if(/rate_limited/.test(m))return'Too many check-ins. Wait a moment and try again.';
 if(/not_authenticated/.test(m))return'You were signed out. Please log in again.';
 if(/find the function|PGRST202/.test(m+(e.code||'')))return'QR verification needs the latest BinBuddy database update.';
 return'Could not verify this QR code. Check your connection and try again.'}
function getPosition(){return new Promise((resolve,reject)=>{
 if(!navigator.geolocation)return reject(new Error('location unavailable'));
 navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),e=>reject(e),{enableHighAccuracy:true,timeout:15000,maximumAge:0})
})}
async function checkin(code){
 const c=await getPosition();
 if(c.accuracy>75)throw new Error('poor_accuracy');
 const {data,error}=await sb.rpc('nfc_checkin',{p_code:code,p_lat:c.latitude,p_lng:c.longitude,p_accuracy:c.accuracy});
 if(error)throw error;return data
}
let verifyState=null;
function finish(ok){if(!verifyState)return;const s=verifyState;verifyState=null;stopQr();$('mQrVerify').classList.remove('on');s.res(ok)}
function verify(){return new Promise(res=>{
 if(verifyState)finish(false);verifyState={res};$('nfMsg').textContent='';
 $('nfT').textContent='Verify at the bin';$('nfD').textContent='Scan the QR label attached to the bin. BinBuddy will check that your phone is nearby before awarding points.';
 $('nfRing').classList.remove('busy');$('nfRetry').hidden=true;$('nfDone').hidden=true;$('nfQr').textContent='Scan bin QR code';$('nfQr').className='btn sun';$('mQrVerify').classList.add('on');
})}
let qrStream=null,qrRun=0;
function stopQr(){qrRun++;if(qrStream){qrStream.getTracks().forEach(t=>t.stop());qrStream=null}const v=$('qrVid');if(v)v.srcObject=null;$('mQr').classList.remove('on')}
function scanQr(){return new Promise(async res=>{
 const my=++qrRun;$('qrMsg').textContent='Starting camera…';$('mQr').classList.add('on');
 const done=v=>{if(qrRun===my)stopQr();res(v)};$('qrCancel').onclick=()=>done(null);
 let det=null;try{det=new BarcodeDetector({formats:['qr_code']})}catch(e){}
 const zx=window.ZXingWASM&&ZXingWASM.readBarcodes;
 if(!det&&!zx){$('qrMsg').textContent='QR scanner is still loading. Check your connection and try again.';return}
 try{qrStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280}}})}
 catch(e){$('qrMsg').textContent='Camera is blocked. Allow camera access and try again.';return}
 if(qrRun!==my){qrStream.getTracks().forEach(t=>t.stop());qrStream=null;return}
 const v=$('qrVid');v.srcObject=qrStream;try{await v.play()}catch(e){}
 $('qrMsg').textContent='Point your camera at the QR label on the bin.';
 const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});let k=0;
 while(qrRun===my&&$('mQr').classList.contains('on')){
  try{if(v.videoWidth){let t=null;if(det){const r=await det.detect(v);if(r.length)t=r[0].rawValue}
   else{const f=Math.min(1,720/v.videoWidth);cv.width=Math.round(v.videoWidth*f);cv.height=Math.round(v.videoHeight*f);cx.drawImage(v,0,0,cv.width,cv.height);
    const r=await ZXingWASM.readBarcodes(cx.getImageData(0,0,cv.width,cv.height),{formats:['QRCode'],tryHarder:(++k%3===0),tryInvert:true,maxNumberOfSymbols:1});if(r.length)t=r[0].text}
   if(t){const m=t.match(CODE)||(RAW.test(t.trim())?[0,t.trim()]:null);if(m){if(navigator.vibrate)navigator.vibrate(50);return done(m[1].toLowerCase())}
    $('qrMsg').textContent='That is not a BinBuddy QR code.'}}}catch(e){}
  await new Promise(r=>setTimeout(r,120))}
 if(qrRun===my)stopQr();res(null)
})}
$('nfQr').onclick=async()=>{if(!verifyState)return;const c=await scanQr();if(!c||!verifyState)return;
 $('nfT').textContent='Checking location…';$('nfD').textContent='Confirming that you are close to this bin.';$('nfMsg').textContent='';$('nfRing').classList.add('busy');
 try{const d=await checkin(c);if(!verifyState)return;$('nfRing').classList.remove('busy');$('nfT').textContent='Verified ✓';$('nfD').textContent=(d.bin_name||'Bin')+' · '+(d.category||'')+' bin. Adding your points…';SFX.ok();setTimeout(()=>finish(true),650)}
 catch(e){if(!verifyState)return;$('nfRing').classList.remove('busy');$('nfMsg').textContent=checkinErr(e);$('nfT').textContent='Could not verify';$('nfD').textContent='Check the message below, then scan the code again.';$('nfQr').textContent='Scan again';SFX.bad()}
};
$('nfCancel').onclick=()=>finish(false);$('qrCancel').onclick=()=>stopQr();
document.querySelectorAll('#mQrVerify').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)finish(false)}));
function qrSvg(text){const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount(),m=2;let d='';
 for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+=`M${c+m} ${r+m}h1v1h-1z`;
 return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+m*2} ${n+m*2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}
let lastBin={};
function showQr(code){if(typeof qrcode==='undefined'){toast('QR maker is still loading. Try again in a moment.');return}
 const svg=qrSvg(tagUrl(code));$('qsBox').innerHTML=svg;$('qsCap').textContent=(lastBin.name||'Bin')+' · '+(lastBin.category||'')+' bin';$('mQrShow').classList.add('on');
 $('qsPrint').onclick=()=>{$('qrPrint').innerHTML=`<h1>BinBuddy · Scan to verify</h1>${svg}<p><b>${esc(lastBin.name||'Bin')}</b> · ${esc(lastBin.category||'')} bin</p><p>Open BinBuddy → Scan an item → Add to bin → Scan this QR</p>`;window.print()}}
let tagBin=null;
async function adminTags(binId){tagBin=binId;$('mQrAdmin').classList.add('on');await renderTags()}
async function renderTags(){const box=$('ntBody');box.innerHTML='<p class="msg">Loading…</p>';
 try{const{data,error}=await sb.rpc('admin_list_nfc_tags',{p_bin_id:tagBin});if(error)throw error;lastBin=data.bin||{};const T=data.tags||[];
  box.innerHTML=`<p class="msg">Each code belongs to this bin. Print it and attach it physically to the can.</p>${T.length?T.map(t=>`<div class="li"><div class="grow"><b>QR code · …${esc(t.tail)}</b><br><small>${t.uses} verified scan${t.uses===1?'':'s'} · added ${new Date(t.created_at).toLocaleDateString()}</small></div><button class="btn out sm" data-qr="${esc(t.code)}">View / print</button><button class="btn danger sm" data-del="${t.id}">Remove</button></div>`).join(''):'<p class="msg">No QR code yet. Create one below.</p>'}
  <button class="btn sun" id="ntQrOnly" style="margin-top:12px">Generate QR code</button><p class="msg" id="ntMsg"></p>`;
  box.querySelectorAll('[data-del]').forEach(x=>x.onclick=async()=>{if(!confirm('Remove this QR code?'))return;try{const{error}=await sb.rpc('admin_delete_nfc_tag',{p_id:+x.dataset.del});if(error)throw error;await renderTags()}catch(e){toast('Could not remove QR code.')}})
  box.querySelectorAll('[data-qr]').forEach(x=>x.onclick=()=>showQr(x.dataset.qr));
  $('ntQrOnly').onclick=async()=>{const code=hex();try{const{error}=await sb.rpc('admin_register_nfc_tag',{p_bin_id:tagBin,p_code:code});if(error)throw error;await renderTags();showQr(code)}catch(e){$('ntMsg').textContent=checkinErr(e);}}
 }catch(e){box.innerHTML=`<p class="msg">${esc(checkinErr(e))}</p>`}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-qr-admin]');if(b){e.preventDefault();adminTags(+b.dataset.qrAdmin)}});
async function adminInit(){const sw=$('swQr');if(!sw)return;
 try{const{data,error}=await sb.rpc('nfc_config');if(error)throw error;sw.classList.toggle('on',!!data.required);sw.setAttribute('aria-checked',!!data.required);
  sw.onclick=async()=>{const want=!sw.classList.contains('on');sw.disabled=true;try{const{error}=await sb.rpc('admin_set_require_nfc',{p_on:want});if(error)throw error;sw.classList.toggle('on',want);sw.setAttribute('aria-checked',want);toast(want?'QR + location verification is on':'QR + location verification is off')}catch(e){toast('Could not update verification settings')}finally{sw.disabled=false}}
 }catch(e){$('qrAdmMsg').textContent='Run the BinBuddy QR + GPS database update to enable verification.'}}
const api={verify,adminInit,adminTags};
return api})();
