/* Product page: gallery views, live 3D viewer, quantity, buy buttons, reviews, sticky bar. */
(() => {
const { $, $$, add, openCart, post, paint, find, ready } = window.W3D;
const id = $('main').dataset.product;
const stage = $('#viewer');
const still = stage.querySelector(':scope > .art');
const imgs = $$('.gimg', stage), credit = $('#gcredit');
let view = imgs.length ? 'ph0' : '3d';

function qty(){ const q = $('#qty'); q.value = Math.max(1, Math.min(20, parseInt(q.value, 10) || 1)); return +q.value }
$$('.qtybox button').forEach(b => b.addEventListener('click', () => { $('#qty').value = qty() + +b.dataset.step; qty() }));
$('#qty').addEventListener('change', qty);
document.addEventListener('click', e => { if (e.target.closest('[data-add-qty]')) add(id, qty(), stage) });
$('#buyNow').addEventListener('click', () => { add(id, qty(), null); openCart() });

// Gallery: photo tabs (printer parts), the live 3D viewer, and rendered stills (front, top, on a bed)
function show(v){
  view = v;
  $$('.gthumbs button').forEach(b => b.setAttribute('aria-selected', b.dataset.gview === v));
  const photo = v.startsWith('ph');
  stage.classList.toggle('photo', photo);
  imgs.forEach(im => im.classList.toggle('on', im.dataset.g === v));
  if (credit){ const cur = imgs.find(im => im.dataset.g === v); credit.textContent = cur ? cur.dataset.credit || '' : '' }
  const p = find(id);
  if (photo){
    if (window.STORE3D) window.STORE3D.unmountViewer();
    still.style.visibility = 'hidden';
  } else if (v === '3d' && window.STORE3D && p && !p.image){
    still.style.visibility = 'hidden';
    window.STORE3D.mountViewer(stage, p);
  } else {
    if (window.STORE3D) window.STORE3D.unmountViewer();
    still.style.visibility = '';
    still.dataset.view = v === '3d' ? 'model' : v;
    delete still.dataset.painted;
    paint(stage);
  }
}
$('.gthumbs').addEventListener('click', e => { const b = e.target.closest('[data-gview]'); if (b) show(b.dataset.gview) });
$('.gthumbs').addEventListener('keydown', e => {
  const tabs = $$('.gthumbs button'), i = tabs.findIndex(t => t.dataset.gview === view);
  const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (n){ e.preventDefault(); const t = tabs[(i + n + tabs.length) % tabs.length]; t.focus(); show(t.dataset.gview) }
});
show(view);
const start = () => ready.then(() => { if (view === '3d') show('3d') });
if (window.STORE3D) start(); else addEventListener('store3d:ready', start, {once:true});

// Review form: post, then reload so the server-rendered reviews update
$('#revForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button');
  btn.disabled = true;
  try { await post('/api/reviews', {productId:id, ...Object.fromEntries(new FormData(f))}); location.hash = 'reviews'; location.reload() }
  catch (err){ f.querySelector('.err').textContent = err.message; btn.disabled = false }
});

// Sticky add-to-cart bar once the main button scrolls out of view
const bar = $('#stickybuy');
new IntersectionObserver(([en]) => {
  const on = !en.isIntersecting && en.boundingClientRect.top < 0;
  bar.classList.toggle('show', on); bar.setAttribute('aria-hidden', !on);
  bar.querySelector('button').tabIndex = on ? 0 : -1;
}).observe($('#addBtn'));

// Highlight the current section in the sub-navigation
const links = $$('.subnav a');
const io = new IntersectionObserver(es => es.forEach(en => {
  if (en.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
}), {rootMargin:'-40% 0px -55% 0px'});
['details', 'specs', 'reviews', 'related'].forEach(s => { const el = document.getElementById(s); if (el) io.observe(el) });
})();
