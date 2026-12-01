/* 3Dway shared front end: data, product art, cart drawer, checkout, forms, header.
   Every page loads this. Page scripts (home.js, shop.js, product.js) use window.W3D.
   assets/scene.js adds 3D renders through window.STORE3D. */
window.W3D = (() => {
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
let DB = {products:[], settings:{currency:'$'}, categories:[]};
const money = n => DB.settings.currency + n.toFixed(2);
const avg = p => p.reviews.length ? p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length : 0;
const stars = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const find = id => DB.products.find(x => x.id === id);
const url = p => `/product/${p.id}/${slug(p.name)}`;
const ICON = {
  cart:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg>',
  tick:'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>'
};

// ---------- Product art: 3D render when ready, else uploaded image, else flat illustration ----------
function svgArt(p){
  const c = p.color, s = {
    cube:`<path d="M100 60l60 30v70l-60 30-60-30V90z" fill="#fff" fill-opacity=".9"/><path d="M100 60l60 30-60 30-60-30z" fill="#fff"/><path d="M100 120v70M40 90l60 30 60-30" stroke="${c}" stroke-width="3" fill="none"/>`,
    vase:`<path d="M80 50h40c0 25 30 40 30 80 0 30-20 50-50 50s-50-20-50-50c0-40 30-55 30-80z" fill="#fff"/><path d="M62 110h76M58 135h84M64 160h72" stroke="${c}" stroke-width="3"/>`,
    nozzle:`<path d="M75 45h50v45H75z" fill="#fff"/><path d="M80 90h40l-14 55h-12z" fill="#fff"/><path d="M96 145h8v22h-8z" fill="#fff"/><path d="M75 62h50M75 76h50" stroke="${c}" stroke-width="3"/>`,
    gear:`<circle cx="100" cy="100" r="48" fill="#fff"/><g fill="#fff">${Array.from({length:8},(_,i)=>`<rect x="88" y="38" width="24" height="26" transform="rotate(${i*45} 100 100)"/>`).join('')}</g><circle cx="100" cy="100" r="18" fill="${c}"/>`,
    plate:`<path d="M30 95l70-30 70 30-70 30z" fill="#fff"/><path d="M30 95v14l70 30 70-30V95l-70 30z" fill="#fff" fill-opacity=".7"/><path d="M60 95l40-17 40 17-40 17z" stroke="${c}" stroke-width="3" fill="none"/>`};
  return `<svg viewBox="0 0 200 200" role="img" aria-label="${esc(p.name)}"><rect width="200" height="200" fill="${c}" fill-opacity=".85"/><g>${s[p.shape] || s.cube}</g></svg>`;
}
// views: 'card' (photo when the product has one, else the 3D render), 'model' (always the 3D render), front, top, bed
function art(p, view = 'card'){
  if (!p) return '';
  const ph = p.photos && p.photos[0];
  if (ph && view === 'card') return `<img src="/img/${esc(ph.src)}-640.webp" srcset="/img/${esc(ph.src)}-640.webp 640w, /img/${esc(ph.src)}-1280.webp 1280w" sizes="(max-width:720px) 50vw, 320px" alt="${esc(ph.alt || p.name)}" style="object-position:${esc(ph.pos || '50% 50%')}" loading="lazy">`;
  if (p.image && view === 'card') return `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`;
  if (view === 'model') view = 'card';
  const u = window.STORE3D && window.STORE3D.thumb(p, view);
  if (u) return `<img src="${u}" alt="${esc(p.name)}${view === 'card' ? '' : ', ' + view + ' view'}">`;
  return svgArt(p);
}
// fill every <span class="art" data-art="id" data-view="..."> on the page
function paint(root = document){
  $$('[data-art]', root).forEach(el => {
    const p = find(el.dataset.art), v = el.dataset.view || 'card';
    if (!p) return;
    const key = (window.STORE3D ? '3d' : 'flat') + v;
    if (el.dataset.painted === key) return;
    el.innerHTML = art(p, v); el.dataset.painted = key;
  });
}
function card(p){
  const a = avg(p), dig = p.type === 'digital';
  return `<article class="card">
    <a class="thumb${p.photos && p.photos.length ? ' has-ph' : ''}" href="${url(p)}" style="--c:${esc(p.color)}" tabindex="-1" aria-hidden="true">${p.photos && p.photos.length ? `<span class="art model" data-art="${esc(p.id)}" data-view="model"></span>` : ''}<span class="art" data-art="${esc(p.id)}"></span>
      ${p.badge ? `<span class="tag" data-b="${esc(p.badge)}">${esc(p.badge)}</span>` : ''}</a>
    <div class="info">
      <span class="kind${dig ? '' : ' ship'}">${dig ? 'Digital file · STL / 3MF' : esc(p.category === 'Filament' ? 'Filament' : 'Printer part') + ' · ships to you'}</span>
      <h3><a href="${url(p)}">${esc(p.name)}</a></h3>
      <div class="stars" aria-label="${a.toFixed(1)} out of 5">${stars(a)}<i>${p.reviews.length ? `(${p.reviews.length})` : 'No reviews yet'}</i></div>
      <div class="row"><div class="price">${money(p.price)}${p.oldPrice ? `<s>${money(p.oldPrice)}</s>` : ''}</div></div>
      <button class="add" data-add="${esc(p.id)}" aria-label="Add ${esc(p.name)} to cart">${ICON.cart}<span>Add to cart</span></button>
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
  const p = find(id); if (!p) return;
  qty = Math.max(1, Math.min(20, qty | 0));
  const i = cart.find(x => x.id === id); i ? i.qty = Math.min(20, i.qty + qty) : cart.push({id, qty});
  save(); fly(srcEl, p); toast(`${qty > 1 ? qty + ' × ' : ''}${p.name} added to cart`);
}
function totals(){
  const S = DB.settings; let sub = 0, phys = false;
  cart.forEach(i => { const p = find(i.id); if (p){ sub += p.price * i.qty; if (p.type === 'physical') phys = true } });
  const disc = promoOn ? sub * S.promoPercent / 100 : 0, after = sub - disc, ship = phys && sub < S.freeShippingOver ? S.shippingFee : 0;
  return {sub, disc, ship, phys, total:after + ship};
}
const X = '<button class="x" data-close aria-label="Close">&times;</button>';
function openCart(step = 'cart'){
  cart = cart.filter(i => find(i.id)); save();
  const d = $('#cdBody');
  if (!cart.length){
    d.innerHTML = `${X}<h2>Your cart</h2><div class="done"><p>Your cart is empty. Pick a template or a printer part to get started.</p><a class="btn" href="/shop">Browse the catalog</a></div>`;
    if (!$('#cd').open) $('#cd').showModal(); return;
  }
  const t = totals();
  const lines = cart.map(i => { const p = find(i.id); return `<div class="line"><a class="pic" href="${url(p)}" tabindex="-1" aria-hidden="true"><span class="art">${art(p)}</span></a>
    <div><b><a href="${url(p)}">${esc(p.name)}</a></b><span class="qty"><button data-q="${p.id}" data-d="-1" aria-label="Remove one ${esc(p.name)}">−</button>${i.qty}<button data-q="${p.id}" data-d="1" aria-label="Add one ${esc(p.name)}">+</button></span></div>
    <span>${money(p.price * i.qty)}</span></div>` }).join('');
  const sum = `<div class="sum"><span>Subtotal</span><span>${money(t.sub)}</span>${t.disc ? `<span>Discount (${esc(DB.settings.promoCode)})</span><span>−${money(t.disc)}</span>` : ''}
    <span>Shipping</span><span>${t.phys ? (t.ship ? money(t.ship) : 'Free') : 'Not needed'}</span><span class="t">Total</span><span class="t">${money(t.total)}</span></div>
    <p class="vatline">${esc(DB.settings.vatNote || '')}</p>`;
  if (step === 'cart'){
    d.innerHTML = `${X}<h2>Your cart</h2>${lines}
      <div class="f"><label>Promo code<input id="pc" placeholder="Enter a code" value="${promoOn ? esc(DB.settings.promoCode) : ''}"></label><div class="err" id="pe"></div></div>${sum}
      <button class="btn" id="goPay">Checkout</button>`;
  } else {
    d.innerHTML = `${X}<h2>Checkout</h2>${sum}
      <form class="f" id="cf"><input name="name" placeholder="Full name" autocomplete="name" aria-label="Full name" required>
      <input name="email" type="email" placeholder="Email (files are sent here)" autocomplete="email" aria-label="Email" required>
      ${t.phys ? '<textarea name="address" rows="2" placeholder="Delivery address" autocomplete="street-address" aria-label="Delivery address" required></textarea>' : ''}
      <div class="pay" role="radiogroup" aria-label="Payment method"><label><input type="radio" name="payment" value="card" checked>Card</label><label><input type="radio" name="payment" value="paypal">PayPal</label>${t.phys ? '<label><input type="radio" name="payment" value="cod">Cash on delivery</label>' : ''}</div>
      <p class="note">Card and PayPal details are entered on the payment provider's secure page, never on this server.</p>
      <p class="note">By placing your order you accept our <a href="/terms" target="_blank">terms of sale</a>.${cart.some(i => find(i.id)?.type === 'digital') ? ' Digital files are delivered right away, so the right of withdrawal does not apply to them once the link is sent.' : ''}</p>
      <div class="err" id="ce" role="alert"></div><button class="btn">Place order · ${money(t.total)}</button>
      <button type="button" class="btn ghost" id="backCart">Back to cart</button></form>`;
  }
  if (!$('#cd').open) $('#cd').showModal();
}

async function post(u, body){
  const r = await fetch(u, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The request failed. Check your connection and try again.');
  return j;
}

// ---------- Events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.dataset.add){ add(t.dataset.add, 1, t.closest('.card')?.querySelector('.thumb')) }
  else if (t.dataset.close !== undefined){ const dlg = t.closest('dialog'); if (dlg) dlg.close() }
  else if (t.dataset.q){ const i = cart.find(x => x.id === t.dataset.q); if (!i) return; i.qty += +t.dataset.d; if (i.qty < 1) cart = cart.filter(x => x !== i); save(); openCart() }
  else if (t.id === 'goPay'){
    const c = $('#pc').value.trim().toUpperCase();
    if (c && c !== DB.settings.promoCode.toUpperCase()){ $('#pe').textContent = 'That code is not valid. Check the spelling and try again.'; return }
    promoOn = !!c; openCart('pay');
  }
  else if (t.id === 'backCart') openCart();
  else if (t.id === 'openCart' || t.id === 'toastBtn'){ $('#toast').classList.remove('show'); openCart() }
  else if (t.id === 'menuBtn') toggleMenu();
  else if (t.id === 'copyCode'){
    const code = DB.settings.promoCode || $('#codeT').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(() => { t.textContent = 'Copied' }, () => { t.textContent = code })
      .finally(() => setTimeout(() => { t.textContent = 'Copy code' }, 2000));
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
      $('#cdBody').innerHTML = `${X}<div class="done"><div class="tick">${ICON.tick}</div><h2>Order placed</h2><p>Order <b>${esc(j.orderId)}</b> is confirmed. A receipt is on its way to your email.</p><button class="btn" data-close>Keep shopping</button></div>`;
    } else {
      await post(f.dataset.api, fd);
      if (msg){ msg.className = 'msg ok'; msg.textContent = f.dataset.ok || 'Sent.' }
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
  b.setAttribute('aria-expanded', open); b.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  n.classList.toggle('open', open); document.body.classList.toggle('menu-open', open);
}
$('#nav')?.addEventListener('click', e => { if (e.target.closest('a')) toggleMenu(false) });
addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) toggleMenu(false) });
// mark the current page in the menu
(() => {
  const here = location.pathname + location.search;
  let best = null;
  $$('#nav a').forEach(a => { const h = a.getAttribute('href'); if (here === h || (h !== '/shop' && here.startsWith(h + '/')) || (h === '/shop' && location.pathname.startsWith('/product/'))) best = best || a });
  if (!best && location.pathname === '/shop' && !location.search) best = $('#nav a[href="/shop"]');
  if (best) best.setAttribute('aria-current', 'page');
})();

// ---------- Boot ----------
const ready = fetch('/api/products').then(r => r.json()).then(d => {
  DB = d;
  const ord = new URLSearchParams(location.search).get('order');
  if (ord){ $('#promo').textContent = `Payment received. Order ${ord}: check your email for your download links.`; cart = [] }
  save(); paint();
  return DB;
}).catch(() => { console.warn('Catalog failed to load'); return DB });
addEventListener('store3d:ready', () => ready.then(() => paint()));
save();

return { $, $$, esc, money, avg, stars, find, url, art, paint, card, add, openCart, toast, post, ready, get DB(){ return DB } };
})();
