/* Shop / category page: category chips, search and sort, kept in the URL. */
(() => {
const { $, $$, esc, t, prefix, card, paint, avg, ready } = window.W3D;
const params = new URLSearchParams(location.search);
let cat = params.get('cat') || 'All';
$('#q').value = params.get('q') || '';
$('#sort').value = params.get('sort') || '';
const DESC = {
  'All': t('Browse every 3D printing template, printer part and filament in the 3Dway catalog.'),
  '3D Templates': t('Tested, ready-to-print STL and 3MF templates with slicer settings included.'),
  'Printer Parts': t('Nozzles, extruders, build plates, motors and drivers that keep your 3D printer running.'),
  'Filament': t('PLA and PETG filament on 1 kg spools, the same filament we test every template with.')
};
let labels = {};
const label = c => labels[c] || c;
function sync(){
  const u = new URLSearchParams();
  if (cat !== 'All') u.set('cat', cat);
  if ($('#q').value) u.set('q', $('#q').value);
  if ($('#sort').value) u.set('sort', $('#sort').value);
  history.replaceState(null, '', prefix + '/shop' + (u.toString() ? '?' + u : ''));
  const h = cat === 'All' ? t('All products') : label(cat);
  $('#shopT').textContent = h; $('#crumbCat').textContent = h; $('#shopD').textContent = DESC[cat] || '';
  document.title = `${h} | 3Dway`;
  $$('#nav a').forEach(a => {
    const href = a.getAttribute('href').slice(prefix.length);
    const on = cat === 'All' ? href === '/shop' : href === '/shop?cat=' + encodeURIComponent(cat);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
}
function render(DB){
  const q = $('#q').value.toLowerCase().trim(), s = $('#sort').value;
  let list = DB.products.filter(p => (cat === 'All' || p.category === cat) && [p.name, p.title, p.desc, p.category, label(p.category)].join(' ').toLowerCase().includes(q));
  if (s === 'lo') list.sort((a, b) => a.price - b.price);
  if (s === 'hi') list.sort((a, b) => b.price - a.price);
  if (s === 'rate') list.sort((a, b) => avg(b) - avg(a));
  $('#grid').innerHTML = list.map(card).join('');
  $('#empty').hidden = list.length > 0;
  $('#count2').textContent = list.length === 1 ? t('1 product') : t('{n} products', {n:list.length});
  paint();
}
ready.then(DB => {
  if (!DB.products.length) return; // catalog did not load: keep the server-rendered grid
  labels = DB.categoryLabels || {};
  if (cat !== 'All' && !DB.categories.includes(cat)) cat = 'All';
  const chips = () => { $('#cats').innerHTML = ['All', ...DB.categories].map(c => `<button class="chip" aria-pressed="${c === cat}" data-cat="${esc(c)}">${esc(c === 'All' ? t('Everything') : label(c))}</button>`).join('') };
  chips(); sync(); render(DB);
  $('#cats').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; chips(); sync(); render(DB) });
  ['q', 'sort'].forEach(id => $('#' + id).addEventListener('input', () => { sync(); render(DB) }));
});
})();
