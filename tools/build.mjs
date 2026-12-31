#!/usr/bin/env node
// Builds everything that depends on the catalog and the USD rate:
//   - product cards on index.html (between BUILD markers), plus its header and footer
//   - product pages: product/<slug>/index.html
//   - cart.html, dostavka-oplata.html (bodies live in src/pages/)
//   - js/catalog.js (prices for the cart), hotline.xml (Hotline feed), sitemap.xml
//
// Prices are set in USD in src/products.json; UAH = USD x rate from src/rate.json,
// rounded UP to `site.roundTo` (100 UAH). Run: node tools/build.mjs
// Run with --check to fail (exit 1) instead of writing when something is out of date.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_ONLY = process.argv.includes('--check');

const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const readJson = (rel) => JSON.parse(readText(rel));

const catalog = readJson('src/products.json');
const rate = readJson('src/rate.json');
const SITE = catalog.site;
const DEPOSIT_UAH = 2000;
const PHONE_TEL = '+380503487090';
const PHONE_TEXT = '050 34 87 090';
const TELEGRAM_URL = 'https://t.me/+z9cCCom64DY1NDhi';

if (!(rate.usdSale > 20 && rate.usdSale < 200)) throw new Error('Suspicious USD rate in src/rate.json: ' + rate.usdSale);

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlEsc = (s) => esc(s).replace(/'/g, '&apos;');
const toUah = (usd) => Math.ceil((usd * rate.usdSale) / SITE.roundTo) * SITE.roundTo;
const groupDigits = (n, sep) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
const priceHtml = (uah) => groupDigits(uah, '&nbsp;') + '&nbsp;грн';
const abs = (rel) => SITE.url + '/' + rel.replace(/^\//, '');
const productPath = (p) => `product/${p.slug}/`;
const warrantyText = (months) => (months % 12 === 0 ? pluralYears(months / 12) : months + ' міс.');
function pluralYears(n) {
  if (n % 10 === 1 && n % 100 !== 11) return n + ' рік';
  if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return n + ' роки';
  return n + ' років';
}
const htmlToText = (html) => html
  .replace(/<br\s*\/?>/g, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ').trim();

const products = catalog.products.map((p) => {
  const description = readText(`src/descriptions/${p.slug}.html`);
  const specs = [...description.matchAll(/<div><dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/g)].map((m) => [htmlToText(m[1]), htmlToText(m[2])]);
  const firstParagraph = (description.match(/<p>(.*?)<\/p>/) || [, ''])[1];
  return {
    ...p,
    description,
    specs,
    summary: htmlToText(firstParagraph),
    priceUah: toUah(p.priceUsd),
    oldPriceUah: p.oldPriceUsd ? toUah(p.oldPriceUsd) : null,
  };
});

for (const p of products) {
  if (!/^[0-9A-Za-z_-]{1,20}$/.test(p.feedId)) throw new Error('Bad feedId for ' + p.slug);
  if (!catalog.categories.some((c) => c.id === p.category)) throw new Error('Unknown category for ' + p.slug);
  if (p.oldPriceUah !== null && p.oldPriceUah <= p.priceUah) throw new Error('Old price is not higher than the price for ' + p.slug);
  if (!(p.weightKg > 0)) throw new Error('weightKg is missing for ' + p.slug + ' (needed to hide Nova Poshta branches that cannot take it)');
}

// ---------------------------------------------------------------- shared page parts
const ICONS = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
  telegram: '<svg viewBox="0 0 24 24" fill="currentColor" class="icon"><path d="M21.94 4.2a1.5 1.5 0 0 0-1.53-.22L2.7 10.9c-1.1.42-1.09 1.98.02 2.38l4.5 1.62 1.7 5.44c.24.77 1.24.99 1.79.38l2.5-2.77 4.62 3.42c.8.6 1.95.16 2.15-.82l3.15-15.1a1.5 1.5 0 0 0-.4-1.25zM9.8 14.4l-.6 3.6-1.2-3.86 9.9-6.5-8.1 6.76z"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h2.6l2.3 11.1a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2l1.6-6.7H6.1"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z"/><path d="M9 12l2 2 4-4"/></svg>',
  truck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16V7a1 1 0 0 1 1-1h9v10"/><path d="M13 10h4l3 3v3h-2"/><circle cx="7.5" cy="17.5" r="1.7"/><circle cx="17.5" cy="17.5" r="1.7"/></svg>',
  card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h4"/></svg>',
};

// Store logo: a leaf with a lightning bolt + "Pure Energy" set in the site font. Deliberately unlike the
// DEYE trademark (no DEYE font, colours or name): the shop is not an official DEYE representative.
const MARK_PATHS = '<path d="M4 22C4 12 12 4 22 4h22v22c0 10-8 18-18 18H4z" fill="#16a34a"/><path d="M27.5 9 14 27h9.5L20 39l14-19h-9.5z" fill="#fff"/>';
const FAVICON = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${MARK_PATHS}</svg>`);
const BRAND_INNER = `<svg class="brand-mark" viewBox="0 0 48 48" aria-hidden="true">${MARK_PATHS}</svg>
      <span class="brand-name">Pure<span>Energy</span></span>`;

const DISCLAIMER = `${SITE.name} — незалежний інтернет-магазин і не є офіційним представником, дистриб'ютором або сервісним центром DEYE. Торговельна марка DEYE, назви моделей і зображення продукції належать їхнім правовласникам і використовуються лише для позначення товарів, які ми продаємо.`;

// prefix: '' on index.html, '/' elsewhere
function brand(prefix) {
  return `<a href="${prefix ? '/' : '#top'}" class="brand" aria-label="${SITE.name} — на головну">
      ${BRAND_INNER}
    </a>`;
}

const PIXEL = `<!-- Meta (Facebook) Pixel -->
<script>
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
  document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', '896256993533984');
  fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
  src="https://www.facebook.com/tr?id=896256993533984&ev=PageView&noscript=1" alt=""></noscript>`;

// prefix: '' on index.html (relative links, in-page anchors), '/' on every other page
function header(prefix) {
  const anchor = prefix ? '/' : '';
  return `<header class="site-header" id="top">
  <div class="container header-inner">
    ${brand(prefix)}

    <nav class="main-nav" id="main-nav" aria-label="Основна навігація">
      <a href="${anchor}#products">Товари</a>
      <a href="${anchor}#why-us">Чому ми</a>
      <a href="${anchor}#why-deye">Чому DEYE</a>
      <a href="${anchor}#reviews">Відгуки</a>
      <a href="${prefix}dostavka-oplata.html">Доставка і оплата</a>
      <a href="${anchor}#faq">Питання</a>
    </nav>

    <div class="header-cta">
      <a href="tel:${PHONE_TEL}" class="header-phone">
        ${ICONS.phone}
        <span>${PHONE_TEXT}</span>
      </a>
      <a href="${TELEGRAM_URL}" target="_blank" rel="noopener" class="btn btn-accent btn-sm header-telegram">
        ${ICONS.telegram}
        <span>Telegram</span>
      </a>
      <a href="${prefix}cart.html" class="header-cart" aria-label="Кошик">
        ${ICONS.cart}
        <span class="header-cart-count" data-cart-count hidden>0</span>
      </a>
    </div>

    <button class="nav-toggle" id="nav-toggle" aria-label="Відкрити меню" aria-expanded="false" aria-controls="main-nav">
      <span></span><span></span><span></span>
    </button>
  </div>
</header>`;
}

function footer(prefix) {
  return `<footer class="site-footer">
  <div class="container footer-inner">
    <div class="footer-brand">
      <a href="${prefix || '#top'}" class="brand brand-footer" aria-label="${SITE.name} — на головну">
        ${BRAND_INNER}
      </a>
      <p>Резервне живлення та енергонезалежність по всій Україні.</p>
    </div>
    <nav class="footer-links" aria-label="Покупцям">
      <a href="${prefix}dostavka-oplata.html#dostavka">Доставка</a>
      <a href="${prefix}dostavka-oplata.html#oplata">Оплата</a>
      <a href="${prefix}dostavka-oplata.html#povernennya">Повернення та обмін</a>
      <a href="${prefix}dostavka-oplata.html#garantiya">Гарантія</a>
    </nav>
    <div class="footer-contacts">
      <a href="tel:${PHONE_TEL}">📞 ${PHONE_TEXT}</a>
      <a href="${TELEGRAM_URL}" target="_blank" rel="noopener">Наш Telegram-канал</a>
    </div>
  </div>
  <div class="container footer-bottom">
    <p>© <span id="year"></span> ${SITE.name}. Усі права захищені. <a href="${prefix}privacy.html">Політика конфіденційності</a></p>
    <p class="footer-disclaimer">${DISCLAIMER}</p>
  </div>
</footer>`;
}

function page({ title, description, canonicalPath, bodyClass, body, head = '', noindex = false, ogImage = 'img/logo/pure-energy-og.png', scripts = [] }) {
  return `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#0b1f16">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${abs(canonicalPath)}">

<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${abs(canonicalPath)}">
<meta property="og:image" content="${abs(ogImage)}">

<link rel="icon" href="${FAVICON}">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Lexend:wght@500;600;700;800&family=Source+Sans+3:wght@400;500;600;700&display=swap" rel="stylesheet">

<link rel="stylesheet" href="/css/styles.css">
${head}
${PIXEL}
</head>
<body class="subpage ${bodyClass}">
<!-- Generated by tools/build.mjs — edit src/ and run "node tools/build.mjs" instead of editing this file -->

<a class="skip-link" href="#main">Перейти до змісту</a>

${header('/')}

<main id="main">
${body}
</main>

${footer('/')}

<script src="/js/catalog.js"></script>
<script src="/js/main.js"></script>
<script src="/js/cart.js"></script>
${scripts.map((src) => `<script src="${src}"></script>\n`).join('')}</body>
</html>
`;
}

// ---------------------------------------------------------------- index.html product cards
function productCard(p) {
  const [main, alt] = p.photos;
  const href = productPath(p);
  const mainImg = `<img class="product-photo${main.wide ? ' product-photo--wide' : ''}" src="${main.src}" alt="${esc(main.alt)}" loading="lazy">`;
  const altImg = alt ? `\n          <img class="product-photo product-photo--alt" src="${alt.src}" alt="${esc(alt.alt)}" loading="lazy">` : '';
  const old = p.oldPriceUah ? `\n              <span class="product-price-old">${priceHtml(p.oldPriceUah)}</span>` : '';
  return `      <article class="product-card">
        <a class="product-gallery" href="${href}" tabindex="-1" aria-hidden="true">
          ${mainImg}${altImg}
        </a>
        <div class="product-body">
          <span class="stock-badge">${esc(p.stock)}</span>
          <h3><a href="${href}">${p.cardTitle}</a></h3>
          <p class="product-meta"><span class="product-model">${esc(p.model)}</span>${esc(p.subtitle)}</p>
          <div class="product-foot">
            <div class="product-price-box">
              <span class="product-price">${priceHtml(p.priceUah)}</span>${old}
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-cart-add="${p.slug}">Купити</button>
            <a class="btn btn-outline btn-sm" href="${href}" aria-label="Повний опис ${esc(p.model)}">Повний опис</a>
          </div>
        </div>
      </article>`;
}

// ---------------------------------------------------------------- product pages
function productPage(p) {
  const url = productPath(p);
  const photos = p.photos;
  const thumbs = photos.length > 1
    ? `\n        <div class="product-thumbs">\n${photos.map((ph, i) => `          <button type="button" class="product-thumb${i === 0 ? ' is-active' : ''}" data-photo-thumb="/${ph.src}" aria-label="Фото ${i + 1}"${i === 0 ? ' aria-current="true"' : ''}><img src="/${ph.src}" alt=""></button>`).join('\n')}\n        </div>`
    : '';
  const old = p.oldPriceUah ? `<span class="product-price-old">${priceHtml(p.oldPriceUah)}</span>` : '';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${p.vendor} ${p.model}`,
    description: p.summary,
    image: photos.map((ph) => abs(ph.src)),
    sku: p.model,
    mpn: p.model,
    brand: { '@type': 'Brand', name: p.vendor },
    offers: {
      '@type': 'Offer',
      url: abs(url),
      priceCurrency: 'UAH',
      price: String(p.priceUah),
      availability: p.stock === 'В наявності' ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: SITE.name },
    },
  };
  const head = `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;
  const body = `<section class="section product-page">
  <div class="container">
    <nav class="breadcrumbs" aria-label="Ви тут">
      <a href="/">Головна</a>
      <a href="/#products">Товари</a>
      <span aria-current="page">${esc(p.model)}</span>
    </nav>

    <div class="product-hero">
      <div class="product-hero-gallery">
        <div class="product-hero-main">
          <img src="/${photos[0].src}" alt="${esc(photos[0].alt)}" data-photo-main>
        </div>${thumbs}
      </div>

      <div class="product-hero-info">
        <span class="stock-badge">${esc(p.stock)}</span>
        <h1>${esc(p.name)} <span class="product-hero-model">${esc(p.model)}</span></h1>
        <p class="product-hero-sub">${esc(p.subtitle)}</p>
        <div class="product-price-box product-hero-price">
          <span class="product-price">${priceHtml(p.priceUah)}</span>${old}
        </div>
        <button type="button" class="btn btn-accent btn-lg product-hero-buy" data-cart-add="${p.slug}">
          ${ICONS.cart}
          Купити
        </button>
        <ul class="product-facts">
          <li>${ICONS.shield}<span><strong>Гарантія ${warrantyText(p.warrantyMonths)}</strong> від виробника</span></li>
          <li>${ICONS.truck}<span><strong>Доставка Новою поштою</strong> по всій Україні. Відправляємо в день оплати, якщо вона надійшла до 16:00</span></li>
          <li>${ICONS.card}<span><strong>Оплата:</strong> післяплата після завдатку ${groupDigits(DEPOSIT_UAH, '&nbsp;')}&nbsp;грн або переказ на рахунок ФОП</span></li>
        </ul>
        <p class="product-hero-links"><a href="/dostavka-oplata.html">Умови доставки, оплати та повернення</a></p>
        <p class="product-hero-help">Потрібна консультація? <a href="tel:${PHONE_TEL}">${PHONE_TEXT}</a> або <a href="${TELEGRAM_URL}" target="_blank" rel="noopener">Telegram</a></p>
      </div>
    </div>

    <div class="product-description">
      <h2>Опис та характеристики</h2>
${p.description.replace(/^(?=.)/gm, '      ')}    </div>
  </div>
</section>`;
  return page({
    title: `${p.name} ${p.model} — ціна ${groupDigits(p.priceUah, ' ')} грн | ${SITE.name}`,
    description: `${p.fullName}: ${groupDigits(p.priceUah, ' ')} грн. ${p.stock}, гарантія ${warrantyText(p.warrantyMonths)} від виробника, доставка Новою поштою по всій Україні.`,
    canonicalPath: url,
    bodyClass: 'product-page-body',
    body,
    head,
    ogImage: photos[0].src,
  });
}

// ---------------------------------------------------------------- hotline.xml
const FEED_BANNED_WORDS = ['знижка', 'розпродаж', 'дешевий', 'подарунок', 'безкоштовно', 'акція', 'спеціальна ціна', 'новинка', 'аналог', 'замовлення', 'приз'];

function hotlineFeed(dateStr) {
  const cats = catalog.categories.map((c) => `    <category>
      <id>${c.feedId}</id>
      <name>${xmlEsc(c.hotlineName)}</name>
    </category>`).join('\n');
  const items = products.map((p) => {
    const cat = catalog.categories.find((c) => c.id === p.category);
    const description = p.specs
      .filter(([k]) => !/^(Виробник|Модель)$/.test(k))
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    const lower = (p.model + ' ' + description).toLowerCase();
    for (const w of FEED_BANNED_WORDS) if (lower.includes(w)) throw new Error(`Hotline feed for ${p.slug} contains a word Hotline does not allow: "${w}"`);
    const stockLine = p.stock === 'В наявності'
      ? '      <shipping workdays="16:00" saturday="16:00" sunday="16:00">0</shipping>'
      : '      <shipping>3-6</shipping>';
    return `    <item>
      <id>${p.feedId}</id>
      <categoryId>${cat.feedId}</categoryId>
      <code>${xmlEsc(p.model)}</code>
      <vendor>${xmlEsc(p.vendor)}</vendor>
      <name>${xmlEsc(p.model)}</name>
      <description>${xmlEsc(description)}</description>
      <url>${xmlEsc(abs(productPath(p)))}</url>
      <image>${xmlEsc(abs(p.photos[0].src))}</image>
      <priceRUAH>${p.priceUah}</priceRUAH>
      <stock>${xmlEsc(p.stock)}</stock>
      <guarantee type="manufacturer">${p.warrantyMonths}</guarantee>
      <param name="Країна виготовлення">Китай</param>
      <param name="Оригінальність">Оригінал</param>
      <condition>0</condition>
${stockLine}
    </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<price>
  <date>${dateStr}</date>
  <firmName>${xmlEsc(SITE.name)}</firmName>
  <firmId>${xmlEsc(SITE.hotlineFirmId)}</firmId>
  <delivery id="1" type="warehouse" carrier="NP" cost="null" />
  <categories>
${cats}
  </categories>
  <items>
${items}
  </items>
</price>
`;
}

function kyivNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

// Keep the old <date> while nothing else changed (so an unchanged feed is not rewritten every
// day), but refresh it at least every 3 days: Hotline stops showing a feed that is a week old.
function feedWithDate(existing) {
  const placeholder = '0000-00-00 00:00';
  const fresh = hotlineFeed(placeholder);
  const oldDate = existing && (existing.match(/<date>([^<]+)<\/date>/) || [])[1];
  if (oldDate && existing.replace(oldDate, placeholder) === fresh) {
    const ageDays = (Date.now() - Date.parse(oldDate.replace(' ', 'T') + ':00+02:00')) / 864e5;
    if (ageDays < 3) return existing;
  }
  return fresh.replace(placeholder, kyivNow());
}

// ---------------------------------------------------------------- write everything
const outputs = new Map();
const pending = [];

function setOutput(rel, content) { outputs.set(rel, content); }

function withFavicon(html) {
  if (!/<link rel="icon" href="[^"]*">/.test(html)) throw new Error('No favicon link to update');
  return html.replace(/<link rel="icon" href="[^"]*">/, () => `<link rel="icon" href="${FAVICON}">`);
}

function replaceBetween(source, name, content) {
  const start = `<!-- BUILD:${name} -->`;
  const end = `<!-- /BUILD:${name} -->`;
  const a = source.indexOf(start);
  const b = source.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Markers ${start} … ${end} not found`);
  const indent = source.slice(source.lastIndexOf('\n', a) + 1, a);
  return source.slice(0, a + start.length) + '\n' + content + '\n' + indent + source.slice(b);
}

// Fills <span ATTR>…</span> (no nested tags inside) with content.
function replaceSpan(source, attr, content) {
  const re = new RegExp(`(<span ${attr}>)[^<]*(</span>)`);
  if (!re.test(source)) throw new Error(`<span ${attr}> not found`);
  return source.replace(re, (m, open, close) => open + content + close);
}

let index = readText('index.html');
index = replaceBetween(index, 'HEADER', header(''));
index = replaceBetween(index, 'PRODUCTS', products.map(productCard).join('\n\n'));
index = replaceBetween(index, 'FOOTER', footer(''));
index = replaceSpan(index, 'data-min-price', priceHtml(Math.min(...products.map((p) => p.priceUah))));
const rateText = String(rate.usdSale).replace('.', ',') + '&nbsp;грн/$';
index = replaceSpan(index, 'data-rate-note', rate.fixed
  ? `Ціни в гривнях зафіксовані за курсом ${rateText}.`
  : `Ціни в гривнях розраховані за курсом ${rateText}.`);
setOutput('index.html', withFavicon(index));

for (const rel of ['privacy.html', '404.html']) {
  let html = readText(rel);
  html = replaceBetween(html, 'BRAND', brand('/'));
  html = replaceBetween(html, 'FOOTER', footer('/'));
  setOutput(rel, withFavicon(html));
}

for (const p of products) setOutput(`product/${p.slug}/index.html`, productPage(p));

setOutput('cart.html', page({
  title: `Кошик | ${SITE.name}`,
  description: `Кошик і оформлення замовлення в інтернет-магазині ${SITE.name}.`,
  canonicalPath: 'cart.html',
  bodyClass: 'cart-page-body',
  body: readText('src/pages/cart.html').replace(/\{\{DEPOSIT\}\}/g, groupDigits(DEPOSIT_UAH, '&nbsp;') + '&nbsp;грн'),
  noindex: true,
  scripts: ['/js/novaposhta.js'],
}));

setOutput('dostavka-oplata.html', page({
  title: `Доставка, оплата, повернення та гарантія | ${SITE.name}`,
  description: 'Доставка Новою поштою по всій Україні, оплата післяплатою або переказом на рахунок ФОП, повернення протягом 14 днів, гарантія виробника 5 років.',
  canonicalPath: 'dostavka-oplata.html',
  bodyClass: 'legal-page',
  body: readText('src/pages/dostavka-oplata.html')
    .replace(/\{\{DEPOSIT\}\}/g, groupDigits(DEPOSIT_UAH, '&nbsp;') + '&nbsp;грн')
    .replace('{{DISCLAIMER}}', DISCLAIMER),
}));

const catalogJs = {
  rateDate: rate.date,
  deposit: DEPOSIT_UAH,
  products: Object.fromEntries(products.map((p) => [p.slug, {
    name: p.name,
    model: p.model,
    priceUah: p.priceUah,
    weightKg: p.weightKg,
    photo: '/' + p.photos[0].src,
    url: '/' + productPath(p),
  }])),
};
setOutput('js/catalog.js', `/* Generated by tools/build.mjs from src/products.json and src/rate.json — do not edit by hand */\nwindow.DEYE_CATALOG = ${JSON.stringify(catalogJs, null, 2)};\n`);

const existingFeed = fs.existsSync(path.join(ROOT, 'hotline.xml')) ? readText('hotline.xml') : null;
setOutput('hotline.xml', feedWithDate(existingFeed));

const sitemapUrls = ['', ...products.map(productPath), 'dostavka-oplata.html', 'privacy.html'];
setOutput('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map((u) => `  <url><loc>${abs(u)}</loc></url>`).join('\n')}
</urlset>
`);

// Write with the line endings the file already uses (CRLF on a Windows checkout, LF in CI)
for (const [rel, content] of outputs) {
  const file = path.join(ROOT, rel);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const crlf = before ? before.includes('\r\n') : process.platform === 'win32';
  const finalContent = crlf ? content.replace(/\n/g, '\r\n') : content;
  if (before === finalContent) continue;
  pending.push(rel);
  if (!CHECK_ONLY) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, finalContent);
  }
}

// Product pages that are no longer in the catalog
const productDir = path.join(ROOT, 'product');
if (fs.existsSync(productDir)) {
  for (const dir of fs.readdirSync(productDir)) {
    if (!products.some((p) => p.slug === dir)) {
      pending.push(`product/${dir}/ (removed)`);
      if (!CHECK_ONLY) fs.rmSync(path.join(productDir, dir), { recursive: true });
    }
  }
}

const summary = products.map((p) => `  ${p.model.padEnd(24)} ${String(p.priceUsd).padStart(5)} $ -> ${groupDigits(p.priceUah, ' ').padStart(7)} грн`).join('\n');
console.log(`USD rate ${rate.usdSale} (${rate.date})\n${summary}`);
if (pending.length) {
  console.log((CHECK_ONLY ? 'Out of date:\n  ' : 'Updated:\n  ') + pending.join('\n  '));
  if (CHECK_ONLY) process.exit(1);
} else {
  console.log('Nothing changed.');
}
