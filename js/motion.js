/* BinBuddy motion: the "catch" reward after Add to bin, and count-up numbers. Everything is skipped for people who ask their phone for reduced motion. */
window.BBMotion=(()=>{
const reduce=()=>window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function count(el,to,ms){to=+to||0;ms=ms||900;if(el._v===to)return;const from=el._v==null?0:el._v;el._v=to;cancelAnimationFrame(el._r);
 if(reduce()||from===to){el.textContent=to;return}
 const t0=performance.now(),step=t=>{const k=Math.min(1,(t-t0)/ms),e=1-Math.pow(1-k,3);el.textContent=Math.round(from+(to-from)*e);if(k<1)el._r=requestAnimationFrame(step)};el._r=requestAnimationFrame(step)}
function reward(o,done){
 if(reduce()){done();return}
 const old=document.getElementById('reward');if(old)old.remove();
 const el=document.createElement('div');el.id='reward';el.className='rw';el.setAttribute('role','status');
 const m=MATS[o.m]||{c:'#fff',bin:''};
 el.innerHTML=`<div class="rw-stage"><div class="rw-item" style="background:${m.c}">${(window.ART&&ART[o.m])||''}</div><div class="rw-can">${mascot(150)}</div><div class="rw-pts" aria-label="plus ${o.pts} points">+<span id="rwN">0</span></div><div class="rw-label">${esc(o.item)} to the ${esc(m.bin)} bin</div>${o.levelUp?`<div class="rw-lvl">Level ${o.level}!</div>`:''}<div class="rw-fx"></div></div>${o.levelUp?'<div class="rw-cfw"></div>':''}`;
 document.body.appendChild(el);
 const fx=el.querySelector('.rw-fx');
 for(let i=0;i<14;i++){const s=document.createElement('i');s.className='rw-coin';const a=-Math.PI/2+(Math.random()-.5)*2.6,d=80+Math.random()*100;
  s.style.setProperty('--dx',Math.round(Math.cos(a)*d)+'px');s.style.setProperty('--dy',Math.round(Math.sin(a)*d)+'px');s.style.setProperty('--dl',(.78+Math.random()*.18).toFixed(2)+'s');fx.appendChild(s)}
 const cw=el.querySelector('.rw-cfw');
 if(cw){const cols=['#ffc533','#3ddc9a','#22d3ee','#e879f9','#ff8a00'];for(let i=0;i<44;i++){const s=document.createElement('i');s.className='rw-cf';s.style.left=Math.round(Math.random()*100)+'%';s.style.background=cols[i%cols.length];s.style.setProperty('--d',(1.1+Math.random()*.9).toFixed(2)+'s');s.style.setProperty('--r',Math.round(Math.random()*720-360)+'deg');s.style.setProperty('--t',(1.8+Math.random()*1.2).toFixed(2)+'s');cw.appendChild(s)}}
 const n=el.querySelector('#rwN');const t0=performance.now()+800;
 const tick=t=>{if(!n.isConnected)return;const k=Math.max(0,Math.min(1,(t-t0)/550));n.textContent=Math.round(o.pts*(1-Math.pow(1-k,3)));if(k<1)requestAnimationFrame(tick)};requestAnimationFrame(tick);
 let ended=false;const end=()=>{if(ended)return;ended=true;el.classList.add('out');setTimeout(()=>{el.remove();done()},230)};
 el.addEventListener('click',end);setTimeout(end,o.levelUp?3200:2200)}
return{count,reward}})();
