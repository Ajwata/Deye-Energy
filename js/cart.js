// Cart: kept in localStorage as { slug: quantity }. Prices always come from js/catalog.js
// (generated daily from the USD rate), never from what was stored when the item was added.
(function () {
  'use strict';

  var STORAGE_KEY = 'deye-cart-v1';
  var MAX_QTY = 20;
  var catalog = window.DEYE_CATALOG || { products: {}, deposit: 2000 };
  var products = catalog.products;

  function readCart() {
    var cart = {};
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      Object.keys(raw || {}).forEach(function (slug) {
        var qty = parseInt(raw[slug], 10);
        if (products[slug] && qty > 0) cart[slug] = Math.min(qty, MAX_QTY);
      });
    } catch (e) { /* broken or blocked storage: start with an empty cart */ }
    return cart;
  }

  function writeCart(cart) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); } catch (e) { /* private mode */ }
    updateBadges();
  }

  function cartCount(cart) {
    return Object.keys(cart).reduce(function (sum, slug) { return sum + cart[slug]; }, 0);
  }

  function cartTotal(cart) {
    return Object.keys(cart).reduce(function (sum, slug) { return sum + products[slug].priceUah * cart[slug]; }, 0);
  }

  // Heaviest single unit and total weight of the cart, kg. js/novaposhta.js uses it to hide
  // branches and parcel lockers that would not accept the parcel.
  function cartWeight() {
    var cart = readCart();
    var heaviest = 0;
    var total = 0;
    Object.keys(cart).forEach(function (slug) {
      var kg = products[slug].weightKg || 0;
      heaviest = Math.max(heaviest, kg);
      total += kg * cart[slug];
    });
    return { heaviest: heaviest, total: total, units: cartCount(cart) };
  }
  window.DeyeCart = { weight: cartWeight };

  function formatUah(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' грн';
  }

  function updateBadges() {
    var count = cartCount(readCart());
    document.querySelectorAll('[data-cart-count]').forEach(function (el) {
      el.textContent = count;
      el.hidden = count === 0;
    });
    document.querySelectorAll('.header-cart').forEach(function (link) {
      link.setAttribute('aria-label', count ? 'Кошик, товарів: ' + count : 'Кошик');
    });
  }

  function track(event, params) {
    if (window.fbq) window.fbq('track', event, params);
  }

  // "Купити" buttons: add one item and go to the cart
  var cartUrl = document.querySelector('.header-cart') ? document.querySelector('.header-cart').getAttribute('href') : '/cart.html';
  document.querySelectorAll('[data-cart-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var slug = btn.getAttribute('data-cart-add');
      if (!products[slug]) return;
      var cart = readCart();
      cart[slug] = Math.min((cart[slug] || 0) + 1, MAX_QTY);
      writeCart(cart);
      track('AddToCart', { content_ids: [slug], content_type: 'product', value: products[slug].priceUah, currency: 'UAH' });
      btn.disabled = true;
      // short pause so the pixel request leaves before the page changes
      setTimeout(function () { window.location.href = cartUrl; }, 250);
    });
  });

  window.addEventListener('storage', function (e) { if (e.key === STORAGE_KEY) { updateBadges(); renderCart(); } });
  window.addEventListener('pageshow', function () { // back/forward cache
    document.querySelectorAll('[data-cart-add]').forEach(function (btn) { btn.disabled = false; });
    updateBadges();
  });
  updateBadges();

  // ------------------------------------------------------------ cart page
  var layout = document.getElementById('cart-layout');
  if (!layout) return;

  var emptyBox = document.getElementById('cart-empty');
  var successBox = document.getElementById('cart-success');
  var itemsList = document.getElementById('cart-items');
  var totalEl = document.getElementById('cart-total');
  var depositEl = document.getElementById('deposit-sum');
  var form = document.getElementById('checkout-form');
  var errorEl = document.getElementById('checkout-error');
  var submitBtn = form.querySelector('.order-submit');
  var submitLabel = form.querySelector('.order-submit-label');
  var orderPlaced = false;
  var checkoutTracked = false;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderCart() {
    if (orderPlaced) return;
    var cart = readCart();
    var slugs = Object.keys(cart);
    emptyBox.hidden = slugs.length > 0;
    layout.hidden = slugs.length === 0;
    if (!slugs.length) return;

    if (!checkoutTracked) {
      checkoutTracked = true;
      track('InitiateCheckout', { content_ids: slugs, content_type: 'product', value: cartTotal(cart), currency: 'UAH', num_items: cartCount(cart) });
    }

    itemsList.textContent = '';
    slugs.forEach(function (slug) {
      var p = products[slug];
      var qty = cart[slug];
      var li = el('li', 'cart-item');

      var photoLink = el('a', 'cart-item-photo');
      photoLink.href = p.url;
      var img = el('img');
      img.src = p.photo;
      img.alt = '';
      photoLink.appendChild(img);

      var info = el('div', 'cart-item-info');
      var title = el('a', 'cart-item-title', p.name);
      title.href = p.url;
      info.appendChild(title);
      info.appendChild(el('span', 'cart-item-model', p.model));
      info.appendChild(el('span', 'cart-item-unit', formatUah(p.priceUah) + ' / шт.'));

      var controls = el('div', 'cart-item-controls');
      var qtyBox = el('div', 'qty');
      var minus = el('button', 'qty-btn', '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', 'Зменшити кількість');
      minus.disabled = qty <= 1;
      var qtyValue = el('span', 'qty-value', String(qty));
      qtyValue.setAttribute('aria-live', 'polite');
      var plus = el('button', 'qty-btn', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', 'Збільшити кількість');
      plus.disabled = qty >= MAX_QTY;
      qtyBox.appendChild(minus);
      qtyBox.appendChild(qtyValue);
      qtyBox.appendChild(plus);

      var lineTotal = el('strong', 'cart-item-total', formatUah(p.priceUah * qty));
      var remove = el('button', 'cart-item-remove', 'Видалити');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Видалити ' + p.model + ' з кошика');

      controls.appendChild(qtyBox);
      controls.appendChild(lineTotal);
      controls.appendChild(remove);

      minus.addEventListener('click', function () { changeQty(slug, -1); });
      plus.addEventListener('click', function () { changeQty(slug, 1); });
      remove.addEventListener('click', function () {
        var c = readCart();
        delete c[slug];
        writeCart(c);
        renderCart();
      });

      li.appendChild(photoLink);
      li.appendChild(info);
      li.appendChild(controls);
      itemsList.appendChild(li);
    });

    totalEl.textContent = formatUah(cartTotal(cart));
    var count = cartCount(cart);
    depositEl.textContent = count > 1
      ? 'За ваше замовлення: ' + formatUah(catalog.deposit * count) + '.'
      : '';
  }

  function changeQty(slug, delta) {
    var cart = readCart();
    if (!cart[slug]) return;
    cart[slug] = Math.max(1, Math.min(MAX_QTY, cart[slug] + delta));
    writeCart(cart);
    renderCart();
  }

  function showError(text) {
    errorEl.textContent = text;
    errorEl.hidden = false;
  }

  function makeOrderId() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return pad(d.getDate()) + pad(d.getMonth() + 1) + '-' + String(Math.floor(1000 + Math.random() * 9000));
  }

  // the error refers to what the buyer is fixing right now, so hide it as soon as they change something
  form.addEventListener('input', function () { errorEl.hidden = true; });
  form.addEventListener('change', function () { errorEl.hidden = true; });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errorEl.hidden = true;
    var fields = form.elements;
    var field = function (n) { return fields.namedItem(n); };
    if (field('website').value) return; // bot filled the hidden trap field

    var name = field('name').value.trim();
    var phoneLocal = field('phone').value.trim();
    var city = field('city').value.trim();
    var branch = field('branch').value.trim();
    var payment = field('payment').value; // RadioNodeList
    var comment = field('comment').value.trim();

    // city and branch must be picked from the Nova Poshta lists (js/novaposhta.js), unless the lists failed to load
    var deliveryProblem = window.DeyeNovaPoshta ? window.DeyeNovaPoshta.problem() : null;
    if (!name || !phoneLocal || (!deliveryProblem && (!city || !branch))) {
      showError("Будь ласка, заповніть ім'я, телефон, місто та відділення Нової пошти.");
      return;
    }
    var digits = phoneLocal.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      showError('Перевірте номер телефону.');
      field('phone').focus();
      return;
    }
    if (deliveryProblem) {
      showError(deliveryProblem.message);
      deliveryProblem.input.focus();
      return;
    }
    if (!field('agree').checked) {
      showError('Підтвердьте, що погоджуєтесь з умовами доставки, оплати та повернення.');
      return;
    }

    var cart = readCart();
    var slugs = Object.keys(cart);
    if (!slugs.length) { renderCart(); return; }

    var items = slugs.map(function (slug) {
      return { slug: slug, name: products[slug].name, model: products[slug].model, qty: cart[slug], priceUah: products[slug].priceUah };
    });
    var order = {
      type: 'order',
      orderId: makeOrderId(),
      name: name,
      phone: '+38 ' + phoneLocal,
      city: city,
      branch: branch,
      payment: payment === 'transfer' ? 'transfer' : 'cod',
      comment: comment,
      items: items,
      totalUah: cartTotal(cart),
      depositUah: catalog.deposit * cartCount(cart)
    };

    submitBtn.disabled = true;
    submitLabel.textContent = 'Надсилаємо…';

    window.DeyeOrders.send(order)
      .then(function () {
        orderPlaced = true;
        track('Purchase', { content_ids: slugs, content_type: 'product', value: order.totalUah, currency: 'UAH', num_items: cartCount(cart) });
        writeCart({});
        document.getElementById('cart-order-id').textContent = order.orderId;
        layout.hidden = true;
        emptyBox.hidden = true;
        successBox.hidden = false;
        successBox.scrollIntoView({ block: 'center' });
      })
      .catch(function (err) {
        submitBtn.disabled = false;
        submitLabel.textContent = 'Підтвердити замовлення';
        showError('Не вдалося надіслати замовлення. Спробуйте ще раз або зателефонуйте нам: 050 34 87 090.' + window.DeyeOrders.errorNote(err));
      });
  });

  renderCart();
})();
