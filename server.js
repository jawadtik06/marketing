require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sendMail = require('./lib/mailer');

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
  const digital = order.lines.map((l) => products.find((p) => p.id === l.id)).filter((p) => p && p.type === 'digital' && p.file);
  const links = digital.map((p) => `<li><a href="${linkFor(order, p.id)}">Download ${p.name}</a></li>`).join('');
  const html = `<h2>Thank you for your order ${order.id}</h2><p>Hi ${order.customer.name}, your payment is confirmed.</p>`
    + (links ? `<p>Your files (links work for 7 days):</p><ul>${links}</ul>` : '')
    + (order.lines.some((l) => products.find((p) => p.id === l.id)?.type === 'physical') ? '<p>Your printer parts will be shipped soon.</p>' : '')
    + `<p>Total paid: ${order.total.toFixed(2)}</p><p>3Dway</p>`;
  try { await sendMail(order.customer.email, `3Dway order ${order.id}`, html); } catch (e) { console.error('Email failed:', e.message); }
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

// ---------- Pages (tiny template engine: {{>partial}}, {{var}} escaped, {{{var}}} raw) ----------
const VIEWS = path.join(__dirname, 'views');
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const productUrl = (p) => `/product/${p.id}/${slug(p.name)}`;
const avgOf = (p) => (p.reviews.length ? p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length : 0);
const starsOf = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
const fmtDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function render(req, res, name, vars = {}, status = 200) {
  const db = read('products.json', { settings: {}, products: [], categories: [] });
  const S = db.settings, C = S.contact || {};
  const all = {
    title: '3Dway | 3D printing templates and printer parts',
    description: 'Tested, ready-to-print 3D templates and reliable 3D printer parts. Files arrive by email right after payment.',
    canonical: BASE + req.path, base: BASE, ogType: 'website', ogImage: BASE + '/og-image.jpg', year: new Date().getFullYear(),
    email: C.email, phone: C.phone, phoneHref: String(C.phone || '').replace(/[^+\d]/g, ''), address: C.address, hours: C.hours,
    company: C.company, host: C.host, vatNote: S.vatNote, currency: S.currency, freeShip: S.freeShippingOver, shipFee: S.shippingFee,
    promoCode: S.promoCode, promoPercent: S.promoPercent, page: name, ...vars
  };
  let html = fs.readFileSync(path.join(VIEWS, name + '.html'), 'utf8');
  for (let i = 0; i < 3; i++) html = html.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, n) => fs.readFileSync(path.join(VIEWS, 'partials', n + '.html'), 'utf8'));
  // single pass, so text inserted by a variable is never re-scanned
  html = html.replace(/\{\{\{\s*(\w+)\s*\}\}\}|\{\{\s*(\w+)\s*\}\}/g, (_, raw, k) => (raw ? all[raw] ?? '' : escH(all[k])));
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
const creditLine = (c) => c ? `Photo: ${c.artist}, ${c.license}` : '';
function cardHtml(p, S) {
  const a = avgOf(p), dig = p.type === 'digital', hasPh = (p.photos || []).length > 0;
  return `<article class="card"><a class="thumb${hasPh ? ' has-ph' : ''}" href="${productUrl(p)}" style="--c:${escH(p.color)}" tabindex="-1" aria-hidden="true">${hasPh ? `<span class="art model" data-art="${escH(p.id)}" data-view="model"></span>` : ''}<span class="art" data-art="${escH(p.id)}"></span>${p.badge ? `<span class="tag" data-b="${escH(p.badge)}">${escH(p.badge)}</span>` : ''}</a>
  <div class="info"><span class="kind${dig ? '' : ' ship'}">${dig ? 'Digital file · STL / 3MF' : `${p.category === 'Filament' ? 'Filament' : 'Printer part'} · ships to you`}</span>
  <h3><a href="${productUrl(p)}">${escH(p.name)}</a></h3>
  <div class="stars" aria-label="${a.toFixed(1)} out of 5">${starsOf(a)}<i>${p.reviews.length ? `(${p.reviews.length})` : 'No reviews yet'}</i></div>
  <div class="row"><div class="price">${S.currency}${p.price.toFixed(2)}${p.oldPrice ? `<s>${S.currency}${p.oldPrice.toFixed(2)}</s>` : ''}</div></div>
  <button class="add" data-add="${escH(p.id)}" aria-label="Add ${escH(p.name)} to cart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg><span>Add to cart</span></button></div></article>`;
}
function guideCard(x, first) {
  return `<a class="gcard" href="/blog/${escH(x.slug)}"><div class="gimg">${x.cover ? photo({ src: x.cover, alt: x.coverAlt }, { sizes: first ? '(max-width:960px) 100vw, 700px' : '(max-width:720px) 100vw, 400px' }) : ''}</div>
  <div><p class="note"><time datetime="${escH(x.date)}">${fmtDate(x.date)}</time> · ${x.mins} min read</p><h3>${escH(x.title)}</h3><p>${escH(x.excerpt)}</p></div></a>`;
}

