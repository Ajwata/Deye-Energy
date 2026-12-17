(function () {
  'use strict';

  // ===================================================================
  // Where requests (order form) and orders (cart) are delivered.
  //
  // The endpoint is cloudflare-worker/worker.js. It checks the data, formats the message and sends it
  // to the Telegram group. The bot token is stored only in Cloudflare, as a secret — never put it here.
  //
  // The same code runs at several addresses, because Ukrainian providers block whole hosting domains:
  // one home network could not open *.workers.dev, a buyer's network could not open *.pages.dev.
  // When an address cannot be reached the next one is tried, and the one that worked is tried first
  // next time on this device.
  //   orders.deye-energy.online — the shop's own domain: a CNAME at GoDaddy to deye-orders.pages.dev
  //               (a Pages custom domain), tried first, since a network that opens the site opens it too
  //   pages.dev   — Cloudflare Pages project "deye-orders" (deployed as _worker.js)
  //   workers.dev — Cloudflare Worker "deye-orders" (separate code and variables, update it too)
  // Both Cloudflare projects need the same TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (see cloudflare-worker/README.md).
  // ===================================================================
  var ORDER_ENDPOINTS = [
    'https://orders.deye-energy.online/',
    'https://deye-orders.pages.dev/',
    'https://deye-orders.ajwata0418.workers.dev/'
  ];
  var ENDPOINT_KEY = 'deye-order-endpoint';

  function endpointsInOrder() {
    var preferred = null;
    try { preferred = localStorage.getItem(ENDPOINT_KEY); } catch (e) { /* storage blocked */ }
    if (ORDER_ENDPOINTS.indexOf(preferred) <= 0) return ORDER_ENDPOINTS.slice();
    return [preferred].concat(ORDER_ENDPOINTS.filter(function (u) { return u !== preferred; }));
  }

  // Resolves when the message reached Telegram. Rejects with err.code: "NET" when no address could
  // be reached at all (no connection, or a provider or antivirus blocking them), otherwise the HTTP
  // status and the endpoint's reason, e.g. "429" (too many attempts) or "400 phone".
  function sendOrder(payload) {
    var body = JSON.stringify(payload);
    var urls = endpointsInOrder();
    // every address once, then once more after a pause (the connection may have dropped for a moment)
    var attempts = urls.concat(urls);
    function attempt(i) {
      var url = attempts[i];
      var pause = i === urls.length ? new Promise(function (resolve) { setTimeout(resolve, 1500); }) : Promise.resolve();
      return pause.then(function () {
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body });
      }).then(function (res) {
        try { localStorage.setItem(ENDPOINT_KEY, url); } catch (e) { /* storage blocked */ }
        return res;
      }, function (e) {
        console.error('Order endpoint unreachable:', url, e && e.message);
        if (i + 1 < attempts.length) return attempt(i + 1);
        var err = new Error('Order endpoints unreachable');
        err.code = 'NET';
        throw err;
      });
    }
    return attempt(0).then(function (res) {
      if (res.ok) return;
      return res.text().catch(function () { return ''; }).then(function (text) {
        // Visible in DevTools -> Console: {"ok":false,"error":"..."} from the endpoint
        console.error('Order delivery failed:', res.status, text);
        var reason = '';
        try { reason = JSON.parse(text).error || ''; } catch (e) { /* not JSON */ }
        var err = new Error('Order delivery failed');
        err.code = String(res.status) + (reason ? ' ' + reason : '');
        throw err;
      });
    });
  }

  // Ending for the error message, so a buyer's screenshot shows what went wrong
  function orderErrorNote(err) {
    var code = (err && err.code) || 'JS';
    if (code.indexOf('429') === 0) return ' Забагато спроб поспіль: зачекайте 10 хвилин. (Код: 429)';
    return ' (Код помилки: ' + code + ')';
  }
  window.DeyeOrders = { send: sendOrder, errorNote: orderErrorNote };

  // Mobile nav toggle
  var header = document.querySelector('.site-header');
  var toggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('main-nav');

  if (toggle && header) {
    toggle.addEventListener('click', function () {
      var expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      header.classList.toggle('nav-open', !expanded);
    });

    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        toggle.setAttribute('aria-expanded', 'false');
        header.classList.remove('nav-open');
      });
    });
  }

  // Respect reduced-motion: freeze hero video on its poster frame
  var heroVideo = document.querySelector('.hero-video');
  if (heroVideo) {
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var applyMotionPref = function (mq) {
      if (mq.matches) {
        heroVideo.pause();
        heroVideo.removeAttribute('autoplay');
      } else {
        heroVideo.play().catch(function () {});
      }
    };
    applyMotionPref(reduceMotion);
    reduceMotion.addEventListener('change', applyMotionPref);
  }

  // Mobile sticky CTA: only show once the user has scrolled past the hero's own buttons
  var mobileCta = document.querySelector('.mobile-cta');
  var heroSection = document.querySelector('.hero');
  if (mobileCta && heroSection) {
    var toggleMobileCta = function () {
      var heroBottom = heroSection.getBoundingClientRect().bottom;
      mobileCta.classList.toggle('is-visible', heroBottom < 0);
    };
    toggleMobileCta();
    window.addEventListener('scroll', toggleMobileCta, { passive: true });
    window.addEventListener('resize', toggleMobileCta);
  }

  // Review screenshots lightbox
  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxClose = document.getElementById('lightbox-close');
  var lastFocused = null;

  function openLightbox(src, alt) {
    lastFocused = document.activeElement;
    lightboxImg.src = src;
    lightboxImg.alt = alt || '';
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    lightboxClose.focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImg.src = '';
    document.body.style.overflow = '';
    if (lastFocused) lastFocused.focus();
  }

  document.querySelectorAll('[data-lightbox]').forEach(function (trigger) {
    trigger.addEventListener('click', function () {
      var img = trigger.querySelector('img');
      openLightbox(trigger.getAttribute('data-lightbox'), img ? img.alt : '');
    });
  });

  if (lightbox) {
    lightboxClose.addEventListener('click', closeLightbox);
    lightbox.addEventListener('click', function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !lightbox.hidden) closeLightbox();
    });
  }

  // Product page: thumbnails switch the big photo
  var mainPhoto = document.querySelector('[data-photo-main]');
  if (mainPhoto) {
    var thumbs = document.querySelectorAll('[data-photo-thumb]');
    thumbs.forEach(function (thumb) {
      thumb.addEventListener('click', function () {
        mainPhoto.src = thumb.getAttribute('data-photo-thumb');
        thumbs.forEach(function (t) {
          t.classList.toggle('is-active', t === thumb);
          if (t === thumb) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
        });
      });
    });
  }

  // Order form modal (consultation buttons with data-order-open)
  var orderModal = document.getElementById('order-modal');
  if (orderModal) {
    var orderFormView = document.getElementById('order-form-view');
    var orderSuccessView = document.getElementById('order-success-view');
    var orderForm = document.getElementById('order-form');
    var orderNameInput = document.getElementById('order-name');
    var orderPhoneInput = document.getElementById('order-phone');
    var orderProductLabel = document.getElementById('order-modal-product');
    var orderError = document.getElementById('order-error');
    var orderSubmitBtn = orderForm.querySelector('.order-submit');
    var orderSubmitLabel = orderForm.querySelector('.order-submit-label');
    var orderModalClose = document.getElementById('order-modal-close');
    var orderSuccessClose = document.getElementById('order-success-close');
    var currentProduct = '';
    var orderLastFocused = null;

    function openOrderModal(product) {
      currentProduct = product || '';
      orderProductLabel.textContent = currentProduct;
      orderError.hidden = true;
      orderForm.reset();
      orderFormView.hidden = false;
      orderSuccessView.hidden = true;
      orderLastFocused = document.activeElement;
      orderModal.hidden = false;
      document.body.style.overflow = 'hidden';
      orderNameInput.focus();
    }

    function closeOrderModal() {
      orderModal.hidden = true;
      document.body.style.overflow = '';
      if (orderLastFocused) orderLastFocused.focus();
    }

    document.querySelectorAll('[data-order-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openOrderModal(btn.getAttribute('data-order-product'));
      });
    });

    orderModalClose.addEventListener('click', closeOrderModal);
    orderSuccessClose.addEventListener('click', closeOrderModal);
    orderModal.addEventListener('click', function (e) {
      if (e.target === orderModal) closeOrderModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !orderModal.hidden) closeOrderModal();
    });

    orderForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = orderNameInput.value.trim();
      var phoneLocal = orderPhoneInput.value.trim();
      var phone = phoneLocal ? '+38 ' + phoneLocal : '';
      var honeypot = orderForm.querySelector('[name="website"]');

      if (honeypot && honeypot.value) return; // bot filled the trap field — silently drop

      if (!name || !phone) {
        orderError.textContent = "Будь ласка, заповніть ім'я та телефон.";
        orderError.hidden = false;
        return;
      }
      if (phone.replace(/\D/g, '').length < 9) {
        orderError.textContent = 'Перевірте номер телефону.';
        orderError.hidden = false;
        return;
      }

      orderError.hidden = true;
      orderSubmitBtn.disabled = true;
      orderSubmitLabel.textContent = 'Надсилаємо…';

      var showSuccess = function () {
        orderFormView.hidden = true;
        orderSuccessView.hidden = false;
        orderSubmitBtn.disabled = false;
        orderSubmitLabel.textContent = 'Надіслати заявку';
      };

      sendOrder({ type: 'lead', name: name, phone: phone, product: currentProduct })
        .then(function () {
          if (window.fbq) window.fbq('track', 'Lead');
          showSuccess();
        })
        .catch(function (err) {
          orderSubmitBtn.disabled = false;
          orderSubmitLabel.textContent = 'Надіслати заявку';
          orderError.textContent = 'Не вдалося надіслати заявку. Напишіть нам у Telegram або зателефонуйте, будь ласка.' + orderErrorNote(err);
          orderError.hidden = false;
        });
    });
  }

  // FAQ accordion
  document.querySelectorAll('.faq-question').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.closest('.faq-item');
      var isOpen = item.classList.contains('is-open');
      item.classList.toggle('is-open', !isOpen);
      btn.setAttribute('aria-expanded', String(!isOpen));
    });
  });

  // Scroll-reveal animations for cards and content blocks
  var revealTargets = document.querySelectorAll(
    '.feature-card, .trust-card, .product-card, .kit-card, .deye-reason, ' +
    '.review-shot, .faq-item, .compat-strip, .assortment, .autonomy-strip'
  );
  var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (revealTargets.length && 'IntersectionObserver' in window && !prefersReducedMotion) {
    revealTargets.forEach(function (el) { el.classList.add('reveal'); });

    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });

    revealTargets.forEach(function (el) { revealObserver.observe(el); });
  }

  // Footer year
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // Countdown to end of current week (Sunday 23:59 local time)
  var countdownEl = document.getElementById('countdown-text');
  if (countdownEl) {
    var now = new Date();
    var endOfWeek = new Date(now);
    var day = now.getDay(); // 0 = Sunday
    var daysUntilSunday = day === 0 ? 0 : 7 - day;
    endOfWeek.setDate(now.getDate() + daysUntilSunday);
    endOfWeek.setHours(23, 59, 0, 0);

    var diffMs = endOfWeek - now;
    var diffDays = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

    function pluralDays(n) {
      if (n % 10 === 1 && n % 100 !== 11) return n + ' день';
      if ([2, 3, 4].indexOf(n % 10) !== -1 && [12, 13, 14].indexOf(n % 100) === -1) return n + ' дні';
      return n + ' днів';
    }

    countdownEl.textContent = diffDays <= 0 ? 'сьогодні' : 'ще ' + pluralDays(diffDays);
  }
})();
