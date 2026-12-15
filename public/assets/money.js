/* Prices, shared by the server (require) and the browser (window.Money).
   Catalog prices are in USD. Dirham prices use the store's own rate (settings.rates.MAD) and are rounded
   to whole dirhams, so the amount shown is exactly the amount charged. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.Money = make() })(this, function () {
  const CURRENCIES = ['MAD', 'USD'];
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const rateOf = (S, cur) => (cur === 'USD' ? 1 : Number(S.rates && S.rates[cur]) || 1);
  // one catalog price (USD) in the chosen currency
  const convert = (usd, cur, S) => (cur === 'USD' ? round2(usd) : Math.round(usd * rateOf(S, cur)));
  const num = (n, lang, dec) => new Intl.NumberFormat({ fr: 'fr-FR', ar: 'fr-FR' }[lang] || 'en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n).replace(/ /g, ' ');
  // trim: drop ".00" on round USD amounts ("free over $60")
  function format(n, cur, lang, trim) {
    const s = num(n, lang, Number.isInteger(n) && (cur === 'MAD' || trim) ? 0 : 2);
    if (cur === 'MAD') return s + ' ' + (lang === 'ar' ? 'درهم' : 'DH');
    return lang === 'fr' ? s + ' $' : lang === 'ar' ? s + ' دولار' : '$' + s;
  }
  // items: [{price (USD), qty, physical}]
  function totals(items, S, cur, promo) {
    const sub = round2(items.reduce((a, i) => a + convert(i.price, cur, S) * i.qty, 0)), phys = items.some(i => i.physical);
    const disc = promo ? round2(sub * S.promoPercent / 100) : 0;
    const ship = phys && sub < convert(S.freeShippingOver, cur, S) ? convert(S.shippingFee, cur, S) : 0;
    return { sub, disc, ship, phys, total: round2(sub - disc + ship) };
  }
  return { CURRENCIES, convert, format, totals, round2 };
});
