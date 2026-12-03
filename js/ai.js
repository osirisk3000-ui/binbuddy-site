/* ---------- first-time AI loader ---------- */
const files={};
function bootShow(){$('boot').classList.add('on')}
function bootHide(){$('boot').classList.remove('on')}
function onProg(p){if(p.status==='progress'&&p.total){files[p.file]=[p.loaded,p.total];let l=0,t=0;for(const k in files){l+=files[k][0];t+=files[k][1]}const pc=Math.min(99,Math.round(l/t*100));$('bootBar').style.width=pc+'%';$('bootTxt').textContent="Downloading… "+pc+"%"}else if(p.status==='ready'){$('bootBar').style.width='100%';$('bootTxt').textContent="Almost ready…"}else if(p.status==='initiate'){$('bootTxt').textContent="Preparing…"}}
// ---- analyzer: on-device CLIP. It ONLY says which label looks closest. Material, bin, points and tips live in RULES (app.js). ----
// [what the model looks for, item name]. Item names must exist in RULES. Rows with name null are "not trash" and get rejected.
const ITEMS=[
["a candy or snack wrapper","Snack wrapper"],["a chip bag","Chip bag"],["a plastic bag or plastic film","Plastic bag"],["a straw","Straw"],
["a plastic fork, spoon or cutlery","Plastic cutlery"],["a styrofoam container","Styrofoam"],["a used napkin or paper towel","Napkin"],
["food scraps or a fruit peel","Food scraps"],["a paper coffee cup","Paper cup"],["a sheet of paper or notebook paper","Paper"],
["a cardboard box","Cardboard"],["a pizza box","Pizza box"],["a milk or juice carton","Carton"],["an aluminum soda can","Aluminum can"],
["a plastic water bottle","Plastic bottle"],["a plastic cup","Plastic cup"],["a plastic food container","Plastic container"],
["a glass bottle","Glass bottle"],["a glass jar","Glass jar"],
// reject labels (v5 added the extra ones so unrelated photos have somewhere to land; accuracy not yet measured)
["a person's face, hand or an empty background",null],["a laptop, phone or electronics",null],["a room, furniture or a wall",null],["a plant, tree or pet",null]];
const MIN_SCORE=0.3;
let clf=null;
async function analyze(b){
  if(!clf){bootShow();
    // If the page was killed during the last load (phone ran out of memory), say so instead of silently looping.
    const crashed=!!localStorage.getItem('bb3:aiLoading');
    $('bootTxt').textContent=crashed?"Last try was interrupted. Close other tabs and apps, then keep this page open.":"Starting…";
    localStorage.setItem('bb3:aiLoading','1');
    try{
      const T=await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1");
      // v7.1: always the small 8-bit model on the CPU/WASM backend (~90 MB). The old WebGPU path downloaded the full-size
      // 32-bit model (several hundred MB) and phones ran out of memory right at 99%, which reloaded the page.
      try{T.env.backends.onnx.wasm.numThreads=1;T.env.backends.onnx.wasm.proxy=false}catch(e){}
      clf=await T.pipeline("zero-shot-image-classification","Xenova/clip-vit-base-patch32",{progress_callback:onProg,device:"wasm",dtype:"q8"});
      localStorage.removeItem('bb3:aiLoading');
    }catch(e){bootHide();localStorage.removeItem('bb3:aiLoading');const er=new Error("ai_load");er.aiLoad=true;throw er}
    bootHide()}
  const url=URL.createObjectURL(b);let out;
  try{out=await clf(url,ITEMS.map(i=>i[0]),{hypothesis_template:"a photo of {}."})}finally{URL.revokeObjectURL(url)}
  const top=out[0],it=ITEMS.find(i=>i[0]===top.label);
  if(!it||!it[1]||top.score<MIN_SCORE)throw new Error("unsure");
  return {item:it[1],score:top.score}}
