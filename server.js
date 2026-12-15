require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sendMail = require('./lib/mailer');
const I18n = require('./lib/i18n');
const Money = require('./public/assets/money.js');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;
const SECRET = process.env.DOWNLOAD_SECRET || 'dev-secret-change-me';
const stripe = process.env.STRIPE_SECRET_KEY ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;
const DATA = path.join(__dirname, 'data');
const FILES = path.join(__dirname, 'private-files');

const read = (n, fb) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, n), 'utf8')); } catch { return fb; } };
const write = (n, d) => fs.writeFileSync(path.join(DATA, n), JSON.stringify(d, null, 2));
const clean = (s, max = 200) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, max);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const { LANGS } = I18n;
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------- Signed download links ----------
const sign = (oid, pid, exp) => crypto.createHmac('sha256', SECRET).update(`${oid}.${pid}.${exp}`).digest('hex');
const linkFor = (order, pid) => {
  const exp = Date.now() + 7 * 864e5;
  return `${BASE}/download/${order.id}/${pid}/${exp}/${sign(order.id, pid, exp)}`;
};

// ---------- Mark paid + email the files ----------
async function fulfill(orderId) {
  const orders = read('orders.json', []);
  const order = orders.find((o) => o.id === orderId);
  if (!order || order.status === 'paid' || order.status === 'shipped') return;
  order.status = 'paid';
  order.paidAt = new Date().toISOString();
  write('orders.json', orders);
  const products = read('products.json', { products: [] }).products;
  const lang = LANGS[order.lang] ? order.lang : 'en', T = (k, v) => I18n.t(lang, k, v);
  const digital = order.lines.map((l) => products.find((p) => p.id === l.id)).filter((p) => p && p.type === 'digital' && p.file);
  const links = digital.map((p) => `<li><a href="${linkFor(order, p.id)}">${T('Download {name}', { name: T(p.name) })}</a></li>`).join('');
  const html = `<div dir="${LANGS[lang].dir}" lang="${lang}"><h2>${T('Thank you for your order {id}', { id: order.id })}</h2><p>${T('Hi {name}, your payment is confirmed.', { name: order.customer.name })}</p>`
    + (links ? `<p>${T('Your files (links work for 7 days):')}</p><ul>${links}</ul>` : '')
    + (order.lines.some((l) => products.find((p) => p.id === l.id)?.type === 'physical') ? `<p>${T('Your printer parts will be shipped soon.')}</p>` : '')
    + `<p>${T('Total paid: {total}', { total: Money.format(order.total, order.currency || 'USD', lang) })}</p><p>3Dway</p></div>`;
  try { await sendMail(order.customer.email, T('3Dway order {id}', { id: order.id }), html); } catch (e) { console.error('Email failed:', e.message); }
}

// ---------- Stripe webhook (needs the raw body, so it goes before express.json) ----------
app.post('/api/stripe-webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!stripe) return res.sendStatus(404);
  let ev;
  try { ev = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); }
  catch { return res.status(400).send('Invalid signature'); }
  if (ev.type === 'checkout.session.completed') fulfill(ev.data.object.client_reference_id);
  res.json({ received: true });
});

app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
// 3D and animation libraries are served from here, so the site does not depend on a CDN
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three'), { index: false, maxAge: '7d' }));
app.use('/vendor/gsap', express.static(path.join(__dirname, 'node_modules', 'gsap', 'dist'), { index: false, maxAge: '7d' }));

// ---------- Language (/fr/..., /ar/..., English at the root) and currency (cookie "cur") ----------
app.use((req, res, next) => {
  const m = req.url.match(/^\/(fr|ar|en)(?=\/|\?|$)/);
  if (m && m[1] === 'en') return res.redirect(301, req.url.slice(3).replace(/^(?!\/)/, '/').replace(/^[\/\\]{2,}/, '/'));
  req.lang = m ? m[1] : 'en';
  if (m) req.url = req.url.slice(3).replace(/^(?!\/)/, '/');
  const c = /(?:^|;\s*)cur=(\w+)/.exec(req.headers.cookie || '');
  req.cur = c && Money.CURRENCIES.includes(c[1]) ? c[1] : LANGS[req.lang].currency;
  req.t = (s, v) => I18n.t(req.lang, s, v);
  next();
});
// works without JavaScript too; "to" must be a path on this site
app.get('/currency/:cur', (req, res) => {
  const to = /^\/(?![\/\\])/.test(req.query.to || '') ? req.query.to : '/';
  if (Money.CURRENCIES.includes(req.params.cur)) res.cookie('cur', req.params.cur, { maxAge: 365 * 864e5, sameSite: 'lax', path: '/' });
  res.redirect(303, to);
});

