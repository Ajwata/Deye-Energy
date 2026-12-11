// Nova Poshta pickers for the checkout form on the cart page: the buyer starts typing a city,
// picks it from the list, then picks a branch of that city.
//
// The public Nova Poshta API is called straight from the browser: reference data (settlements,
// branches) needs no API key and the API allows cross-origin requests. Parcel lockers, drop-off
// points and branches whose weight limit is below the heaviest item in the cart are not offered.
// If the API cannot be reached, both fields stay plain text inputs and the order still goes through.
(function () {
  'use strict';

  var API_URL = 'https://api.novaposhta.ua/v2.0/json/';
  var TYPE_POST = '841339c7-591a-42e2-8233-7a0a00f0ed6f';  // "Поштове відділення"
  var TYPE_CARGO = '9a68df70-0267-42a8-bb5c-37f427e36ee4'; // "Вантажне відділення"
  var PACKAGING_KG = 5; // box and padding on top of the product's own weight
  var MAX_SHOWN = 60;   // branches rendered at once; the rest are reached by typing

  var cityInput = document.getElementById('checkout-city');
  var branchInput = document.getElementById('checkout-branch');
  var hint = document.getElementById('np-branch-hint');
  if (!cityInput || !branchInput) return;

  var BRANCH_PLACEHOLDER = branchInput.getAttribute('placeholder');
  var state = {
    city: null,      // { ref, text } picked from the list
    branch: null,    // picked branch (see toBranch)
    branches: null,  // all branches of the city, null while not loaded
    offline: false,  // the API failed: accept typed text
    loadSeq: 0
  };

  function api(calledMethod, props) {
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: '', modelName: 'Address', calledMethod: calledMethod, methodProperties: props })
    }).then(function (res) {
      if (!res.ok) throw new Error('Nova Poshta HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      if (!json.success) {
        var err = new Error('Nova Poshta: ' + (json.errors || []).join('; '));
        err.answered = true; // the API works, it refused this particular request
        throw err;
      }
      return json;
    });
  }

  // ------------------------------------------------------------ city names typed in Latin
  // Nova Poshta searches only Cyrillic names (Ukrainian or Russian) and refuses Latin letters with
  // "CityName has invalid characters". For "Pavlohrad" or "Kyiv" the start of the name that converts
  // unambiguously is sent instead ("павло", "к"); the API lists the biggest places first, and of those
  // the ones are kept whose name, romanised by the 2010 Ukrainian standard, starts with what was typed.
  var ROMAN = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'h', 'ґ': 'g', 'д': 'd', 'е': 'e', 'є': 'ie', 'ж': 'zh', 'з': 'z',
    'и': 'y', 'і': 'i', 'ї': 'i', 'й': 'i', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p',
    'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh',
    'щ': 'shch', 'ь': '', 'ю': 'iu', 'я': 'ia'
  };
  // Russian-style spellings that the comparison below cannot match
  var LATIN_ALIASES = {
    'kiev': 'Київ', 'lvov': 'Львів', 'kharkov': 'Харків', 'dnepr': 'Дніпро', 'dnepropetrovsk': 'Дніпро',
    'zaporozhye': 'Запоріжжя', 'zaporozhe': 'Запоріжжя', 'nikolaev': 'Миколаїв', 'nikolayev': 'Миколаїв',
    'krivoy rog': 'Кривий Ріг', 'krivoi rog': 'Кривий Ріг', 'chernigov': 'Чернігів', 'rovno': 'Рівне',
    'vinnitsa': 'Вінниця', 'chernovtsy': 'Чернівці', 'ivano-frankovsk': 'Івано-Франківськ',
    'ternopol': 'Тернопіль', 'kremenchug': 'Кременчук', 'kamenskoe': "Кам'янське", 'irpen': 'Ірпінь',
    'belaya tserkov': 'Біла Церква'
  };
  var DIGRAPHS = [['shch', 'щ'], ['zh', 'ж'], ['kh', 'х'], ['ts', 'ц'], ['ch', 'ч'], ['sh', 'ш']];
  var WORD_START = [['ya', 'я'], ['ye', 'є'], ['yu', 'ю'], ['yi', 'ї'], ['i', 'і']];
  var SINGLE = {
    a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р',
    s: 'с', t: 'т', u: 'у', v: 'в', z: 'з', ' ': ' ', '-': '-'
  };

  function romanize(name) {
    return name.toLowerCase().replace(/зг/g, 'zgh').replace(/[а-яієїґ]/g, function (c) {
      return ROMAN[c] !== undefined ? ROMAN[c] : c;
    });
  }

  // Folds spellings that differ only by habit: Kyiv/Kiyv, Kharkiv/Harkiv, Odesa/Odessa, Pavlograd/Pavlohrad
  function skeleton(latin) {
    return latin.toLowerCase()
      .replace(/['’ʼ`]/g, '')
      .replace(/[\s-]+/g, ' ')
      .replace(/shch/g, 'щ').replace(/zh/g, 'ж').replace(/kh/g, 'h').replace(/ch/g, 'ч').replace(/sh/g, 'ш')
      .replace(/t[sz]/g, 'c').replace(/g/g, 'h').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/[yj]/g, 'i')
      .replace(/(.)\1+/g, '$1');
  }

  // Cyrillic beginnings to send for a Latin name: as far as the letters convert one way only
  // ("h" may be г or х, "i" and "y" may be і, ї, й or и, so the conversion stops there; a soft sign,
  // which is not romanised, may sit between two consonants: Lviv is Львів)
  function cyrillicStarts(latin) {
    var s = latin.toLowerCase().replace(/['’ʼ`]/g, '');
    var out = '';
    var i = 0;
    function add(letter) {
      if (/[дзлнрстц]$/.test(out) && !/[аеоуяєюїі \-]/.test(letter)) return false;
      out += letter;
      return true;
    }
    convert: while (i < s.length) {
      var rest = s.slice(i);
      var table = i === 0 || s[i - 1] === ' ' || s[i - 1] === '-' ? DIGRAPHS.concat(WORD_START) : DIGRAPHS;
      for (var n = 0; n < table.length; n++) {
        if (rest.indexOf(table[n][0]) === 0) {
          if (rest === 'sh') break convert; // may still become "shch"
          if (!add(table[n][1])) break convert;
          i += table[n][0].length;
          continue convert;
        }
      }
      if (!SINGLE[s[i]]) break;
      if (i === s.length - 1 && /[kzst]/.test(s[i])) break; // may still become "kh", "zh", "sh", "ts"
      if (!add(SINGLE[s[i]])) break;
      i++;
    }
    out = out.replace(/[\s-]+$/, '');
    if (out) return [out];
    return { h: ['г', 'х'], g: ['г', 'ґ'], y: ['й', 'и'], c: ['ц'], j: ['й'], w: ['в'] }[s[0]] || [];
  }

  // Settlements for what the buyer typed: [{ DeliveryCity, Present, Warehouses, ... }], biggest first
  function findSettlements(typed) {
    var query = typed.trim().replace(/[’ʼ`‘]/g, "'"); // Nova Poshta writes Кам'янське with a plain apostrophe
    if (!/[a-z]/i.test(query)) return searchSettlements(query, 20);

    if (/[а-яієїґ]/i.test(query)) return Promise.resolve({ latin: true, found: [] }); // mixed alphabets
    var plain = query.toLowerCase().replace(/[\s-]+/g, function (m) { return m.indexOf('-') !== -1 ? '-' : ' '; });
    var wanted = skeleton(query);
    var searches = cyrillicStarts(query).map(function (start) {
      return searchSettlements(start, 100).then(function (r) {
        return r.found.filter(function (a) { return skeleton(romanize(a.MainDescription || '')).indexOf(wanted) === 0; });
      });
    });
    Object.keys(LATIN_ALIASES).forEach(function (alias) {
      if (alias !== plain && !(plain.length >= 4 && alias.indexOf(plain) === 0)) return;
      var name = LATIN_ALIASES[alias].toLowerCase();
      searches.push(searchSettlements(LATIN_ALIASES[alias], 20).then(function (r) {
        return r.found.filter(function (a) { return (a.MainDescription || '').toLowerCase() === name; });
      }));
    });
    return Promise.all(searches).then(function (lists) {
      var seen = {};
      var found = [];
      lists.forEach(function (list) {
        list.forEach(function (a) {
          if (seen[a.Ref]) return;
          seen[a.Ref] = true;
          found.push(a);
        });
      });
      found.sort(function (a, b) { return b.Warehouses - a.Warehouses; });
      return { latin: true, found: found.slice(0, 20) };
    });
  }

  function searchSettlements(name, limit) {
    return api('searchSettlements', { CityName: name, Limit: String(limit), Page: '1' })
      .then(function (json) {
        return { found: (json.data && json.data[0] && json.data[0].Addresses) || [] };
      })
      .catch(function (err) {
        // letters or signs the API does not take: nothing found rather than "API unavailable"
        if (err.answered && /invalid characters|data is invalid/i.test(err.message)) return { latin: true, found: [] };
        throw err;
      });
  }

  function cartWeight() {
    return window.DeyeCart ? window.DeyeCart.weight() : { heaviest: 0, total: 0, units: 0 };
  }

  // Weight limits come either per parcel (PlaceMaxWeightAllowed) or for the whole shipment
  // (TotalMaxWeightAllowed); 0 means the branch does not state a limit.
  function toBranch(w) {
    var place = parseFloat(w.PlaceMaxWeightAllowed) || 0;
    var total = parseFloat(w.TotalMaxWeightAllowed) || 0;
    return {
      ref: w.Ref,
      number: parseInt(w.Number, 10) || 0,
      text: w.Description,
      search: (w.Description + ' ' + w.ShortAddress).toLowerCase(),
      placeLimit: place || total || Infinity,
      totalLimit: total || Infinity
    };
  }

  function fits(branch, weight) {
    return weight.heaviest + PACKAGING_KG <= branch.placeLimit &&
      weight.total + PACKAGING_KG * weight.units <= branch.totalLimit;
  }

  function minParcelKg() {
    return Math.ceil(cartWeight().heaviest + PACKAGING_KG);
  }

  function setHint(text) {
    hint.textContent = text || '';
    hint.hidden = !text;
  }

  // ------------------------------------------------------------ dropdown list
  function combobox(input, list, source, onPick) {
    var items = [];
    var active = -1;

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }

    function note(text) {
      var li = document.createElement('li');
      li.className = 'np-note';
      li.setAttribute('role', 'presentation');
      li.textContent = text;
      list.appendChild(li);
    }

    // result: { items: [{ text, ... }], empty: text when nothing found, more: text under the list }
    function show(result) {
      items = result.items || [];
      active = -1;
      list.textContent = '';
      items.forEach(function (item, i) {
        var li = document.createElement('li');
        li.className = 'np-option';
        li.id = list.id + '-' + i;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.textContent = item.text;
        li.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep focus in the input
        li.addEventListener('click', function () { pick(i); });
        list.appendChild(li);
      });
      if (!items.length && result.empty) note(result.empty);
      if (result.more) note(result.more);
      if (!list.firstChild) { close(); return; }
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }

    function setActive(i) {
      var options = list.querySelectorAll('.np-option');
      if (!options.length) return;
      active = (i + options.length) % options.length;
      options.forEach(function (o, n) { o.setAttribute('aria-selected', n === active ? 'true' : 'false'); });
      input.setAttribute('aria-activedescendant', options[active].id);
      options[active].scrollIntoView({ block: 'nearest' });
    }

    function pick(i) {
      var item = items[i];
      if (!item) return;
      input.value = item.text;
      close();
      onPick(item);
    }

    function refresh() { source(input.value, show); }

    input.addEventListener('input', refresh);
    input.addEventListener('focus', refresh);
    input.addEventListener('blur', close);
    input.addEventListener('keydown', function (e) {
      var open = !list.hidden;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) { refresh(); return; }
        setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter' && open && items.length) {
        e.preventDefault(); // pick instead of submitting the form
        pick(active >= 0 ? active : 0);
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        close();
      }
    });

    return { show: show, close: close };
  }

  // ------------------------------------------------------------ city
  var citySeq = 0;
  var cityTimer = null;

  function citySource(value, show) {
    var query = value.trim();
    clearTimeout(cityTimer);
    if (state.city && value === state.city.text) { show({ items: [] }); return; }
    if (query.length < 2) { show({ items: [] }); return; }
    var seq = ++citySeq;
    cityTimer = setTimeout(function () {
      show({ items: [], empty: 'Шукаємо…' });
      findSettlements(query)
        .then(function (result) {
          if (seq !== citySeq) return;
          goOnline();
          show({
            items: result.found
              .filter(function (a) { return a.DeliveryCity && a.Warehouses > 0; })
              .map(function (a) { return { ref: a.DeliveryCity, text: a.Present }; }),
            empty: result.latin
              ? 'Не знайшли. Спробуйте написати назву українською, наприклад: Павлоград.'
              : 'Не знайшли такого населеного пункту з відділенням Нової пошти.'
          });
        })
        .catch(function (err) {
          if (seq !== citySeq) return;
          show({ items: [] });
          goOffline(err);
        });
    }, 250);
  }

  combobox(cityInput, document.getElementById('np-city-list'), citySource, function (city) {
    state.city = city;
    resetBranch();
    loadBranches(city.ref);
  });

  cityInput.addEventListener('input', function () {
    if (state.city && cityInput.value !== state.city.text) {
      state.city = null;
      resetBranch();
    }
  });

  // ------------------------------------------------------------ branch
  function resetBranch() {
    state.loadSeq++;
    state.branch = null;
    state.branches = null;
    branchInput.value = '';
    setHint('');
    if (state.offline) {
      branchInput.disabled = false;
      branchInput.placeholder = BRANCH_PLACEHOLDER;
    } else {
      branchInput.disabled = true;
      branchInput.placeholder = state.city ? 'Завантажуємо відділення…' : 'Спочатку оберіть місто';
    }
  }

  function loadPages(cityRef, type) {
    var all = [];
    function page(n) {
      return api('getWarehouses', { CityRef: cityRef, TypeOfWarehouseRef: type, Limit: '500', Page: String(n), Language: 'UA' })
        .then(function (json) {
          var data = json.data || [];
          all = all.concat(data);
          var total = (json.info && json.info.totalCount) || 0;
          return data.length && all.length < total && n < 6 ? page(n + 1) : all;
        });
    }
    return page(1);
  }

  function loadBranches(cityRef) {
    var seq = state.loadSeq;
    Promise.all([loadPages(cityRef, TYPE_POST), loadPages(cityRef, TYPE_CARGO)])
      .then(function (lists) {
        if (seq !== state.loadSeq) return;
        state.branches = lists[0].concat(lists[1])
          .filter(function (w) {
            // "Склад (ЗАКРИТОГО ТИПУ)" are corporate warehouses, not open to the public
            return w.CategoryOfWarehouse === 'Branch' && w.DenyToSelect !== '1' && !/закритого типу/i.test(w.Description);
          })
          .map(toBranch)
          .sort(function (a, b) { return a.number - b.number; });
        branchInput.disabled = false;
        branchInput.placeholder = BRANCH_PLACEHOLDER;
        updateHint();
        if (document.activeElement === cityInput || document.activeElement === document.body) branchInput.focus();
      })
      .catch(function (err) {
        if (seq !== state.loadSeq) return;
        goOffline(err);
      });
  }

  function updateHint() {
    if (!state.branches) return;
    var weight = cartWeight();
    var suitable = state.branches.filter(function (b) { return fits(b, weight); });
    if (!suitable.length) {
      setHint('У цьому населеному пункті немає відділень, які приймуть посилку від ' + minParcelKg() + ' кг. Оберіть найближче місто з вантажним відділенням.');
    } else if (suitable.length < state.branches.length) {
      setHint('Показуємо лише відділення, що приймають посилки від ' + minParcelKg() + ' кг. Поштомати й малі пункти для цього товару не підходять.');
    } else {
      setHint('Поштомати для цього товару не підходять, тому їх у списку немає.');
    }
  }

  function branchSource(value, show) {
    if (!state.branches) { show({ items: [] }); return; }
    updateHint();
    var weight = cartWeight();
    var query = value.trim().toLowerCase();
    if (state.branch && value === state.branch.text) query = ''; // reopened after picking: show all
    var number = query.replace(/^№\s*/, '');
    var byNumber = /^\d+$/.test(number);
    var words = query.split(/[\s,]+/).filter(Boolean);
    var found = state.branches.filter(function (b) {
      if (!fits(b, weight)) return false;
      if (!query) return true;
      if (byNumber) return String(b.number).indexOf(number) === 0;
      return words.every(function (w) { return b.search.indexOf(w) !== -1; });
    });
    show({
      items: found.slice(0, MAX_SHOWN),
      empty: query ? 'Не знайшли такого відділення. Спробуйте номер або назву вулиці.' : '',
      more: found.length > MAX_SHOWN ? 'Ще ' + (found.length - MAX_SHOWN) + ' — введіть номер або вулицю, щоб знайти потрібне.' : ''
    });
  }

  combobox(branchInput, document.getElementById('np-branch-list'), branchSource, function (branch) {
    state.branch = branch;
  });

  branchInput.addEventListener('input', function () {
    if (state.branch && branchInput.value !== state.branch.text) state.branch = null;
  });

  // ------------------------------------------------------------ API unavailable
  function goOffline(err) {
    if (window.console) console.warn('Nova Poshta lists are unavailable, accepting typed text:', err && err.message);
    state.offline = true;
    state.branches = null;
    branchInput.disabled = false;
    branchInput.placeholder = BRANCH_PLACEHOLDER;
    setHint('Не вдалося завантажити довідник Нової пошти. Впишіть місто та номер відділення вручну.');
  }

  function goOnline() {
    if (!state.offline) return;
    state.offline = false;
    resetBranch();
  }

  resetBranch();

  // Called by js/cart.js before sending the order: null when the delivery fields are fine
  window.DeyeNovaPoshta = {
    problem: function () {
      if (state.offline) return null;
      if (!state.city) return { message: 'Оберіть населений пункт зі списку підказок.', input: cityInput };
      if (!state.branches) return { message: 'Зачекайте кілька секунд: завантажуємо відділення.', input: cityInput };
      if (!state.branch) return { message: 'Оберіть відділення Нової пошти зі списку.', input: branchInput };
      if (!fits(state.branch, cartWeight())) {
        return { message: 'Це відділення не прийме посилку від ' + minParcelKg() + ' кг. Оберіть інше, наприклад вантажне.', input: branchInput };
      }
      return null;
    }
  };
})();
