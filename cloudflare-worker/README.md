# Отправка заявок в Telegram через Cloudflare

`worker.js` принимает заявки и заказы с сайта и пересылает их в Telegram-группу. Токен бота хранится только в Cloudflare, в коде сайта его нет.

## Где работает

Украинские провайдеры блокируют целиком бесплатные домены хостингов: у одного не открывался `*.workers.dev`, у другого `*.pages.dev`. Поэтому один и тот же код работает на трёх адресах, а сайт (`ORDER_ENDPOINTS` в `js/main.js`) пробует их по очереди и запоминает тот, что сработал:

1. `https://orders.deye-energy.online/` — домен магазина. В GoDaddy (DNS домена) запись CNAME `orders` → `deye-orders.pages.dev`, в Cloudflare это Custom domain проекта Pages. Его провайдеры не блокируют: если открывается сайт, открывается и он.
2. `https://deye-orders.pages.dev/` — Cloudflare Pages, проект **deye-orders** (аккаунт Ajwata0418).
3. `https://deye-orders.ajwata0418.workers.dev/` — Cloudflare Worker **deye-orders**. У него свой код и свои переменные: при изменениях обновлять отдельно (Workers & Pages → deye-orders (Worker) → Edit code → вставить `worker.js` → Deploy; Settings → Variables and secrets).

Проверка с телефона покупателя: https://deye-energy.online/perevirka.html показывает, какие адреса открываются из его сети.

## Переменные (Pages → deye-orders → Settings → Variables and secrets, Production)

- `TELEGRAM_CHAT_ID`, тип **Text**: `-1004477597956`
- `TELEGRAM_BOT_TOKEN`, тип **Secret**: токен бота @Deye_Energy_bot от @BotFather

Изменения переменных начинают работать только после нового деплоя (см. ниже).

## Как обновить код

1. Положить `worker.js` под именем `_worker.js` в пустую папку вместе с любым `index.html` и запаковать содержимое в zip.
2. Pages → deye-orders → **Create deployment** → загрузить zip → **Save and deploy**.

Токен никуда не пересылайте (в чаты, на почту): он должен быть только в Cloudflare. Если он утёк: @BotFather → `/revoke` → новый токен вставить в `TELEGRAM_BOT_TOKEN` → сделать новый деплой.

## Если заказы не доходят

1. Открыть `https://deye-orders.pages.dev/health`. Ответ `{"ok":true,...}` значит, что токен рабочий и бот может писать в группу. Если что-то не так, в `problem` будет причина:
   - `token rejected by Telegram` — токен отозван или вставлен с ошибкой: взять актуальный в @BotFather (`/mybots` → бот → API Token), заменить `TELEGRAM_BOT_TOKEN`, сделать новый деплой;
   - `group not reachable` — неверный `TELEGRAM_CHAT_ID` или бота удалили из группы;
   - `members cannot write in this group` / `bot cannot post in the group` — сделать бота админом группы.
2. Если `/health` в порядке, а заказ не уходит, на странице корзины в DevTools → Console будет строка `Order delivery failed:` с кодом и причиной (`too_many_requests` — сработало ограничение 6 сообщений за 10 минут с одного IP).

## Защита

- Принимаются запросы только со страниц `deye-energy.online`.
- С одного IP не больше 6 сообщений за 10 минут.
- Сообщение собирается только из полей заявки, суммы пересчитываются на сервере, ссылки в Telegram не разворачиваются.