// ---------- Pages (tiny template engine: {{>partial}}, {{var}} escaped, {{{var}}} raw) ----------
const VIEWS = path.join(__dirname, 'views');
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const productUrl = (p) => `/product/${p.id}/${slug(p.name)}`;
const avgOf = (p) => (p.reviews.length ? p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length : 0);
const starsOf = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const fmtDate = (d, lang = 'en') => new Date(d + 'T12:00:00Z').toLocaleDateString(LANGS[lang].locale, { day: 'numeric', month: 'long', year: 'numeric' });
const fmtNum = (n, lang, dec = 1) => (lang === 'en' ? n.toFixed(dec) : n.toFixed(dec).replace('.', ','));
// price helpers bound to one request: P.m(usd) is the display price, P.alt(usd) the same price in the other currency
function pricer(req, S) {
  const { cur, lang } = req, other = cur === 'USD' ? 'MAD' : 'USD';
  return { m: (usd, trim) => Money.format(Money.convert(usd, cur, S), cur, lang, trim), alt: (usd) => Money.format(Money.convert(usd, other, S), other, lang) };
}

// Pre-rendered 3D images (npm run renders). They show without WebGL or JavaScript.
// A product changed since the last run no longer matches its key, so the browser renders it live instead.
const renderKey = (p) => [p.id, p.shape, p.color, p.type, p.name].join('|');
const renders = () => read('renders.json', {});
const renderUrl = (p, view, R = renders()) => (!p.image && R[p.id] && R[p.id].key === renderKey(p) && R[p.id].views.includes(view) ? `/img/render/${p.id}-${view}.webp` : '');
function artHtml(p, view, { cls = '', alt = '', eager = false } = {}) {
  const u = renderUrl(p, view === 'model' ? 'card' : view);
  return `<span class="art${cls}" data-art="${escH(p.id)}" data-view="${view}">${u ? `<img src="${escH(u)}" alt="${escH(alt)}" width="960" height="960" ${eager ? '' : 'loading="lazy" '}decoding="async">` : ''}</span>`;
}