app.get('/', (req, res) => {
  const db = read('products.json', { settings: {}, products: [] }), S = db.settings, posts = read('posts.json', []);
  const all = db.products.flatMap((p) => p.reviews.map((r) => ({ ...r, p })));
  const avg = all.length ? all.reduce((a, r) => a + r.rating, 0) / all.length : 0;
  const feat = [...db.products].sort((a, b) => (!!b.badge - !!a.badge) || (b.reviews.length - a.reviews.length)).slice(0, 4);
  const hp = db.products.find((p) => p.id === 't3') || db.products[0];
  const count = (c) => db.products.filter((p) => p.category === c).length;
  render(req, res, 'home', {
    featuredHtml: feat.map((p) => cardHtml(p, S)).join(''),
    reviewsHtml: all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((r) => `<figure class="rev"><div class="stars" aria-label="${r.rating} out of 5">${starsOf(r.rating)}</div>
      <p>${escH(r.text)}</p><footer>${avatarOf(r)}<span><b>${escH(r.name)}</b><a href="${productUrl(r.p)}">${escH(r.p.name)}</a></span></footer></figure>`).join('') || '<p class="note">No reviews yet.</p>',
    guidesHtml: posts.slice(0, 3).map((x) => guideCard(x)).join(''),
    avgAll: avg.toFixed(1), starsAll: starsOf(avg), reviewTotal: all.length, productTotal: db.products.length,
    tplCount: count('3D Templates'), partCount: count('Printer Parts'), filCount: count('Filament'),
    hpUrl: productUrl(hp), hpName: hp.name, hpPrice: S.currency + hp.price.toFixed(2), hpId: hp.id,
    heroCredit: creditLine(credits()['hero-workbench'])
  });
});

