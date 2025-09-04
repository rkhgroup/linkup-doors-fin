/** CONFIG **/
const API = 'https://script.google.com/macros/s/AKfycby__HtqzRhTF-pBkBMnqPsR76rm3je8YnMcaCWhAqCfu7drA0po3L48HWhznAxzXWD0/exec';
const ADMIN_KEY = 'RakhatovKydyraliAdministratorRukiUbral';

/** HELPERS **/
const byId = (id)=>document.getElementById(id);
const debounce = (fn,ms)=>{let t;return (...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms)}};
function escapeHTML(s){return String(s||'').replace(/[&<>"']/g, m=>({"&":"&amp;","<":"&lt;","\"":"&quot;","'":"&#039;"}[m]));}
function fmtDate(iso){
  if(!iso) return '';
  try{
    let d;
    if(typeof iso === 'number') {
      // Google Sheets иногда отдаёт число — преобразуем в дату
      d = new Date(Date.UTC(1899,11,30) + iso*24*60*60*1000);
    } else {
      d = new Date(iso); // если строка ISO, JS сам распарсит
    }
    if(isNaN(d)) return iso;
    return d.toLocaleDateString('ru-RU', { day:'2-digit', month:'2-digit', year:'numeric' });
  }catch{
    return iso;
  }
}
const TYPE_TITLE = {standard:'Стандартная дверь', modular:'Разборная дверь', armored:'Бронированная дверь', other:'Другая дверь'};

/** ===== Google Drive helpers for <img> fallbacks ===== **/
const DRIVE_ID_RE = /[?&]id=([a-zA-Z0-9_-]{10,})|\/file\/d\/([a-zA-Z0-9_-]{10,})|\/d\/([a-zA-Z0-9_-]{10,})/;
function extractDriveId(u){ const s = String(u||''); const m = s.match(DRIVE_ID_RE); return m ? (m[1]||m[2]||m[3]) : null; }

function buildDriveChain(original){
  const id = extractDriveId(original);
  if(!id) return [original];
  return [
    `https://lh3.googleusercontent.com/d/${id}=s2048`,
    `https://drive.google.com/uc?export=view&id=${id}`,
    `https://drive.google.com/uc?export=download&id=${id}`,
    `https://drive.google.com/thumbnail?id=${id}&sz=w2000`
  ];
}

function hydrateDriveImage(img, originalUrl){
  // Попробовать несколько вариантов URL (lh3, uc?export=view, download, thumbnail)
  if(!originalUrl) return;
  const chain = buildDriveChain(originalUrl);
  let i = 0;
  // Очистим предыдущие обработчики
  img.onerror = null;
  img.onload = null;
  const tryNext = () => {
    if(i >= chain.length){ img.onerror = null; img.removeAttribute('data-drive-src'); return; }
    img.src = chain[i++];
  };
  img.onerror = tryNext;
  // при успешной загрузке чистим onerror
  img.onload = ()=>{ img.onerror = null; img.removeAttribute('data-drive-src'); };
  tryNext();
}

function postprocessDriveImages(root){
  root.querySelectorAll('img[data-drive-src]').forEach(img=>{
    const u = img.getAttribute('data-drive-src');
    hydrateDriveImage(img, u);
  });
}

/* ===== LIGHTBOX / GALLERY ===== */
const LB = {
  el: null,
  img: null,
  list: [],
  idx: 0,
  keyHandler: null
};

function ensureLightbox(){
  if(LB.el) return LB.el;
  const el = document.createElement('div');
  el.id = 'lightbox';
  el.innerHTML = `
    <button class="lb-close" aria-label="Закрыть">×</button>
    <button class="lb-prev" aria-label="Предыдущее">‹</button>
    <button class="lb-next" aria-label="Следующее">›</button>
    <div class="lb-stage"><img class="lb-img" alt=""></div>
  `;
  document.body.appendChild(el);
  LB.el = el;
  LB.img = el.querySelector('.lb-img');

  // handlers
  el.addEventListener('click', (e)=>{
    // закрываем при клике по оверле (т.е. не по картинке и не по кнопкам)
    const target = e.target;
    if(target === LB.img) return; // клик по картинке — ничего
    if(target.closest('.lb-close') || target === el) { closeLB(); return; }
  });

  el.querySelector('.lb-close').addEventListener('click', closeLB);
  el.querySelector('.lb-prev').addEventListener('click', (e)=>{ e.stopPropagation(); showPrev(); });
  el.querySelector('.lb-next').addEventListener('click', (e)=>{ e.stopPropagation(); showNext(); });

  return el;
}