function render(req, res, name, vars = {}, status = 200) {
  const db = read('products.json', { settings: {}, products: [], categories: [] });
  const S = db.settings, C = S.contact || {}, { lang, cur, t } = req, L = LANGS[lang], P = pricer(req, S);
  const here = req.path + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
  const canonPath = vars.path || req.path;
  const all = {
    title: '3Dway | ' + t('3D printing templates and printer parts'),
    description: t('Tested, ready-to-print 3D templates and reliable 3D printer parts. Files arrive by email right after payment.'),
    canonical: BASE + L.prefix + canonPath, base: BASE, ogType: 'website', ogImage: BASE + '/og-image.jpg', year: new Date().getFullYear(),
    email: C.email, phone: C.phone, phoneHref: String(C.phone || '').replace(/[^+\d]/g, ''), address: t(C.address), hours: t(C.hours),
    company: t(C.company), host: t(C.host), vatNote: t(S.vatNote), freeShipM: P.m(S.freeShippingOver, true), shipFeeM: P.m(S.shippingFee, true), rateMad: S.rates?.MAD,
    lang, dir: L.dir, ogLocale: L.locale.replace('-', '_'), langShort: L.short, curShort: cur === 'MAD' && lang === 'ar' ? 'درهم' : cur,
    langLinks: Object.entries(LANGS).map(([k, x]) => `<a data-lang="${k}" lang="${k}" hreflang="${k}" href="${escH(x.prefix + here)}"${k === lang ? ' aria-current="true"' : ''}>${x.name}</a>`).join(''),
    curLinks: [['MAD', 'Moroccan dirham'], ['USD', 'US dollar']].map(([k, n]) => `<a rel="nofollow" data-cur="${k}" hreflang="${lang}" href="/currency/${k}?to=${escH(encodeURIComponent(L.prefix + here))}"${k === cur ? ' aria-current="true"' : ''}><b>${k}</b> ${escH(t(n))}</a>`).join(''),
    alternates: status === 200 ? Object.entries(LANGS).map(([k, x]) => `<link rel="alternate" hreflang="${k}" href="${escH(BASE + x.prefix + canonPath)}">`).join('') + `<link rel="alternate" hreflang="x-default" href="${escH(BASE + canonPath)}">` : '',
    langFont: lang === 'ar' ? '<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet">' : '',
    i18nJson: JSON.stringify({ lang, dir: L.dir, prefix: L.prefix, cur, strings: I18n.client(lang) }).replace(/</g, '\\u003c'),
    promoCode: S.promoCode, promoPercent: S.promoPercent, page: name, ...vars
  };
  let html = fs.readFileSync(path.join(VIEWS, name + '.html'), 'utf8');
  for (let i = 0; i < 3; i++) html = html.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, n) => fs.readFileSync(path.join(VIEWS, 'partials', n + '.html'), 'utf8'));
  html = I18n.template(lang, html);
  // single pass, so text inserted by a variable is never re-scanned
  html = html.replace(/\{\{\{\s*(\w+)\s*\}\}\}|\{\{\s*(\w+)\s*\}\}/g, (_, raw, k) => (raw ? all[raw] ?? '' : escH(all[k])));
  // keep visitors in their language: prefix internal page links (not files, and not links that carry their own hreflang)
  if (L.prefix) html = html.replace(/(<a\b(?![^>]*\shreflang=)[^>]*\shref=")\/(?!\/|img\/|assets\/|vendor\/|brand\/)/g, `$1${L.prefix}/`);
  res.status(status).type('html').send(html);
}

// ---------- Photos: public/img/<key>-640.webp and -1280.webp ----------
const srcsetOf = (k) => `/img/${k}-640.webp 640w, /img/${k}-1280.webp 1280w`;
function photo(ph, { cls = '', sizes = '100vw', eager = false, w = 640 } = {}) {
  if (!ph) return '';
  return `<img${cls ? ` class="${cls}"` : ''} src="/img/${escH(ph.src)}-${w}.webp" srcset="${srcsetOf(escH(ph.src))}" sizes="${sizes}" alt="${escH(ph.alt || '')}"${ph.pos ? ` style="object-position:${escH(ph.pos)}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
const avatarOf = (r) => (r.avatar && /^[a-z0-9-]+$/.test(r.avatar) && fs.existsSync(path.join(__dirname, 'public', 'img', 'avatars', r.avatar + '.webp'))
  ? `<span class="av"><img src="/img/avatars/${r.avatar}.webp" alt="" loading="lazy" width="42" height="42"></span>`
  : `<span class="av" aria-hidden="true">${escH(String(r.name || '?').trim()[0] || '?')}</span>`);
const credits = () => Object.fromEntries(read('credits.json', []).map((c) => [c.key, c]));
const creditLine = (c, t) => c ? t('Photo: {artist}, {license}', { artist: c.artist, license: c.license }) : '';
const starsHtml = (n, req) => `aria-label="${escH(req.t('{n} out of 5', { n: fmtNum(n, req.lang, Number.isInteger(n) ? 0 : 1) }))}">${starsOf(n)}`;
// same markup as card() in public/assets/common.js
function cardHtml(p, req, S) {
  const { t } = req, P = pricer(req, S), a = avgOf(p), dig = p.type === 'digital', ph = (p.photos || [])[0], name = t(p.name);
  return `<article class="card"><a class="thumb${ph ? ' has-ph' : ''}" href="${productUrl(p)}" style="--c:${escH(p.color)}" tabindex="-1" aria-hidden="true">${ph
    ? `${artHtml(p, 'model', { cls: ' model' })}<span class="art" data-art="${escH(p.id)}">${photo({ ...ph, alt: t(ph.alt) }, { sizes: '(max-width:720px) 50vw, 320px' })}</span><span class="hov" data-off="${escH(t('Hover for 3D'))}" data-on="${escH(t('3D model'))}"></span>`
    : artHtml(p, 'card')}${p.badge ? `<span class="tag" data-b="${escH(p.badge)}">${escH(t(p.badge))}</span>` : ''}</a>
  <div class="info"><span class="kind${dig ? '' : ' ship'}">${escH(dig ? t('Digital file · STL / 3MF') : p.category === 'Filament' ? t('Filament · ships to you') : t('Printer part · ships to you'))}</span>
  <h3><a href="${productUrl(p)}">${escH(name)}</a></h3>
  <div class="stars" ${starsHtml(a, req)}<i>${p.reviews.length ? `(${p.reviews.length})` : escH(t('No reviews yet'))}</i></div>
  <div class="row"><div class="price">${escH(P.m(p.price))}${p.oldPrice ? `<s>${escH(P.m(p.oldPrice))}</s>` : ''}</div></div>
  <button class="add" data-add="${escH(p.id)}" aria-label="${escH(t('Add {name} to cart', { name }))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg><span>${escH(t('Add to cart'))}</span></button></div></article>`;
}
function guideCard(x, req, first) {
  const { t, lang } = req;
  return `<a class="gcard" href="/blog/${escH(x.slug)}"><div class="gimg">${x.cover ? photo({ src: x.cover, alt: t(x.coverAlt) }, { sizes: first ? '(max-width:960px) 100vw, 700px' : '(max-width:720px) 100vw, 400px' }) : ''}</div>
  <div><p class="note"><time datetime="${escH(x.date)}">${fmtDate(x.date, lang)}</time> · ${escH(t('{n} min read', { n: x.mins }))}</p><h3>${escH(t(x.title))}</h3><p>${escH(t(x.excerpt))}</p></div></a>`;
}

app.get('/', (req, res) => {
  const db = read('products.json', { settings: {}, products: [] }), S = db.settings, posts = read('posts.json', []), { t } = req;
  const all = db.products.flatMap((p) => p.reviews.map((r) => ({ ...r, p })));
  const avg = all.length ? all.reduce((a, r) => a + r.rating, 0) / all.length : 0;
  const feat = [...db.products].sort((a, b) => (!!b.badge - !!a.badge) || (b.reviews.length - a.reviews.length)).slice(0, 4);
  const by = (id) => db.products.find((p) => p.id === id) || db.products[0], hp = by('t3');
  const count = (c) => db.products.filter((p) => p.category === c).length;
  render(req, res, 'home', {
    featuredHtml: feat.map((p) => cardHtml(p, req, S)).join(''),
    reviewsHtml: all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((r) => `<figure class="rev"><div class="stars" ${starsHtml(r.rating, req)}</div>
      <p dir="auto">${escH(t(r.text))}</p><footer>${avatarOf(r)}<span><b><bdi>${escH(r.name)}</bdi></b><a href="${productUrl(r.p)}">${escH(t(r.p.name))}</a></span></footer></figure>`).join('') || `<p class="note">${escH(t('No reviews yet'))}</p>`,
    guidesHtml: posts.slice(0, 3).map((x) => guideCard(x, req)).join(''),
    avgAll: fmtNum(avg, req.lang), starsAll: starsOf(avg), reviewTotal: all.length, productTotal: db.products.length,
    tplCount: count('3D Templates'), partCount: count('Printer Parts'), filCount: count('Filament'),
    artTpl: artHtml(by('t3'), 'model'), artPart: artHtml(by('p2'), 'model'), artFil: artHtml(by('f1'), 'model'),
    hpUrl: productUrl(hp), hpName: t(hp.name), hpPrice: pricer(req, S).m(hp.price), hpArt: artHtml(hp, 'card', { eager: true }),
    heroCredit: creditLine(credits()['hero-workbench'], t)
  });
});

const SHOP_DESC = {
  '': 'Browse every 3D printing template, printer part and filament in the 3Dway catalog.',
  '3D Templates': 'Tested, ready-to-print STL and 3MF templates with slicer settings included.',
  'Printer Parts': 'Nozzles, extruders, build plates, motors and drivers that keep your 3D printer running.',
  'Filament': 'PLA and PETG filament on 1 kg spools, the same filament we test every template with.'
};
app.get('/shop', (req, res) => {
  const db = read('products.json', { categories: [], products: [], settings: {} }), { t } = req;
  const cat = db.categories.includes(req.query.cat) ? req.query.cat : '', heading = cat ? t(cat) : t('All products');
  render(req, res, 'shop', {
    title: `${heading} | 3Dway`, description: t(SHOP_DESC[cat] || ''), heading,
    path: '/shop' + (cat ? '?cat=' + encodeURIComponent(cat) : ''),
    gridHtml: db.products.filter((p) => !cat || p.category === cat).map((p) => cardHtml(p, req, db.settings)).join('')
  });
});
app.get('/product/:id/:slug?', (req, res) => {
  const db = read('products.json', { settings: {}, products: [] });
  const S = db.settings, { t, lang, cur } = req, P = pricer(req, S);
  const p = db.products.find((x) => x.id === req.params.id);
  if (!p) return render(req, res, '404', { title: t('Product not found') + ' | 3Dway' }, 404);
  if (req.params.slug !== slug(p.name)) return res.redirect(301, LANGS[lang].prefix + productUrl(p));
  const a = avgOf(p), n = p.reviews.length, dig = p.type === 'digital', name = t(p.name);
  const dist = [5, 4, 3, 2, 1].map((k) => { const c = p.reviews.filter((r) => r.rating === k).length;
    return `<div class="dbar"><span>${k} ★</span><i><b style="width:${n ? (c / n) * 100 : 0}%"></b></i><span>${c}</span></div>`; }).join('');
  const ph = (p.photos || []).map((x) => ({ ...x, alt: t(x.alt) })), cr = credits(), col = escH(p.color);
  const galleryPhotos = ph.map((x, i) => photo(x, { cls: 'gimg' + (i ? '' : ' on'), sizes: '(max-width:960px) 100vw, 640px', eager: i === 0, w: 1280 })
    .replace('<img', `<img data-g="ph${i}" data-credit="${escH(creditLine(cr[x.src], t))}"`)).join('');
  const views = [['3d', t('3D view'), 'model'], ['front', t('Front'), 'front'], ['top', t('Top'), 'top']].concat(dig ? [['bed', t('On a bed'), 'bed']] : []);
  const thumbsHtml = ph.map((x, i) => `<button role="tab" aria-selected="${i === 0}" data-gview="ph${i}" style="--c:${col}"><img src="/img/${escH(x.src)}-640.webp" alt="" loading="lazy" style="object-position:${escH(x.pos || '50% 50%')}"><em>${escH(t('Photo'))}</em></button>`).join('')
    + views.map(([v, label, av], i) => `<button role="tab" aria-selected="${!ph.length && i === 0}" data-gview="${v}" style="--c:${col}">${artHtml(p, av)}<em>${escH(label)}</em></button>`).join('');
  const last = ph[ph.length - 1];
  const incontextHtml = ph.length > 1 ? `<figure class="incontext photo">${photo(last, { sizes: '(max-width:960px) 100vw, 560px' })}<figcaption>${escH(creditLine(cr[last.src], t))}</figcaption></figure>`
    : `<figure class="incontext" style="--c:${col}">${artHtml(p, 'bed', { alt: t('{name} on a printer bed', { name }) })}</figure>`;
  const related = db.products.filter((x) => x.id !== p.id).sort((x, y) => (y.category === p.category) - (x.category === p.category)).slice(0, 4);
  const pageUrl = BASE + LANGS[lang].prefix + productUrl(p), shot = renderUrl(p, 'card');
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name, description: t(p.long || p.desc), sku: p.id, category: t(p.category),
    brand: { '@type': 'Brand', name: '3Dway' }, url: pageUrl,
    offers: { '@type': 'Offer', price: Money.convert(p.price, cur, S).toFixed(2), priceCurrency: cur, availability: 'https://schema.org/InStock' } };
  const images = ph.length ? ph.map((x) => `${BASE}/img/${x.src}-1280.webp`) : shot ? [BASE + shot] : [];
  if (images.length) ld.image = images;
  if (n) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: a.toFixed(1), reviewCount: n };
  const reviews = n === 1 ? t('1 review') : t('{n} reviews', { n }), free = P.m(S.freeShippingOver, true);
  render(req, res, 'product', {
    title: `${name} | 3Dway`, description: t(p.desc), ogType: 'product', path: productUrl(p),
    ogImage: images[0] || BASE + '/og-image.jpg',
    galleryPhotos, thumbsHtml, incontextHtml, firstCredit: ph.length ? creditLine(cr[ph[0].src], t) : '',
    stageArt: artHtml(p, 'model', { eager: !ph.length, alt: name }), stickyArt: artHtml(p, 'card', { cls: ' sthumb' }),
    id: p.id, name, color: p.color, category: t(p.category), catUrl: '/shop?cat=' + encodeURIComponent(p.category),
    kind: dig ? t('Digital file') : t('Ships to you'), kindClass: dig ? '' : 'ship',
    badgeHtml: p.badge ? `<span class="tag static" data-b="${escH(p.badge)}">${escH(t(p.badge))}</span>` : '',
    price: P.m(p.price), priceAlt: P.alt(p.price),
    oldHtml: p.oldPrice ? `<s>${escH(P.m(p.oldPrice))}</s><span class="save">${escH(t('Save {n}%', { n: Math.round((1 - p.price / p.oldPrice) * 100) }))}</span>` : '',
    starsHtml: starsOf(a), ratingText: n ? `${fmtNum(a, lang)} · ${reviews}` : t('No reviews yet'),
    desc: t(p.desc), long: t(p.long || p.desc),
    highlights: (p.highlights || []).map((h) => `<li>${escH(t(h))}</li>`).join(''),
    specs: Object.entries(p.specs || {}).map(([k, v]) => `<tr><th scope="row">${escH(t(k))}</th><td>${escH(t(v))}</td></tr>`).join('')
      + `<tr><th scope="row">${escH(t('Delivery'))}</th><td>${escH(dig ? t('Download link by email right after payment, valid for 7 days')
        : t('Shipped to your address. {fee} shipping, free over {free}', { fee: P.m(S.shippingFee, true), free }))}</td></tr>`,
    delivery: dig ? t('Instant download. Your files arrive by email as soon as payment is confirmed.')
      : t('Ships in 1 to 3 business days. Free shipping on printer parts over {free}.', { free }),
    payLine: dig ? t('Secure payment by card or PayPal.') : t('Secure payment by card, PayPal or cash on delivery.'),
    avg: fmtNum(a, lang), reviewCount: n, reviewLabel: t('Based on {reviews}', { reviews }), distHtml: dist,
    reviewsHtml: p.reviews.map((r) => `<article class="rline"><div class="rhead">${avatarOf(r)}<div><b><bdi>${escH(r.name)}</bdi></b><time datetime="${escH(r.date)}">${fmtDate(r.date, lang)}</time></div></div><div class="stars" ${starsHtml(r.rating, req)}</div><p dir="auto">${escH(t(r.text))}</p></article>`).join('')
      || `<p class="note">${escH(t('No reviews yet. Bought this? Tell other makers how it went.'))}</p>`,
    relatedHtml: related.map((x) => cardHtml(x, req, S)).join(''),
    jsonld: JSON.stringify(ld).replace(/</g, '\\u003c')
  });
});
// simple pages: view name, title, description
const PAGES = {
  about: ['About us', 'Who we are, why we test every file before we sell it, and how we help makers print with confidence.'],
  contact: ['Contact', 'Questions about an order, a file or a printer part? Write to us, call us or visit the workshop.'],
  faq: ['FAQ', 'Payment, downloads, shipping, returns and printer compatibility: answers to common questions.'],
  legal: ['Legal notice', 'Publisher, hosting and intellectual property information for the 3Dway store.'],
  terms: ['Terms of sale', 'Terms and conditions of sale: orders, prices, payment, delivery, returns, warranty and file licences.'],
  privacy: ['Privacy policy', 'What personal data 3Dway collects, why, how long we keep it and how to exercise your rights.']
};
for (const [view, [title, desc]] of Object.entries(PAGES)) app.get('/' + view, (req, res) => render(req, res, view, { title: `${req.t(title)} | 3Dway`, description: req.t(desc) }));
app.get('/blog', (req, res) => {
  const posts = read('posts.json', []);
  render(req, res, 'blog', { title: `${req.t('Blog')} | 3Dway`, description: req.t('Printing guides and tips from the 3Dway workshop.'),
    postsHtml: posts.map((x, i) => guideCard(x, req, i === 0)).join('') });
});
app.get('/blog/:slug', (req, res) => {
  const { t, lang } = req, posts = read('posts.json', []), x = posts.find((q) => q.slug === req.params.slug);
  if (!x) return render(req, res, '404', { title: t('Page not found') + ' | 3Dway' }, 404);
  const db = read('products.json', { settings: {}, products: [] }), p = db.products.find((q) => q.id === x.product);
  render(req, res, 'post', { title: `${t(x.title)} | 3Dway`, description: t(x.excerpt), ogType: 'article', postTitle: t(x.title), date: x.date, dateText: fmtDate(x.date, lang), mins: x.mins,
    ogImage: x.cover ? `${BASE}/img/${x.cover}-1280.webp` : BASE + '/og-image.jpg',
    coverHtml: x.cover ? `<figure class="cover">${photo({ src: x.cover, alt: t(x.coverAlt) }, { sizes: '(max-width:1280px) 100vw, 1200px', eager: true, w: 1280 })}</figure>` : '',
    body: I18n.body(lang, x.body), productCard: p ? cardHtml(p, req, db.settings) : '',
    otherHtml: posts.filter((q) => q !== x).map((q) => `<li><a href="/blog/${escH(q.slug)}">${escH(t(q.title))}</a></li>`).join('') });
});
app.get('/credits', (req, res) => { const { t } = req; render(req, res, 'credits', { title: `${t('Photo credits')} | 3Dway`, description: t('Authors and licences of the photographs used on the 3Dway store.'),
  creditsHtml: read('credits.json', []).map((c) => `<figure><div class="cimg"><img src="/img/${escH(c.key)}-640.webp" alt="" loading="lazy"></div><figcaption><b dir="auto">${escH(c.title)}</b>
    ${escH(t('by {artist}', { artist: c.artist || t('unknown author') }))}, ${c.licenseUrl ? `<a href="${escH(c.licenseUrl)}" rel="license noopener">${escH(c.license)}</a>` : escH(c.license)}.
    <a href="${escH(c.page)}" rel="noopener">${escH(t('Source on Wikimedia Commons'))}</a>. ${escH(t('Resized and converted to WebP.'))}</figcaption></figure>`).join('') }); });