app.get('/shop', (req, res) => {
  const db = read('products.json', { categories: [] });
  const cat = db.categories.includes(req.query.cat) ? req.query.cat : '';
  render(req, res, 'shop', {
    title: `${cat || 'All products'} | 3Dway`,
    description: cat === 'Printer Parts' ? 'Nozzles, extruders, build plates, motors and drivers that keep your 3D printer running.'
      : cat === 'Filament' ? 'PLA and PETG filament on 1 kg spools, the same filament we test every template with.'
      : cat ? 'Tested, ready-to-print STL and 3MF templates with slicer settings included.' : 'Browse every 3D printing template, printer part and filament in the 3Dway catalog.',
    heading: cat || 'All products', canonical: BASE + '/shop' + (cat ? '?cat=' + encodeURIComponent(cat) : '')
  });
});
app.get('/product/:id/:slug?', (req, res) => {
  const db = read('products.json', { settings: {}, products: [] });
  const S = db.settings;
  const p = db.products.find((x) => x.id === req.params.id);
  if (!p) return render(req, res, '404', { title: 'Product not found | 3Dway' }, 404);
  if (req.params.slug !== slug(p.name)) return res.redirect(301, productUrl(p));
  const a = avgOf(p), n = p.reviews.length, dig = p.type === 'digital';
  const dist = [5, 4, 3, 2, 1].map((k) => { const c = p.reviews.filter((r) => r.rating === k).length;
    return `<div class="dbar"><span>${k} ★</span><i><b style="width:${n ? (c / n) * 100 : 0}%"></b></i><span>${c}</span></div>`; }).join('');
  const ph = p.photos || [], cr = credits(), col = escH(p.color);
  const galleryPhotos = ph.map((x, i) => photo(x, { cls: 'gimg' + (i ? '' : ' on'), sizes: '(max-width:960px) 100vw, 640px', eager: i === 0, w: 1280 })
    .replace('<img', `<img data-g="ph${i}" data-credit="${escH(creditLine(cr[x.src]))}"`)).join('');
  const views = [['3d', '3D view', 'model'], ['front', 'Front', 'front'], ['top', 'Top', 'top']].concat(dig ? [['bed', 'On a bed', 'bed']] : []);
  const thumbsHtml = ph.map((x, i) => `<button role="tab" aria-selected="${i === 0}" data-gview="ph${i}" style="--c:${col}"><img src="/img/${escH(x.src)}-640.webp" alt="" loading="lazy" style="object-position:${escH(x.pos || '50% 50%')}"><em>Photo</em></button>`).join('')
    + views.map(([v, label, av], i) => `<button role="tab" aria-selected="${!ph.length && i === 0}" data-gview="${v}" style="--c:${col}"><span class="art" data-art="${escH(p.id)}" data-view="${av}"></span><em>${label}</em></button>`).join('');
  const last = ph[ph.length - 1];
  const incontextHtml = ph.length > 1 ? `<figure class="incontext photo">${photo(last, { sizes: '(max-width:960px) 100vw, 560px' })}<figcaption>${escH(creditLine(cr[last.src]))}</figcaption></figure>`
    : `<figure class="incontext" style="--c:${col}"><span class="art" data-art="${escH(p.id)}" data-view="bed"></span></figure>`;
  const related = db.products.filter((x) => x.id !== p.id).sort((x, y) => (y.category === p.category) - (x.category === p.category)).slice(0, 4);
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.long || p.desc, sku: p.id, category: p.category,
    brand: { '@type': 'Brand', name: '3Dway' }, url: BASE + productUrl(p),
    offers: { '@type': 'Offer', price: p.price.toFixed(2), priceCurrency: process.env.STRIPE_CURRENCY ? process.env.STRIPE_CURRENCY.toUpperCase() : 'USD', availability: 'https://schema.org/InStock' } };
  if (ph.length) ld.image = ph.map((x) => `${BASE}/img/${x.src}-1280.webp`);
  if (n) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: a.toFixed(1), reviewCount: n };
  render(req, res, 'product', {
    title: `${p.name} | 3Dway`, description: p.desc, ogType: 'product', canonical: BASE + productUrl(p),
    ogImage: ph.length ? `${BASE}/img/${ph[0].src}-1280.webp` : BASE + '/og-image.jpg',
    galleryPhotos, thumbsHtml, incontextHtml, firstCredit: ph.length ? creditLine(cr[ph[0].src]) : '',
    id: p.id, name: p.name, color: p.color, category: p.category, catUrl: '/shop?cat=' + encodeURIComponent(p.category),
    kind: dig ? 'Digital file' : 'Ships to you', kindClass: dig ? '' : 'ship', badge: p.badge,
    badgeHtml: p.badge ? `<span class="tag static">${escH(p.badge)}</span>` : '',
    price: S.currency + p.price.toFixed(2),
    oldHtml: p.oldPrice ? `<s>${S.currency}${p.oldPrice.toFixed(2)}</s><span class="save">Save ${Math.round((1 - p.price / p.oldPrice) * 100)}%</span>` : '',
    starsHtml: starsOf(a), ratingText: n ? `${a.toFixed(1)} · ${n} review${n === 1 ? '' : 's'}` : 'No reviews yet',
    desc: p.desc, long: p.long || p.desc,
    highlights: (p.highlights || []).map((h) => `<li>${escH(h)}</li>`).join(''),
    specs: Object.entries(p.specs || {}).map(([k, v]) => `<tr><th scope="row">${escH(k)}</th><td>${escH(v)}</td></tr>`).join('')
      + `<tr><th scope="row">Delivery</th><td>${dig ? 'Download link by email right after payment, valid for 7 days' : `Shipped to your address. ${S.currency}${S.shippingFee} shipping, free over ${S.currency}${S.freeShippingOver}`}</td></tr>`,
    delivery: dig ? 'Instant download. Your files arrive by email as soon as payment is confirmed.'
      : `Ships in 1 to 3 business days. Free shipping on printer parts over ${S.currency}${S.freeShippingOver}.`,
    avg: a.toFixed(1), reviewCount: n, reviewLabel: n === 1 ? '1 review' : `${n} reviews`, distHtml: dist,
    reviewsHtml: p.reviews.map((r) => `<article class="rline"><div class="rhead">${avatarOf(r)}<div><b>${escH(r.name)}</b><time datetime="${escH(r.date)}">${fmtDate(r.date)}</time></div></div><div class="stars" aria-label="${r.rating} out of 5">${starsOf(r.rating)}</div><p>${escH(r.text)}</p></article>`).join('')
      || '<p class="note">No reviews yet. Bought this? Tell other makers how it went.</p>',
    relatedHtml: related.map((x) => cardHtml(x, S)).join(''),
    jsonld: JSON.stringify(ld).replace(/</g, '\\u003c')
  });
});
app.get('/about', (req, res) => render(req, res, 'about', { title: 'About us | 3Dway', description: 'Who we are, why we test every file before we sell it, and how we help makers print with confidence.' }));
app.get('/contact', (req, res) => render(req, res, 'contact', { title: 'Contact | 3Dway', description: 'Questions about an order, a file or a printer part? Write to us, call us or visit the workshop.' }));
app.get('/faq', (req, res) => render(req, res, 'faq', { title: 'FAQ | 3Dway', description: 'Payment, downloads, shipping, returns and printer compatibility: answers to common questions.' }));
app.get('/legal', (req, res) => render(req, res, 'legal', { title: 'Legal notice | 3Dway', description: 'Publisher, hosting and intellectual property information for the 3Dway store.' }));
app.get('/terms', (req, res) => render(req, res, 'terms', { title: 'Terms of sale | 3Dway', description: 'Terms and conditions of sale: orders, prices, payment, delivery, returns, warranty and file licences.' }));
app.get('/privacy', (req, res) => render(req, res, 'privacy', { title: 'Privacy policy | 3Dway', description: 'What personal data 3Dway collects, why, how long we keep it and how to exercise your rights.' }));
app.get('/blog', (req, res) => {
  const posts = read('posts.json', []);
  render(req, res, 'blog', { title: 'Blog | 3Dway', description: 'Printing guides and tips from the 3Dway workshop.',
    postsHtml: posts.map((x, i) => guideCard(x, i === 0)).join('') });
});
app.get('/blog/:slug', (req, res) => {
  const posts = read('posts.json', []), x = posts.find((q) => q.slug === req.params.slug);
  if (!x) return render(req, res, '404', { title: 'Page not found | 3Dway' }, 404);
  const db = read('products.json', { settings: {}, products: [] }), p = db.products.find((q) => q.id === x.product);
  render(req, res, 'post', { title: `${x.title} | 3Dway`, description: x.excerpt, ogType: 'article', postTitle: x.title, date: x.date, dateText: fmtDate(x.date), mins: x.mins,
    ogImage: x.cover ? `${BASE}/img/${x.cover}-1280.webp` : BASE + '/og-image.jpg',
    coverHtml: x.cover ? `<figure class="cover">${photo({ src: x.cover, alt: x.coverAlt }, { sizes: '(max-width:1280px) 100vw, 1200px', eager: true, w: 1280 })}</figure>` : '',
    body: x.body, productCard: p ? cardHtml(p, db.settings) : '',
    otherHtml: posts.filter((q) => q !== x).map((q) => `<li><a href="/blog/${escH(q.slug)}">${escH(q.title)}</a></li>`).join('') });
});
app.get('/credits', (req, res) => render(req, res, 'credits', { title: 'Photo credits | 3Dway', description: 'Authors and licences of the photographs used on the 3Dway store.',
  creditsHtml: read('credits.json', []).map((c) => `<figure><div class="cimg"><img src="/img/${escH(c.key)}-640.webp" alt="" loading="lazy"></div><figcaption><b>${escH(c.title)}</b>
    by ${escH(c.artist || 'unknown author')}, ${c.licenseUrl ? `<a href="${escH(c.licenseUrl)}" rel="license noopener">${escH(c.license)}</a>` : escH(c.license)}.
    <a href="${escH(c.page)}" rel="noopener">Source on Wikimedia Commons</a>. Resized and converted to WebP.</figcaption></figure>`).join('') }));
