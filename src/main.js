import JSZip from 'jszip';
import logoUrl from './logo.png';

(function(){
  "use strict";
  const TOTEM_W = 128, TOTEM_H = 512, ASPECT = TOTEM_W / TOTEM_H; // 0.25

  // Valores fijos (ocultos al usuario) — "a prueba de boludos".
  const SHARPEN = 0.3, QUALITY = 0.92, OUT_SCALE = 1;

  const state = {
    step: 'welcome',
    perLote: 5,
    photos: [],          // {id,name,img,url,natW,natH,origW,origH,crop,confirmed}
    cropIndex: 0,
    dragTotemId: null,
  };
  let uid = 1;

  const $ = id => document.getElementById(id);

  // Logos
  $('welcomeLogo').src = logoUrl;
  $('topLogo').src = logoUrl;

  // ───────── Toast ─────────
  function toast(msg, kind){
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    $('toast').appendChild(t);
    setTimeout(()=>{ t.style.transition='opacity .3s'; t.style.opacity='0'; setTimeout(()=>t.remove(),320); }, 2600);
  }

  // ───────── Helpers ─────────
  const clamp = (v,a,b)=> Math.max(a, Math.min(b, v));
  const escapeHtml = s => s.replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  function ts(){ const d=new Date(), z=n=>String(n).padStart(2,'0');
    return d.getFullYear()+z(d.getMonth()+1)+z(d.getDate())+'_'+z(d.getHours())+z(d.getMinutes()); }
  function defaultCrop(w, h){
    let ch = h, cw = ch * ASPECT;
    if(cw > w){ cw = w; ch = cw / ASPECT; }
    return { x:(w-cw)/2, y:(h-ch)/2, w:cw, h:ch };
  }
  function maxWindow(p){
    const w = Math.min(p.natW, p.natH * ASPECT);
    return { w, h: w / ASPECT };
  }

  // ───────── Carga de imágenes ─────────
  function loadImageFromBlob(blob){
    return new Promise((res, rej)=>{
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = ()=> res({img, url});
      img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error('No se pudo decodificar la imagen')); };
      img.src = url;
    });
  }
  async function heicToBlob(file){
    const { default: heic2any } = await import('heic2any');
    const out = await heic2any({ blob:file, toType:'image/jpeg', quality:0.95 });
    return Array.isArray(out) ? out[0] : out;
  }
  // Copia de trabajo: debe ser lo bastante grande para que, incluso a zoom máximo (4×),
  // la región recortada no quede por debajo del alto de salida (512) → sin pérdida de nitidez.
  // 2048/4 = 512 → calza exacto. (1400 era muy bajo y ablandaba los recortes con zoom.)
  const WORK_MAX = 2048;
  function makeWorking(img, w, h){
    const longSide = Math.max(w, h);
    if(longSide <= WORK_MAX) return { src: img, w, h };
    const s = WORK_MAX / longSide;
    const tw = Math.max(1, Math.round(w*s)), th = Math.max(1, Math.round(h*s));
    const c = document.createElement('canvas'); c.width = tw; c.height = th;
    blitHQ(c.getContext('2d'), img, 0,0, w, h, 0,0, tw, th);
    return { src: c, w: tw, h: th };
  }

  async function addFiles(fileList){
    const files = Array.from(fileList);
    if(!files.length) return;
    let added = 0, failed = 0;
    $('loadCount').hidden = false; $('loadCount').textContent = 'Cargando…';
    for(const file of files){
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isHeic = ext==='heic' || ext==='heif' || file.type==='image/heic' || file.type==='image/heif';
      try{
        let blob = file;
        if(isHeic) blob = await heicToBlob(file);
        const {img, url} = await loadImageFromBlob(blob);
        const ow = img.naturalWidth, oh = img.naturalHeight;
        const work = makeWorking(img, ow, oh);
        state.photos.push({ id:uid++, name:file.name, img:work.src, url, natW:work.w, natH:work.h,
                            origW:ow, origH:oh, crop:defaultCrop(work.w, work.h), confirmed:false });
        added++;
      }catch(e){ failed++; console.error('Fallo', file.name, e); toast(file.name+': '+e.message,'err'); }
    }
    const n = state.photos.length;
    $('loadCount').textContent = n + ' foto' + (n===1?'':'s') + ' lista' + (n===1?'':'s') + (failed?(' · '+failed+' con error'):'');
    $('toCrop').disabled = n === 0;
    if(added) toast(added+' foto(s) agregada(s)','ok');
  }

  // ───────── Render del totem (motor, igual que antes) ─────────
  function blitHQ(dstCtx, img, sx, sy, sw, sh, dx, dy, dw, dh){
    let cur = document.createElement('canvas');
    cur.width = Math.max(1, Math.round(sw)); cur.height = Math.max(1, Math.round(sh));
    let cc = cur.getContext('2d'); cc.imageSmoothingEnabled = true; cc.imageSmoothingQuality='high';
    cc.drawImage(img, sx, sy, sw, sh, 0, 0, cur.width, cur.height);
    let cw = cur.width, ch = cur.height;
    while(cw > dw*2 && ch > dh*2){
      const nw = Math.max(Math.round(dw), Math.floor(cw/2)), nh = Math.max(Math.round(dh), Math.floor(ch/2));
      const nxt = document.createElement('canvas'); nxt.width = nw; nxt.height = nh;
      const nc = nxt.getContext('2d'); nc.imageSmoothingEnabled=true; nc.imageSmoothingQuality='high';
      nc.drawImage(cur, 0,0, cw,ch, 0,0, nw,nh);
      cur = nxt; cw = nw; ch = nh;
    }
    dstCtx.imageSmoothingEnabled = true; dstCtx.imageSmoothingQuality='high';
    dstCtx.drawImage(cur, 0,0, cw,ch, dx,dy, dw,dh);
  }
  function sharpenCanvas(c, amount){
    const w=c.width, h=c.height, x=c.getContext('2d');
    const src=x.getImageData(0,0,w,h), s=src.data, out=x.createImageData(w,h), o=out.data;
    const a=amount, center=1+4*a;
    for(let y=0;y<h;y++) for(let xx=0;xx<w;xx++){
      const i=(y*w+xx)*4;
      for(let ch=0;ch<3;ch++){
        const cC=s[i+ch];
        const up=y>0?s[i-w*4+ch]:cC, dn=y<h-1?s[i+w*4+ch]:cC, lf=xx>0?s[i-4+ch]:cC, rt=xx<w-1?s[i+4+ch]:cC;
        const v=center*cC - a*(up+dn+lf+rt); o[i+ch]=v<0?0:v>255?255:v;
      }
      o[i+3]=s[i+3];
    }
    x.putImageData(out,0,0);
  }
  function renderTotemCanvas(p){
    const ow = TOTEM_W*OUT_SCALE, oh = TOTEM_H*OUT_SCALE;
    const c = document.createElement('canvas'); c.width=ow; c.height=oh;
    const x = c.getContext('2d'); x.fillStyle='#000'; x.fillRect(0,0,ow,oh);
    const cr = p.crop;
    blitHQ(x, p.img, cr.x, cr.y, cr.w, cr.h, 0,0, ow, oh);
    if(SHARPEN>0) sharpenCanvas(c, SHARPEN);
    return c;
  }
  const totemCache = new Map();
  function totemKey(p){ const c=p.crop; return p.id+'|'+(c.x|0)+','+(c.y|0)+','+(c.w|0)+','+(c.h|0); }
  function getTotem(p){
    const k=totemKey(p); let c=totemCache.get(k);
    if(c) return c;
    c=renderTotemCanvas(p); if(totemCache.size>240) totemCache.clear(); totemCache.set(k,c); return c;
  }
  function blitTotem(dc, p){
    const t=getTotem(p);
    if(dc.width!==t.width) dc.width=t.width;
    if(dc.height!==t.height) dc.height=t.height;
    const g=dc.getContext('2d'); g.clearRect(0,0,dc.width,dc.height); g.drawImage(t,0,0);
  }

  // ───────── Lotes (pasos 3 y 4) ─────────
  function groupLotes(){ const per=state.perLote, g=[]; for(let i=0;i<state.photos.length;i+=per) g.push(state.photos.slice(i,i+per)); return g; }

  function reorderTo(dragId, targetId){
    const a=state.photos, from=a.findIndex(p=>p.id===dragId), to=a.findIndex(p=>p.id===targetId);
    if(from<0||to<0) return;
    const [m]=a.splice(from,1); a.splice(to,0,m);
    renderLotesInto('lotes','order'); renderLotesInto('lotesExport','export');
  }

  function renderLotesInto(containerId, mode){
    const cont = $(containerId); if(!cont) return;
    const groups = groupLotes();
    cont.innerHTML='';
    if(!state.photos.length){ cont.innerHTML='<div class="hint" style="padding:16px">No hay fotos.</div>'; return; }
    groups.forEach((g,gi)=>{
      const box=document.createElement('div'); box.className='lote';
      const h=document.createElement('h3'); h.textContent='Tira '+(gi+1)+' · '+g.length+'/'+state.perLote+' tótems'; box.appendChild(h);
      const strip=document.createElement('div'); strip.className='strip';
      g.forEach(p=>{
        const wrap=document.createElement('div'); wrap.className='totemwrap'+(p.confirmed?' confirmed':'');
        const dc=document.createElement('canvas'); dc.dataset.pid=p.id;
        blitTotem(dc,p);
        if(mode==='order'){
          dc.draggable=true; dc.title='Arrastrá para reordenar';
          dc.addEventListener('dragstart', e=>{ state.dragTotemId=p.id; e.dataTransfer.effectAllowed='move'; dc.classList.add('dragging'); });
          dc.addEventListener('dragend', ()=> dc.classList.remove('dragging'));
          dc.addEventListener('dragover', e=>{ e.preventDefault(); dc.classList.add('dropover'); });
          dc.addEventListener('dragleave', ()=> dc.classList.remove('dropover'));
          dc.addEventListener('drop', e=>{ e.preventDefault(); dc.classList.remove('dropover');
            if(state.dragTotemId!=null && state.dragTotemId!==p.id) reorderTo(state.dragTotemId,p.id); state.dragTotemId=null; });
        }
        wrap.appendChild(dc);
        if(p.confirmed){ const tk=document.createElement('span'); tk.className='tick'; tk.textContent='✓'; wrap.appendChild(tk); }
        strip.appendChild(wrap);
      });
      for(let j=g.length;j<state.perLote;j++){
        const e=document.createElement('div'); e.className='emptyslot'; e.textContent='vacío'; strip.appendChild(e);
      }
      box.appendChild(strip);
      const full = g.length===state.perLote;
      if(mode==='export' && full){
        const acts=document.createElement('div'); acts.className='acts';
        const b=document.createElement('button'); b.className='ghost'; b.textContent='Descargar tira '+(gi+1);
        b.addEventListener('click', ()=> exportLote(gi)); acts.appendChild(b); box.appendChild(acts);
      }
      if(!full) appendIncompleteNotice(box, g);
      cont.appendChild(box);
    });
  }

  // ───────── Export ─────────
  function buildLoteCanvas(group){
    const ow=TOTEM_W*OUT_SCALE, oh=TOTEM_H*OUT_SCALE;
    const c=document.createElement('canvas'); c.width=ow*group.length; c.height=oh;
    const x=c.getContext('2d'); x.fillStyle='#000'; x.fillRect(0,0,c.width,c.height);
    group.forEach((p,i)=> x.drawImage(getTotem(p), i*ow, 0));
    return c;
  }
  function loteName(group, idx){
    const first=(group[0]?.name||'tira').replace(/\.[^.]+$/,'').replace(/[^\w\-]+/g,'_').slice(0,40);
    return 'tira_'+(idx+1)+'_'+first+'_totem.jpg';
  }
  const canvasToBlob = c => new Promise(res=> c.toBlob(res,'image/jpeg',QUALITY));
  function downloadBlob(blob, filename){
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  async function exportLote(gi){
    const g=groupLotes()[gi]; if(!g||!g.length) return;
    if(g.length!==state.perLote){ toast('Esa tira está incompleta. Rellenala primero.','warn'); return; }
    downloadBlob(await canvasToBlob(buildLoteCanvas(g)), loteName(g,gi));
    toast('Tira '+(gi+1)+' descargada','ok');
  }
  async function exportAll(){
    const all=groupLotes(); const full=[]; let excluded=0;
    all.forEach((g,i)=>{ if(g.length===state.perLote) full.push({g,i}); else excluded++; });
    if(!full.length){ toast('No hay tiras completas. Rellená las incompletas para exportar.','err'); return; }
    toast('Generando ZIP…');
    const zip=new JSZip();
    for(const {g,i} of full) zip.file(loteName(g,i), await canvasToBlob(buildLoteCanvas(g)));
    downloadBlob(await zip.generateAsync({type:'blob'}), 'totems_'+ts()+'.zip');
    toast(excluded ? ('ZIP listo · '+excluded+' tira(s) incompleta(s) quedaron afuera') : 'ZIP descargado', excluded?'warn':'ok');
  }

  // ───────── Wizard: navegación ─────────
  const SCREENS = { welcome:'scr-welcome', load:'scr-load', crop:'scr-crop', order:'scr-order', export:'scr-export' };
  function showStep(name){
    state.step = name;
    Object.entries(SCREENS).forEach(([k,id])=> $(id).hidden = (k!==name));
    const inWizard = name!=='welcome';
    $('topbar').hidden = !inWizard;
    $('restartBtn').hidden = !inWizard;
    // marcar pasos
    const stepIdx = {load:0, crop:1, order:2, export:3}[name];
    [...$('steps').children].forEach((li,i)=>{
      li.classList.toggle('on', i===stepIdx);
      li.classList.toggle('done', stepIdx!=null && i<stepIdx);
    });
    if(name==='crop'){ startCropStep(); }
    if(name==='order'){ renderLotesInto('lotes','order'); }
    if(name==='export'){ renderLotesInto('lotesExport','export'); }
    window.scrollTo(0,0);
  }

  // ───────── Paso 2: editor marco fijo + zoom/pan ─────────
  const wizCanvas = $('wizCanvas'), wctx = wizCanvas.getContext('2d');
  const wv = { frameX:0, frameY:0, frameW:0, frameH:0, disp:1, dpr:1, dispW:0, dispH:0 };

  function cropPhoto(){ return state.photos[state.cropIndex] || null; }

  function startCropStep(){
    if(!state.photos.length){ showStep('load'); return; }
    state.cropIndex = clamp(state.cropIndex, 0, state.photos.length-1);
    syncZoomSlider();
    drawWiz();
    updateCropHud();
    renderCropStrips();
    updateCropHighlight();
  }
  function updateCropHud(){
    const n = state.photos.length, i = state.cropIndex;
    $('cropCounter').textContent = 'Foto '+(i+1)+' de '+n;
    const confirmed = state.photos.filter(p=>p.confirmed).length;
    $('cropBar').style.width = (n? (confirmed/n*100):0)+'%';
    $('cropPrev').disabled = i===0;
    const p = cropPhoto();
    $('cropConfirm').textContent = p && p.confirmed ? 'Siguiente →' : (i===n-1 ? 'Confirmar y terminar →' : 'Confirmar y seguir →');
  }
  function syncZoomSlider(){
    const p=cropPhoto(); if(!p) return;
    const z = maxWindow(p).w / p.crop.w;
    $('zoom').value = Math.round(clamp(z,1,4)*100);
  }

  // Panel lateral: las tiras se van armando a medida que confirmás.
  function renderCropStrips(){
    const cont=$('cropLotes'); if(!cont) return;
    const groups=groupLotes(); cont.innerHTML='';
    const curId=cropPhoto()?.id;
    groups.forEach((g,gi)=>{
      const done = g.length===state.perLote && g.every(p=>p.confirmed);
      const box=document.createElement('div'); box.className='slote'+(done?' done':''); box.dataset.lote=gi;
      const h=document.createElement('div'); h.className='sloteh';
      h.innerHTML='Tira '+(gi+1)+(done?' · <span class="donetag">✓ completa</span>':''); box.appendChild(h);
      const strip=document.createElement('div'); strip.className='sstrip';
      g.forEach(p=>{
        const wrap=document.createElement('div');
        wrap.className='stwrap'+(p.confirmed?' confirmed':' pending')+(p.id===curId?' current':'');
        const dc=document.createElement('canvas'); dc.dataset.pid=p.id; blitTotem(dc,p);
        wrap.appendChild(dc);
        if(p.confirmed){ const tk=document.createElement('span'); tk.className='tick'; tk.textContent='✓'; wrap.appendChild(tk); }
        strip.appendChild(wrap);
      });
      for(let j=g.length;j<state.perLote;j++){ const e=document.createElement('div'); e.className='sempty'; strip.appendChild(e); }
      box.appendChild(strip);
      appendIncompleteNotice(box, g);
      cont.appendChild(box);
    });
  }
  function updateCropStripTotem(p){
    if(!p) return;
    const dc=$('cropLotes').querySelector('canvas[data-pid="'+p.id+'"]'); if(!dc) return;
    blitTotem(dc,p);
    const w=dc.closest('.stwrap'); if(!w) return;
    w.classList.toggle('confirmed', !!p.confirmed); w.classList.toggle('pending', !p.confirmed);
    let tk=w.querySelector('.tick');
    if(p.confirmed){ if(!tk){ tk=document.createElement('span'); tk.className='tick'; tk.textContent='✓'; w.appendChild(tk); } }
    else if(tk){ tk.remove(); }
    const idx=state.photos.indexOf(p); if(idx>=0) refreshLoteDone(Math.floor(idx/state.perLote));
  }
  function refreshLoteDone(gi){
    const group=groupLotes()[gi], box=$('cropLotes').querySelector('.slote[data-lote="'+gi+'"]');
    if(!group || !box) return false;
    const done = group.length===state.perLote && group.every(p=>p.confirmed);
    box.classList.toggle('done', done);
    const h=box.querySelector('.sloteh');
    if(h) h.innerHTML='Tira '+(gi+1)+(done?' · <span class="donetag">✓ completa</span>':'');
    return done;
  }
  function reducedMotion(){ try{ return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){ return false; } }
  function confettiBurst(rect){
    const colors=['#38b764','#9a3ba5','#f3c54b','#ffffff'];
    const cx=rect.left+rect.width/2, cy=rect.top+rect.height/2;
    for(let i=0;i<20;i++){
      const el=document.createElement('div'); el.className='confetti';
      el.style.background=colors[i%colors.length];
      el.style.left=cx+'px'; el.style.top=cy+'px';
      document.body.appendChild(el);
      const ang=Math.random()*Math.PI*2, dist=40+Math.random()*100;
      const dx=Math.cos(ang)*dist, dy=Math.sin(ang)*dist-30;
      el.animate(
        [{transform:'translate(-50%,-50%) rotate(0)',opacity:1},
         {transform:'translate('+(dx)+'px,'+(dy)+'px) rotate('+(Math.random()*540)+'deg)',opacity:0}],
        {duration:800+Math.random()*350, easing:'cubic-bezier(.2,.7,.3,1)'}
      ).onfinish=()=>el.remove();
    }
  }
  function celebrateLote(gi){
    const box=$('cropLotes').querySelector('.slote[data-lote="'+gi+'"]');
    if(box){
      box.classList.remove('celebrate'); void box.offsetWidth; box.classList.add('celebrate');
      setTimeout(()=>box.classList.remove('celebrate'), 800);
      const strip=box.querySelector('.sstrip');
      if(strip && !reducedMotion()) confettiBurst(strip.getBoundingClientRect());
    }
    toast('¡Tira '+(gi+1)+' completa! 🎉','ok');
  }

  // Rellena la última tira incompleta repitiendo (copiando) las fotos de esa misma tira.
  function fillIncompleteLast(){
    const per=state.perLote, n=state.photos.length, rem=n%per;
    if(rem===0) return;
    const missing=per-rem, start=n-rem, tira=state.photos.slice(start);
    if(!tira.length) return;
    for(let i=0;i<missing;i++){
      const s=tira[i%tira.length];
      state.photos.push({...s, id:uid++, crop:{...s.crop}, cloned:true});
    }
    if(state.step==='crop'){ renderCropStrips(); updateCropHighlight(); updateCropHud(); }
    renderLotesInto('lotes','order'); renderLotesInto('lotesExport','export');
    toast('Tira completada con '+missing+' copia(s)','ok');
  }
  // Agrega el cartel de "tira incompleta" + botón de rellenar a un contenedor de tira.
  function appendIncompleteNotice(box, g){
    if(g.length >= state.perLote) return;
    box.classList.add('incomplete');
    const missing=state.perLote-g.length;
    const row=document.createElement('div'); row.className='incompleterow';
    const w=document.createElement('span'); w.className='warn';
    w.textContent='⚠ Tira incompleta · faltan '+missing;
    const btn=document.createElement('button'); btn.className='ghost small';
    btn.textContent='Rellenar con fotos existentes';
    btn.addEventListener('click', fillIncompleteLast);
    row.appendChild(w); row.appendChild(btn); box.appendChild(row);
  }
  function updateCropHighlight(){
    const curId=cropPhoto()?.id;
    $('cropLotes').querySelectorAll('.stwrap').forEach(w=>{
      const pid=+(w.querySelector('canvas')?.dataset.pid);
      const on=pid===curId; w.classList.toggle('current',on);
      if(on) w.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  }

  function fitWiz(){
    const stage = wizCanvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const cw = stage.clientWidth, ch = stage.clientHeight;
    wizCanvas.style.width = cw+'px'; wizCanvas.style.height = ch+'px';
    wizCanvas.width = Math.round(cw*dpr); wizCanvas.height = Math.round(ch*dpr);
    wv.dpr = dpr; wv.dispW = cw; wv.dispH = ch;
    // marco 1:4 centrado, lo más grande que entre
    let FH = Math.min(ch*0.94, cw*0.94*4);
    let FW = FH/4;
    if(FW > cw*0.94){ FW = cw*0.94; FH = FW*4; }
    wv.frameW = FW; wv.frameH = FH;
    wv.frameX = (cw-FW)/2; wv.frameY = (ch-FH)/2;
  }

  function drawWiz(){
    const p = cropPhoto(); if(!p) return;
    fitWiz();
    const g = wctx;
    g.setTransform(wv.dpr,0,0,wv.dpr,0,0);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality='high';
    g.clearRect(0,0,wv.dispW,wv.dispH);
    // escala foto→pantalla para que el recorte llene el marco
    const disp = wv.frameW / p.crop.w; wv.disp = disp;
    const px = wv.frameX - p.crop.x*disp, py = wv.frameY - p.crop.y*disp;
    g.drawImage(p.img, px, py, p.natW*disp, p.natH*disp);
    // oscurecer fuera del marco
    g.fillStyle = 'rgba(10,10,14,.72)';
    g.fillRect(0,0,wv.dispW,wv.frameY);
    g.fillRect(0,wv.frameY+wv.frameH,wv.dispW,wv.dispH-(wv.frameY+wv.frameH));
    g.fillRect(0,wv.frameY,wv.frameX,wv.frameH);
    g.fillRect(wv.frameX+wv.frameW,wv.frameY,wv.dispW-(wv.frameX+wv.frameW),wv.frameH);
    // marco
    g.strokeStyle='#9a3ba5'; g.lineWidth=2; g.strokeRect(wv.frameX,wv.frameY,wv.frameW,wv.frameH);
    g.strokeStyle='rgba(255,255,255,.22)'; g.lineWidth=1;
    for(let k=1;k<3;k++){
      g.beginPath(); g.moveTo(wv.frameX+wv.frameW*k/3,wv.frameY); g.lineTo(wv.frameX+wv.frameW*k/3,wv.frameY+wv.frameH); g.stroke();
      g.beginPath(); g.moveTo(wv.frameX,wv.frameY+wv.frameH*k/3); g.lineTo(wv.frameX+wv.frameW,wv.frameY+wv.frameH*k/3); g.stroke();
    }
  }

  function clampCrop(p){
    p.crop.x = clamp(p.crop.x, 0, Math.max(0, p.natW - p.crop.w));
    p.crop.y = clamp(p.crop.y, 0, Math.max(0, p.natH - p.crop.h));
  }
  function setZoom(z, keepCenter){
    const p = cropPhoto(); if(!p) return;
    z = clamp(z, 1, 4);
    const mw = maxWindow(p);
    const cx = p.crop.x + p.crop.w/2, cy = p.crop.y + p.crop.h/2;
    p.crop.w = mw.w / z; p.crop.h = mw.h / z;
    p.crop.x = cx - p.crop.w/2; p.crop.y = cy - p.crop.h/2;
    clampCrop(p);
    if(p.confirmed){ p.confirmed = false; }
    drawWiz();
    updateCropStripTotem(p);
  }

  // Pan
  let panning = null;
  function wizPos(e){
    const r = wizCanvas.getBoundingClientRect();
    return { x:(e.touches?e.touches[0].clientX:e.clientX)-r.left, y:(e.touches?e.touches[0].clientY:e.clientY)-r.top };
  }
  function wizDown(e){
    const p = cropPhoto(); if(!p) return;
    panning = { ...wizPos(e), ox:p.crop.x, oy:p.crop.y };
    wizCanvas.classList.add('grabbing'); e.preventDefault();
  }
  function wizMove(e){
    if(!panning) return;
    const p = cropPhoto(); if(!p) return;
    const pos = wizPos(e);
    p.crop.x = panning.ox - (pos.x - panning.x)/wv.disp;
    p.crop.y = panning.oy - (pos.y - panning.y)/wv.disp;
    clampCrop(p);
    if(p.confirmed){ p.confirmed=false; updateCropHud(); }
    drawWiz(); e.preventDefault();
  }
  function wizUp(){ if(panning){ panning=null; wizCanvas.classList.remove('grabbing'); updateCropStripTotem(cropPhoto()); } }
  wizCanvas.addEventListener('mousedown', wizDown);
  window.addEventListener('mousemove', wizMove);
  window.addEventListener('mouseup', wizUp);
  wizCanvas.addEventListener('touchstart', wizDown, {passive:false});
  wizCanvas.addEventListener('touchmove', wizMove, {passive:false});
  window.addEventListener('touchend', wizUp);
  wizCanvas.addEventListener('wheel', e=>{
    e.preventDefault();
    const p=cropPhoto(); if(!p) return;
    const z = maxWindow(p).w / p.crop.w;
    const nz = clamp(z * (e.deltaY<0?1.1:0.9), 1, 4);
    setZoom(nz, true); syncZoomSlider(); updateCropHud();
  }, {passive:false});

  // ───────── Eventos: Bienvenida ─────────
  function clampTotems(v){ v=parseInt(v,10); if(isNaN(v)) v=5; return clamp(v,1,20); }
  $('totemsMinus').addEventListener('click', ()=>{ $('startTotems').value = clampTotems($('startTotems').value)-1 || 1; });
  $('totemsPlus').addEventListener('click', ()=>{ $('startTotems').value = clampTotems(clampTotems($('startTotems').value)+1); });
  $('startBtn').addEventListener('click', ()=>{
    state.perLote = clampTotems($('startTotems').value);
    showStep('load');
  });

  // ───────── Eventos: Paso 1 Cargar ─────────
  $('pickBtn').addEventListener('click', ()=> $('fileInput').click());
  $('fileInput').addEventListener('change', e=>{ addFiles(e.target.files); e.target.value=''; });
  $('toCrop').addEventListener('click', ()=>{ if(state.photos.length) showStep('crop'); });

  // Dropzone (grande en paso 1, y overlay global en paso 1)
  function hasFiles(e){ return e.dataTransfer && Array.from(e.dataTransfer.types||[]).includes('Files'); }
  let dcnt=0; const dropfull=$('dropfull');
  window.addEventListener('dragenter', e=>{ if(state.step==='load' && hasFiles(e)){ dcnt++; dropfull.classList.add('on'); } });
  window.addEventListener('dragover', e=>{ if(state.step==='load' && hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', e=>{ if(hasFiles(e)){ dcnt--; if(dcnt<=0){ dcnt=0; dropfull.classList.remove('on'); } } });
  window.addEventListener('drop', e=>{
    if(state.step!=='load' || !hasFiles(e)) return;
    e.preventDefault(); dcnt=0; dropfull.classList.remove('on');
    const imgs=Array.from(e.dataTransfer.files).filter(f=> f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if(imgs.length) addFiles(imgs);
  });

  // ───────── Eventos: Paso 2 Recortar ─────────
  $('zoom').addEventListener('input', e=>{ setZoom(parseInt(e.target.value,10)/100, true); updateCropHud(); });
  $('recenter').addEventListener('click', ()=>{
    const p=cropPhoto(); if(!p) return; p.crop=defaultCrop(p.natW,p.natH);
    if(p.confirmed) p.confirmed=false; syncZoomSlider(); drawWiz(); updateCropHud(); updateCropStripTotem(p);
  });
  $('cropPrev').addEventListener('click', ()=>{
    if(state.cropIndex>0){ state.cropIndex--; syncZoomSlider(); drawWiz(); updateCropHud(); updateCropHighlight(); }
  });
  $('cropConfirm').addEventListener('click', ()=>{
    const p=cropPhoto(); if(!p) return;
    const wasConfirmed = p.confirmed;
    p.confirmed = true;
    updateCropStripTotem(p);
    // ¿este confirm completó una tira llena? → festejar
    const gi=Math.floor(state.cropIndex/state.perLote);
    const group=groupLotes()[gi];
    if(!wasConfirmed && group && group.length===state.perLote && group.every(q=>q.confirmed)){
      celebrateLote(gi);
    }
    if(state.cropIndex < state.photos.length-1){
      state.cropIndex++; syncZoomSlider(); drawWiz(); updateCropHud(); updateCropHighlight();
    } else {
      showStep('order');
    }
  });

  // ───────── Eventos: Paso 3 Ordenar ─────────
  $('shuffleBtn').addEventListener('click', ()=>{
    if(state.photos.length<2) return;
    for(let i=state.photos.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [state.photos[i],state.photos[j]]=[state.photos[j],state.photos[i]]; }
    renderLotesInto('lotes','order');
  });
  $('rotateBtn').addEventListener('click', ()=>{
    if(state.photos.length<2) return;
    state.photos.push(state.photos.shift());
    renderLotesInto('lotes','order');
  });
  $('orderBack').addEventListener('click', ()=>{ state.cropIndex=0; showStep('crop'); });
  $('toExport').addEventListener('click', ()=> showStep('export'));

  // ───────── Eventos: Paso 4 Exportar ─────────
  $('exportBack').addEventListener('click', ()=> showStep('order'));
  $('exportAll').addEventListener('click', exportAll);

  // Reiniciar
  $('restartBtn').addEventListener('click', ()=>{
    state.photos.forEach(p=>{ try{URL.revokeObjectURL(p.url);}catch(e){} });
    state.photos=[]; state.cropIndex=0; totemCache.clear();
    $('toCrop').disabled=true; $('loadCount').hidden=true;
    showStep('welcome');
  });

  window.addEventListener('resize', ()=>{ if(state.step==='crop' && cropPhoto()) drawWiz(); });

  // Pasos del topbar clickeables hacia atrás
  $('steps').addEventListener('click', e=>{
    const li=e.target.closest('li[data-step]'); if(!li) return;
    const target=li.dataset.step, orderArr=['load','crop','order','export'];
    if(orderArr.indexOf(target) <= orderArr.indexOf(state.step)){
      if(target==='crop' && !state.photos.length) return;
      showStep(target);
    }
  });

  // Init
  showStep('welcome');
})();
