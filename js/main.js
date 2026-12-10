(function () {
  'use strict';

  // ===================================================================
  // Where requests (order form) and orders (cart) are delivered.
  //
  // ORDER_ENDPOINT is the Cloudflare Worker from cloudflare-worker/ — it
  // keeps the Telegram bot token secret. Once the Worker is deployed, put
  // its URL here and DELETE the two TELEGRAM_* lines below.
  //
  // While ORDER_ENDPOINT is empty the site falls back to calling Telegram
  // straight from the browser, which exposes the bot token to anyone who
  // reads this file (spammers have already used it).
  // ===================================================================
  var ORDER_ENDPOINT = '';
  var TELEGRAM_BOT_TOKEN = '8951364593:AAGViIz0fjWeA0kVLhABXx5zsbGnwGVR2W0';
  var TELEGRAM_CHAT_ID = '-1004477597956';

  function groupUah(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' грн';
  }

  // Same text as in cloudflare-worker/worker.js (formatMessage) — keep the two in sync
  function formatMessage(p) {
    if (p.type === 'order') {
      var lines = [
        '🛒 Нове замовлення з сайту № ' + p.orderId,
        "Ім'я: " + p.name,
        'Телефон: ' + p.phone,
        'Доставка: Нова пошта — ' + p.city + ', ' + p.branch,
        'Оплата: ' + (p.payment === 'cod'
          ? 'післяплата, завдаток ' + groupUah(p.depositUah)
          : 'переказ на рахунок ФОП'),
        'Товари:'
      ];
      p.items.forEach(function (it) {
        lines.push('• ' + it.name + ' ' + it.model + ' × ' + it.qty + ' — ' + groupUah(it.priceUah * it.qty));
      });
      lines.push('Разом: ' + groupUah(p.totalUah));
      if (p.comment) lines.push('Коментар: ' + p.comment);
      return lines.join('\n');
    }
    return '🛒 Нова заявка з сайту\n' +
      "Ім'я: " + p.name + '\n' +
      'Телефон: ' + p.phone + '\n' +
      'Товар: ' + (p.product || '—');
  }

  // Resolves when the message reached Telegram, rejects otherwise
  function sendOrder(payload) {
    var request = ORDER_ENDPOINT
      ? fetch(ORDER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      : fetch('https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: formatMessage(payload) })
      });
    return request.then(function (res) {
      if (!res.ok) {
        // Visible in DevTools -> Console. Telegram answers "group migrated to supergroup"
        // with a new chat id when the group's settings change.
        res.text().then(function (body) { console.error('Order delivery failed:', res.status, body); }).catch(function () {});
        throw new Error('Order delivery failed');
      }
    });
  }
  window.DeyeOrders = { send: sendOrder };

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
        .catch(function () {
          orderSubmitBtn.disabled = false;
          orderSubmitLabel.textContent = 'Надіслати заявку';
          orderError.textContent = 'Не вдалося надіслати заявку. Напишіть нам у Telegram або зателефонуйте, будь ласка.';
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
