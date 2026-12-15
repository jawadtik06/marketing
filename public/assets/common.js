/* 3Dway shared front end: data, product art, cart drawer, checkout, forms, header.
   Every page loads this. Page scripts (shop.js, product.js) use window.W3D.
   assets/scene.js adds 3D renders through window.STORE3D. */
window.W3D = (() => {
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
let DB = {products:[], settings:{currency:'$'}, categories:[]};
// language and currency come from the server (window.I18N); strings are keyed by their English text
const { lang, dir, prefix, cur, strings } = window.I18N;
const t = (s, v) => { const x = strings[s] || s; return v ? x.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : x };
const fmt = (n, c = cur) => Money.format(n, c, lang);          // an amount already in currency c
const money = usd => fmt(Money.convert(usd, cur, DB.settings)); // a catalog price
const nameOf = p => p.title || p.name;
const dec = n => { const s = Number.isInteger(n) ? String(n) : n.toFixed(1); return lang === 'en' ? s : s.replace('.', ',') };
const avg = p => p.reviews.length ? p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length : 0;
const stars = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const find = id => DB.products.find(x => x.id === id);
const url = p => `${prefix}/product/${p.id}/${slug(p.name)}`;
const ICON = {
  cart:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg>',
  tick:'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>'
};

// ---------- Product art: photo or pre-rendered 3D image, else a live 3D render, else the flat illustration ----------
function svgArt(p){
  const c = p.color, s = {
    cube:`<path d="M100 60l60 30v70l-60 30-60-30V90z" fill="#fff" fill-opacity=".9"/><path d="M100 60l60 30-60 30-60-30z" fill="#fff"/><path d="M100 120v70M40 90l60 30 60-30" stroke="${c}" stroke-width="3" fill="none"/>`,
    vase:`<path d="M80 50h40c0 25 30 40 30 80 0 30-20 50-50 50s-50-20-50-50c0-40 30-55 30-80z" fill="#fff"/><path d="M62 110h76M58 135h84M64 160h72" stroke="${c}" stroke-width="3"/>`,
    nozzle:`<path d="M75 45h50v45H75z" fill="#fff"/><path d="M80 90h40l-14 55h-12z" fill="#fff"/><path d="M96 145h8v22h-8z" fill="#fff"/><path d="M75 62h50M75 76h50" stroke="${c}" stroke-width="3"/>`,
    gear:`<circle cx="100" cy="100" r="48" fill="#fff"/><g fill="#fff">${Array.from({length:8},(_,i)=>`<rect x="88" y="38" width="24" height="26" transform="rotate(${i*45} 100 100)"/>`).join('')}</g><circle cx="100" cy="100" r="18" fill="${c}"/>`,
    plate:`<path d="M30 95l70-30 70 30-70 30z" fill="#fff"/><path d="M30 95v14l70 30 70-30V95l-70 30z" fill="#fff" fill-opacity=".7"/><path d="M60 95l40-17 40 17-40 17z" stroke="${c}" stroke-width="3" fill="none"/>`};
  return `<svg viewBox="0 0 200 200" role="img" aria-label="${esc(nameOf(p))}"><rect width="200" height="200" fill="${c}" fill-opacity=".85"/><g>${s[p.shape] || s.cube}</g></svg>`;
}
// views: 'card' (photo when the product has one, else the 3D render), 'model' (always the 3D render), front, top, bed
function art(p, view = 'card'){
  if (!p) return '';
  const ph = p.photos && p.photos[0];
  if (ph && view === 'card') return `<img src="/img/${esc(ph.src)}-640.webp" srcset="/img/${esc(ph.src)}-640.webp 640w, /img/${esc(ph.src)}-1280.webp 1280w" sizes="(max-width:720px) 50vw, 320px" alt="${esc(ph.alt || nameOf(p))}" style="object-position:${esc(ph.pos || '50% 50%')}" loading="lazy">`;
  if (p.image && view === 'card') return `<img src="${esc(p.image)}" alt="${esc(nameOf(p))}" loading="lazy">`;
  if (view === 'model') view = 'card';
  if (!p.image && (p.renders || []).includes(view)) return `<img src="/img/render/${esc(p.id)}-${view}.webp" alt="${esc(nameOf(p))}" loading="lazy">`;
  const u = window.STORE3D && window.STORE3D.thumb(p, view);
  if (u) return `<img src="${u}" alt="${esc(nameOf(p))}">`;
  return svgArt(p);
}
// fill every <span class="art" data-art="id" data-view="..."> on the page
function paint(root = document){
  $$('[data-art]', root).forEach(el => {
    const p = find(el.dataset.art), v = el.dataset.view || 'card';
    if (!p) return;
    const key = (window.STORE3D ? '3d' : 'flat') + v;
    if (el.dataset.painted === key || (!el.dataset.painted && el.querySelector('img'))) return; // already drawn by the server
    el.innerHTML = art(p, v); el.dataset.painted = key;
  });
}
function card(p){
  const a = avg(p), dig = p.type === 'digital';
  return `<article class="card">
    <a class="thumb${p.photos && p.photos.length ? ' has-ph' : ''}" href="${url(p)}" style="--c:${esc(p.color)}" tabindex="-1" aria-hidden="true">${p.photos && p.photos.length ? `<span class="art model" data-art="${esc(p.id)}" data-view="model"></span><span class="hov" data-off="${esc(t('Hover for 3D'))}" data-on="${esc(t('3D model'))}"></span>` : ''}<span class="art" data-art="${esc(p.id)}"></span>
      ${p.badge ? `<span class="tag" data-b="${esc(p.badge)}">${esc(p.badgeLabel || p.badge)}</span>` : ''}</a>
    <div class="info">
      <span class="kind${dig ? '' : ' ship'}">${esc(dig ? t('Digital file · STL / 3MF') : p.category === 'Filament' ? t('Filament · ships to you') : t('Printer part · ships to you'))}</span>
      <h3><a href="${url(p)}">${esc(nameOf(p))}</a></h3>
      <div class="stars" aria-label="${esc(t('{n} out of 5', {n:dec(a)}))}">${stars(a)}<i>${p.reviews.length ? `(${p.reviews.length})` : esc(t('No reviews yet'))}</i></div>
      <div class="row"><div class="price">${money(p.price)}${p.oldPrice ? `<s>${money(p.oldPrice)}</s>` : ''}</div></div>
      <button class="add" data-add="${esc(p.id)}" aria-label="${esc(t('Add {name} to cart', {name:nameOf(p)}))}">${ICON.cart}<span>${esc(t('Add to cart'))}</span></button>
    </div></article>`;
}

// ---------- Cart ----------
let cart = [], promoOn = false;
try { cart = JSON.parse(localStorage.getItem('w3d-cart') || '[]') } catch { cart = [] }
const count = () => cart.reduce((a, i) => a + i.qty, 0);
const save = () => { try { localStorage.setItem('w3d-cart', JSON.stringify(cart)) } catch {} const c = $('#count'); if (c) c.textContent = count() };
function bump(){ const b = $('#openCart'); if (!b) return; b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump') }
let toastT;
function toast(msg){ $('#toastT').textContent = msg; $('#toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('show'), 3200) }
function fly(fromEl, p){
  const target = $('#openCart').getBoundingClientRect();
  if (REDUCE || !fromEl || !fromEl.animate){ bump(); return }
  const r = fromEl.getBoundingClientRect(), el = document.createElement('div');
  el.className = 'fly'; el.innerHTML = `<span class="art">${art(p)}</span>`;
  Object.assign(el.style, {left:r.left + 'px', top:r.top + 'px', width:r.width + 'px', height:r.height + 'px'});
  document.body.appendChild(el);
  const dx = target.left + target.width / 2 - (r.left + r.width / 2), dy = target.top + target.height / 2 - (r.top + r.height / 2);
  el.animate([
    {transform:'translate(0,0) scale(1) rotate(0)', opacity:1},
    {transform:`translate(${dx * .35}px,${dy * .35 - 80}px) scale(.5) rotate(-8deg)`, opacity:1, offset:.45},
    {transform:`translate(${dx}px,${dy}px) scale(.06) rotate(12deg)`, opacity:.4}
  ], {duration:750, easing:'cubic-bezier(.5,0,.3,1)'}).onfinish = () => { el.remove(); bump() };
}
function add(id, qty = 1, srcEl){
  if (!DB.products.length){ ready.then(() => { if (DB.products.length) add(id, qty, srcEl) }); return }
  const p = find(id); if (!p) return;
  qty = Math.max(1, Math.min(20, qty | 0));
  const i = cart.find(x => x.id === id); i ? i.qty = Math.min(20, i.qty + qty) : cart.push({id, qty});
  save(); fly(srcEl, p); toast(t('{name} added to cart', {name:(qty > 1 ? qty + ' × ' : '') + nameOf(p)}));
}
const totals = (c = cur) => Money.totals(cart.filter(i => find(i.id)).map(i => { const p = find(i.id); return {price:p.price, qty:i.qty, physical:p.type === 'physical'} }), DB.settings, c, promoOn);
const X = `<button class="x" data-close aria-label="${esc(t('Close'))}">&times;</button>`;
const minus = s => '‎−' + s; // keeps the minus sign in front of the number in Arabic
function openCart(step = 'cart'){
  // wait for the catalog: filtering against an empty one would empty the cart
  if (!DB.products.length){ ready.then(() => { if (DB.products.length) openCart(step) }); return }
  cart = cart.filter(i => find(i.id)); save();
  const d = $('#cdBody');
  if (!cart.length){
    d.innerHTML = `${X}<h2>${esc(t('Your cart'))}</h2><div class="done"><p>${esc(t('Your cart is empty. Pick a template or a printer part to get started.'))}</p><a class="btn" href="${prefix}/shop">${esc(t('Browse the catalog'))}</a></div>`;
    if (!$('#cd').open) $('#cd').showModal(); return;
  }
  const s = totals(), other = cur === 'USD' ? 'MAD' : 'USD', S = DB.settings;
  const lines = cart.map(i => { const p = find(i.id), n = esc(nameOf(p)); return `<div class="line"><a class="pic" href="${url(p)}" tabindex="-1" aria-hidden="true"><span class="art">${art(p)}</span></a>
    <div><b><a href="${url(p)}">${n}</a></b><span class="qty"><button data-q="${p.id}" data-d="-1" aria-label="${esc(t('Remove one'))} ${n}">−</button>${i.qty}<button data-q="${p.id}" data-d="1" aria-label="${esc(t('Add one'))} ${n}">+</button></span></div>
    <span>${fmt(Money.round2(Money.convert(p.price, cur, S) * i.qty))}</span></div>` }).join('');
  const sum = `<div class="sum"><span>${esc(t('Subtotal'))}</span><span>${fmt(s.sub)}</span>${s.disc ? `<span>${esc(t('Discount ({code})', {code:S.promoCode}))}</span><span>${minus(fmt(s.disc))}</span>` : ''}
    <span>${esc(t('Shipping'))}</span><span>${s.phys ? (s.ship ? fmt(s.ship) : esc(t('Free'))) : esc(t('Not needed'))}</span><span class="t">${esc(t('Total'))}</span><span class="t">${fmt(s.total)}</span></div>
    <p class="vatline"><b>≈ ${fmt(totals(other).total, other)}</b> · ${esc(S.vatNote || '')}</p>`;
  if (step === 'cart'){
    d.innerHTML = `${X}<h2>${esc(t('Your cart'))}</h2>${lines}
      <div class="f"><label>${esc(t('Promo code'))}<input id="pc" placeholder="${esc(t('Enter a code'))}" value="${promoOn ? esc(S.promoCode) : ''}"></label><div class="err" id="pe"></div></div>${sum}
      <button class="btn" id="goPay">${esc(t('Checkout'))}</button>`;
  } else {
    d.innerHTML = `${X}<h2>${esc(t('Checkout'))}</h2>${sum}
      <form class="f" id="cf"><input name="name" placeholder="${esc(t('Full name'))}" autocomplete="name" aria-label="${esc(t('Full name'))}" required>
      <input name="email" type="email" placeholder="${esc(t('Email (files are sent here)'))}" autocomplete="email" aria-label="${esc(t('Email'))}" required>
      ${s.phys ? `<textarea name="address" rows="2" placeholder="${esc(t('Delivery address'))}" autocomplete="street-address" aria-label="${esc(t('Delivery address'))}" required></textarea>` : ''}
      <div class="pay" role="radiogroup" aria-label="${esc(t('Payment method'))}"><label><input type="radio" name="payment" value="card" checked>${esc(t('Card'))}</label><label><input type="radio" name="payment" value="paypal">PayPal</label>${s.phys ? `<label><input type="radio" name="payment" value="cod">${esc(t('Cash on delivery'))}</label>` : ''}</div>
      <p class="note" id="ppNote" hidden>${esc(t("PayPal doesn't support dirhams: you will be charged {total}.", {total:fmt(totals('USD').total, 'USD')}))}</p>
      <p class="note">${esc(t("Card and PayPal details are entered on the payment provider's secure page, never on this server."))}</p>
      <p class="note">${t('By placing your order you accept our <a>terms of sale</a>.').replace('<a>', `<a href="${prefix}/terms" target="_blank">`)}${cart.some(i => find(i.id)?.type === 'digital') ? ' ' + esc(t('Digital files are delivered right away, so the right of withdrawal does not apply to them once the link is sent.')) : ''}</p>
      <div class="err" id="ce" role="alert"></div><button class="btn"><span id="payLbl">${esc(t('Place order'))} · ${fmt(s.total)}</span></button>
      <button type="button" class="btn ghost" id="backCart">${esc(t('Back to cart'))}</button></form>`;
  }
  if (!$('#cd').open) $('#cd').showModal();
}
// PayPal orders are charged in USD even when prices are shown in dirhams
document.addEventListener('change', e => {
  if (e.target.name !== 'payment') return;
  const usd = e.target.value === 'paypal' && cur !== 'USD', c = usd ? 'USD' : cur;
  $('#ppNote').hidden = !usd;
  $('#payLbl').textContent = `${t('Place order')} · ${fmt(totals(c).total, c)}`;
});

async function post(u, body){
  const r = await fetch(prefix + u, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || t('The request failed. Check your connection and try again.'));
  return j;
}

// ---------- Events ----------
document.addEventListener('click', e => {
  const el = e.target.closest('button,a'); if (!el) return;
  if (el.dataset.add){ add(el.dataset.add, 1, el.closest('.card')?.querySelector('.thumb')) }
  else if (el.dataset.close !== undefined){ const dlg = el.closest('dialog'); if (dlg) dlg.close() }
  else if (el.dataset.q){ const i = cart.find(x => x.id === el.dataset.q); if (!i) return; i.qty += +el.dataset.d; if (i.qty < 1) cart = cart.filter(x => x !== i); save(); openCart() }
  else if (el.id === 'goPay'){
    const c = $('#pc').value.trim().toUpperCase();
    if (c && c !== DB.settings.promoCode.toUpperCase()){ $('#pe').textContent = t('That code is not valid. Check the spelling and try again.'); return }
    promoOn = !!c; openCart('pay');
  }
  else if (el.id === 'backCart') openCart();
  else if (el.id === 'openCart' || el.id === 'toastBtn'){ $('#toast').classList.remove('show'); openCart() }
  else if (el.id === 'menuBtn') toggleMenu();
  else if (el.id === 'copyCode'){
    const code = DB.settings.promoCode || $('#codeT').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(() => { el.textContent = t('Copied') }, () => { el.textContent = code })
      .finally(() => setTimeout(() => { el.textContent = t('Copy code') }, 2000));
  }
});
$('#cd').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close() });

document.addEventListener('submit', async e => {
  const f = e.target;
  if (f.id !== 'cf' && !f.dataset.api) return; // page scripts handle their own forms
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(f));
  const btn = f.querySelector('button:not([type=button])'); if (btn) btn.disabled = true;
  const msg = f.querySelector('.msg') || f.parentElement.querySelector('.msg');
  try {
    if (f.id === 'cf'){
      const j = await post('/api/orders', {items:cart, customer:{name:fd.name, email:fd.email, address:fd.address}, payment:fd.payment, promo:promoOn ? DB.settings.promoCode : ''});
      if (j.url){ location.href = j.url; return }
      cart = []; promoOn = false; save();
      $('#cdBody').innerHTML = `${X}<div class="done"><div class="tick">${ICON.tick}</div><h2>${esc(t('Order placed'))}</h2><p>${esc(t('Order {id} is confirmed. A receipt is on its way to your email.', {id:j.orderId}))}</p><button class="btn" data-close>${esc(t('Keep shopping'))}</button></div>`;
    } else {
      await post(f.dataset.api, fd);
      if (msg){ msg.className = 'msg ok'; msg.textContent = f.dataset.ok || t('Sent.') }
      f.reset();
    }
  } catch (err){
    const el = f.querySelector('.err') || msg;
    if (el){ el.textContent = err.message; if (el.classList.contains('msg')) el.className = 'msg err' }
  } finally { if (btn && btn.isConnected) btn.disabled = false }
});

// ---------- Header ----------
const hdr = $('#hdr');
const onScroll = () => hdr && hdr.classList.toggle('solid', scrollY > 40);
addEventListener('scroll', onScroll, {passive:true}); onScroll();
function toggleMenu(force){
  const b = $('#menuBtn'), n = $('#nav'), open = force ?? b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', open); b.setAttribute('aria-label', open ? t('Close menu') : t('Open menu'));
  n.classList.toggle('open', open); document.body.classList.toggle('menu-open', open);
}
$('#nav')?.addEventListener('click', e => { if (e.target.closest('a')) toggleMenu(false) });
addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) toggleMenu(false) });
// mark the current page in the menu
(() => {
  const path = location.pathname.slice(prefix.length) || '/', here = path + location.search;
  let best = null;
  $$('#nav a').forEach(a => { const h = a.getAttribute('href').slice(prefix.length); if (here === h || (h !== '/shop' && here.startsWith(h + '/')) || (h === '/shop' && path.startsWith('/product/'))) best = best || a });
  if (!best && path === '/shop' && !location.search) best = $(`#nav a[href="${prefix}/shop"]`);
  if (best) best.setAttribute('aria-current', 'page');
})();