function openLightboxFrom(clickedImg){
  ensureLightbox();

  // Собираем галерею: если в .slider — берём rail img; если в address-block — builder-photo внутри этого блока; иначе только изображение
  let galleryRoot = clickedImg.closest('.slider') || clickedImg.closest('.address-block');
  let nodes = [];
  if(galleryRoot && galleryRoot.classList.contains('slider')){
    nodes = Array.from(galleryRoot.querySelectorAll('.rail img'));
  } else if(galleryRoot && galleryRoot.classList.contains('address-block')){
    nodes = Array.from(galleryRoot.querySelectorAll('.builder-photo'));
  } else {
    // fallback: все картинки в той же установке
    const card = clickedImg.closest('.install-card');
    nodes = card ? Array.from(card.querySelectorAll('img')) : [clickedImg];
  }

  // фильтруем только реальные URL'ы
  nodes = nodes.filter(n => n.getAttribute('data-drive-src') || n.getAttribute('src'));
  if(nodes.length === 0) nodes = [clickedImg];

  LB.list = nodes.map(n => n.getAttribute('data-drive-src') || n.getAttribute('src'));
  LB.idx = Math.max(0, nodes.indexOf(clickedImg));
  if (LB.idx === -1) LB.idx = 0;

  showLBImage();
  LB.el.classList.add('open');
  LB.el.setAttribute('aria-hidden','false');
  document.body.style.overflow = 'hidden';

  // keyboard
  LB.keyHandler = function(e){
    if(e.key === 'Escape') closeLB();
    if(e.key === 'ArrowLeft') showPrev();
    if(e.key === 'ArrowRight') showNext();
  };
  document.addEventListener('keydown', LB.keyHandler);
}

function showLBImage(){
  const url = LB.list[LB.idx];
  // очистим текущее
  LB.img.removeAttribute('src');
  LB.img.removeAttribute('data-drive-src');
  LB.img.classList.remove('loading');

  // если это похоже на ссылку на Drive — используем hydrate, иначе ставим src напрямую
  if (extractDriveId(url)){
    LB.img.setAttribute('data-drive-src', url);
    hydrateDriveImage(LB.img, url);
  } else {
    LB.img.src = url;
  }
}

function showPrev(){ LB.idx = (LB.idx - 1 + LB.list.length) % LB.list.length; showLBImage(); }
function showNext(){ LB.idx = (LB.idx + 1) % LB.list.length; showLBImage(); }

function closeLB(){
  if(!LB.el) return;
  LB.el.classList.remove('open');
  LB.el.setAttribute('aria-hidden','true');
  document.body.style.overflow = '';
  document.removeEventListener('keydown', LB.keyHandler);
}

// Делегированный клик — открываем лайтбокс для картинок с data-drive-src
// (админ-превьюы используют обычный src и не будут открываться)
document.addEventListener('click', (e)=>{
  const img = e.target.closest('img[data-drive-src]');
  if (!img) return;
  const inAdminPreview = img.closest('#viewAdmin');
  if (inAdminPreview) return;
  openLightboxFrom(img);
});

/** TABS **/
const viewSearch = byId('viewSearch'); const viewAdmin = byId('viewAdmin');
byId('tabSearch').addEventListener('click',()=>{ setTabs(true); });
byId('tabAdmin').addEventListener('click',()=>{ setTabs(false); });
function setTabs(isSearch){ viewSearch.hidden=!isSearch; viewAdmin.hidden=isSearch; byId('tabSearch').setAttribute('aria-pressed',String(isSearch)); byId('tabAdmin').setAttribute('aria-pressed',String(!isSearch)); }

/** AUTOCOMPLETE **/
let lastSuggestToken = 0;
let currentSuggest = []; // [{id,name,complex,city} ...]
let selectedItemId = null;

async function updateSuggest(){
  const q = byId('q').value.trim();
  const box = byId('suggest');
  const token = ++lastSuggestToken;
  if(!q){ box.style.display='none'; box.innerHTML=''; return; }
  try{
    const list = await fetchSearch(q); // сервер уже фильтрует
    if(token!==lastSuggestToken) return;
    // делаем подсказки уникальными по id
    const seen = new Map();
    list.forEach(it=>{ if(!seen.has(it.id)) seen.set(it.id, it); });
    currentSuggest = [...seen.values()];
    if(!currentSuggest.length){ box.style.display='block'; box.innerHTML='<div class="s-item">Ничего не найдено</div>'; return; }
    box.style.display='block';
    box.innerHTML = currentSuggest.map((it,i)=>`
      <div class="s-item" data-i="${i}">
        <div><strong>${escapeHTML(it.name)}</strong></div>
        <div class="muted" style="font-size:12px">${escapeHTML(it.complex||'')} ${escapeHTML(it.city||'')}</div>
      </div>
    `).join('');
  }catch{
    box.style.display='block'; box.innerHTML='<div class="s-item">Ошибка поиска</div>';
  }
}