app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${BASE}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const db = read('products.json', { products: [], categories: [] }), posts = read('posts.json', []);
  const urls = ['/', '/shop', ...db.categories.map((c) => '/shop?cat=' + encodeURIComponent(c)), ...db.products.map(productUrl),
    '/about', '/blog', ...posts.map((q) => '/blog/' + q.slug), '/faq', '/contact', '/legal', '/terms', '/privacy', '/credits'];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${escH(BASE + u)}</loc></url>`).join('')}</urlset>`);
});

app.post('/api/contact', async (req, res) => {
  const name = clean(req.body.name, 80), email = clean(req.body.email, 120).toLowerCase(), topic = clean(req.body.topic, 40), message = clean(req.body.message, 2000);
  if (!name || !emailOk(email) || message.length < 10) return res.status(400).json({ error: 'Add your name, a valid email and a message of at least 10 characters.' });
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
  db.products = db.products.map(({ file, ...p }) => p); // never expose private file names
  res.json(db);
});

app.post('/api/reviews', (req, res) => {
  const { productId, name, rating, text } = req.body;
  const db = read('products.json', { products: [] });
  const p = db.products.find((x) => x.id === productId);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const r = Math.round(Number(rating));
  if (!clean(name) || !clean(text) || !(r >= 1 && r <= 5))
    return res.status(400).json({ error: 'Add your name, a rating from 1 to 5, and a comment.' });
  p.reviews.unshift({ name: clean(name, 50), rating: r, text: clean(text, 500), date: new Date().toISOString().slice(0, 10) });
  write('products.json', db);
  const { file, ...safe } = p;
  res.json({ ok: true, product: safe });
});