// ---------- Language and currency menu ----------
const loc = $('#loc');
document.addEventListener('click', e => {
  const a = e.target.closest('[data-lang],[data-cur]');
  if (!a){ if (loc && loc.open && !loc.contains(e.target)) loc.open = false; return }
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (a.dataset.cur){
    e.preventDefault();
    document.cookie = `cur=${a.dataset.cur}; path=/; max-age=31536000; samesite=lax`;
    location.reload();
  } else { // the shop filters change the address bar, so build the link from the current page
    e.preventDefault();
    const path = location.pathname.slice(prefix.length) || '/';
    location.href = (a.dataset.lang === 'en' ? '' : '/' + a.dataset.lang) + path + location.search + location.hash;
  }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && loc && loc.open){ loc.open = false; loc.querySelector('summary').focus() } });

// ---------- Contact map: a static image first, the live map on request ----------
$('#mapLive')?.addEventListener('click', e => {
  const b = e.currentTarget, f = document.createElement('iframe');
  f.title = $('#map img').alt;
  $('#map').append(f); b.remove();
  // give the frame its size first: the map keeps a 400x300 default if it starts without one
  requestAnimationFrame(() => requestAnimationFrame(() => { f.src = b.dataset.src }));
});

// ---------- Boot ----------
const ready = fetch(prefix + '/api/products').then(r => r.json()).then(d => {
  DB = d;
  const ord = new URLSearchParams(location.search).get('order');
  if (ord){ $('#promo').textContent = t('Payment received. Order {id}: check your email for your download links.', {id:ord}); cart = [] }
  save(); paint();
  return DB;
}).catch(() => { console.warn('Catalog failed to load'); return DB });
addEventListener('store3d:ready', () => ready.then(() => paint()));
save();

return { $, $$, esc, t, prefix, nameOf, money, avg, stars, find, url, art, paint, card, add, openCart, toast, post, ready, get DB(){ return DB } };
})();
