// Receives requests and orders from deye-energy.online and forwards them to the Telegram group.
// The bot token lives only in Cloudflare (as a secret), never in the site's code.
//
// Deployed as _worker.js of the Cloudflare Pages project "deye-orders" (https://deye-orders.pages.dev/),
// see README.md for how to redeploy. Settings → Variables and secrets (Production):
//   TELEGRAM_BOT_TOKEN — type "Secret", the token from @BotFather
//   TELEGRAM_CHAT_ID   — type "Text", the group id (e.g. -1004477597956)

const ALLOWED_ORIGINS = ['https://deye-energy.online', 'https://www.deye-energy.online'];
const DEPOSIT_UAH = 2000;
const RATE_LIMIT = { max: 6, windowMs: 10 * 60 * 1000 }; // per visitor IP, per worker instance
const recentByIp = new Map();

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = allowed
      ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
      : { Vary: 'Origin' };

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (request.method !== 'POST') return reply({ ok: false, error: 'method' }, 405, cors);
    if (!allowed) return reply({ ok: false, error: 'origin' }, 403, cors);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (isRateLimited(ip)) return reply({ ok: false, error: 'too_many_requests' }, 429, cors);

    const raw = await request.text();
    if (raw.length > 10000) return reply({ ok: false, error: 'too_large' }, 413, cors);
    let data;
    try { data = JSON.parse(raw); } catch { return reply({ ok: false, error: 'json' }, 400, cors); }

    const checked = validate(data);
    if (checked.error) return reply({ ok: false, error: checked.error }, 400, cors);

    const tg = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: formatMessage(checked.value),
        link_preview_options: { is_disabled: true },
      }),
    });
    if (!tg.ok) {
      console.log('Telegram error', tg.status, await tg.text());
      return reply({ ok: false, error: 'telegram' }, 502, cors);
    }
    return reply({ ok: true }, 200, cors);
  },
};

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

function isRateLimited(ip) {
  const now = Date.now();
  const hits = (recentByIp.get(ip) || []).filter((t) => now - t < RATE_LIMIT.windowMs);
  hits.push(now);
  recentByIp.set(ip, hits);
  if (recentByIp.size > 5000) recentByIp.clear();
  return hits.length > RATE_LIMIT.max;
}

function clean(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function validPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 14;
}

function validate(d) {
  if (!d || typeof d !== 'object') return { error: 'body' };
  const name = clean(d.name, 100);
  const phone = clean(d.phone, 30);
  if (!name) return { error: 'name' };
  if (!validPhone(phone)) return { error: 'phone' };

  if (d.type === 'lead') {
    return { value: { type: 'lead', name, phone, product: clean(d.product, 300) } };
  }

  if (d.type === 'order') {
    const orderId = clean(d.orderId, 20);
    const city = clean(d.city, 100);
    const branch = clean(d.branch, 150);
    const payment = d.payment === 'transfer' ? 'transfer' : 'cod';
    if (!/^\d{4}-\d{4}$/.test(orderId)) return { error: 'orderId' };
    if (!city || !branch) return { error: 'delivery' };
    if (!Array.isArray(d.items) || d.items.length < 1 || d.items.length > 10) return { error: 'items' };
    const items = [];
    for (const it of d.items) {
      const qty = Number(it && it.qty);
      const priceUah = Number(it && it.priceUah);
      const item = { name: clean(it && it.name, 200), model: clean(it && it.model, 60), qty, priceUah };
      if (!item.name || !Number.isInteger(qty) || qty < 1 || qty > 20 || !Number.isInteger(priceUah) || priceUah < 1 || priceUah > 10000000) {
        return { error: 'item' };
      }
      items.push(item);
    }
    // totals are recalculated here instead of trusting the browser
    const totalUah = items.reduce((s, it) => s + it.priceUah * it.qty, 0);
    const depositUah = DEPOSIT_UAH * items.reduce((s, it) => s + it.qty, 0);
    return { value: { type: 'order', orderId, name, phone, city, branch, payment, comment: clean(d.comment, 500), items, totalUah, depositUah } };
  }

  return { error: 'type' };
}

function groupUah(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' грн';
}

// Text of the Telegram message for a request (from the order form) or an order (from the cart)
function formatMessage(p) {
  if (p.type === 'order') {
    const lines = [
      '🛒 Нове замовлення з сайту № ' + p.orderId,
      "Ім'я: " + p.name,
      'Телефон: ' + p.phone,
      'Доставка: Нова пошта — ' + p.city + ', ' + p.branch,
      'Оплата: ' + (p.payment === 'cod' ? 'післяплата, завдаток ' + groupUah(p.depositUah) : 'переказ на рахунок ФОП'),
      'Товари:',
    ];
    for (const it of p.items) lines.push('• ' + it.name + ' ' + it.model + ' × ' + it.qty + ' — ' + groupUah(it.priceUah * it.qty));
    lines.push('Разом: ' + groupUah(p.totalUah));
    if (p.comment) lines.push('Коментар: ' + p.comment);
    return lines.join('\n');
  }
  return '🛒 Нова заявка з сайту\n' +
    "Ім'я: " + p.name + '\n' +
    'Телефон: ' + p.phone + '\n' +
    'Товар: ' + (p.product || '—');
}