byId('suggest').addEventListener('mousedown',(e)=>{ const row = e.target.closest('.s-item'); if(!row) return; chooseSuggest(+row.dataset.i); });
function chooseSuggest(idx){ const it = currentSuggest[idx]; if(!it) return; byId('q').value = it.name; byId('suggest').style.display='none'; selectedItemId = it.id; renderSelected(it); }
// input search box
byId('q').addEventListener('input', ()=>{
  selectedItemId = null;
  updateSuggest(); // сразу вызываем
});
byId('q').addEventListener('focus', updateSuggest);
byId('q').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); if(currentSuggest.length) chooseSuggest(0); else byId('suggest').style.display='none'; }});
document.addEventListener('click',(e)=>{ if(!byId('searchBox').contains(e.target)) byId('suggest').style.display='none'; });

/** RENDER SELECTED ADDRESS **/
async function renderSelected(prefetched){
  const res = byId('results'); res.innerHTML='';
  let item = prefetched;
  if(!item){ const list = await fetchSearch(byId('q').value.trim()); item = list.find(x=>x.id===selectedItemId) || list[0]; }
  if(!item){ res.innerHTML = '<div class="empty">Ничего не найдено.</div>'; return; }

  const builderInstall = (item.installs||[]).find(i => i.isBuilderDoor);
  const builderType = builderInstall ? TYPE_TITLE[builderInstall.type] : '—';
  const builderPhotosHTML = (item.builderPhotos||[])
  .slice(0,3)
  .map(src=>`<img class="builder-photo" data-drive-src="${escapeHTML(src)}" alt="Фото от застройщика" loading="lazy"
    ${builderInstall?.type !== 'standard' ? 'style="border:2px solid orange"' : ''}>`).join('');


  const header = document.createElement('div');
  header.className = 'address-block';
  header.innerHTML = `
    <h2>${escapeHTML(item.complex || '')}</h2>
    <p>${escapeHTML(item.name)} ${item.city ? ' • <span class="muted">'+escapeHTML(item.city)+'</span>' : ''}</p>
    ${builderPhotosHTML || ''}
    <p class="muted">Тип двери от застройщика: <strong>${builderType}</strong></p>
  `;
  res.appendChild(header);
  postprocessDriveImages(header);

  const section = document.createElement('section');
  const count = (item.installs||[]).length;
  section.innerHTML = `<h3>Установки <span class="badge" style="margin-left:6px">${count}</span></h3>`;
  res.appendChild(section);

  if(!count){ res.insertAdjacentHTML('beforeend','<div class="empty">Записей пока нет</div>'); return; }

  const cards = document.createElement('div');
  cards.innerHTML = (item.installs||[])
    .sort((a,b)=> String(b.date).localeCompare(String(a.date)))
    .map(i=>renderInstallCardHTML(i))
    .join('');
  res.appendChild(cards);

  cards.querySelectorAll('[data-slider]').forEach(initSlider);
  postprocessDriveImages(cards);
}

function renderInstallCardHTML(i){
  const lock = i.lockModel ? `<span class="chip">Замок: ${escapeHTML(i.lockModel)}</span>` : '';
  const extras = (i.extras||[]).map(e=>`<span class="chip">${escapeHTML(e)}</span>`).join('');
  const chips = (lock + extras) || '<span class="muted">Без доп. комплектов</span>';
  const badge = i.isBuilderDoor ? '<span class="badge">от застройщика</span>' : '';
  const gallery = (!i.isBuilderDoor && (i.photos||[]).length)
    ? `<div class="slider" data-slider>
         <div class="rail">
${i.photos.map(p=>`<img data-drive-src="${escapeHTML(p)}" alt="Фото установки" loading="lazy"
  ${i.type !== 'standard' ? 'style="border:2px solid orange"' : ''}>`).join('')}
         </div>
         <div class="nav"><button data-prev>‹</button><button data-next>›</button></div>
       </div>`
    : `<div class="photo"><p>Дверь от застройщика</p></div>`;

  return `
  <div class="install-card">
    ${gallery.includes('slider') ? `<div class="photo">${gallery}</div>` : gallery}
    <div class="info">
      <strong>${fmtDate(i.date)} · ${TYPE_TITLE[i.type]||'Дверь'} ${badge}</strong>
      <div class="chips">${chips}</div>
    </div>
  </div>`;
}

