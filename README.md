# 3Dway store v2

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in
3. Put your sellable files in `private-files/` (names match the "file" field in data/products.json)
4. `npm start` then open http://localhost:3000 (admin: http://localhost:3000/admin, user `admin`)

Stripe: set STRIPE_SECRET_KEY, then add a webhook to `BASE_URL/api/stripe-webhook`
(event: checkout.session.completed) and copy its signing secret to STRIPE_WEBHOOK_SECRET.
Local testing: `stripe listen --forward-to localhost:3000/api/stripe-webhook`
PayPal and cash on delivery orders stay "pending" until you click "Mark paid + send files" in /admin.

## Pages
Pages are rendered by `server.js` from `views/*.html` with a tiny template engine:
`{{>partial}}` includes `views/partials/<name>.html`, `{{var}}` inserts escaped text, `{{{var}}}` inserts HTML,
`[[English text]]` marks text to translate.

| URL | View | Content |
|---|---|---|
| `/` | home | Hero, categories, featured products, about, promo, reviews, call to action |
| `/shop`, `/shop?cat=...` | shop | Catalog and category pages with search and sort |
| `/product/:id/:slug` | product | Product page: gallery, 3D viewer, price, specs, reviews, related products |
| `/about`, `/contact`, `/faq`, `/blog`, `/blog/:slug` | about, contact, faq, blog, post | Company pages and guides |
| `/legal`, `/privacy`, `/terms` | legal, privacy, terms | Legal notice, privacy policy and terms of sale |
| `/credits` | credits | Photo credits (authors and licences from `data/credits.json`) |

- Product specs, highlights and long descriptions are the `specs`, `highlights` and `long` fields in `data/products.json`.
- Store contact details (email, phone, address, hours, company, host) are in `settings.contact` in `data/products.json`. The phone number is a placeholder: replace it before going live, and change `host` if you don't deploy on Render.
- Blog posts are in `data/posts.json`. Contact form messages are saved to `data/messages.json`.
- `/sitemap.xml` and `/robots.txt` are generated from the catalog.

## Languages
English is at the root, French under `/fr/`, Arabic (right to left) under `/ar/`. The header menu switches language and currency.
- The English text is the key. Translations are in `locales/{fr,ar}/{pages,ui,catalog,blog}.json`; a missing one falls back to English.
- After changing any English text, run `npm run i18n` to list what needs translating, then restart the server.

## Currencies
Prices in `data/products.json` are in USD. `settings.rates.MAD` is the store's own fixed rate (1 USD = 10 MAD), not a live one.
- French and Arabic default to MAD, English to USD. The other currency is shown as an estimate on product pages and in the cart.
- MAD prices are rounded to whole dirhams, and that is the amount charged. PayPal doesn't support MAD, so PayPal orders are in USD.
- `public/assets/money.js` does the price maths for both the browser and the server.

## Front end
- `public/assets/styles.css`: white retail theme (Inter / Inter Tight, ink navy, filament teal, hot-end orange)
- `public/assets/common.js`: shared on every page: product art, cart drawer, checkout, forms, header menu
- `public/assets/shop.js`, `product.js`: page scripts (the home page sections are rendered by the server)
- `public/brand/`: logo files (colour, white, mono, mark, app icon). `public/favicon.svg`, the PNG icons and `og-image.jpg` are generated from them
- `public/img/`: site photos (WebP, 640 and 1280 px), credited on `/credits`, and the workshop map (OpenStreetMap)
- `public/img/render/`: the 3D product images, rendered in advance so they show without WebGL or JavaScript. After adding a product or changing its name, shape, color or type, run `npm run renders` with the store running (needs Chrome; set `PORT` or `STORE_URL` if it isn't on port 3000)
- `public/assets/scene.js`: Three.js layer. Hero print animation with a draggable layer slider, a scroll story (mesh, then slices, then finished print), rendered 3D product images (card, front, top and "on the bed" views) and the live 3D viewer on product pages.
  Three.js and GSAP are npm packages served from `/vendor`, not a CDN. Without WebGL, the pre-rendered images are shown.
  Product models are picked from `shape` (cube, vase, nozzle, gear, plate), with special models when the name mentions dragon, chess or a stepper driver. A product with `image` set uses that image instead.
