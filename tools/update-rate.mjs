#!/usr/bin/env node
// Fetches KredoBank's commercial USD sale rate (branches in Lviv) and saves it to src/rate.json.
// Exits with code 1 (and leaves src/rate.json untouched) if the rate cannot be read or looks wrong,
// so the site keeps the previous prices. Run: node tools/update-rate.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RATE_FILE = path.join(ROOT, 'src', 'rate.json');
const SOURCE_URL = 'https://kredobank.com.ua/info/kursy-valyut/commercial';
const MAX_DAILY_CHANGE = 0.15; // refuse a jump of more than 15% — almost certainly a parsing error

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'uk-UA,uk;q=0.9',
};

// The bank's site sets cookies on a redirect and expects them back, so follow redirects by hand
async function fetchWithCookies(url, cookies = new Map(), hops = 0) {
  const res = await fetch(url, {
    redirect: 'manual',
    headers: { ...HEADERS, Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
    signal: AbortSignal.timeout(30000),
  });
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const eq = pair.indexOf('=');
    if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  if (res.status >= 300 && res.status < 400 && hops < 6) {
    return fetchWithCookies(new URL(res.headers.get('location'), url).href, cookies, hops + 1);
  }
  return { status: res.status, text: await res.text() };
}

function parseRate(html) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  // "Всі курси валют" table: Код валюти | Назва | Продаж | Купівля | Номінал
  const row = text.match(/840 USD Долар США ([\d]+[.,]\d+) ([\d]+[.,]\d+) 1\b/);
  if (!row) throw new Error('USD row not found on the page');
  const sale = parseFloat(row[1].replace(',', '.'));
  const buy = parseFloat(row[2].replace(',', '.'));
  if (!(sale > buy)) throw new Error(`Sale rate ${sale} is not above buy rate ${buy}`);
  const date = (html.match(/data-current="(\d{4}-\d{2}-\d{2})"/) || [])[1];
  if (!date) throw new Error('Rate date not found on the page');
  return { sale, buy, date };
}

const previous = JSON.parse(fs.readFileSync(RATE_FILE, 'utf8'));
// The shop can fix its own rate: then the bank's rate is not applied
if (previous.fixed) {
  console.log(`Fixed rate ${previous.usdSale} in src/rate.json, not updating from KredoBank.`);
  process.exit(0);
}
const { status, text } = await fetchWithCookies(SOURCE_URL);
if (status !== 200) throw new Error(`KredoBank answered HTTP ${status}`);
const { sale, buy, date } = parseRate(text);

if (sale < 20 || sale > 200) throw new Error(`Implausible USD rate ${sale}`);
if (Math.abs(sale - previous.usdSale) / previous.usdSale > MAX_DAILY_CHANGE) {
  throw new Error(`USD rate jumped from ${previous.usdSale} to ${sale}; not applying it automatically`);
}

console.log(`KredoBank USD: buy ${buy}, sale ${sale} (${date}); previous sale ${previous.usdSale} (${previous.date})`);
if (sale === previous.usdSale && date === previous.date) {
  console.log('Rate unchanged.');
} else {
  const next = { ...previous, usdSale: sale, date };
  fs.writeFileSync(RATE_FILE, JSON.stringify(next, null, 2) + '\n');
  console.log('src/rate.json updated.');
}