app.post('/api/newsletter', (req, res) => {
  const email = clean(req.body.email, 120).toLowerCase();
  if (!emailOk(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const list = read('subscribers.json', []);
  if (!list.includes(email)) { list.push(email); write('subscribers.json', list); }
  res.json({ ok: true });
});

app.post('/api/orders', async (req, res) => {
  const { items, customer, payment, promo } = req.body;
  const db = read('products.json', { products: [] });
  const S = db.settings;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Your cart is empty.' });
  let sub = 0, physical = false;
  const lines = [];
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.id);
    const qty = Math.min(Math.max(parseInt(it.qty, 10) || 0, 0), 20);
    if (!p || !qty) return res.status(400).json({ error: 'A product in your cart is no longer available.' });
    if (p.type === 'physical') physical = true;
    sub += p.price * qty;
    lines.push({ id: p.id, name: p.name, qty, price: p.price });
  }
  const c = customer || {};
  if (!clean(c.name) || !emailOk(clean(c.email)) || (physical && !clean(c.address)))
    return res.status(400).json({ error: 'Complete your name, email and (for printer parts) delivery address.' });
  const promoOk = promo && String(promo).toUpperCase() === S.promoCode.toUpperCase();
  const discount = promoOk ? +(sub * S.promoPercent / 100).toFixed(2) : 0;
  const shipping = physical && sub < S.freeShippingOver ? S.shippingFee : 0;
  const pay = ['card', 'paypal', 'cod'].includes(payment) ? payment : 'card';
  const order = {
    id: 'W3D-' + Date.now().toString(36).toUpperCase(), date: new Date().toISOString(),
    customer: { name: clean(c.name, 80), email: clean(c.email, 120).toLowerCase(), address: clean(c.address, 250) },
    payment: pay, lines, discount, shipping, total: +(sub - discount + shipping).toFixed(2), status: 'pending'
  };
  const orders = read('orders.json', []);
  orders.push(order);
  write('orders.json', orders);

  if (pay === 'card' && stripe) {
    try {
      const cur = process.env.STRIPE_CURRENCY || 'usd';
      const factor = 1 - (promoOk ? S.promoPercent / 100 : 0);
      const line_items = lines.map((l) => ({ quantity: l.qty,
        price_data: { currency: cur, product_data: { name: l.name }, unit_amount: Math.round(l.price * factor * 100) } }));
      if (shipping) line_items.push({ quantity: 1, price_data: { currency: cur, product_data: { name: 'Shipping' }, unit_amount: Math.round(shipping * 100) } });
      const session = await stripe.checkout.sessions.create({
        mode: 'payment', line_items, customer_email: order.customer.email, client_reference_id: order.id,
        success_url: `${BASE}/?order=${order.id}`, cancel_url: `${BASE}/shop`
      });
      return res.json({ ok: true, orderId: order.id, total: order.total, url: session.url });
    } catch (e) {
      console.error('Stripe error:', e.message);
      return res.status(502).json({ error: 'Card payment is unavailable right now. Try PayPal or try again later.' });
    }
  }
  res.json({ ok: true, orderId: order.id, total: order.total });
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

app.use((req, res) => render(req, res, '404', { title: 'Page not found | 3Dway' }, 404));

app.listen(PORT, () => console.log(`3Dway store running at ${BASE}`));