/** SLIDER **/
function initSlider(root){
  const rail = root.querySelector('.rail');
  const prev = root.querySelector('[data-prev]');
  const next = root.querySelector('[data-next]');
  const step = rail.querySelector('img')?.getBoundingClientRect().width + 6 || 100;
  prev?.addEventListener('click', ()=> rail.scrollBy({left:-step,behavior:'smooth'}));
  next?.addEventListener('click', ()=> rail.scrollBy({left: step,behavior:'smooth'}));
}

/** ADMIN: upload & submit **/
const mkSlots = (el, n)=>{ for(let i=0;i<n;i++){ const slot=document.createElement('label'); slot.className='slot'; slot.innerHTML='<span>＋</span><input type="file" accept="image/*">'; el.appendChild(slot); } };
mkSlots(byId('uploadSlots'),5);
mkSlots(byId('builderSlots'),3);

document.addEventListener('change', async (e)=>{ const input = e.target.closest('input[type=file]'); if(!input||!input.files[0]) return; const url = await fileToDataURL(input.files[0]); const img = document.createElement('img'); img.src=url; img.loading='lazy'; input.parentElement.appendChild(img); });

byId('f').addEventListener('submit', async (e)=>{ e.preventDefault(); const fd = new FormData(e.target); const address = (fd.get('address')||'').trim(); const complex = (fd.get('complex')||'').trim(); const city = (fd.get('city')||'').trim(); const type = fd.get('type'); const date = fd.get('date'); const isBuilderDoor = !!fd.get('isBuilderDoor'); const lockModel = (fd.get('lockModel')||'').trim(); const extras = (fd.get('extras')||'').split(',').map(s=>s.trim()).filter(Boolean); const photos = isBuilderDoor ? [] : [...byId('uploadSlots').querySelectorAll('img')].map(i=>i.src).slice(0,5); const builderPhotos = [...byId('builderSlots').querySelectorAll('img')].map(i=>i.src).slice(0,3);

  if(!address||!type||!date){ alert('Заполните адрес, тип и дату.'); return; }
  if(!isBuilderDoor && photos.length===0){ alert('Добавьте хотя бы 1 фото (если дверь НЕ от застройщика).'); return; }

  try{
    const payload = { address, complex, city, type, date, isBuilderDoor, lockModel, extras, photos, builderPhotos, apiKey: ADMIN_KEY };
    const form = new FormData(); form.append('payload', JSON.stringify(payload));
    const resp = await fetch(API, { method:'POST', body: form });
    const j = await resp.json();
    if(!resp.ok || j.error) throw new Error(j.error||'GAS POST failed');
    alert('Сохранено');
    e.target.reset();
    byId('uploadSlots').querySelectorAll('img').forEach(n=>n.remove());
    byId('builderSlots').querySelectorAll('img').forEach(n=>n.remove());
    byId('dump').textContent = JSON.stringify(j,null,2);
  }catch(err){ alert('Ошибка сохранения: '+err.message); }
});

function fileToDataURL(file){ return new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(file); }); }

/** GAS fetcher (используем для подсказок и получения выбранного адреса) */
async function fetchSearch(query){
  const u = new URL(API); u.searchParams.set('q', query);
  const r = await fetch(u.toString(), { method:'GET' });
  if(!r.ok) throw new Error('GAS GET failed');
  const j = await r.json();
  (j.items||[]).forEach(it=>{
    it.builderPhotos = (it.builderPhotos||[]).filter(Boolean);
    (it.installs||[]).forEach(ins=>{ ins.photos = (ins.photos||[]).filter(Boolean); ins.extras = (ins.extras||[]).filter(Boolean); });
  });
  return j.items || [];
}

// Делегируем событие клика на весь контейнер с результатами
document.getElementById('results').addEventListener('click', function (e) {
    const img = e.target.closest('img'); // ловим клик только по картинкам
    if (!img) return; // кликнули не по картинке

    // Тут можно открыть лайтбокс или что угодно
    console.log('Клик по картинке:', img.src);
    openLightboxFrom(img); // твоя функция открытия
});

