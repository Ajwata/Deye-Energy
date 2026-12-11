# Отправка заявок в Telegram через Cloudflare

`worker.js` принимает заявки и заказы с сайта и пересылает их в Telegram-группу. Токен бота хранится только в Cloudflare, в коде сайта его нет.

## Где работает

- Cloudflare Pages, проект **deye-orders**, адрес `https://deye-orders.pages.dev/` (аккаунт Ajwata0418).
- Этот адрес прописан в `js/main.js` в `ORDER_ENDPOINT`.
- Pages выбран вместо Workers, потому что `*.workers.dev` не открывался у украинского провайдера (DNS отдавал 127.0.0.1), а `*.pages.dev` открывается.
- Worker `deye-orders` на workers.dev тоже существует, но сайт его не использует.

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
