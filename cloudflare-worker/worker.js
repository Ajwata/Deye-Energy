// Receives requests and orders from deye-energy.online and forwards them to the Telegram group.
// The bot token lives only in Cloudflare (as a secret), never in the site's code.
//
// Deployed as _worker.js of the Cloudflare Pages project "deye-orders" (https://deye-orders.pages.dev/),
// see README.md for how to redeploy. Settings → Variables and secrets (Production):
//   TELEGRAM_BOT_TOKEN — type "Secret", the token from @BotFather
//   TELEGRAM_CHAT_ID   — type "Text", the group id (e.g. -1004477597956)
// After changing a variable, make a new deployment: Pages applies variables only to new deployments.
//
// GET /health checks the token and the bot's access to the group without sending anything.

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

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const token = String(env.TELEGRAM_BOT_TOKEN || '').trim(); // a pasted token often carries a space or line break

    if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
      if (isRateLimited(ip)) return reply({ ok: false, error: 'too_many_requests' }, 429, {});
      return reply(await health(token, String(env.TELEGRAM_CHAT_ID || '').trim()), 200, {});
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (request.method !== 'POST') return reply({ ok: false, error: 'method' }, 405, cors);
    if (!allowed) return reply({ ok: false, error: 'origin' }, 403, cors);

    if (isRateLimited(ip)) return reply({ ok: false, error: 'too_many_requests' }, 429, cors);

    const raw = await request.text();
    if (raw.length > 10000) return reply({ ok: false, error: 'too_large' }, 413, cors);
    let data;
    try { data = JSON.parse(raw); } catch { return reply({ ok: false, error: 'json' }, 400, cors); }

    const checked = validate(data);
    if (checked.error) return reply({ ok: false, error: checked.error }, 400, cors);

    const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: String(env.TELEGRAM_CHAT_ID || '').trim(),
        text: formatMessage(checked.value),
        link_preview_options: { is_disabled: true },
      }),
    });
    if (!tg.ok) {
      const body = await tg.text();
      console.log('Telegram error', tg.status, body);
      // Telegram's own reason ("Unauthorized", "chat not found"...) never contains the token;
      // the site logs it to the browser console
      let description = '';
      try { description = JSON.parse(body).description || ''; } catch { /* not JSON */ }
      return reply({ ok: false, error: 'telegram', telegramStatus: tg.status, description }, 502, cors);
    }
    return reply({ ok: true }, 200, cors);
  },
};

// Token valid? Group reachable? Bot allowed to post? Answers without sending a message.
async function health(token, chatId) {
  if (!token) return { ok: false, problem: 'TELEGRAM_BOT_TOKEN is not set' };
  if (!chatId) return { ok: false, problem: 'TELEGRAM_CHAT_ID is not set' };
  const call = async (method, params) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}?${new URLSearchParams(params)}`);
    return res.json().catch(() => ({ ok: false, description: 'HTTP ' + res.status }));
  };
  const me = await call('getMe', {});
  if (!me.ok) return { ok: false, problem: 'token rejected by Telegram: ' + me.description };
  const result = { bot: '@' + me.result.username };
  const chat = await call('getChat', { chat_id: chatId });
  if (!chat.ok) return { ok: false, ...result, problem: 'group not reachable: ' + chat.description };
  result.group = chat.result.title;
  const member = await call('getChatMember', { chat_id: chatId, user_id: me.result.id });
  if (!member.ok) return { ok: false, ...result, problem: 'membership unknown: ' + member.description };
  result.status = member.result.status;
  const status = member.result.status;
  // an ordinary member may still be barred from writing by the group's permissions for all members
  const membersMayWrite = !chat.result.permissions || chat.result.permissions.can_send_messages !== false;
  const canPost = status === 'administrator' || status === 'creator' ||
    (status === 'member' && membersMayWrite) ||
    (status === 'restricted' && member.result.can_send_messages);
  if (canPost) return { ok: true, ...result };
  const problem = status === 'member'
    ? 'members cannot write in this group: make the bot an admin'
    : 'bot cannot post in the group';
  return { ok: false, ...result, problem };
}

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
