/* Languages. English text is the key: templates mark it with [[...]], code with t('...').
   Translations live in locales/<lang>/*.json as { "English": "translation" }; anything missing falls back to English.
   `node scripts/check-i18n.js` lists missing strings. */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LANGS = {
  ar: { name: 'العربية', short: 'ع', dir: 'rtl', locale: 'ar-MA', currency: 'MAD', prefix: '/ar' },
  fr: { name: 'Français', short: 'FR', dir: 'ltr', locale: 'fr-FR', currency: 'MAD', prefix: '/fr' },
  en: { name: 'English', short: 'EN', dir: 'ltr', locale: 'en-GB', currency: 'USD', prefix: '' }
};
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
const dict = {};
for (const l of Object.keys(LANGS)) {
  dict[l] = {};
  const dir = path.join(ROOT, 'locales', l);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) Object.assign(dict[l], JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : s);
const t = (lang, s, vars) => (s ? fill((dict[lang] || {})[norm(s)] || String(s), vars) : '');
const template = (lang, html) => html.replace(/\[\[([\s\S]+?)\]\]/g, (_, s) => (dict[lang] || {})[norm(s)] || s);
// blog bodies: translate block by block, so fixing one paragraph does not lose the rest
const BLOCK = /<(p|h2|h3|ul|ol)>([\s\S]*?)<\/\1>/g;
const body = (lang, html) => (lang === 'en' ? html : String(html).replace(BLOCK, (_, tag, s) => `<${tag}>${t(lang, s)}</${tag}>`));

// strings used by the browser scripts: every t('...') call in public/assets
const ASSETS = path.join(ROOT, 'public', 'assets');
const clientKeys = new Set();
for (const f of fs.readdirSync(ASSETS).filter((n) => n.endsWith('.js'))) {
  for (const m of fs.readFileSync(path.join(ASSETS, f), 'utf8').matchAll(/\bt\((['"])((?:(?!\1)[^\\]|\\.)+)\1/g)) clientKeys.add(m[2].replace(/\\(['"])/g, '$1'));
}
const client = (lang) => (lang === 'en' ? {} : Object.fromEntries([...clientKeys].map((k) => [k, dict[lang][norm(k)]]).filter(([, v]) => v)));

module.exports = { LANGS, t, template, body, client, clientKeys, norm, dict, BLOCK };
