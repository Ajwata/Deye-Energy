# Отправка заявок в Telegram через Cloudflare Worker

Worker принимает заявки и заказы с сайта и пересылает их в Telegram-группу. Токен бота хранится только в Cloudflare, в коде сайта его нет.

## Настройка (один раз, ~10 минут)

1. Зарегистрироваться на https://dash.cloudflare.com (бесплатный тариф, нужна только почта).
2. **Workers & Pages → Create → Create Worker**, имя `deye-orders`, нажать **Deploy**.
3. **Edit code**: удалить пример, вставить содержимое `worker.js` из этой папки, нажать **Deploy**.
4. **Settings → Variables and Secrets → Add**:
   - `TELEGRAM_CHAT_ID`, тип **Text**: `-1004477597956`
   - `TELEGRAM_BOT_TOKEN`, тип **Secret**: новый токен (см. шаг 5)
5. В Telegram открыть @BotFather → `/revoke` → выбрать бота → получить новый токен и вставить его в `TELEGRAM_BOT_TOKEN`. Старый токен сразу перестаёт работать, поэтому шаг 6 делать сразу после этого.
6. Скопировать адрес Worker (вида `https://deye-orders.<имя>.workers.dev`), вписать его в `js/main.js` в `ORDER_ENDPOINT` и удалить строки `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID`. Опубликовать сайт.

Новый токен никуда не пересылайте (в чаты, на почту): он должен быть только в Cloudflare.

## Защита

- Принимаются запросы только со страниц `deye-energy.online`.
- С одного IP не больше 6 сообщений за 10 минут.
- Сообщение собирается только из полей заявки, суммы пересчитываются на сервере, ссылки в Telegram не разворачиваются.