app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /currency/\nSitemap: ${BASE}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const db = read('products.json', { products: [], categories: [] }), posts = read('posts.json', []);
  const urls = ['/', '/shop', ...db.categories.map((c) => '/shop?cat=' + encodeURIComponent(c)), ...db.products.map(productUrl),
    '/about', '/blog', ...posts.map((q) => '/blog/' + q.slug), '/faq', '/contact', '/legal', '/terms', '/privacy', '/credits'];
  const L = Object.entries(LANGS), alt = (u) => L.map(([k, x]) => `<xhtml:link rel="alternate" hreflang="${k}" href="${escH(BASE + x.prefix + u)}"/>`).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.flatMap((u) => L.map(([, x]) => `<url><loc>${escH(BASE + x.prefix + u)}</loc>${alt(u)}</url>`)).join('')}</urlset>`);
});

app.post('/api/contact', async (req, res) => {
  const name = clean(req.body.name, 80), email = clean(req.body.email, 120).toLowerCase(), topic = clean(req.body.topic, 40), message = clean(req.body.message, 2000);
  if (!name || !emailOk(email) || message.length < 10) return res.status(400).json({ error: req.t('Add your name, a valid email and a message of at least 10 characters.') });
  const list = read('messages.json', []);
  list.push({ date: new Date().toISOString(), name, email, topic, message });
  write('messages.json', list);
  const to = (read('products.json', { settings: {} }).settings.contact || {}).email;
  if (to) { try { await sendMail(to, `Contact form: ${topic || 'message'} from ${name}`, `<p>From ${name} (${email})</p><p>${message.replace(/\n/g, '<br>')}</p>`); } catch (e) { console.error('Email failed:', e.message); } }
  res.json({ ok: true });
});

// ---------- Store API ----------
app.get('/api/products', (req, res) => {
  const db = read('products.json', { products: [] });
  const { t } = req, R = renders();
  db.products = db.products.map(({ file, ...p }) => ({ ...p, title: t(p.name), desc: t(p.desc), badgeLabel: t(p.badge), // "file" is private: never exposed
    photos: p.photos && p.photos.map((x) => ({ ...x, alt: t(x.alt) })), renders: R[p.id] && R[p.id].key === renderKey(p) ? R[p.id].views : [] }));
  db.categoryLabels = Object.fromEntries(db.categories.map((c) => [c, t(c)]));
  db.settings = { ...db.settings, vatNote: t(db.settings.vatNote) };
  res.json(db);
});

app.post('/api/reviews', (req, res) => {
  const { productId, name, rating, text } = req.body;
  const db = read('products.json', { products: [] });
  const p = db.products.find((x) => x.id === productId);
  if (!p) return res.status(404).json({ error: req.t('Product not found.') });
  const r = Math.round(Number(rating));
  if (!clean(name) || !clean(text) || !(r >= 1 && r <= 5))
    return res.status(400).json({ error: req.t('Add your name, a rating from 1 to 5, and a comment.') });
  p.reviews.unshift({ name: clean(name, 50), rating: r, text: clean(text, 500), date: new Date().toISOString().slice(0, 10) });
  write('products.json', db);
  const { file, ...safe } = p;
  res.json({ ok: true, product: safe });
});

app.post('/api/newsletter', (req, res) => {
  const email = clean(req.body.email, 120).toLowerCase();
  if (!emailOk(email)) return res.status(400).json({ error: req.t('Enter a valid email address.') });
  const list = read('subscribers.json', []);
  if (!list.includes(email)) { list.push(email); write('subscribers.json', list); }
  res.json({ ok: true });
});

app.post('/api/orders', async (req, res) => {
  const { items, customer, payment, promo } = req.body;
  const db = read('products.json', { products: [] });
  const S = db.settings;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: req.t('Your cart is empty.') });
  const pay = ['card', 'paypal', 'cod'].includes(payment) ? payment : 'card';
  // PayPal has no dirham accounts, so those orders are charged in USD
  const currency = pay === 'paypal' ? 'USD' : req.cur;
  let physical = false;
  const lines = [], priced = [];
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.id);
    const qty = Math.min(Math.max(parseInt(it.qty, 10) || 0, 0), 20);
    if (!p || !qty) return res.status(400).json({ error: req.t('A product in your cart is no longer available.') });
    if (p.type === 'physical') physical = true;
    priced.push({ price: p.price, qty, physical: p.type === 'physical' });
    lines.push({ id: p.id, name: p.name, qty, price: Money.convert(p.price, currency, S) });
  }
  const c = customer || {};
  if (!clean(c.name) || !emailOk(clean(c.email)) || (physical && !clean(c.address)))
    return res.status(400).json({ error: req.t('Complete your name, email and (for printer parts) delivery address.') });
  const promoOk = promo && String(promo).toUpperCase() === S.promoCode.toUpperCase();
  const { disc: discount, ship: shipping, total } = Money.totals(priced, S, currency, promoOk);
  const order = {
    id: 'W3D-' + Date.now().toString(36).toUpperCase(), date: new Date().toISOString(),
    customer: { name: clean(c.name, 80), email: clean(c.email, 120).toLowerCase(), address: clean(c.address, 250) },
    payment: pay, currency, lang: req.lang, lines, discount, shipping, total, status: 'pending'
  };
  const orders = read('orders.json', []);
  orders.push(order);
  write('orders.json', orders);

  if (pay === 'card' && stripe) {
    try {
      const cur = currency.toLowerCase();
      const factor = 1 - (promoOk ? S.promoPercent / 100 : 0);
      const line_items = lines.map((l) => ({ quantity: l.qty,
        price_data: { currency: cur, product_data: { name: req.t(l.name) }, unit_amount: Math.round(l.price * factor * 100) } }));
      if (shipping) line_items.push({ quantity: 1, price_data: { currency: cur, product_data: { name: req.t('Shipping') }, unit_amount: Math.round(shipping * 100) } });
      const session = await stripe.checkout.sessions.create({
        mode: 'payment', line_items, customer_email: order.customer.email, client_reference_id: order.id,
        locale: req.lang === 'fr' ? 'fr' : 'auto',
        success_url: `${BASE}${LANGS[req.lang].prefix}/?order=${order.id}`, cancel_url: `${BASE}${LANGS[req.lang].prefix}/shop`
      });
      return res.json({ ok: true, orderId: order.id, total: order.total, url: session.url });
    } catch (e) {
      console.error('Stripe error:', e.message);
      return res.status(502).json({ error: req.t('Card payment is unavailable right now. Try PayPal or try again later.') });
    }
  }
  res.json({ ok: true, orderId: order.id, total: order.total, currency });
});

// ---------- Secure download ----------
app.get('/download/:oid/:pid/:exp/:sig', (req, res) => {
  const { oid, pid, exp, sig } = req.params;
  if (Date.now() > Number(exp) || !same(sig, sign(oid, pid, exp))) return res.status(403).send('This link is invalid or has expired.');
  const order = read('orders.json', []).find((o) => o.id === oid);
  if (!order || !['paid', 'shipped'].includes(order.status) || !order.lines.some((l) => l.id === pid)) return res.status(403).send('Order not paid.');
  const p = read('products.json', { products: [] }).products.find((x) => x.id === pid);
  if (!p || !p.file) return res.sendStatus(404);
  const full = path.join(FILES, path.basename(p.file));
  if (!fs.existsSync(full)) return res.status(404).send('File is not available yet. Contact support.');
  res.download(full);
});

// ---------- Admin (Basic auth: user "admin") ----------
function auth(req, res, next) {
  if (!process.env.ADMIN_PASSWORD) return res.status(503).send('Set ADMIN_PASSWORD in .env to enable the admin.');
  const [u, ...rest] = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(':');
  if (u === 'admin' && same(rest.join(':'), process.env.ADMIN_PASSWORD)) return next();
  res.set('WWW-Authenticate', 'Basic realm="3Dway admin"').status(401).send('Login required');
}
app.get('/admin', auth, (req, res) => res.sendFile(path.join(__dirname, 'admin', 'admin.html')));
app.get('/api/admin/data', auth, (req, res) => res.json({
  orders: read('orders.json', []).reverse(), subscribers: read('subscribers.json', []), products: read('products.json', { products: [] }).products }));
app.post('/api/admin/orders/:id/status', auth, async (req, res) => {
  const status = req.body.status;
  if (status === 'paid') { await fulfill(req.params.id); return res.json({ ok: true }); }
  if (!['pending', 'shipped', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Bad status' });
  const orders = read('orders.json', []);
  const o = orders.find((x) => x.id === req.params.id);
  if (!o) return res.sendStatus(404);
  o.status = status; write('orders.json', orders); res.json({ ok: true });
});
app.post('/api/admin/products', auth, (req, res) => {
  const b = req.body, db = read('products.json', { products: [] });
  const id = clean(b.id, 20);
  if (!id || !clean(b.name) || !(Number(b.price) > 0)) return res.status(400).json({ error: 'ID, name and a price above 0 are required.' });
  const old = db.products.find((p) => p.id === id);
  const p = { id, name: clean(b.name, 100), category: clean(b.category, 40) || db.categories[0], type: b.type === 'physical' ? 'physical' : 'digital',
    price: Number(b.price), oldPrice: Number(b.oldPrice) || null, badge: clean(b.badge, 20), shape: clean(b.shape, 10) || 'cube',
    color: clean(b.color, 9) || '#00A5B8', image: clean(b.image, 200), file: clean(b.file, 100), desc: clean(b.desc, 500), reviews: old ? old.reviews : [] };
  if (!db.categories.includes(p.category)) db.categories.push(p.category);
  old ? Object.assign(old, p) : db.products.push(p);
  write('products.json', db); res.json({ ok: true });
});

app.use((req, res) => render(req, res, '404', { title: req.t('Page not found') + ' | 3Dway' }, 404));

app.listen(PORT, () => console.log(`3Dway store running at ${BASE}`));
