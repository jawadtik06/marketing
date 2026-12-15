/* Lists every translatable string and reports the ones missing from locales/<lang>/*.json.
   node scripts/check-i18n.js          missing strings per language
   node scripts/check-i18n.js --json   all English strings, grouped (for translators) */
const fs = require('fs');
const path = require('path');
const { dict, norm, clientKeys, BLOCK } = require('../lib/i18n');
const ROOT = path.join(__dirname, '..');
const text = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const groups = { pages: new Set(), ui: new Set(), catalog: new Set(), blog: new Set() };
const add = (g, s) => { s = s && norm(s); if (s && /[A-Za-z]/.test(s) && !Object.values(groups).some((x) => x.has(s))) groups[g].add(s) };

for (const dir of ['views/partials', 'views']) for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.html'))) {
  for (const m of text(dir, f).matchAll(/\[\[([\s\S]+?)\]\]/g)) add('pages', m[1]);
}
const server = text('server.js');
for (const m of server.matchAll(/\b[tT]\((['"])((?:(?!\1)[^\\]|\\.)+)\1/g)) add('ui', m[2].replace(/\\(['"])/g, '$1'));
// constants translated through a variable
const block = (a, b) => server.slice(server.indexOf(a), server.indexOf(b, server.indexOf(a)));
for (const m of (block('const SHOP_DESC', '};') + block('const PAGES', '};') + "'Moroccan dirham' 'US dollar'").matchAll(/'([A-Z][^'\n]+)'/g)) add('ui', m[1]);
clientKeys.forEach((s) => add('ui', s));

const db = JSON.parse(text('data', 'products.json')), c = db.settings.contact;
[db.settings.vatNote, c.address, c.hours, c.company, c.host, ...db.categories].forEach((s) => add('catalog', s));
for (const p of db.products) {
  [p.name, p.badge, p.desc, p.long, ...(p.highlights || []), ...Object.entries(p.specs || {}).flat(), ...(p.photos || []).map((x) => x.alt), ...p.reviews.map((r) => r.text)].forEach((s) => add('catalog', s));
}
for (const x of JSON.parse(text('data', 'posts.json'))) {
  [x.title, x.excerpt, x.coverAlt].forEach((s) => add('blog', s));
  for (const m of x.body.matchAll(BLOCK)) add('blog', m[2]);
}

if (process.argv.includes('--json')) console.log(JSON.stringify(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, [...v]])), null, 1));
else {
  let bad = 0;
  const marks = (s) => (s.match(/\{\{?\w+\}?\}|<\/?(?!bdi)\w+|href="[^"]*"/g) || []).sort().join(' ');
  for (const lang of ['fr', 'ar']) {
    const all = Object.values(groups).flatMap((g) => [...g]), missing = all.filter((s) => !(s in dict[lang]));
    const broken = all.filter((s) => s in dict[lang] && marks(s) !== marks(dict[lang][s]));
    console.log(`${lang}: ${all.length - missing.length}/${all.length} translated`);
    missing.forEach((s) => console.log('  missing: ' + s.slice(0, 120)));
    broken.forEach((s) => console.log('  placeholders or tags differ: ' + s.slice(0, 120)));
    bad += broken.length;
  }
  process.exitCode = bad ? 1 : 0;
}
