/* Home page: hero headline, category tiles, featured products, reviews. */
(() => {
const { $, esc, card, paint, stars, url, ready } = window.W3D;

// Hero headline prints once fonts are ready
const go = () => $('#hero').classList.add('go');
(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(go));
setTimeout(go, 1500);

const CAT = {
  '3D Templates': { text: 'STL and 3MF files, printed and tested by us, with slicer settings included.', pick: 't3', c: '#00A5B8', cta: 'Browse templates' },
  'Printer Parts': { text: 'Nozzles, extruders, build plates and drivers that ship to your door.', pick: 'p1', c: '#C9962B', cta: 'Browse printer parts' }
};
ready.then(DB => {
  $('#catTiles').innerHTML = DB.categories.map(c => {
    const list = DB.products.filter(p => p.category === c), meta = CAT[c] || {};
    const pick = DB.products.find(p => p.id === meta.pick && p.category === c) || list[0];
    return `<a class="cat" href="/shop?cat=${encodeURIComponent(c)}" style="--c:${esc(meta.c || (pick && pick.color) || '#00A5B8')}">
      <div><span class="n">${list.length} product${list.length === 1 ? '' : 's'}</span><h3>${esc(c)}</h3><p>${esc(meta.text || '')}</p><span class="go">${esc(meta.cta || 'Browse ' + c)}</span></div>
      ${pick ? `<span class="art" data-art="${esc(pick.id)}"></span>` : ''}</a>`;
  }).join('');
  // featured: badged products first, then most reviewed
  const feat = [...DB.products].sort((a, b) => (!!b.badge - !!a.badge) || (b.reviews.length - a.reviews.length)).slice(0, 4);
  $('#grid').innerHTML = feat.map(card).join('');
  const revs = DB.products.flatMap(p => p.reviews.map(r => ({...r, p}))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  $('#revs').innerHTML = revs.map(r => `<figure class="rev"><div class="stars" aria-label="${r.rating} out of 5">${stars(r.rating)}</div>
    <p>${esc(r.text)}</p><footer><span class="av" aria-hidden="true">${esc(r.name.trim()[0] || '?')}</span><span><b>${esc(r.name)}</b><a href="${url(r.p)}">${esc(r.p.name)}</a></span></footer></figure>`).join('')
    || '<p class="note">No reviews yet.</p>';
  paint();
});
})();
