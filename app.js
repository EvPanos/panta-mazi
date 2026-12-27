/* I&P Panta Mazi: screens, sign-in, saving and wiring. Calculations live in logic.js. */
(function () {
  'use strict';
  var BL = window.BrainLogic;
  var GROUPS = BL.GROUPS, TIERS = BL.TIERS;
  var $ = function (s) { return document.querySelector(s); };
  var state = { db: null, auth: null, user: null, profile: null, lang: 'en', cfg: null, items: new Map(), decs: new Map(), log: new Map(), goals: new Map(), tasks: new Map(), users: new Map(), invites: new Map(), ready: {}, need: [], calc: null, photo: null };
  try { state.lang = localStorage.getItem('pm_lang') || ((navigator.language || '').slice(0, 2) === 'es' ? 'es' : 'en'); } catch (e) { }
  var eph = { wk: 0, q: '', tryName: '', tryCost: '', tryCur: 'COP', tryType: 'one', lKind: 'spend', lAmt: '', lCur: 'COP', lNote: '', lItem: '', lDate: '' };
  var views = {}, built = false, route = 'panel', pendingFocus = null;

  /* ---------- helpers ---------- */
  function lang() { return state.lang === 'es' ? 'es' : 'en'; }
  function isAdult() { return !!(state.profile && (state.profile.role === 'owner' || state.profile.role === 'adult')); }
  function L(en, es) { return lang() === 'es' ? es : en; }
  function nm(o) { if (!o) return ''; if (typeof o === 'string') return o; return o[lang()] || o.en || o.es || ''; }
  function fmt(n) {
    if (n == null || !isFinite(n)) return '–';
    n = Math.round(n);
    try { return n.toLocaleString(lang() === 'es' ? 'es-CO' : 'en-US'); } catch (e) { return String(n); }
  }
  function plain(n) { return n == null ? '' : String(Math.round(n * 100) / 100); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function h(tag, props) {
    var e = document.createElement(tag), k, v, kids = Array.prototype.slice.call(arguments, 2);
    if (props) for (k in props) {
      v = props[k]; if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    (function add(list) { list.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) add(c); else e.append(c.nodeType ? c : document.createTextNode(String(c))); }); })(kids);
    return e;
  }
  var tt;
  function toast(m, ms) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, ms || 4000); }
  function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /* ---------- labels ---------- */
  function groupInfo(g) {
    var m = {
      house: [L('Home & household', 'Casa y hogar'), L('rent or mortgage, bills, food, pets', 'arriendo o hipoteca, servicios, comida, mascotas')],
      isa: [L('Family & dependents', 'Familia y personas a cargo'), L('people you support', 'personas que apoyas')],
      panos: [L('Personal', 'Personal'), L('your own phone, car, tools, subscriptions', 'tu celular, carro, herramientas, suscripciones')],
      life: [L('Lifestyle & trips', 'Estilo de vida y viajes'), L('outings, clothes, trips', 'salidas, ropa, viajes')],
      eleni: [L('Optional extra', 'Extra opcional'), L('optional: costs of someone else or in other currencies', 'opcional: costos de otra persona o en otras monedas')]
    };
    var gn = state.cfg && state.cfg.groupNames && state.cfg.groupNames[g];
    if (gn) return [nm(gn), ''];
    return m[g] || [g, ''];
  }
  function tierName(t) {
    return { ess: L('Essential', 'Esencial'), fam: L('Family-protected', 'Protegido familia'), flex: L('Flexible', 'Flexible'), disc: L('Discretionary', 'Discrecional') }[t] || t;
  }
  function levelName(v) { return { low: L('Low', 'Bajo'), mid: L('Mid', 'Medio'), high: L('High', 'Alto') }[v] || v; }
  function chip(code) {
    var m = { A: ['good', L('Approved', 'Aprobado')], W: ['warn', L('Wait', 'Esperar')], N: ['bad', 'No'], B: ['mute', L('Bought', 'Comprado')] }[code] || ['mute', '–'];
    return h('span', { class: 'chip ' + m[0], text: m[1] });
  }
  function decMsg(v, type, mult) {
    var out;
    if (v.code === 'B') return L('Already counted this month.', 'Ya contado este mes.');
    if (v.code === 'A') out = L('Go ahead: you keep at least ' + mult + '× its cost in cash.', 'Adelante: te quedas con al menos ' + mult + '× su costo en efectivo.');
    else if (v.code === 'W') out = L('Cash covers it, but not ' + mult + '×. About ' + fmt(v.shortCash) + ' COP more is needed at month-end.', 'El efectivo lo cubre, pero no ' + mult + '×. Faltan unos ' + fmt(v.shortCash) + ' COP a fin de mes.');
    else if (type === 'monthly') out = L('The monthly balance cannot carry this recurring cost. Cut an equal cost first.', 'El balance mensual no puede sostener este costo recurrente. Recorta primero un costo igual.');
    else out = L('Not enough month-end cash. Short by ' + fmt(v.shortCost) + ' COP.', 'No alcanza el efectivo a fin de mes. Faltan ' + fmt(v.shortCost) + ' COP.');
    if (v.code !== 'A' && type !== 'monthly') {
      out += ' ' + (v.months != null
        ? L('It could pass in about ' + v.months + ' month(s) at the current balance.', 'Podría pasar en unos ' + v.months + ' mes(es) con el balance actual.')
        : L('Not reachable at the current monthly balance.', 'No se alcanza con el balance mensual actual.'));
    }
    return out;
  }

  /* ---------- saving ---------- */
  var queues = new Map(), pending = 0, lastErr = false;
  function syncUI() {
    var s = $('#sync'); if (!s) return;
    s.className = 'sync' + (lastErr ? ' err' : '');
    s.textContent = !state.profile ? '' : lastErr ? L('Not saved: check connection', 'No se guardó: revisa la conexión') : pending > 0 ? L('Saving…', 'Guardando…') : L('All saved', 'Todo guardado');
  }
  function save(path, patch, mode) {
    pending++; syncUI();
    var prev = queues.get(path) || Promise.resolve();
    var p = prev.then(function () {
      var r = state.db.doc('users/' + state.user.uid + '/' + path);
      return mode === 'set' ? r.set(patch) : mode === 'merge' ? r.set(patch, { merge: true }) : mode === 'delete' ? r.delete() : r.update(patch);
    }).then(function () { lastErr = false; }, function (e) {
      lastErr = true; toast(L('Could not save: ', 'No se pudo guardar: ') + (e && e.message ? e.message : e));
    }).then(function () { pending--; syncUI(); });
    queues.set(path, p); return p;
  }

  /* ---------- field builders (patch in place, never rebuild a focused field) ---------- */
  function txtField(get, set, cls, ph) {
    var i = h('input', { type: 'text', class: cls || '', placeholder: ph || '' });
    i.addEventListener('change', function () { set(i.value.trim()); });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
    return { el: i, sync: function (it) { if (document.activeElement !== i) i.value = get(it); } };
  }
  /* convert typed text like "100 usd", "€200", "2M cop" into the field's own currency */
  var CURWORDS = [[/(usd|us\$|\$|d[oó]lar(es)?)/i, 'USD'], [/(eur|€|euros?)/i, 'EUR'], [/(cop|pesos?)/i, 'COP']];
  function toCop(v, cur) { var c = state.cfg; return cur === 'USD' ? v * c.usd : cur === 'EUR' ? v * c.eur : v; }
  function fromCop(v, cur) { var c = state.cfg; return cur === 'USD' ? v / c.usd : cur === 'EUR' ? v / c.eur : v; }
  function convertInput(text, target) {
    var src = null, t = String(text == null ? '' : text);
    CURWORDS.forEach(function (w) { if (!src && w[0].test(t)) { src = w[1]; t = t.replace(w[0], ' '); } });
    var v = BL.parseAmt(t.trim());
    if (v === null || isNaN(v) || typeof v !== 'number') return { v: v, bad: v !== null };
    if (!src || !target || src === target) return { v: v };
    var out = fromCop(toCop(v, src), target);
    return { v: Math.round(out * 100) / 100, note: fmt(v) + ' ' + src + ' = ' + fmt(out) + ' ' + target + L(' (rate today)', ' (tasa de hoy)') };
  }
  function numField(get, set, o) {
    o = o || {};
    var last = null;
    var i = h('input', { type: 'text', inputmode: 'decimal', class: 'num ' + (o.cls || ''), placeholder: o.ph || '' });
    var sel = null, hint = null, wrap = null;
    if (o.pick) {
      sel = h('select', { class: 'cursel', 'aria-label': L('Currency of the amount you type', 'Moneda del monto que escribes') }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); }));
      hint = h('span', { class: 'hint-cop' });
      wrap = h('div', { class: 'pick' }, h('div', { class: 'pick-row' }, i, sel), hint);
      var upd = function () {
        var r = convertInput(i.value + (sel.value !== 'COP' ? ' ' + sel.value : ''), 'COP');
        hint.textContent = (sel.value !== 'COP' && typeof r.v === 'number' && !isNaN(r.v) && r.v) ? '≈ ' + fmt(r.v) + ' COP' : '';
      };
      i.addEventListener('input', upd); sel.addEventListener('change', function () { upd(); if (i.value.trim()) i.dispatchEvent(new Event('change')); });
    }
    i.addEventListener('change', function () {
      if (o.pick && sel.value !== 'COP' && !/[a-z$€]/i.test(i.value)) i.value = i.value.trim() + ' ' + sel.value;
      var tc = o.noconv ? null : (typeof o.cur === 'function' ? o.cur(last) : (o.cur || 'COP'));
      var r = tc ? convertInput(i.value, tc) : { v: BL.parseAmt(i.value) };
      var v = r.v;
      if (r.bad || (v !== null && (typeof v !== 'number' || isNaN(v)))) { toast(L('That is not a number. Try 650000, 650k, 100 usd or €50.', 'Eso no es un número. Prueba 650000, 650k, 100 usd o €50.')); i.value = get(last); return; }
      if (v === null && !o.nullable) v = 0;
      if (r.note) toast(r.note);
      if (o.pick) { sel.value = 'COP'; hint.textContent = ''; }
      set(v);
    });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
    return { el: wrap || i, input: i, sync: function (it, ph) { last = it; if (ph != null) i.placeholder = ph; if (document.activeElement !== i) i.value = get(it); } };
  }
  function selField(opts, get, set) {
    var s = h('select', null, opts().map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    s.addEventListener('change', function () { set(s.value); });
    return { el: s, sync: function (it) { if (document.activeElement !== s) s.value = get(it); } };
  }
  function delBtn(onDo) {
    var armed = false, t, b = h('button', { class: 'del', type: 'button', title: L('Delete', 'Borrar'), 'aria-label': L('Delete', 'Borrar'), text: '✕' });
    b.addEventListener('click', function () {
      if (!armed) { armed = true; b.className = 'del armed'; b.textContent = L('Sure?', '¿Seguro?'); t = setTimeout(function () { armed = false; b.className = 'del'; b.textContent = '✕'; }, 3000); return; }
      clearTimeout(t); onDo();
    });
    return b;
  }
  var CURS = function () { return [['COP', 'COP'], ['USD', 'USD'], ['EUR', 'EUR']]; };
  var TIEROPTS = function () { return TIERS.map(function (t) { return [t, tierName(t)]; }); };
  var GROUPOPTS = function () { return GROUPS.map(function (g) { return [g, groupInfo(g)[0]]; }); };

  /* ---------- BUDGET (the editable grid) ---------- */
  function buildBudget() {
    var rows = new Map(), gb = {};
    var heads = [L('Item', 'Concepto'), L('Cur.', 'Mon.'), L('Amount / month', 'Monto / mes'), L('Low', 'Bajo'), L('High', 'Alto'), L('Tier', 'Nivel'), L('Group', 'Grupo'), L('Monthly COP', 'COP mensual'), L('% of total', '% del total'), L('Cut %', '% recorte'), L('Saving COP', 'Ahorro COP'), L('Note', 'Nota'), L('Pay day', 'Día de pago')];
    heads.unshift('');
    var numCols = { 3: 1, 4: 1, 5: 1, 8: 1, 9: 1, 10: 1, 11: 1 };
    var tbl = h('table', { class: 'bud' }, h('thead', null, h('tr', null, heads.map(function (t, i) { return h('th', { class: numCols[i] ? 'n' : '', text: t }); }))));
    GROUPS.forEach(function (g) {
      var info = groupInfo(g);
      var gnInput = h('input', { type: 'text', class: 'gname-in', 'aria-label': L('Group name (click to rename)', 'Nombre del grupo (clic para renombrar)') });
      gnInput.addEventListener('change', function () { var v = gnInput.value.trim(); if (!v) return; var gnm = clone(state.cfg.groupNames || {}); GROUPS.forEach(function (k) { if (!gnm[k]) { var n0 = groupInfo(k)[0]; gnm[k] = { en: n0, es: n0 }; } }); gnm[g] = { en: v, es: v }; state.cfg.groupNames = gnm; save('config/main', { groupNames: gnm }); });
      gnInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') gnInput.blur(); });
      var gDesc = h('span', { class: 'gdesc', text: info[1] });
      var head = h('tr', { class: 'grp' }, h('td', { colspan: 15 }, gnInput, gDesc));
      var subCop = h('td', { class: 'n mono' }), subPct = h('td', { class: 'n mono pctc' }), subSav = h('td', { class: 'n mono' });
      var sub = h('tr', { class: 'sub' }, h('td', { colspan: 8, text: L('Subtotal', 'Subtotal') }), subCop, subPct, h('td'), subSav, h('td', { colspan: 3 }));
      var add = h('tr', { class: 'addrow' }, h('td', { colspan: 15 }, h('button', { class: 'link', type: 'button', text: '+ ' + L('Add a line to ', 'Agregar una línea a ') + info[0], onclick: function () { addItem(g); } })));
      var tb = h('tbody', null, head, sub, add);
      gb[g] = { tb: tb, head: head, subCop: subCop, subPct: subPct, subSav: subSav, gn: gnInput, gd: gDesc };
      tbl.append(tb);
    });
    var totCop = h('td', { class: 'n mono' }), totPct = h('td', { class: 'n mono pctc' }), totSav = h('td', { class: 'n mono' });
    tbl.append(h('tfoot', null, h('tr', { class: 'sub' }, h('td', { colspan: 8, text: L('TOTAL MONTHLY COSTS', 'TOTAL COSTOS MENSUALES') }), totCop, totPct, h('td'), totSav, h('td', { colspan: 3 }))));
    var note = h('p', { class: 'muted small' }, L('Type a number or a shortcut like 650k or 1.5M. Leave Low and High empty for a fixed amount; fill both for a range (the cost level on Setup picks Low, Mid or High). Cut % empty = the tier default.', 'Escribe un número o un atajo como 650k o 1.5M. Deja Bajo y Alto vacíos para un monto fijo; llena ambos para un rango (el nivel de costo en Ajustes elige Bajo, Medio o Alto). % recorte vacío = el del nivel.'));
    var grpSel = h('select', { class: 'bud-grp', 'aria-label': L('Group', 'Grupo') }, GROUPOPTS().map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Budget', 'Presupuesto') }), h('p', { id: 'b-sub' })),
      h('div', { class: 'bud-bar' }, h('span', { text: L('Add a cost to:', 'Agregar un gasto a:') }), grpSel, h('button', { class: 'btn', type: 'button', text: '+ ' + L('Add a cost', 'Agregar un gasto'), onclick: function () { addItem(grpSel.value); } }), h('button', { class: 'ghost', type: 'button', id: 'bud-more', text: L('Show range and % columns', 'Ver columnas de rango y %'), onclick: function (e) { var on = tbl.classList.toggle('more'); e.target.textContent = on ? L('Hide range and % columns', 'Ocultar columnas de rango y %') : L('Show range and % columns', 'Ver columnas de rango y %'); } }), h('span', { class: 'muted small', text: L('To remove one, use the ✕ at the start of its row (press twice).', 'Para quitar uno, usa la ✕ al inicio de su fila (púlsala dos veces).') })),
      h('div', { class: 'scroll' }, tbl), note);

    function addItem(g) {
      var id = newId('i'), max = 0; state.items.forEach(function (i) { if ((i.order || 0) > max) max = i.order || 0; });
      pendingFocus = id;
      save('items/' + id, { name: { en: 'New line', es: 'Nueva línea' }, note: { en: '', es: '' }, group: g, cur: 'COP', amt: 0, lo: null, hi: null, tier: 'ess', cut: null, order: max + 1 }, 'set');
    }
    function makeRow(id) {
      var P = 'items/' + id, f = {};
      var cell = function (cls, c) { return h('td', { class: cls || '' }, c); };
      f.name = txtField(function (i) { return nm(i.name); }, function (v) { save(P, { name: { en: v, es: v } }); }, 'c-name');
      f.cur = selField(CURS, function (i) { return i.cur; }, function (v) { save(P, { cur: v }); });
      f.amt = numField(function (i) { var r = state.calc && state.calc.rows[i.id]; return (i.lo != null && i.hi != null && r) ? plain(r.native) : plain(i.amt || 0); }, function (v) { save(P, { amt: v }); }, { cls: 'c-amt', cur: function (i) { return i.cur; } });
      f.lo = numField(function (i) { return i.lo == null ? '' : plain(i.lo); }, function (v) { save(P, { lo: v }); }, { nullable: true, cls: 'c-rng', ph: '–', cur: function (i) { return i.cur; } });
      f.hi = numField(function (i) { return i.hi == null ? '' : plain(i.hi); }, function (v) { save(P, { hi: v }); }, { nullable: true, cls: 'c-rng', ph: '–', cur: function (i) { return i.cur; } });
      f.tier = selField(TIEROPTS, function (i) { return i.tier; }, function (v) { save(P, { tier: v }); });
      f.grp = selField(GROUPOPTS, function (i) { return i.group; }, function (v) { save(P, { group: v }); });
      f.cut = numField(function (i) { return i.cut == null ? '' : plain(i.cut * 100); }, function (v) { save(P, { cut: v == null ? null : v / 100 }); }, { nullable: true, cls: 'c-cut', noconv: true });
      f.note = txtField(function (i) { return nm(i.note); }, function (v) { save(P, { note: { en: v, es: v } }); }, 'c-note');
      f.dueDay = numField(function (i) { return i.dueDay == null ? '' : plain(i.dueDay); }, function (v) { save(P, { dueDay: v == null ? null : Math.min(31, Math.max(1, Math.round(v))) }); }, { nullable: true, cls: 'c-cut', noconv: true, ph: '–' });
      var cop = h('span', { class: 'ro' }), pct = h('span', { class: 'ro' }), sav = h('span', { class: 'ro' });
      var tr = h('tr', { class: 'ir' }, cell('c-del', delBtn(function () { save(P, null, 'delete'); })), cell('c-name', f.name.el), cell('c-cur', f.cur.el), cell('c-amt', f.amt.el), cell('c-rng', f.lo.el), cell('c-rng', f.hi.el), cell('c-tier', f.tier.el), cell('c-grp', f.grp.el),
        cell('n', cop), cell('n', pct), cell('c-cut', f.cut.el), cell('n', sav), cell('c-note', f.note.el), cell('c-cut', f.dueDay.el));
      return {
        tr: tr, name: f.name,
        sync: function (it) {
          var r = state.calc.rows[it.id], tp = state.cfg.tierCut[it.tier] || 0;
          Object.keys(f).forEach(function (k) { f[k].sync(it, k === 'cut' ? plain(tp * 100) : undefined); });
          f.amt.input.disabled = it.lo != null && it.hi != null;
          cop.textContent = fmt(r.cop); pct.textContent = state.calc.total ? (r.cop / state.calc.total * 100).toFixed(1) + '%' : '–'; sav.textContent = r.saving ? fmt(r.saving) : '–';
        }
      };
    }
    return {
      el: el,
      sync: function () {
        var c = state.calc, ids = new Set(state.items.keys());
        rows.forEach(function (r, id) { if (!ids.has(id)) { r.tr.remove(); rows.delete(id); } });
        var sorted = Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
        GROUPS.forEach(function (g) {
          var anchor = gb[g].head;
          sorted.filter(function (i) { return (GROUPS.indexOf(i.group) >= 0 ? i.group : 'house') === g; }).forEach(function (it) {
            var r = rows.get(it.id); if (!r) { r = makeRow(it.id); rows.set(it.id, r); }
            if (r.tr.previousElementSibling !== anchor || r.tr.parentNode !== gb[g].tb) gb[g].tb.insertBefore(r.tr, anchor.nextSibling);
            anchor = r.tr; r.sync(it);
          });
          var gi = groupInfo(g); if (document.activeElement !== gb[g].gn) gb[g].gn.value = gi[0]; gb[g].gd.textContent = gi[1];
          var gv = c.groups[g] || { cop: 0, saving: 0 };
          gb[g].subCop.textContent = fmt(gv.cop); gb[g].subPct.textContent = c.total ? (gv.cop / c.total * 100).toFixed(1) + '%' : '–'; gb[g].subSav.textContent = gv.saving ? fmt(gv.saving) : '–';
        });
        totCop.textContent = fmt(c.total); totPct.textContent = '100%'; totSav.textContent = fmt(c.saving);
        $('#b-sub').textContent = L('Cost level: ', 'Nivel de costo: ') + levelName(state.cfg.level) + ' · ' + L('FX margin ', 'margen cambiario ') + (state.cfg.useBuffer ? (state.cfg.buffer * 100).toFixed(1) + '%' : L('off', 'apagado'));
        if (pendingFocus && rows.get(pendingFocus)) { var r2 = rows.get(pendingFocus); pendingFocus = null; var inp = r2.name.el; inp.focus(); inp.select(); }
      }
    };
  }

  /* ---------- DECIDE ---------- */
  function buildDecide() {
    var rows = new Map(), mult = function () { return state.calc.mult; };
    var strip = h('div', { class: 'strip' });
    var tName = h('input', { type: 'text', id: 'try-name', placeholder: L('e.g. new TV', 'p. ej. TV nuevo') });
    var tHint = h('span', { class: 'hint-cop' });
    var tCost = h('input', { type: 'text', id: 'try-cost', inputmode: 'decimal', class: 'num', placeholder: '2.5M · 800 usd · €200' });
    var tCur = h('select', { id: 'try-cur' }, CURS().map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var tType = h('select', { id: 'try-type' }, h('option', { value: 'one', text: L('One-time', 'Único') }), h('option', { value: 'monthly', text: L('Monthly', 'Mensual') }));
    var result = h('div', { id: 'try-result' });
    var saveBtn = h('button', { class: 'btn sec small', type: 'button', text: L('Add to my list', 'Agregar a mi lista') });
    function tryNow() {
      eph.tryName = tName.value; eph.tryCost = tCost.value; eph.tryCur = tCur.value; eph.tryType = tType.value;
      result.replaceChildren(); var v = convertInput(tCost.value, tCur.value).v;
      var tc2 = convertInput(tCost.value + ' ' + tCur.value, 'COP').v; tHint.textContent = (tCur.value !== 'COP' && typeof tc2 === 'number' && !isNaN(tc2) && tc2) ? '≈ ' + fmt(tc2) + ' COP' : '';
      if (!state.calc || v === null || isNaN(v) || v <= 0) { if (tCost.value.trim()) result.append(h('p', { class: 'muted small', text: L('Type a cost, like 800000 or 800k.', 'Escribe un costo, como 800000 u 800k.') })); return; }
      var c = state.calc, cop = v * BL.costFactor(tCur.value, c.r);
      var r = BL.verdict(cop, tType.value, 'plan', c.available, c.mult, c.sel.balNow);
      var cls = r.code === 'A' ? 'good' : r.code === 'W' ? 'warn' : 'bad';
      result.append(h('div', { class: 'result ' + cls }, chip(r.code), h('div', { class: 'msg', text: decMsg(r, tType.value, c.mult) }),
        h('span', { class: 'mono small', text: L('Needs ', 'Necesita ') + fmt(r.need) + ' COP ' + L('in cash', 'en efectivo') })));
    }
    [tName, tCost, tCur, tType].forEach(function (x) { x.addEventListener('input', tryNow); x.addEventListener('change', tryNow); });
    saveBtn.addEventListener('click', function () {
      var cv = convertInput(tCost.value, tCur.value), v = cv.v; if (cv.note) toast(cv.note); if (v === null || isNaN(v) || v <= 0) { toast(L('Type a cost first.', 'Escribe primero un costo.')); return; }
      var n = tName.value.trim() || L('Purchase', 'Compra');
      save('decisions/' + newId('d'), { name: { en: n, es: n }, cost: v, cur: tCur.value, type: tType.value, status: 'plan', month: thisMonth(), outcome: 'pending', boughtAt: 0 }, 'set');
      tName.value = ''; tCost.value = ''; tryNow();
    });
    var heads = [L('What', 'Qué'), L('Cost', 'Costo'), L('Cur.', 'Mon.'), L('Month', 'Mes'), L('Proposed verdict', 'Veredicto propuesto'), L('Final verdict', 'Veredicto final'), L('Type', 'Tipo'), L('Status', 'Estado'), L('Cost in COP', 'Costo en COP'), L('Headroom (+) / short (−)', 'Holgura (+) / falta (−)'), L('Why it proposes that', 'Por qué lo propone'), L('Note', 'Nota')];
    heads.unshift('');
    var tb = h('tbody'), empty = h('tr', null, h('td', { colspan: 14, class: 'empty', text: L('Nothing planned yet. Use the box above to check a purchase, then add it here.', 'Nada planeado aún. Usa la caja de arriba para revisar una compra y agrégala aquí.') }));
    var tbl = h('table', { class: 'wide' }, h('thead', null, h('tr', null, heads.map(function (t, i) { return h('th', { class: (i === 2 || i === 9 || i === 10) ? 'n' : '', text: t }); }))), tb);
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Decide', 'Decidir') }), h('p', { text: L('The rule: we buy nothing unless month-end cash stays at least double its cost.', 'La regla: no compramos nada si el efectivo a fin de mes no queda en al menos el doble de su costo.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Where we stand this month', 'Dónde estamos este mes') }), strip),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Check a purchase', 'Revisar una compra') }),
        h('div', { class: 'try' },
          h('label', { class: 'f', for: 'try-name' }, L('What do you want to buy?', '¿Qué quieres comprar?'), tName),
          h('label', { class: 'f', for: 'try-cost' }, L('Cost', 'Costo'), tCost, tHint),
          h('label', { class: 'f', for: 'try-cur' }, L('Currency', 'Moneda'), tCur),
          h('label', { class: 'f', for: 'try-type' }, L('One-time or monthly', 'Único o mensual'), tType)),
        result, h('div', { style: 'margin-top:10px' }, saveBtn)),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('My list: planned purchases and commitments', 'Mi lista: compras y compromisos planeados') }),
      h('div', { class: 'bud-bar' }, h('button', { class: 'btn', type: 'button', text: '+ ' + L('Add a line', 'Agregar una línea'), onclick: addLine }), h('span', { class: 'muted small', text: L('To remove one, use the ✕ at the start of its row (press twice).', 'Para quitar una, usa la ✕ al inicio de su fila (púlsala dos veces).') })),
      h('div', { class: 'scroll' }, tbl),
      h('p', { class: 'muted small', text: L('Marking a line "Bought" subtracts it from the cash available. Do not also log it as spending on the Log page. A line with final verdict "No" is left out of the projection; "Leave for next month" moves it to next month.', 'Marcar una línea como "Comprado" la resta del efectivo disponible. No la registres además como gasto en la página Registro. Una línea con veredicto final "No" sale de la proyección; "Dejar para el próximo mes" la mueve al mes siguiente.') }));
    tName.value = eph.tryName; tCost.value = eph.tryCost; tCur.value = eph.tryCur; tType.value = eph.tryType;

    function addLine() {
      var id = newId('d'); pendingFocus = id;
      save('decisions/' + id, { name: { en: 'New purchase', es: 'Nueva compra' }, cost: 0, cur: 'COP', type: 'one', status: 'plan', month: thisMonth(), outcome: 'pending', boughtAt: 0 }, 'set');
    }
    function makeRow(id) {
      var P = 'decisions/' + id, f = {};
      f.name = txtField(function (d) { return nm(d.name); }, function (v) { save(P, { name: { en: v, es: v } }); }, 'c-name');
      f.cost = numField(function (d) { return plain(d.cost || 0); }, function (v) { save(P, { cost: v }); }, { cls: 'c-amt', cur: function (d) { return d.cur; } });
      f.cur = selField(CURS, function (d) { return d.cur; }, function (v) { save(P, { cur: v }); });
      f.type = selField(function () { return [['one', L('One-time', 'Único')], ['monthly', L('Monthly', 'Mensual')]]; }, function (d) { return d.type; }, function (v) { save(P, { type: v }); });
      f.status = selField(function () { return [['plan', L('Plan', 'Planeado')], ['bought', L('Bought', 'Comprado')]]; }, function (d) { return d.status; }, function (v) { save(P, { status: v, boughtAt: v === 'bought' ? Date.now() : 0 }); });
      f.outcome = selField(function () { return [['pending', L('Pending', 'Pendiente')], ['go', L('Yes', 'Sí')], ['drop', 'No'], ['wait', L('Leave for next month', 'Dejar para el próximo mes')]]; }, function (d) { return d.outcome || 'pending'; }, function (v) {
        var p = { outcome: v, outAt: Date.now() };
        if (v === 'wait') { var cur = (state.decs.get(id) || {}).month || thisMonth(), nx = nextMonthKey(); if (cur < nx) { p.month = nx; toast(L('Moved to next month.', 'Movido al próximo mes.')); } }
        save(P, p);
      });
      f.outNote = txtField(function (d) { return d.outNote || ''; }, function (v) { save(P, { outNote: v }); }, 'c-note', L('Why / when', 'Por qué / cuándo'));
      f.month = monthField(function (d) { return d.month || thisMonth(); }, function (v) { save(P, { month: v }); });
      var cop = h('span', { class: 'ro' }), verd = h('td'), room = h('span', { class: 'ro' }), msg = h('td', { class: 'small c-msg' });
      var td = function (cls, c) { return h('td', { class: cls || '' }, c); };
      var tr = h('tr', null, td('c-del', delBtn(function () { save(P, null, 'delete'); })), td('c-name', f.name.el), td('c-amt', f.cost.el), td('c-cur', f.cur.el), td('c-mon', f.month.el), verd, td('c-sel c-fin', f.outcome.el), td('c-sel', f.type.el), td('c-sel', f.status.el), td('n', cop), td('n', room), msg, td('c-note', f.outNote.el));
      return {
        tr: tr, name: f.name, sync: function (d, x) {
          Object.keys(f).forEach(function (k) { f[k].sync(d); });
          cop.textContent = fmt(x.cop); verd.replaceChildren(chip(x.v.code));
          room.textContent = x.v.code === 'B' ? '–' : (x.v.headroom >= 0 ? '+' : '') + fmt(x.v.headroom);
          msg.textContent = (x.paid > 0 ? (x.paidState === 'paid' ? L('✓ Paid ', '✓ Pagado ') + fmt(x.paid) + '. ' : L('Planned ', 'Planeado ') + fmt(x.full) + L(': paid ', ': pagado ') + fmt(x.paid) + L(', ', ', ') + fmt(x.cop) + L(' left for ', ' quedan para ') + (d.month ? monthLong(d.month) : L('later', 'después')) + '. ' + (x.paidNote ? '“' + x.paidNote + '” ' : '')) : '') + decMsg(x.v, d.type, state.calc.mult);
        }
      };
    }
    return {
      el: el,
      sync: function () {
        var c = state.calc, s = function (label, v) { return h('div', null, h('span', { text: label }), h('b', { text: v })); };
        strip.replaceChildren(s(L('Cash today', 'Efectivo hoy'), fmt(c.cash)), s(L('+ Confirmed income to come', '+ Ingreso confirmado por llegar'), fmt(state.cfg.confirmed || 0)),
          s(L('− Bills still due', '− Cuentas por pagar'), fmt(c.billsDue)), s(L('− Reserve', '− Reserva'), fmt(state.cfg.reserve || 0)), s(L('− Already bought', '− Ya comprado'), fmt(c.bought)),
          s(L('= Available', '= Disponible'), fmt(c.available)), s(L('Biggest purchase now', 'Mayor compra ahora'), fmt(c.maxPurchase)));
        var dl = c.decs.filter(function (x) { return !x.d.kind; }), ids = new Set(dl.map(function (x) { return x.d.id; }));
        rows.forEach(function (r, id) { if (!ids.has(id)) { r.tr.remove(); rows.delete(id); } });
        dl.forEach(function (x) { var r = rows.get(x.d.id); if (!r) { r = makeRow(x.d.id); rows.set(x.d.id, r); tb.append(r.tr); } r.sync(x.d, x); });
        if (!dl.length) { if (!empty.parentNode) tb.append(empty); } else if (empty.parentNode) empty.remove();
        if (pendingFocus && rows.get(pendingFocus)) { var r2 = rows.get(pendingFocus); pendingFocus = null; r2.name.el.focus(); r2.name.el.select(); }
        tryNow();
      }
    };
  }

  /* ---------- SEASONAL AND SURPRISE COSTS ---------- */
  var SEASON_IDEAS = {
    1: [['School supplies', 'Útiles escolares'], ['Tuition, fees and uniforms', 'Matrícula, pensión y uniformes'], ['Vehicle tax', 'Impuesto del carro'], ['Back-to-routine groceries', 'Mercado de regreso a la rutina']],
    2: [['Valentine\'s Day', 'San Valentín'], ['Car papers (SOAT, inspection)', 'Papeles del carro (SOAT, revisión)'], ['Birthdays this month', 'Cumpleaños del mes']],
    3: [['Holy Week trip', 'Viaje de Semana Santa'], ['Birthdays this month', 'Cumpleaños del mes'], ['Home maintenance', 'Mantenimiento de la casa']],
    4: [['Easter outing', 'Paseo de Semana Santa'], ['Birthdays this month', 'Cumpleaños del mes']],
    5: [['Mother\'s Day', 'Día de la Madre'], ['Birthdays this month', 'Cumpleaños del mes']],
    6: [['Father\'s Day', 'Día del Padre'], ['Mid-year holidays', 'Vacaciones de mitad de año'], ['Birthdays this month', 'Cumpleaños del mes']],
    7: [['Mid-year holidays', 'Vacaciones de mitad de año'], ['School supplies (second term)', 'Útiles (segundo semestre)'], ['Birthdays this month', 'Cumpleaños del mes']],
    8: [['School fees and supplies', 'Pensión y útiles del colegio'], ['Birthdays this month', 'Cumpleaños del mes']],
    9: [['Love and Friendship day', 'Amor y amistad'], ['Birthdays this month', 'Cumpleaños del mes']],
    10: [['Halloween costumes and sweets', 'Disfraces y dulces de Halloween'], ['Birthdays this month', 'Cumpleaños del mes']],
    11: [['Black Friday (decide before)', 'Black Friday (decide antes)'], ['Christmas shopping starts', 'Empiezan las compras de Navidad'], ['Birthdays this month', 'Cumpleaños del mes']],
    12: [['Christmas dinner groceries', 'Mercado de la cena de Navidad'], ['New Year\'s Eve dinner', 'Cena de Año Nuevo'], ['Christmas gifts', 'Regalos de Navidad'], ['New clothes for the holidays', 'Estrenos de fin de año'], ['Family get-together', 'Reunión familiar'], ['Year-end trip or outing', 'Viaje o paseo de fin de año']]
  };
  var SURPRISE_IDEAS = [['Car repair', 'Arreglo del carro'], ['Vet emergency for Feta', 'Urgencia del veterinario de Feta'], ['Home repair', 'Reparación en la casa'], ['Medicines or doctor', 'Medicinas o médico'], ['Appliance broke', 'Se dañó un electrodoméstico'], ['Phone or laptop repair', 'Arreglo del celular o computador']];
  /* ---------- Plan next month: asks for the extras beyond the fixed costs ---------- */
  function nextKeyOf() { var n = new Date(); n = new Date(n.getFullYear(), n.getMonth() + 1, 1); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); }
  var planOpen = false;
  function openNextPlan() {
    if (planOpen || !state.calc || !state.cfg) return; planOpen = true;
    var c = state.calc, cfg = state.cfg, nk = nextKeyOf(), mname = monthLong(nk).split(' ')[0];
    var after = (function () { var pp = nk.split('-'), y = +pp[0], mo = +pp[1] + 1; if (mo > 12) { mo = 1; y++; } return y + '-' + String(mo).padStart(2, '0'); })(), aname = monthLong(after).split(' ')[0];
    var pj = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, cfg.emergPct == null ? 0.5 : cfg.emergPct, cfg.contPct), m = pj.months[1], cname = monthLong(pj.months[0].key).split(' ')[0];
    var itemsAll = Array.from(state.items.values()).filter(function (it) { return c.rows[it.id] && c.rows[it.id].cop > 0; }).sort(function (a, b) { return c.rows[b.id].cop - c.rows[a.id].cop; });
    var cut0 = {}, lineCut = {}; itemsAll.forEach(function (it) { cut0[it.id] = c.rows[it.id].cut || 0; lineCut[it.id] = cut0[it.id]; });
    var decRows = []; c.decs.forEach(function (x) { if (x.d.status === 'bought' || x.d.outcome === 'drop' || x.d.type === 'monthly') return; if ((x.d.month || '') === nk) decRows.push({ x: x, st: 'keep' }); });
    var added = [], addedSum = 0;
    var resBox = h('div', { class: 'result' }), optBox = h('div', { style: 'display:grid;gap:8px;margin:10px 0' }), edBox = h('div', { style: 'max-height:300px;overflow:auto;margin-top:6px' });
    var nameIn = h('input', { type: 'text', placeholder: L('e.g. Isa birthday gift', 'p. ej. regalo de cumpleaños de Isa') }), amtIn = h('input', { type: 'text', inputmode: 'decimal', class: 'num', placeholder: L('Amount, e.g. 300k', 'Monto, p. ej. 300k') });
    var addB = h('button', { class: 'btn sec small', type: 'button', text: '+ ' + L('Add', 'Agregar') });
    var applyB = h('button', { class: 'btn', type: 'button', text: L('Apply and finish', 'Aplicar y terminar') }), doneB = h('button', { class: 'ghost', type: 'button', text: L('Done, no changes', 'Listo, sin cambios') }), laterB = h('button', { class: 'ghost', type: 'button', text: L('Remind me later', 'Recordármelo después') });
    function netOf(L1, D1) { var n = m.netAvail - addedSum; itemsAll.forEach(function (it) { n += c.rows[it.id].cop * (L1[it.id] - cut0[it.id]); }); decRows.forEach(function (r) { if (D1[r.x.d.id] !== 'keep') n += r.x.cop; }); return n; }
    function curState() { var D = {}; decRows.forEach(function (r) { D[r.x.d.id] = r.st; }); return D; }
    function mkPreset(kind) {
      var L1 = {}, D1 = {}; itemsAll.forEach(function (it) { L1[it.id] = cut0[it.id]; }); decRows.forEach(function (r) { D1[r.x.d.id] = 'keep'; });
      var need = m.one + m.mon + m.cont + (m.pocket || 0) + addedSum - m.carry;
      if (kind !== 2 && m.income > 0) { var pr = BL.proposePlan(c, Array.from(state.items.values()), need / m.income); pr.rows.forEach(function (x) { if (x.changed && L1[x.id] != null) L1[x.id] = x.cut1; }); }
      var n = netOf(L1, D1);
      if (kind !== 3) decRows.filter(function (r) { return !(r.x.paid > 0); }).sort(function (a, b) { var pa = (a.x.d.outcome || 'pending') === 'pending' ? 0 : 1, pb = (b.x.d.outcome || 'pending') === 'pending' ? 0 : 1; return pa - pb || b.x.cop - a.x.cop; }).forEach(function (r) { if (n < 0) { D1[r.x.d.id] = 'move'; n += r.x.cop; } });
      return { L: L1, D: D1, net: n };
    }
    function fmtNet(n) { return n >= 0 ? L('left over ' + fmt(n), 'sobran ' + fmt(n)) : L('short ' + fmt(-n), 'faltan ' + fmt(-n)); }
    function load(pz) { lineCut = Object.assign({}, pz.L); decRows.forEach(function (r) { r.st = pz.D[r.x.d.id] || 'keep'; }); buildEd(); draw(); }
    function buildOpts() {
      var defs = [[1, L('Option 1 · Recommended', 'Opción 1 · Recomendada'), L('A few cuts, and move what is not urgent to ' + aname + '.', 'Algunos recortes, y mover a ' + aname + ' lo que no es urgente.')], [2, L('Option 2', 'Opción 2'), L('No cuts: only move purchases to ' + aname + '.', 'Sin recortes: solo mover compras a ' + aname + '.')], [3, L('Option 3', 'Opción 3'), L('No moves: only cut spending.', 'Sin mover compras: solo recortar gastos.')]];
      optBox.replaceChildren.apply(optBox, defs.map(function (d) {
        var pz = mkPreset(d[0]), ok = pz.net >= 0, ch = [];
        itemsAll.forEach(function (it) { if (Math.abs(pz.L[it.id] - cut0[it.id]) > 0.0001) ch.push(L('Cut ', 'Recortar ') + nm(it.name) + ' ' + Math.round(cut0[it.id] * 100) + '% → ' + Math.round(pz.L[it.id] * 100) + '%  (−' + fmt(c.rows[it.id].cop * (pz.L[it.id] - cut0[it.id])) + ' ' + L('a month', 'al mes') + ')'); });
        decRows.forEach(function (r) { if (pz.D[r.x.d.id] === 'move' && r.x.cop > 0) ch.push(L('Move ', 'Mover ') + nm(r.x.d.name) + L(' to ' + aname, ' a ' + aname) + '  (' + fmt(r.x.cop) + ')'); });
        var list = h('div', { class: 'small', style: 'margin:6px 0;padding-left:2px' }, ch.length ? ch.slice(0, 8).map(function (t) { return h('div', { text: '• ' + t }); }).concat(ch.length > 8 ? [h('div', { class: 'muted', text: L('and ' + (ch.length - 8) + ' more…', 'y ' + (ch.length - 8) + ' más…') })] : []) : [h('div', { class: 'muted', text: L('No changes needed.', 'No hace falta cambiar nada.') })]);
        var b = h('button', { class: 'btn sec', type: 'button', style: 'text-align:left;display:block;width:100%' }, h('b', { text: d[1] }), h('div', { class: 'small', text: d[2] }), list, h('div', { class: 'small ' + (ok ? 'pos' : 'neg'), text: cap(mname) + ': ' + fmtNet(pz.net) }), h('div', { class: 'small', style: 'margin-top:4px;font-weight:700', text: L('Choose this option →', 'Elegir esta opción →') }));
        b.addEventListener('click', function () { load(pz); det.open = true; }); return b;
      }));
    }
    function draw() {
      var net = netOf(lineCut, curState()), ok = net >= 0;
      resBox.className = 'result ' + (ok ? 'good' : 'bad');
      resBox.replaceChildren(h('span', { class: 'chip ' + (ok ? 'good' : 'bad'), text: ok ? L('It adds up', 'Cuadra') : L('Short', 'Falta') }),
        h('div', { class: 'msg', text: L(cap(mname) + ' would end ' + (ok ? 'with ' + fmt(net) + ' left over' : fmt(-net) + ' short') + '.', cap(mname) + ' cerraría ' + (ok ? 'con ' + fmt(net) + ' de sobra' : 'con ' + fmt(-net) + ' de falta') + '.') + (m.carry > 0 ? L(' (counts ' + fmt(m.carry) + ' left over from ' + cname + ')', ' (cuenta los ' + fmt(m.carry) + ' que te sobran de ' + cname + ')') : '') + ' ' + (decRows.some(function (r) { return r.st === 'move'; }) ? L(cap(aname) + ' would take what you move.', cap(aname) + ' recibiría lo que muevas.') : '') }));
      applyB.disabled = !(itemsAll.some(function (it) { return Math.abs(lineCut[it.id] - cut0[it.id]) > 0.0001; }) || decRows.some(function (r) { return r.st !== 'keep'; }));
      buildOpts();
    }
    function buildEd() {
      edBox.replaceChildren();
      if (decRows.length) edBox.append(h('div', { class: 'muted small', style: 'margin:4px 0', text: L('One-time costs in ' + mname, 'Gastos únicos de ' + mname) }));
      decRows.forEach(function (r) {
        var sel = h('select', null, h('option', { value: 'keep', text: L('Keep', 'Mantener') }), h('option', { value: 'move', text: L('Move to ' + aname, 'Mover a ' + aname) }), h('option', { value: 'drop', text: L('Drop it', 'Quitarlo') })); sel.value = r.st;
        sel.addEventListener('change', function () { r.st = sel.value; draw(); });
        edBox.append(h('div', { style: 'display:flex;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid rgba(128,128,128,.2)' }, h('span', { style: 'flex:1;font-size:14px', text: nm(r.x.d.name) + (r.x.paid > 0 ? L(' (partly paid)', ' (pagada en parte)') : '') }), h('span', { class: 'mono small', text: fmt(r.x.cop) }), sel));
      });
      edBox.append(h('div', { class: 'muted small', style: 'margin:10px 0 4px', text: L('Monthly costs (a cut applies every month)', 'Costos mensuales (un recorte aplica todos los meses)') }));
      itemsAll.forEach(function (it) {
        var rw = c.rows[it.id], inp = h('input', { type: 'number', min: '0', max: '100', step: '5', class: 'num', style: 'width:64px' }), val = h('span', { class: 'mono small', style: 'min-width:90px;text-align:right' });
        function upd() { val.textContent = fmt(rw.cop * (1 - lineCut[it.id])); }
        inp.value = String(Math.round(lineCut[it.id] * 100)); upd();
        inp.addEventListener('input', function () { var v = parseFloat(inp.value); if (isNaN(v) || v < 0) v = 0; if (v > 100) v = 100; lineCut[it.id] = v / 100; upd(); draw(); });
        edBox.append(h('div', { style: 'display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid rgba(128,128,128,.15)' }, h('span', { style: 'flex:1;font-size:14px', text: nm(it.name) + (it.tier === 'ess' || it.tier === 'fam' ? ' 🔒' : '') }), inp, h('span', { class: 'muted small', text: '%' }), val));
      });
    }
    function addExtra() {
      var nmv = nameIn.value.trim(), cv = convertInput(amtIn.value, 'COP');
      if (!nmv) { toast(L('Type what it is.', 'Escribe qué es.')); return; }
      if (cv.v === null || isNaN(cv.v) || cv.v <= 0) { toast(L('Type an amount, e.g. 300000 or 300k.', 'Escribe un monto, p. ej. 300000 o 300k.')); return; }
      save('decisions/' + newId('d'), { name: { en: nmv, es: nmv }, cost: cv.v, cur: 'COP', type: 'one', status: 'plan', month: nk, outcome: 'go', kind: 'extra', boughtAt: 0 }, 'set');
      added.push({ name: nmv, v: cv.v }); addedSum += cv.v; extraList.append(h('div', { class: 'crow small' }, h('span', { text: nmv + ' ✓' }), h('span', { class: 'mono', text: '−' + fmt(cv.v) }))); nameIn.value = ''; amtIn.value = ''; draw(); nameIn.focus();
    }
    var extraList = h('div', { class: 'calc' });
    var det = h('details', { style: 'margin-top:6px' }, h('summary', { style: 'cursor:pointer;font-weight:600', text: L('See and edit every cost of ' + mname, 'Ver y editar todos los gastos de ' + mname) }), edBox);
    var card = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', style: 'max-height:92vh;overflow:auto' },
      h('h2', { text: '🗓️ ' + (m.netAvail < 0 ? L(cap(mname) + ' does not add up yet', cap(mname) + ' todavía no cuadra') : L('Let us prepare ' + mname, 'Preparemos ' + mname)) }),
      h('p', { class: 'muted small', style: 'margin:0', text: L('Besides the fixed costs, what extra expenses do you have in ' + mname + '? Add them, then pick an option to make the month add up, or edit it yourself.', 'Aparte de los costos fijos, ¿qué gastos extra tienes en ' + mname + '? Agrégalos, y luego elige una opción para que el mes cuadre, o edítalo tú.') }),
      h('p', { class: 'small', style: 'margin:8px 0 0' }, h('b', { text: cap(cname) + ': ' }), cname === mname ? '' : (c.real >= 0 ? L('going well, it closes with ' + fmt(c.real) + '.', 'va bien, cierra con ' + fmt(c.real) + '.') : L('short ' + fmt(-c.real) + '.', 'faltan ' + fmt(-c.real) + '.')), h('span', { class: 'muted', text: L(' This window is about ' + mname + ', the next month.', ' Esta ventana es sobre ' + mname + ', el mes que viene.') })),
      resBox,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('label', { class: 'f' }, L('Extra expense', 'Gasto extra'), nameIn), h('label', { class: 'f' }, L('Amount (COP)', 'Monto (COP)'), amtIn)), h('div', { style: 'margin:8px 0' }, addB), extraList,
      h('h3', { class: 'fc-h', text: L('Options to make it add up', 'Opciones para que cuadre') }), optBox, det,
      h('div', { class: 'acts' }, laterB, doneB, applyB));
    var bg = h('div', { class: 'modal-bg' }, card);
    function close() { planOpen = false; bg.remove(); document.removeEventListener('keydown', onK, true); }
    function onK(e) { if (e.key === 'Escape') { e.stopPropagation(); laterB.click(); } if (e.key === 'Enter' && (document.activeElement === nameIn || document.activeElement === amtIn)) { e.preventDefault(); addExtra(); } }
    addB.addEventListener('click', addExtra);
    function markDone() { state.cfg.planAsked = nk; save('config/main', { planAsked: nk }); }
    doneB.addEventListener('click', function () { if (nameIn.value.trim() && amtIn.value.trim()) addExtra(); markDone(); toast(L(cap(mname) + ' reviewed.', cap(mname) + ' revisado.')); close(); });
    applyB.addEventListener('click', function () {
      applyB.disabled = true; var b = state.db.batch(), base = 'users/' + state.user.uid + '/';
      itemsAll.forEach(function (it) { if (Math.abs(lineCut[it.id] - cut0[it.id]) > 0.0001) b.update(state.db.doc(base + 'items/' + it.id), { cut: lineCut[it.id] }); });
      decRows.forEach(function (r) { if (r.st === 'move') b.update(state.db.doc(base + 'decisions/' + r.x.d.id), { month: after }); else if (r.st === 'drop') b.update(state.db.doc(base + 'decisions/' + r.x.d.id), { outcome: 'drop' }); });
      b.update(state.db.doc(base + 'config/main'), { planAsked: nk });
      b.commit().then(function () { state.cfg.planAsked = nk; toast(L('Applied. ' + cap(mname) + ' now adds up as shown.', 'Aplicado. ' + cap(mname) + ' ahora cuadra como se mostró.')); close(); }, function (e) { applyB.disabled = false; toast(e.message); });
    });
    laterB.addEventListener('click', function () { try { sessionStorage.setItem('pm_plan_later', nk); } catch (e) { } close(); });
    document.addEventListener('keydown', onK, true); document.body.append(bg); buildEd(); draw(); nameIn.focus();
  }
  /* ---------- Helper bot: "can I afford it?" ---------- */
  function todayBalNow() {
    var c = state.calc, cfg = state.cfg, incDay = Math.round(cfg.incomeDay || 0), dueRaw = 0;
    if (incDay > 0) { state.items.forEach(function (it) { var rw = c.rows[it.id]; if (!rw || !(rw.left > 0.5)) return; if (!it.dueDay || it.dueDay < incDay) dueRaw += rw.left; }); } else dueRaw = cfg.dueBefore || 0;
    return c.cash - (cfg.reserve || 0) - Math.min(dueRaw, c.billsDue);
  }
  function quickAmt(text) { var m = String(text).match(/(\d[\d.,]*)\s*(k|mil|m|millones|millon|mm|thousand|grand|million)?(?![a-záéíóúñ])/i); if (!m) return 0; var sf = (m[2] || '').toLowerCase(); sf = sf === 'thousand' || sf === 'grand' ? 'k' : sf === 'million' ? 'm' : sf; var v = BL.parseAmt(m[1] + sf); return v && !isNaN(v) ? v : 0; }
  function buyName(text) {
    var n = ' ' + String(text).toLowerCase() + ' ', m = n.match(/\s(?:unos|unas|una|un|el|la|los|las|some|an|a|the)\s+([a-záéíóúñ]+(?:\s+(?!que\b|por\b|cuest|vale|de\b|for\b|that\b|cost|at\b|y\b|and\b|me\b)[a-záéíóúñ]+){0,2})/);
    var t = m ? m[1].trim() : ''; return t ? t.charAt(0).toUpperCase() + t.slice(1) : L('Purchase', 'Compra');
  }
  function evalBuy(cost) {
    var c = state.calc, cfg = state.cfg; if (!c || !cfg || !(cost > 0)) return null;
    var pj = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, cfg.emergPct == null ? 0.5 : cfg.emergPct, cfg.contPct), m1 = pj.months[1], today = todayBalNow(), maxP = Math.max(0, c.maxPurchase || 0), li = limitInfo();
    return { cost: cost, ok: cost <= maxP && c.real - cost >= 0, withinRule: cost <= maxP, maxPurchase: maxP, endCur: c.real, endNow: c.real - cost, today: today, todayNow: today - cost, nextNet: m1.netAvail, nextAfter: m1.netAvail - cost, nextName: monthLong(m1.key).split(' ')[0], curName: monthLong(pj.months[0].key).split(' ')[0], limitLeft: li && li.block && cost > li.left + 0.5 ? Math.max(0, li.left) : null };
  }
  function buyNow(name, cost) {
    if (!limitGate(cost)) return false;
    save('log/' + newId('e'), { at: Date.now(), kind: 'spend', amount: cost, cur: 'COP', cop: cost, note: name, itemId: '', decId: '' }, 'set'); limitAfter(cost); return true;
  }
  function buyLater(name, cost) {
    save('decisions/' + newId('d'), { name: { en: name, es: name }, cost: cost, cur: 'COP', type: 'one', status: 'plan', month: nextKeyOf(), outcome: 'go', kind: 'extra', boughtAt: 0 }, 'set'); return true;
  }
  function maybeAskNext() {
    if (planOpen || !state.calc || !state.cfg || !state.items.size || !isAdult()) return;
    var nk = nextKeyOf(); if (state.cfg.planAsked === nk) return;
    if (new Date().getDate() < 15) return;
    var pjA = BL.project(state.calc, Date.now(), !!(state.cfg.cashBase) || state.log.size > 0, state.cfg.emergPct == null ? 0.5 : state.cfg.emergPct, state.cfg.contPct);
    if (!(pjA.months[1].netAvail < 0)) return;
    try { if (sessionStorage.getItem('pm_plan_later') === nk) return; } catch (e) { }
    if (document.querySelector('.modal-bg')) return;
    openNextPlan();
  }

  /* ---------- Months: what is in each month ---------- */
  function buildMonths() {
    var el = h('section'), sel = 0;
    function sync() {
      var c = state.calc, cfg = state.cfg; if (!c || !cfg) { el.replaceChildren(); return; }
      var hasC = !!(cfg.cashBase) || state.log.size > 0, pctE = cfg.emergPct == null ? 0.5 : cfg.emergPct;
      var pj = BL.project(c, Date.now(), hasC, pctE, cfg.contPct), m = pj.months[Math.min(sel, pj.months.length - 1)], cur = m.current;
      var key = m.key, curKey = pj.months[0].key;
      var chips = h('div', { class: 'row', style: 'flex-wrap:wrap;gap:6px;margin:8px 0 14px' }, pj.months.map(function (x, i) {
        var b = h('button', { class: i === sel ? 'btn small' : 'btn sec small', type: 'button', text: cap(new Date(x.label).toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US', { month: 'short', year: '2-digit' })) + (i === 0 ? ' · ' + L('now', 'hoy') : '') });
        b.addEventListener('click', function () { sel = i; sync(); }); return b;
      }));
      // lines
      var calc = [], add = function (label, v, sign, bold) { calc.push(h('div', { class: 'crow' + (bold ? ' tot' : '') }, h('span', { text: label }), h('span', { class: 'mono' + (bold && v < 0 ? ' neg' : ''), text: (sign < 0 ? '−' : sign > 0 && !bold ? '+' : (v < 0 ? '−' : '')) + fmt(Math.abs(v)) }))); };
      var head = function (t) { calc.push(h('div', { class: 'crow', style: 'margin-top:10px' }, h('b', { class: 'muted small', text: t }))); };
      head(L('INCOME', 'INGRESO'));
      add(cur ? L('Money still to arrive this month', 'Plata que todavía llega este mes') : L('Income of the month', 'Ingreso del mes'), cur ? (cfg.confirmed || 0) : m.income, 1);
      head(L('MONTHLY COSTS (every month, with the plan\'s cuts)', 'COSTOS DEL MES (todos los meses, con los recortes del plan)'));
      var itemsAll = Array.from(state.items.values()), tot = 0;
      GROUPS.forEach(function (g) {
        var its = itemsAll.filter(function (it) { return (GROUPS.indexOf(it.group) >= 0 ? it.group : 'house') === g && c.rows[it.id] && c.rows[it.id].cop > 0; }).sort(function (a, b) { return c.rows[b.id].after - c.rows[a.id].after; });
        if (!its.length) return;
        var gs = its.reduce(function (a, it) { return a + c.rows[it.id].after; }, 0); tot += gs;
        var det = h('details', { class: 'mon-grp' }, h('summary', { style: 'display:flex;justify-content:space-between;gap:10px;cursor:pointer;padding:4px 0' }, h('span', { text: GEMO[g] + ' ' + groupInfo(g)[0] }), h('span', { class: 'mono', text: '−' + fmt(gs) })),
          its.map(function (it) { var rw = c.rows[it.id], st = cur ? (rw.state === 'paid' ? ' ✓' : rw.state === 'part' ? ' ◐' : '') : ''; return h('div', { class: 'crow small', style: 'padding-left:18px' }, h('span', { class: 'muted', text: nm(it.name) + st + (it.dueDay ? ' · ' + L('day ', 'día ') + it.dueDay : '') }), h('span', { class: 'mono muted', text: fmt(rw.after) })); }));
        calc.push(det);
      });
      add(L('Total monthly costs', 'Total costos del mes'), tot, -1);
      // one-off and monthly commitments
      var seas = [], purch = [], mon = [];
      c.decs.forEach(function (x) {
        if (x.d.status === 'bought' || x.d.outcome === 'drop') return;
        var mm = x.d.month || curKey; if (mm < curKey) mm = curKey;
        if (x.d.type === 'monthly') { if (mm <= key) mon.push(x); } else if (mm === key) (x.d.kind ? seas : purch).push(x);
      });
      var list = function (title, arr) { if (!arr.length) return; head(title); arr.forEach(function (x) { add(nm(x.d.name) + (x.paid > 0 ? L(' (paid ' + fmt(x.paid) + ')', ' (pagado ' + fmt(x.paid) + ')') : ''), x.cop, -1); }); };
      list(L('ONE-TIME COSTS OF THIS MONTH (seasonal)', 'GASTOS ÚNICOS DE ESTE MES (temporada)'), seas);
      list(L('PLANNED PURCHASES', 'COMPRAS PLANEADAS'), purch);
      list(L('MONTHLY COMMITMENTS', 'COMPROMISOS MENSUALES'), mon);
      head(L('SAVINGS AND CUSHION', 'AHORRO Y COLCHÓN'));
      add(L('Family savings (to the pocket)', 'Ahorro familiar (al bolsillo)'), c.reserve || 0, -1);
      if (!cur && m.cont > 0) add(L('Cushion for surprises', 'Colchón para imprevistos'), m.cont, -1);
      var net = cur ? c.real : m.netPlan;
      add(cur ? L('= Balance at month-end', '= Balance a fin de mes') : L('= Left over or short in ', '= Sobra o falta en ') + monthLong(key), net, 0, true);
      if (!cur) add(L('Cash at the end of the month', 'Efectivo a fin de mes'), m.cashPlan, 0, true);
      el.replaceChildren(h('div', { class: 'page-title' }, h('h1', { text: L('Months', 'Meses') }), h('p', { class: 'muted small', text: L('Pick a month to see exactly what is counted in it.', 'Elige un mes para ver exactamente qué se cuenta en él.') })),
        chips, h('p', { style: 'margin:0 0 12px' }, h('button', { class: 'btn sec small', type: 'button', text: '🗓️ ' + L('Prepare next month', 'Preparar el próximo mes'), onclick: openNextPlan })), h('div', { class: 'card' }, h('h2', { text: cap(monthLong(key)) }), h('div', { class: 'calc' }, calc),
          h('p', { class: 'muted small', style: 'margin:12px 0 0' }, L('Monthly costs repeat every month. A cost that happens only once (like an extra payment) goes in ', 'Los costos del mes se repiten todos los meses. Un gasto que ocurre una sola vez (como un pago extra) se agrega en '), h('a', { href: '#season', class: 'link', text: L('Seasonal →', 'Temporada →') }), L(' with its month, and then it shows only in that month.', ' con su mes, y entonces aparece solo en ese mes.'))));
    }
    return { el: el, sync: sync };
  }

  function buildSeason() {
    var rows = new Map(), pendingFocus = null;
    var sumBox = h('div', { class: 'strip' }), ideas = h('div', { class: 'ideas' });
    var contIn = h('input', { type: 'number', min: '0', max: '30', step: '0.5', class: 'num', id: 'cont-pct', 'aria-label': L('Cushion for surprises, percent of costs', 'Colchón para imprevistos, porcentaje de los costos') });
    var contInfo = h('p', { class: 'muted small', style: 'margin:8px 0 0' });
    contIn.addEventListener('change', function () { var v = parseFloat(String(contIn.value).replace(',', '.')); if (isNaN(v) || v < 0) v = 0; if (v > 30) v = 30; contIn.value = String(v); save('config/main', { contPct: v / 100 }); toast(L('Saved.', 'Guardado.')); });
    function addLine(name, key, kind) {
      var id = newId('s'); pendingFocus = id;
      save('decisions/' + id, { name: { en: name[0], es: name[1] }, cost: 0, cur: 'COP', type: 'one', status: 'plan', month: key, outcome: 'go', kind: kind, boughtAt: 0 }, 'set');
    }
    function makeRow(id) {
      var P = 'decisions/' + id, f = {};
      f.name = txtField(function (d) { return nm(d.name); }, function (v) { save(P, { name: { en: v, es: v } }); }, 'c-name');
      f.cost = numField(function (d) { return plain(d.cost || 0); }, function (v) { save(P, { cost: v }); }, { cls: 'c-amt', cur: function (d) { return d.cur; } });
      f.cur = selField(CURS, function (d) { return d.cur; }, function (v) { save(P, { cur: v }); });
      f.kind = selField(function () { return [['season', L('Seasonal', 'Temporada')], ['surprise', L('Surprise', 'Imprevisto')]]; }, function (d) { return d.kind || 'season'; }, function (v) { save(P, { kind: v }); });
      f.month = monthField(function (d) { return d.month || thisMonth(); }, function (v) { save(P, { month: v }); });
      f.status = selField(function () { return [['plan', L('To pay', 'Por pagar')], ['bought', L('Paid', 'Pagado')]]; }, function (d) { return d.status === 'bought' ? 'bought' : 'plan'; }, function (v) { save(P, { status: v, boughtAt: v === 'bought' ? Date.now() : 0 }); });
      var cop = h('span', { class: 'ro' }), msg = h('td', { class: 'small c-msg' });
      var td = function (cls, c) { return h('td', { class: cls || '' }, c); };
      var tr = h('tr', null, td('c-del', delBtn(function () { save(P, null, 'delete'); })), td('c-name', f.name.el), td('c-sel', f.kind.el), td('c-mon', f.month.el), td('c-amt', f.cost.el), td('c-cur', f.cur.el), td('c-sel', f.status.el), td('n', cop), msg);
      return {
        tr: tr, f: f, sync: function (d, x) {
          Object.keys(f).forEach(function (k) { f[k].sync(d); });
          cop.textContent = fmt(x.cop);
          msg.textContent = !(d.cost > 0) ? L('Type the amount.', 'Escribe el monto.') : d.status === 'bought' ? L('Paid: already taken out of your cash.', 'Pagado: ya salió de tu efectivo.') : L('Counts in the month it is paid.', 'Cuenta en el mes en que se paga.');
        }
      };
    }
    var heads = ['', L('What', 'Qué'), L('Type', 'Tipo'), L('Month', 'Mes'), L('Amount', 'Monto'), L('Cur.', 'Mon.'), L('Status', 'Estado'), L('In COP', 'En COP'), L('Note', 'Nota')];
    var tb = h('tbody'), empty = h('tr', null, h('td', { colspan: 9, class: 'empty', text: L('Nothing yet. Tap an idea above, or add a line.', 'Nada todavía. Toca una idea de arriba o agrega una línea.') }));
    var tbl = h('table', { class: 'wide', style: 'min-width:1100px' }, h('thead', null, h('tr', null, heads.map(function (t, i) { return h('th', { class: i === 7 ? 'n' : '', text: t }); }))), tb);
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Seasonal and surprise costs', 'Gastos de temporada e imprevistos') }), h('p', { text: L('The costs that are not in the monthly budget: Christmas dinner, school, a car repair. They count in your available cash and in the forecast.', 'Los gastos que no están en el presupuesto mensual: la cena de Navidad, el colegio, un arreglo del carro. Cuentan en tu disponible y en la predicción.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Coming up, month by month', 'Lo que viene, mes a mes') }), sumBox),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Ideas for the coming months', 'Ideas para los próximos meses') }), h('p', { class: 'muted small', style: 'margin:0 0 8px', text: L('Tap one to add it, then type how much it will cost.', 'Toca una para agregarla y escribe cuánto va a costar.') }), ideas),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Cushion for surprises', 'Colchón para imprevistos') }),
        h('div', { class: 'try' }, h('label', { class: 'f', for: 'cont-pct' }, L('Percent of monthly costs', 'Porcentaje de los costos del mes'), contIn)), contInfo),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('My list', 'Mi lista') }),
      h('div', { class: 'bud-bar' }, h('button', { class: 'btn', type: 'button', text: '+ ' + L('Add a line', 'Agregar una línea'), onclick: function () { addLine(['New cost', 'Nuevo gasto'], thisMonth(), 'season'); } }), h('span', { class: 'muted small', text: L('To remove one, use the ✕ at the start of its row (press twice).', 'Para quitar una, usa la ✕ al inicio de su fila (dos veces).') })),
      h('div', { class: 'scroll' }, tbl),
      h('p', { class: 'muted small', text: L('Marking a line “Paid” takes it out of your cash. Do not also log it as spending on the Log page.', 'Marcar una línea como «Pagado» la resta de tu efectivo. No la registres además como gasto en la página Registro.') }));
    return {
      el: el,
      sync: function () {
        var c = state.calc, cfg = state.cfg, list = c.decs.filter(function (x) { return x.d.kind; });
        var ids = new Set(list.map(function (x) { return x.d.id; }));
        rows.forEach(function (r, id) { if (!ids.has(id)) { r.tr.remove(); rows.delete(id); } });
        list.forEach(function (x) { var r = rows.get(x.d.id); if (!r) { r = makeRow(x.d.id); rows.set(x.d.id, r); tb.append(r.tr); } r.sync(x.d, x); });
        if (!list.length) { if (!empty.parentNode) tb.append(empty); } else if (empty.parentNode) empty.remove();
        if (pendingFocus && rows.get(pendingFocus)) { var r2 = rows.get(pendingFocus); pendingFocus = null; var inp = r2.f.cost.el.tagName === 'INPUT' ? r2.f.cost.el : r2.f.cost.el.querySelector('input'); if (inp) { inp.focus(); inp.select(); } }
        // by month
        var by = {}, open = list.filter(function (x) { return x.d.status !== 'bought' && x.d.outcome !== 'drop'; });
        open.forEach(function (x) { var k = x.d.month || thisMonth(); by[k] = (by[k] || 0) + x.cop; });
        var ks = Object.keys(by).sort(), tot = open.reduce(function (a, x) { return a + x.cop; }, 0);
        sumBox.replaceChildren.apply(sumBox, ks.length ? ks.map(function (k) { return h('div', null, h('span', { text: cap(monthLong(k)) }), h('b', { text: fmt(by[k]) })); }).concat([h('div', null, h('span', { text: L('Total still to pay', 'Total por pagar') }), h('b', { text: fmt(tot) }))]) : [h('span', { class: 'muted', text: L('Nothing listed yet.', 'Nada anotado todavía.') })]);
        // ideas for this month and the next three
        var have = new Set(list.map(function (x) { return (x.d.month || '') + '|' + nm(x.d.name).toLowerCase(); })), now = new Date(), out = [];
        for (var i = 0; i < 4; i++) {
          (function (i) {
            var d = new Date(now.getFullYear(), now.getMonth() + i, 1), key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
            var chips = (SEASON_IDEAS[d.getMonth() + 1] || []).filter(function (n) { return !have.has(key + '|' + L(n[0], n[1]).toLowerCase()); }).map(function (n) {
              return h('button', { type: 'button', class: 'idea', text: '+ ' + L(n[0], n[1]), onclick: function () { addLine(n, key, 'season'); } });
            });
            if (chips.length) out.push(h('div', { class: 'idea-m' }, h('b', { text: cap(monthLong(key)) }), h('div', { class: 'idea-row' }, chips)));
          })(i);
        }
        var key0 = thisMonth(), sur = SURPRISE_IDEAS.map(function (n) { return h('button', { type: 'button', class: 'idea sur', text: '+ ' + L(n[0], n[1]), onclick: function () { addLine(n, key0, 'surprise'); } }); });
        out.push(h('div', { class: 'idea-m' }, h('b', { text: L('Surprises (add when they happen, or plan for the risk)', 'Imprevistos (agrégalos cuando pasen, o prevé el riesgo)') }), h('div', { class: 'idea-row' }, sur)));
        ideas.replaceChildren.apply(ideas, out);
        if (document.activeElement !== contIn) contIn.value = String(Math.round((cfg.contPct || 0) * 1000) / 10);
        contInfo.textContent = L('Every month, from next month on, ' + fmt(c.after * (cfg.contPct || 0)) + ' COP is counted as money for surprises. It shows up in the forecast and the 12-month projection, not in today\'s available cash. Set 0 to turn it off.', 'Cada mes, desde el mes que viene, se cuentan ' + fmt(c.after * (cfg.contPct || 0)) + ' COP como plata para sorpresas. Aparece en la predicción y en la proyección a doce meses, no en el disponible de hoy. Pon 0 para quitarlo.');
      }
    };
  }

  /* ---------- LOG ---------- */
  var STOP = { para: 1, por: 1, pague: 1, pago: 1, pagos: 1, pagar: 1, pagado: 1, pagada: 1, pesos: 1, peso: 1, cuenta: 1, cuentas: 1, estos: 1, estas: 1, este: 1, esta: 1, paid: 1, pay: 1, payment: 1, with: 1, from: 1, porque: 1, voy: 1, sigue: 1, the: 1, for: 1, and: 1, del: 1, con: 1, car: 1, pet: 1, new: 1, one: 1, mes: 1, los: 1, las: 1, una: 1, que: 1 };
  function words(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 3 && !STOP[w] && !/^\d+$/.test(w); }); }
  /* ---------- cross-check every expense against the plan ---------- */
  var ALIASES = [
    { t: /super\w*|mercado|\bd1\b|\bara\b|[eé]xito|jumbo|ol[ií]mpica|carulla|plaza|grocer\w*|vaquita/i, items: /comida|food|mercado|grocer/i, not: /mascota|pet|feta|eleni/i },
    { t: /caf[eé]|restaurante|cine\b|salida|almuerzo|helado|coffee|restaurant|movie|\bbar\b/i, items: /salidas|going out|leisure|ocio/i },
    { t: /regalo|gift|present\b/i, items: /regalo|gift/i, decs: /regalo|gift/i },
    { t: /gasolina|tanque|combustible|fuel|gasoline|petrol/i, items: /gasolina|gasoline|fuel|combustible/i }
  ];
  function aliasBoost(text, name, isDec) {
    var b = 0; ALIASES.forEach(function (a) { var re = isDec ? a.decs : a.items; if (re && a.t.test(text) && re.test(name) && !(a.not && a.not.test(name))) b = Math.max(b, 2); }); return b;
  }
  function unassignedRaw(c, arr) {
    if (!c) return [];
    var d = new Date(), st = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), out = [];
    arr.forEach(function (e) {
      if (e.kind === 'income' || e.at < st || e.extra || e.decId) return;
      var rw = e.itemId && c.rows[e.itemId];
      if (rw && (e.kind === 'bill' || rw.base > 0.5)) return;
      out.push(e);
    });
    return out.sort(function (a, b) { return b.at - a.at; });
  }
  // best guess of where a payment belongs: by name/alias, and if two planned purchases fit, the one whose cost equals the payment
  function guessLink(e) {
    var p = parseQuick(e.note || '');
    if (p.dec) return { decId: p.dec, itemId: '', kind: 'spend' };
    if (p.item) return { itemId: p.item, decId: '' };
    var occ = /^(navidad|christmas|xmas|cumpleanos|birthday|diciembre|december|enero|january|ano|nuevo|year|regalo|regalos|gift|gifts)$/;
    var tw = words(e.note || '').filter(function (w) { return !occ.test(w); }), hit = [];
    ((state.calc && state.calc.decs) || []).forEach(function (x) {
      var d = x.d; if (!d || d.status === 'bought' || d.type === 'monthly' || d.outcome === 'drop') return;
      var dw = words(nm(d.name) + ' ' + (d.name && d.name.en || '') + ' ' + (d.name && d.name.es || ''));
      if (tw.some(function (w) { return dw.indexOf(w) >= 0; }) && Math.abs((x.cop || 0) - (e.cop || 0)) < 1) hit.push(d.id);
    });
    if (hit.length === 1) return { decId: hit[0], itemId: '', kind: 'spend' };
    return null;
  }
  function unassigned() {
    var a = state.auto || {};
    return unassignedRaw(state.calc, Array.from(state.log.values())).filter(function (e) { return !a[e.id]; });
  }
  function openLinkPicker(list) {
    if (!list || !list.length || document.querySelector('.link-picker')) return;
    var c = state.calc, rowsEl = [], prev = document.activeElement;
    function opts(sel) {
      sel.append(h('option', { value: '', text: L('Choose where it goes…', 'Elige dónde va…') }), h('option', { value: 'x', text: L('Extra: it was not in the plan', 'Gasto extra: no estaba en el plan') }));
      var g1 = h('optgroup', { label: L('Budget lines', 'Líneas del presupuesto') }), g2 = h('optgroup', { label: L('Planned purchases and seasonal costs', 'Compras planeadas y gastos de temporada') });
      Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (i) { var rw = c.rows[i.id]; if (rw && rw.base > 0.5) g1.append(h('option', { value: 'i:' + i.id, text: nm(i.name) + ' · ' + L('left ', 'quedan ') + fmt(rw.left) })); });
      c.decs.forEach(function (z) { var dd = z.d; if (dd.status === 'bought' || dd.type === 'monthly' || dd.outcome === 'drop') return; g2.append(h('option', { value: 'd:' + dd.id, text: nm(dd.name) + ' · ' + L('left ', 'faltan ') + fmt(Math.max(0, z.cop - (z.paid || 0))) })); });
      sel.append(g1, g2);
    }
    list.forEach(function (e) {
      var sel = h('select', { 'aria-label': e.note || '' }); opts(sel);
      var g = (e.note && guessLink(e)) || {}; var guess = g.decId ? 'd:' + g.decId : (g.itemId ? 'i:' + g.itemId : '');
      sel.value = guess; if (sel.value !== guess) sel.value = '';
      rowsEl.push({ e: e, sel: sel });
    });
    var saveB = h('button', { class: 'btn', type: 'button', text: L('Save', 'Guardar') }), closeB = h('button', { class: 'ghost', type: 'button', text: L('Not now', 'Ahora no') });
    var card = h('div', { class: 'modal link-picker', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lp-title' },
      h('h2', { id: 'lp-title', text: L('Where does each payment go in the plan?', '¿A qué parte del plan va cada pago?') }),
      h('p', { class: 'muted small', style: 'margin:0', text: L('A payment that was already in the plan (groceries, gifts, a purchase) is taken off that part, so it is not counted twice. Choose Extra only if it was not planned.', 'Un pago que ya estaba en el plan (mercado, regalos, una compra) se descuenta de esa parte y no se cuenta dos veces. Elige Extra solo si no estaba planeado.') }),
      rowsEl.map(function (r) { return h('label', { class: 'f' }, h('span', null, h('b', { text: fmt(r.e.cop) }), ' · ' + (r.e.note || '').slice(0, 70)), r.sel); }),
      h('div', { class: 'acts' }, closeB, saveB));
    var bg = h('div', { class: 'modal-bg' }, card);
    function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); }
    function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true); closeB.addEventListener('click', close); bg.addEventListener('click', function (ev) { if (ev.target === bg) close(); });
    saveB.addEventListener('click', function () {
      var n = 0;
      rowsEl.forEach(function (r) {
        var v = r.sel.value; if (!v) return; n++;
        if (v === 'x') save('log/' + r.e.id, { extra: true, itemId: '', decId: '' }, 'update');
        else if (v.slice(0, 2) === 'i:') save('log/' + r.e.id, { extra: false, itemId: v.slice(2), decId: '' }, 'update');
        else save('log/' + r.e.id, { extra: false, itemId: '', decId: v.slice(2), kind: 'spend' }, 'update');
      });
      toast(n ? L('✓ ' + n + ' payment(s) assigned to the plan.', '✓ ' + n + ' pago(s) asignado(s) al plan.') : L('Nothing chosen yet.', 'Todavía no elegiste nada.')); if (n) close();
    });
    document.body.append(bg); setTimeout(function () { var f = rowsEl[0].sel; if (f && f.focus) f.focus(); }, 30);
  }
  function unassignedCard() {
    var u = unassigned(), a = state.auto || {}, na = Object.keys(a).length;
    if (!u.length && !na) return null;
    var box = h('div', { class: 'card', style: 'margin:12px 0;border-left:4px solid ' + (u.length ? 'var(--accent,#C4492A)' : '#7aa874') });
    if (u.length) {
      var tot = 0; u.forEach(function (e) { tot += e.cop || 0; });
      var b = h('button', { class: 'btn', type: 'button', text: L('Move them to a line →', 'Moverlos a una línea →') }); b.addEventListener('click', function () { openLinkPicker(u); });
      box.append(h('p', { style: 'margin:0 0 8px', text: L(u.length + ' payment(s) (' + fmt(tot) + ') do not match anything in the plan, so they count as extra spending. If one belongs to a budget line, you can move it.', u.length + ' pago(s) (' + fmt(tot) + ') no coinciden con nada del plan, por eso cuentan como gasto extra. Si alguno es de una línea del presupuesto, puedes moverlo.') }), b);
    }
    if (na) {
      var all = []; state.log.forEach(function (e) { if (a[e.id]) all.push(e); });
      var b2 = h('button', { class: 'btn sec', type: 'button', text: L('Review where they went', 'Revisar a dónde fueron') }); b2.addEventListener('click', function () { openLinkPicker(all.sort(function (x, y) { return y.at - x.at; })); });
      box.append(h('p', { style: 'margin:' + (u.length ? '12px' : '0') + ' 0 8px', text: L('✓ ' + na + ' payment(s) were matched to the plan automatically and are counted inside their budget line or planned purchase.', '✓ ' + na + ' pago(s) se cruzaron solos con el plan y se cuentan dentro de su línea del presupuesto o compra planeada.') }), b2);
    }
    return box;
  }
  function parseQuick(text) {
    var out = { kind: 'spend', amt: '', cur: 'COP', note: text.trim(), item: '', dec: '' };
    var m = text.match(/(\d[\d.,]*)\s*(k|mil|m|millones|millon|mm)?\b/i);
    if (m) { var v = BL.parseAmt(m[1] + (m[2] || '')); if (v && !isNaN(v)) out.amt = String(v); }
    if (/\b(usd|dollars?|dolares|dólares)\b/i.test(text)) out.cur = 'USD'; else if (/\b(eur|euros?)\b|€/i.test(text)) out.cur = 'EUR';
    var tw = words(text), best = 0, second = 0, bestId = '', decBest = 0, decSecond = 0, decId = '';
    state.items.forEach(function (it) {
      var iw = words(nm(it.name) + ' ' + (it.name && it.name.en || '') + ' ' + (it.name && it.name.es || '')), sc = 0;
      tw.forEach(function (w) { if (iw.indexOf(w) >= 0) sc++; });
      sc += aliasBoost(text, nm(it.name) + ' ' + (it.name && it.name.en || '') + ' ' + (it.name && it.name.es || ''), false);
      if (sc > 0 && state.calc && state.calc.rows && state.calc.rows[it.id] && state.calc.rows[it.id].base > 0.5) sc += 0.5; // tie-break: a line that really has budget wins over an empty one
      if (sc > best) { second = best; best = sc; bestId = it.id; } else if (sc > second) second = sc;
    });
    // planned purchases (sofa, watch...) are not budget lines: if the text fits one of them as well or better, do not force a budget line
    state.decs.forEach(function (d) {
      var dw = words(nm(d.name) + ' ' + (d.name && d.name.en || '') + ' ' + (d.name && d.name.es || '')), sc = 0;
      tw.forEach(function (w) { if (dw.indexOf(w) >= 0) sc++; });
      sc += aliasBoost(text, nm(d.name) + ' ' + (d.name && d.name.en || '') + ' ' + (d.name && d.name.es || ''), true);
      if (sc > decBest) { decSecond = decBest; decBest = sc; decId = (d.status !== 'bought' && d.type !== 'monthly' && d.outcome !== 'drop') ? d.id : ''; } else if (sc > decSecond) decSecond = sc;
    });
    if (decId && decBest >= 1 && decBest > decSecond && decBest > best) out.dec = decId;
    // only a clear, unique match counts; long notes need two shared words; a tie or a better planned-purchase match means no line
    if (best >= 1 && best > second && best > decBest && (tw.length <= 6 || best >= 2)) out.item = bestId;
    // the verb decides: "pagué / paid / gasté / compré" is always an expense; "recibí / me pagaron / cobré / llegó la comisión" is income
    var END = '(?![a-záéíóúñ])', payRe = new RegExp('(^|[^a-záéíóúñ])(pagu[eé]|pagamos|pagu[eé]mos|pagado|pagada|gast[eé]|gastamos|compr[eé]|compramos|abon[eé]|abonamos|transfer[ií]|cancel[eé]|i paid|we paid|paid|spent|bought|purchased)' + END, 'i'),
      recvRe = new RegExp('(^|[^a-záéíóúñ])(recib[ií]|recibio|recibió|recibimos|cobr[eé]|cobramos|me pagaron|nos pagaron|me pag[oó]|nos pag[oó]|me consignaron|me depositaron|received|got paid|was paid)' + END, 'i'),
      nounRe = /(^|[^a-záéíóúñ])(income|commission|salary|deposit|ingreso|ingresos|comisi[oó]n|comision|salario|lleg[oó]|llego|arrived)(?![a-záéíóúñ])/i;
    var pPay = text.search(payRe), pRecv = text.search(recvRe), isIncome;
    if (pPay >= 0 && (pRecv < 0 || pPay < pRecv)) isIncome = false; else if (pRecv >= 0) isIncome = true; else isIncome = pPay < 0 && nounRe.test(text);
    if (isIncome) { out.kind = 'income'; out.item = ''; out.dec = ''; }
    else if (out.item) out.kind = 'bill';
    return out;
  }
  function buildLog() {
    var q = h('input', { type: 'text', id: 'q', placeholder: L('e.g. paid EPM 650k · commission arrived 3000 usd · groceries 180000', 'p. ej. pagué EPM 650k · llegó comisión 3000 usd · mercado 180000') });
    var fill = h('button', { class: 'btn sec', type: 'button', text: L('Fill the form', 'Llenar el formulario') });
    var mic = h('button', { class: 'ghost mic', type: 'button', 'aria-pressed': 'false', hidden: true, text: '🎙 ' + L('Speak', 'Hablar') });
    var kind = h('select', { id: 'l-kind' }, h('option', { value: 'bill', text: L('Bill paid', 'Cuenta pagada') }), h('option', { value: 'spend', text: L('Other spending', 'Otro gasto') }), h('option', { value: 'income', text: L('Income received', 'Ingreso recibido') }));
    var amt = h('input', { type: 'text', id: 'l-amt', inputmode: 'decimal', class: 'num' });
    var amtHint = h('span', { class: 'hint-cop' });
    var cur = h('select', { id: 'l-cur' }, CURS().map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    var note = h('input', { type: 'text', id: 'l-note' });
    var item = h('select', { id: 'l-item' }, h('option', { value: '', text: L('(no budget line)', '(sin línea del presupuesto)') }));
    var date = h('input', { type: 'date', id: 'l-date' });
    var decSel = h('select', { id: 'l-dec' }, h('option', { value: '', text: L('(none)', '(ninguna)') }));
    var decSig = '';
    function decOpts() { return Array.from(state.decs.values()).filter(function (d) { return d.status !== 'bought' && d.type !== 'monthly' && d.outcome !== 'drop'; }).sort(function (a, b) { return (a.month || '').localeCompare(b.month || ''); }); }
    var saveBtn = h('button', { class: 'btn', type: 'button', text: L('Save entry', 'Guardar registro') });
    var strip = h('div', { class: 'strip' }), list = h('div', { class: 'list' }), limBox = h('div'), unBox = h('div');
    var itemSig = '';
    function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function hintLog() { var r = convertInput(amt.value, cur.value === 'COP' ? 'COP' : 'COP'); var q2 = convertInput(amt.value + ' ' + cur.value, 'COP').v; amtHint.textContent = (cur.value !== 'COP' && typeof q2 === 'number' && !isNaN(q2) && q2) ? '≈ ' + fmt(q2) + ' COP' : ''; }
    function pull() { hintLog(); eph.q = q.value; eph.lKind = kind.value; eph.lAmt = amt.value; eph.lCur = cur.value; eph.lNote = note.value; eph.lItem = item.value; eph.lDate = date.value; }
    [q, kind, amt, cur, note, item, date].forEach(function (x) { x.addEventListener('input', pull); x.addEventListener('change', pull); });
    function doFill() {
      var p = parseQuick(q.value); kind.value = p.kind; amt.value = p.amt; cur.value = p.cur; note.value = p.note; item.value = p.item; decSel.value = p.dec || ''; if (decSel.value !== (p.dec || '')) decSel.value = ''; pull();
      if (!p.amt) toast(L('I could not find an amount. Type it in the form.', 'No encontré un monto. Escríbelo en el formulario.'));
    }
    fill.addEventListener('click', doFill); q.addEventListener('keydown', function (e) { if (e.key === 'Enter') doFill(); });
    saveBtn.addEventListener('click', function () {
      var cv = convertInput(amt.value, cur.value), v = cv.v; if (cv.note) toast(cv.note);
      if (v === null || isNaN(v) || v <= 0) { toast(L('Type an amount first.', 'Escribe primero un monto.')); return; }
      var c = state.calc, f = kind.value === 'income' ? BL.incFactor(cur.value, c.r) : BL.costFactor(cur.value, c.r);
      var ds = date.value || today(), at = ds === today() ? Date.now() : new Date(ds + 'T12:00:00').getTime();
      var iid = item.value || '', did = decSel.value || '';
      if (!did && !iid && kind.value !== 'income' && note.value.trim()) { var md = parseQuick(note.value); if (md.dec) did = md.dec; else if (md.item) iid = md.item; }
      if (did) iid = '';
      var kd = did && kind.value === 'bill' ? 'spend' : kind.value;
      if (kind.value === 'bill' && !iid && !did && note.value.trim()) { var mt = parseQuick(note.value); if (mt.item) iid = mt.item; }
      if (kd === 'spend' && !did && !limitGate(v * f)) return;
      var eid = newId('e'), pickE = (kd !== 'income' && !iid && !did) ? { id: eid, at: at, kind: kd, cop: v * f, note: note.value.trim() } : null;
      save('log/' + eid, { at: at, kind: kd, amount: v, cur: cur.value, cop: v * f, note: note.value.trim(), itemId: iid, decId: did }, 'set');
      if (pickE && !guessLink(pickE)) setTimeout(function () { toast(L('Counted as extra spending: it does not match anything in the plan. You can change it with ✎ in the Log.', 'Se contó como gasto extra: no coincide con nada del plan. Puedes cambiarlo con ✎ en el Registro.'), 5000); }, 400);
      if (kd === 'spend' && !did) limitAfter(v * f);
      var dx = did && c.decs.filter(function (z) { return z.d.id === did; })[0];
      if (dx) { var dl0 = Math.max(0, dx.cop - v * f); toast(dl0 <= 0.5 ? L('✓ Paid: ', '✓ Pagada: ') + nm(dx.d.name) : nm(dx.d.name) + L(': still to pay ', ': falta por pagar ') + fmt(dl0)); }
      if ((kind.value === 'bill' || kd === 'spend') && iid && state.items.get(iid)) {
        var rw0 = c.rows[iid], left0 = rw0 ? Math.max(0, rw0.left - v * f) : 0, nm0 = nm(state.items.get(iid).name);
        toast(left0 <= 0.5 ? L('✓ Paid: ', '✓ Pagada: ') + nm0 : nm0 + L(': still to pay ', ': falta por pagar ') + fmt(left0));
      }
      q.value = amt.value = note.value = ''; item.value = ''; decSel.value = ''; pull();
    });
    function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function openEdit(e) {
      var eKind = h('select', { id: 'e-kind' }, h('option', { value: 'bill', text: L('Bill paid', 'Cuenta pagada') }), h('option', { value: 'spend', text: L('Other spending', 'Otro gasto') }), h('option', { value: 'income', text: L('Income received', 'Ingreso recibido') }));
      var eAmt = h('input', { type: 'text', id: 'e-amt', inputmode: 'decimal', class: 'num', value: plain(e.amount != null ? e.amount : e.cop) });
      var eCur = h('select', { id: 'e-cur' }, CURS().map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
      var eDate = h('input', { type: 'date', id: 'e-date', value: ymd(e.at) });
      var eNote = h('input', { type: 'text', id: 'e-note', value: e.note || '' });
      var eItem = h('select', { id: 'e-item' }, h('option', { value: '', text: L('(no budget line)', '(sin línea del presupuesto)') }));
      Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (i) { eItem.append(h('option', { value: i.id, text: nm(i.name) })); });
      eKind.value = e.kind || 'spend'; eCur.value = e.cur || 'COP'; eItem.value = (e.itemId && state.items.get(e.itemId)) ? e.itemId : '';
      var eDec = h('select', { id: 'e-dec' }, h('option', { value: '', text: L('(none)', '(ninguna)') }));
      decOpts().forEach(function (d) { eDec.append(h('option', { value: d.id, text: nm(d.name) + (d.month ? ' · ' + d.month : '') })); });
      eDec.value = (e.decId && state.decs.get(e.decId)) ? e.decId : ''; if (eDec.value !== (e.decId || '') && e.decId) eDec.value = '';
      var hint = h('small', { class: 'muted' });
      function hnt() { var q2 = convertInput(eAmt.value + ' ' + eCur.value, 'COP').v; hint.textContent = (eCur.value !== 'COP' && typeof q2 === 'number' && !isNaN(q2) && q2) ? '≈ ' + fmt(q2) + ' COP' : ''; }
      eAmt.addEventListener('input', hnt); eCur.addEventListener('change', hnt); hnt();
      var saveB = h('button', { class: 'btn', type: 'button', text: L('Save changes', 'Guardar cambios') }), closeB = h('button', { class: 'ghost', type: 'button', text: L('Cancel', 'Cancelar') });
      var card = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'edit-title' },
        h('h2', { id: 'edit-title', text: L('Edit entry', 'Editar registro') }),
        h('p', { class: 'muted small', style: 'margin:0', text: L('Fix what the microphone got wrong. The Dashboard updates when you save.', 'Corrige lo que el micrófono entendió mal. El Panel se actualiza al guardar.') }),
        h('label', { class: 'f', for: 'e-kind' }, L('Type', 'Tipo'), eKind),
        h('div', { class: 'row' }, h('label', { class: 'f', for: 'e-amt' }, L('Amount', 'Monto'), eAmt, hint), h('label', { class: 'f', for: 'e-cur' }, L('Currency', 'Moneda'), eCur)),
        h('label', { class: 'f', for: 'e-date' }, L('Date', 'Fecha'), eDate),
        h('label', { class: 'f', for: 'e-note' }, L('Note', 'Nota'), eNote),
        h('label', { class: 'f', for: 'e-item' }, L('Budget line (bills, or spending that belongs to a line)', 'Línea del presupuesto (cuentas, o un gasto que es de una línea)'), eItem),
        h('label', { class: 'f', for: 'e-dec' }, L('Or: planned purchase this pays', 'O: compra planeada que paga'), eDec),
        h('div', { class: 'acts' }, closeB, saveB));
      var bg = h('div', { class: 'modal-bg' }, card), prev = document.activeElement;
      function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); }
      function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
      document.addEventListener('keydown', onKey, true);
      closeB.addEventListener('click', close); bg.addEventListener('click', function (ev) { if (ev.target === bg) close(); });
      saveB.addEventListener('click', function () {
        var cv = convertInput(eAmt.value, eCur.value), v = cv.v;
        if (v === null || isNaN(v) || v <= 0) { toast(L('Type an amount first.', 'Escribe primero un monto.')); return; }
        var c = state.calc, f = eKind.value === 'income' ? BL.incFactor(eCur.value, c.r) : BL.costFactor(eCur.value, c.r);
        var ds = eDate.value || ymd(e.at), at = ds === ymd(e.at) ? e.at : (ds === today() ? Date.now() : new Date(ds + 'T12:00:00').getTime());
        var iid = eItem.value || '', did = eKind.value === 'income' ? '' : (eDec.value || '');
        if (did) iid = '';
        var kd = did && eKind.value === 'bill' ? 'spend' : eKind.value;
        if (eKind.value === 'bill' && !iid && !did && eNote.value.trim()) { var mt = parseQuick(eNote.value); if (mt.item) iid = mt.item; }
        if (eKind.value !== 'bill') iid = eItem.value || '';
        if (kd === 'spend' && !did && !limitGate(v * f, e.id)) return;
        save('log/' + e.id, { at: at, kind: kd, amount: v, cur: eCur.value, cop: v * f, note: eNote.value.trim(), itemId: iid, decId: did }, 'update');
        toast(L('✓ Entry updated.', '✓ Registro actualizado.')); if (kd === 'spend' && !did) limitAfter(v * f, e.id); close();
      });
      document.body.append(bg); setTimeout(function () { eAmt.focus(); eAmt.select(); }, 30);
    }
    el = h('section', null,
      unBox,
      h('div', { class: 'page-title' }, h('h1', { text: L('Log', 'Registro') }), h('p', { text: L('Write what happened in one line. The cash on the Dashboard follows.', 'Escribe lo que pasó en una línea. El efectivo del Panel lo sigue.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Quick entry', 'Registro rápido') }),
        h('div', { class: 'quick' }, q, fill, mic),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('label', { class: 'f', for: 'l-kind' }, L('Type', 'Tipo'), kind), h('label', { class: 'f', for: 'l-amt' }, L('Amount', 'Monto'), amt, amtHint), h('label', { class: 'f', for: 'l-cur' }, L('Currency', 'Moneda'), cur),
          h('label', { class: 'f', for: 'l-date' }, L('Date', 'Fecha'), date)),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('label', { class: 'f', for: 'l-note' }, L('Note', 'Nota'), note), h('label', { class: 'f', for: 'l-item' }, L('Budget line (bills, or spending that belongs to a line)', 'Línea del presupuesto (cuentas, o un gasto que es de una línea)'), item)),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('label', { class: 'f', for: 'l-dec' }, L('Or: planned purchase this pays (sofa, watch…)', 'O: compra planeada que paga (sofá, reloj…)'), decSel)),
        h('div', { style: 'margin-top:12px' }, limBox, saveBtn)),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Since you last set the cash', 'Desde que fijaste el efectivo') }), strip),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('Entries', 'Registros') }),
      h('div', { class: 'card' }, list));
    q.value = eph.q; amt.value = eph.lAmt; cur.value = eph.lCur; note.value = eph.lNote; kind.value = eph.lKind; date.value = eph.lDate || today();
    // dictation (browser speech recognition, where available)
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      mic.hidden = false;
      var rec = new SR(); rec.interimResults = false; rec.maxAlternatives = 1;
      rec.onresult = function (e) { var t = e.results[0][0].transcript; q.value = (q.value ? q.value + ' ' : '') + t; pull(); doFill(); };
      rec.onstart = function () { mic.setAttribute('aria-pressed', 'true'); };
      rec.onend = function () { mic.setAttribute('aria-pressed', 'false'); };
      rec.onerror = function () { mic.setAttribute('aria-pressed', 'false'); toast(L('Microphone not available.', 'Micrófono no disponible.')); };
      mic.addEventListener('click', function () { try { if (mic.getAttribute('aria-pressed') === 'true') rec.stop(); else { rec.lang = lang() === 'es' ? 'es-CO' : 'en-US'; rec.start(); } } catch (e) { } });
    }
    return {
      el: el,
      sync: function () {
        var c = state.calc, cfg = state.cfg;
        var sig = Array.from(state.items.values()).map(function (i) { return i.id + nm(i.name); }).join('|');
        if (sig !== itemSig) {
          itemSig = sig; var keep = item.value;
          item.replaceChildren(h('option', { value: '', text: L('(no budget line)', '(sin línea del presupuesto)') }));
          Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (i) { item.append(h('option', { value: i.id, text: nm(i.name) })); });
          item.value = keep || eph.lItem || '';
        }
        var dsig = decOpts().map(function (d) { return d.id + nm(d.name) + (d.month || ''); }).join('|');
        if (dsig !== decSig) { decSig = dsig; var keepD = decSel.value; decSel.replaceChildren(h('option', { value: '', text: L('(none)', '(ninguna)') })); decOpts().forEach(function (d) { decSel.append(h('option', { value: d.id, text: nm(d.name) + (d.month ? ' · ' + d.month : '') })); }); decSel.value = keepD || ''; }
        var s = function (l, v) { return h('div', null, h('span', { text: l }), h('b', { text: v })); };
        var entries = Array.from(state.log.values()).sort(function (a, b) { return b.at - a.at; });
        var since = entries.filter(function (e) { return e.at >= (cfg.cashAt || 0); });
        var inc = 0, out = 0; since.forEach(function (e) { if (e.kind === 'income') inc += e.cop; else out += e.cop; });
        limBox.replaceChildren(); var lc0 = limitCard(); if (lc0) limBox.append(lc0);
        unBox.replaceChildren(); var uc0 = unassignedCard(); if (uc0) unBox.append(uc0);
        strip.replaceChildren(s(L('Cash today', 'Efectivo hoy'), fmt(c.cash)), s(L('Cash when last set', 'Efectivo al fijarlo'), fmt(cfg.cashBase || 0)), s(L('Income logged since', 'Ingresos registrados desde'), '+' + fmt(inc)), s(L('Spent since', 'Gastado desde'), '−' + fmt(out)), s(L('Bills paid this month', 'Cuentas pagadas este mes'), fmt(c.billsPaid)));
        list.replaceChildren();
        if (!entries.length) list.append(h('div', { class: 'empty', text: L('No entries yet.', 'Sin registros aún.') }));
        entries.slice(0, 120).forEach(function (e) {
          var it = e.itemId && state.items.get(e.itemId), dcx = e.decId && state.decs.get(e.decId), d = new Date(e.at);
          var k = e.kind === 'income' ? ['good', L('Income', 'Ingreso')] : e.kind === 'bill' ? ['warn', L('Bill', 'Cuenta')] : ['mute', L('Spending', 'Gasto')];
          if (dcx) k = ['good', L('Planned', 'Planeado')];
          var edB = h('button', { class: 'ghost', type: 'button', title: L('Edit', 'Editar'), 'aria-label': L('Edit entry', 'Editar registro'), text: '✎', style: 'padding:2px 8px;margin-right:4px' });
          edB.addEventListener('click', function () { openEdit(e); });
          list.append(h('div', { class: 'li' },
            h('div', null, h('span', { class: 'chip ' + k[0], text: k[1] }), ' ', h('span', { text: (e.note || '') + (it ? ' · ' + nm(it.name) : '') + (dcx ? ' · ' + nm(dcx.name) : '') }), h('div', { class: 'muted small', text: d.toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US') + (e.cur !== 'COP' ? ' · ' + fmt(e.amount) + ' ' + e.cur : '') })),
            h('div', { class: 'r' }, (e.kind === 'income' ? '+' : '−') + fmt(e.cop) + ' ', edB, delBtn(function () { save('log/' + e.id, null, 'delete'); }))));
        });
      }
    };
  }
  var el;

  /* ---------- SETUP ---------- */
  function buildSetup() {
    var fields = [];
    function lab(text, f, hint) { return h('label', { class: 'f' }, text, f.el, hint ? h('span', { class: 'hint', text: hint }) : null); }
    function cfgNum(key, o) { o = o || {}; if (!o.noconv) o.pick = true; var f = numField(function () { return plain(state.cfg[key] || 0); }, function (v) { state.cfg[key] = v; save('config/main', (function () { var p = {}; p[key] = v; return p; })()); }, o); fields.push(f); return f; }
    function cfgPct(key) { var f = numField(function () { return plain((state.cfg[key] || 0) * 100); }, function (v) { state.cfg[key] = v / 100; save('config/main', (function () { var p = {}; p[key] = v / 100; return p; })()); }, { noconv: true }); fields.push(f); return f; }
    var limMode = h('select', { id: 'lim-mode' }, h('option', { value: 'warn', text: L('Warn me', 'Avisarme') }), h('option', { value: 'block', text: L('Block new spending', 'Bloquear gastos nuevos') }));
    limMode.addEventListener('change', function () { state.cfg.limitMode = limMode.value; save('config/main', { limitMode: limMode.value }); });
    fields.push({ sync: function () { if (document.activeElement !== limMode) limMode.value = state.cfg.limitMode === 'block' ? 'block' : 'warn'; } });
    var pkStart = h('input', { type: 'month', id: 'pk-start' });
    pkStart.addEventListener('change', function () { if (!/^\d{4}-\d{2}$/.test(pkStart.value)) return; state.cfg.pocketStart = pkStart.value; save('config/main', { pocketStart: pkStart.value }); });
    fields.push({ sync: function () { if (document.activeElement !== pkStart) pkStart.value = state.cfg.pocketStart || thisMonth(); } });
    var cashNow = h('span', { class: 'mono' });
    var rateBox = h('div', { class: 'ratebox' }), rateTxt = h('div', { class: 'rate-vals' }), rateMeta = h('p', { class: 'muted small', style: 'margin:6px 0 0' });
    var rateBtn = h('button', { class: 'btn sec small', type: 'button', text: L('Refresh now', 'Actualizar ahora'), onclick: function () { loadRates(true); } });
    rateBox.append(rateTxt, rateMeta, h('div', { style: 'margin-top:8px' }, rateBtn));
    function syncRates() {
      var cfg = state.cfg, r = state.rates, st = state.ratesState;
      rateTxt.replaceChildren(h('div', null, h('span', { class: 'muted small', text: 'USD / COP' }), h('b', { class: 'mono', text: ' ' + fmt(cfg.usd) })), h('div', null, h('span', { class: 'muted small', text: 'EUR / COP' }), h('b', { class: 'mono', text: ' ' + fmt(cfg.eur) })));
      rateMeta.textContent = st === 'loading' ? L('Fetching the live rate…', 'Buscando la tasa en vivo…')
        : r ? L('Live rate, read from the web when you opened the app (' + r.src + '). Updated by the source on ' + new Date(r.at).toLocaleDateString() + '. You cannot edit it.', 'Tasa en vivo, leída de internet al abrir la app (' + r.src + '). La fuente la actualizó el ' + new Date(r.at).toLocaleDateString() + '. No se puede editar.')
        : L('Could not reach the rate service. Showing the last saved rate. It tries again every time you open the app.', 'No se pudo consultar la tasa. Muestro la última guardada. Se vuelve a intentar cada vez que abres la app.');
    }
    var cashIn = h('input', { type: 'text', inputmode: 'decimal', class: 'num', id: 'cash-in', placeholder: '5000000 · 5M · 1200' });
    var cashCur = h('select', { class: 'cursel', id: 'cash-cur', 'aria-label': L('Currency', 'Moneda') }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); }));
    var cashHint = h('span', { class: 'hint-cop' });
    var cashUpd = function () { var r = convertInput(cashIn.value + ' ' + cashCur.value, 'COP'); cashHint.textContent = (cashCur.value !== 'COP' && typeof r.v === 'number' && !isNaN(r.v) && r.v) ? '≈ ' + fmt(r.v) + ' COP' : ''; };
    cashIn.addEventListener('input', cashUpd); cashCur.addEventListener('change', cashUpd);
    var cashBtn = h('button', { class: 'btn', type: 'button', text: L('Set cash to this', 'Fijar el efectivo en esto') });
    cashBtn.addEventListener('click', function () {
      var cr = convertInput(cashIn.value + ' ' + cashCur.value, 'COP'), v = cr.v; if (cr.note) toast(cr.note); if (v === null || isNaN(v)) { toast(L('Type the amount you have in all accounts.', 'Escribe lo que tienes en todas las cuentas.')); return; }
      save('config/main', { cashBase: v, cashAt: Date.now() }); cashIn.value = ''; cashCur.value = 'COP'; cashHint.textContent = ''; toast(L('Cash updated. Entries from now on adjust it.', 'Efectivo actualizado. Los registros desde ahora lo ajustan.'));
    });
    var lvl = { el: h('div', { class: 'seg' }) }, useBuf = { el: h('div', { class: 'seg' }) };
    function segFor(box, opts, get, set) {
      var btns = opts.map(function (o) { var b = h('button', { type: 'button', 'aria-pressed': 'false', text: o[1] }); b.addEventListener('click', function () { set(o[0]); }); box.append(b); return [o[0], b]; });
      return { el: box, sync: function () { var g = get(); btns.forEach(function (b) { b[1].setAttribute('aria-pressed', String(b[0] === g)); }); } };
    }
    var lvlSeg = segFor(lvl.el, [['low', levelName('low')], ['mid', levelName('mid')], ['high', levelName('high')]], function () { return state.cfg.level; }, function (v) { state.cfg.level = v; save('config/main', { level: v }); });
    var bufSeg = segFor(useBuf.el, [[true, L('On', 'Sí')], [false, L('Off', 'No')]], function () { return !!state.cfg.useBuffer; }, function (v) { state.cfg.useBuffer = v; save('config/main', { useBuffer: v }); });
    var scSel = selField(function () { return state.cfg.scenarios.map(function (s, i) { return [String(i), nm(s.name)]; }); }, function () { return String(state.cfg.scenario | 0); }, function (v) { state.cfg.scenario = +v; save('config/main', { scenario: +v }); });
    var tierF = TIERS.map(function (t) {
      var f = numField(function () { return plain(((state.cfg.tierCut || {})[t] || 0) * 100); }, function (v) { state.cfg.tierCut[t] = v / 100; var p = { tierCut: clone(state.cfg.tierCut) }; save('config/main', p); }, { noconv: true });
      fields.push(f); return [t, f];
    });
    var incBox = h('div'), scBox = h('div'), incSig = '', scSig = '';
    function arrRow(key, idx, cols) {
      var f = [], tr = h('tr');
      cols.forEach(function (c) {
        var fld = c.kind === 'txt' ? txtField(function () { return nm(state.cfg[key][idx] && state.cfg[key][idx][c.k]); }, function (v) { var a = clone(state.cfg[key]); a[idx][c.k] = { en: v, es: v }; state.cfg[key] = a; save('config/main', (function () { var p = {}; p[key] = a; return p; })()); })
          : c.kind === 'cur' ? selField(CURS, function () { return state.cfg[key][idx] && state.cfg[key][idx][c.k]; }, function (v) { var a = clone(state.cfg[key]); a[idx][c.k] = v; state.cfg[key] = a; save('config/main', (function () { var p = {}; p[key] = a; return p; })()); })
            : numField(function () { var x = state.cfg[key][idx]; return plain((x ? x[c.k] || 0 : 0) * (c.pct || 1)); }, function (v) { var a = clone(state.cfg[key]); a[idx][c.k] = v / (c.pct || 1); state.cfg[key] = a; save('config/main', (function () { var p = {}; p[key] = a; return p; })()); }, c.k === 'amt' ? { cur: function () { var x = state.cfg[key][idx]; return x && x.cur; } } : c.k === 'avg' ? { cur: 'USD' } : { noconv: true });
        f.push(fld); tr.append(h('td', null, fld.el));
      });
      return { tr: tr, f: f };
    }
    var incRows = [], scRows = [];
    function rebuildArr(box, key, cols, heads, store, addFn) {
      var tb = h('tbody'); store.length = 0;
      state.cfg[key].forEach(function (x, i) { var r = arrRow(key, i, cols); store.push(r); tb.append(r.tr); r.tr.append(h('td', { class: 'c-del' }, delBtn(function () { var a = clone(state.cfg[key]); a.splice(i, 1); state.cfg[key] = a; var p = {}; p[key] = a; save('config/main', p); }))); });
      box.replaceChildren(h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, heads.map(function (t) { return h('th', { text: t }); }).concat([h('th')]))), tb)),
        h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn sec small', type: 'button', text: '+ ' + L('Add', 'Agregar'), onclick: addFn })));
    }
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Setup', 'Ajustes') }), h('p', { text: L('The few numbers that drive everything. Changes save as you go.', 'Los pocos números que mueven todo. Los cambios se guardan solos.') })),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('h2', { text: L('Money today', 'Dinero hoy') }),
          h('div', { class: 'form' },
            h('div', null, h('span', { class: 'muted small', text: L('Cash now (all accounts): ', 'Efectivo ahora (todas las cuentas): ') }), cashNow),
            h('div', { class: 'row' }, h('label', { class: 'f', for: 'cash-in' }, L('Type what you have today', 'Escribe lo que tienes hoy'), h('div', { class: 'pick' }, h('div', { class: 'pick-row' }, cashIn, cashCur), cashHint)), cashBtn),
            h('div', { class: 'row' }, lab(L('Income CONFIRMED still to arrive this month (COP)', 'Ingreso CONFIRMADO que aún llega este mes (COP)'), cfgNum('confirmed'), L('Only money that is certain.', 'Solo dinero seguro.')),
              lab(L('Bills already paid before you started logging (COP)', 'Cuentas ya pagadas antes de empezar a registrar (COP)'), cfgNum('billsPaid'), L('Logged bills are added automatically.', 'Las cuentas registradas se suman solas.'))),
            lab(L('Family savings each month (COP)', 'Ahorro familiar cada mes (COP)'), cfgNum('reserve'), L('Leaves the month on day 1 and goes into the family savings pocket. Never counted as spendable.', 'Sale del mes el día 1 y entra al bolsillo de ahorro familiar. Nunca se cuenta como gastable.')),
            lab(L('Day of the month the confirmed income arrives (1-31)', 'Día del mes en que llega el ingreso confirmado (1-31)'), cfgNum('incomeDay', { noconv: true }), L('Bills with a pay day before this day come out of the money you have today. Bills on or after this day are paid with that income. Set each line\'s pay day on the Budget tab. 0 = not set.', 'Las cuentas con día de pago antes de este día salen de la plata que tienes hoy. Las de este día en adelante se pagan con ese ingreso. El día de pago de cada línea se pone en la pestaña Presupuesto. 0 = sin definir.')),
            h('div', { class: 'row' }, lab(L('Monthly spending limit (COP, 0 = off)', 'Límite de gasto del mes (COP, 0 = apagado)'), cfgNum('spendLimit'), L('Counts only "Other spending" (outside the budget lines and not a planned purchase).', 'Cuenta solo "Otro gasto" (fuera de las líneas del presupuesto y que no sea compra planeada).')),
              lab(L('When the limit is reached', 'Cuando llegue al límite'), { el: limMode }, L('Warn: shows a warning. Block: refuses new spending.', 'Avisar: muestra una advertencia. Bloquear: no deja registrar más gastos.'))),
            h('div', { class: 'row' }, lab(L('Family savings pocket: balance before this month (COP)', 'Bolsillo de ahorro familiar: saldo antes de este mes (COP)'), cfgNum('pocketBase'), L('What was already saved. Use 0 if it starts empty.', 'Lo que ya estaba ahorrado. Pon 0 si empieza vacío.')),
              lab(L('Counting from (month)', 'Contando desde (mes)'), { el: pkStart }, L('The first month that put money into the pocket.', 'El primer mes que puso plata en el bolsillo.'))))),
        h('div', { class: 'card' }, h('h2', { text: L('The rule and the plan', 'La regla y el plan') }),
          h('div', { class: 'form' },
            lab(L('Month-end cash must be at least … × the cost', 'El efectivo a fin de mes debe ser al menos … × el costo'), cfgNum('mult', { noconv: true })),
            h('label', { class: 'f' }, L('Income scenario to plan with', 'Escenario de ingresos para planear'), scSel.el),
            h('div', null, h('div', { class: 'muted small', style: 'margin-bottom:4px', text: L('Cost level for lines with a range (EPM, gasoline, food)', 'Nivel de costo para líneas con rango (EPM, gasolina, comida)') }), lvl.el)))),
      h('div', { class: 'grid g2', style: 'margin-top:14px' },
        h('div', { class: 'card' }, h('h2', { text: L('Exchange rates', 'Tasas de cambio') }),
          h('div', { class: 'form' },
            rateBox,
            h('div', { class: 'row' }, lab(L('Share of what is left that goes to the emergency account %', 'Parte de lo que sobra que va a la cuenta de emergencias %'), cfgPct('emergPct'), L('Set aside every month in a separate account.', 'Se aparta cada mes en una cuenta aparte.'))),
            h('div', { class: 'row' }, lab(L('Safety margin %', 'Margen de seguridad %'), cfgPct('buffer'), L('Income at rate minus, costs at rate plus.', 'Ingresos a tasa menos, costos a tasa más.')), h('div', null, h('div', { class: 'muted small', style: 'margin-bottom:4px', text: L('Use the margin', 'Usar el margen') }), useBuf.el)))),
        h('div', { class: 'card' }, h('h2', { text: L('Default cut % by tier', '% de recorte por nivel') }),
          h('div', { class: 'row' }, tierF.map(function (t) { return lab(tierName(t[0]), t[1]); })))),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Fixed income (per month)', 'Ingreso fijo (por mes)') }), incBox),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Commission scenarios', 'Escenarios de comisión') }), scBox,
        h('p', { class: 'muted small', text: L('Commission = inspections × conversion × average sale × commission %. Only the selected scenario drives the monthly model.', 'Comisión = inspecciones × conversión × venta promedio × % de comisión. Solo el escenario elegido alimenta el modelo mensual.') })),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Your data', 'Tus datos') }),
        h('p', { class: 'small', text: L('Everything is saved on the server as you type, so it is the same on your phone and computer. Download a copy as Excel any time.', 'Todo se guarda en el servidor mientras escribes, así que es igual en tu celular y computador. Descarga una copia en Excel cuando quieras.') }),
        h('button', { class: 'btn', type: 'button', text: L('Download Excel copy', 'Descargar copia en Excel'), onclick: exportXlsx })));
    var tf = h('div'); // placeholder to keep structure simple
    return {
      el: el,
      sync: function () {
        var cfg = state.cfg, c = state.calc;
        cashNow.textContent = fmt(c.cash) + ' COP'; syncRates();
        fields.forEach(function (f) { f.sync(); }); lvlSeg.sync(); bufSeg.sync();
        scSel.el.replaceChildren.apply(scSel.el, cfg.scenarios.map(function (s, i) { return h('option', { value: String(i), text: nm(s.name) }); })); scSel.el.value = String(cfg.scenario | 0);
        var is = cfg.incomeLines.map(function (x) { return x.id; }).join();
        if (is !== incSig) {
          incSig = is;
          rebuildArr(incBox, 'incomeLines', [{ kind: 'txt', k: 'name' }, { kind: 'cur', k: 'cur' }, { kind: 'num', k: 'amt' }], [L('Name', 'Nombre'), L('Currency', 'Moneda'), L('Amount', 'Monto')], incRows, function () {
            var a = clone(cfg.incomeLines); a.push({ id: newId('n'), name: { en: 'New income', es: 'Nuevo ingreso' }, cur: 'USD', amt: 0 }); state.cfg.incomeLines = a; save('config/main', { incomeLines: a });
          });
        }
        incRows.forEach(function (r) { r.f.forEach(function (f) { f.sync(); }); });
        var ss = cfg.scenarios.map(function (x) { return x.id; }).join();
        if (ss !== scSig) {
          scSig = ss;
          rebuildArr(scBox, 'scenarios', [{ kind: 'txt', k: 'name' }, { kind: 'num', k: 'insp' }, { kind: 'num', k: 'conv', pct: 100 }, { kind: 'num', k: 'avg' }, { kind: 'num', k: 'pct', pct: 100 }], [L('Scenario', 'Escenario'), L('Inspections / month', 'Inspecciones / mes'), L('Conversion %', 'Conversión %'), L('Average sale (USD)', 'Venta promedio (USD)'), L('Commission %', 'Comisión %')], scRows, function () {
            var a = clone(cfg.scenarios); a.push({ id: newId('s'), name: { en: 'New scenario', es: 'Nuevo escenario' }, insp: 0, conv: 0, avg: 0, pct: 0.0033 }); state.cfg.scenarios = a; save('config/main', { scenarios: a });
          });
        }
        scRows.forEach(function (r) { r.f.forEach(function (f) { f.sync(); }); });
      }
    };
  }

  /* ---------- PANEL ---------- */
  /* ---------- Look and feel: family scene, charts ---------- */
  var NS = 'http://www.w3.org/2000/svg';
  function S(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) e.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c != null) e.append(typeof c === 'string' ? document.createTextNode(c) : c); }
    return e;
  }
  var HEART = 'M0,-3 C-5,-11 -15,-3 0,10 C15,-3 5,-11 0,-3Z';
  var SCENE = [
    '<svg class="ill" viewBox="0 0 560 240" role="img" aria-label="__ALT__">',
    '<circle class="sun" cx="468" cy="62" r="52" opacity=".28"/><circle class="sun" cx="468" cy="62" r="34"/>',
    '<path class="hill2" d="M0,196 C90,158 200,166 300,186 S480,168 560,182 L560,240 L0,240Z"/>',
    '<path class="hill1" d="M0,214 C120,198 220,208 330,213 S500,207 560,209 L560,240 L0,240Z"/>',
    /* the IkoBal house, same drawing as the logo, scaled to stand beside the family */
    '<g class="ikohouse" transform="translate(24 48.6) scale(1.65)">',
    '<path d="M14 58 L60 16 L106 58" fill="none" stroke="#E8643C" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
    '<circle cx="93.8" cy="75" r="3.6" fill="#F2A23A"/><circle cx="79.5" cy="60.7" r="3.6" fill="#F2A23A"/><circle cx="60" cy="55.5" r="3.6" fill="#F2A23A"/><circle cx="40.5" cy="60.7" r="3.6" fill="#F2A23A"/><circle cx="26.2" cy="75" r="3.6" fill="#F2A23A"/>',
    '<path d="M34 94.5 A26 26 0 0 1 86 94.5 Z" fill="#F2A23A"/>',
    '<circle cx="22" cy="90" r="6.5" fill="#E8643C"/><circle cx="98" cy="90" r="6.5" fill="#E8643C"/>',
    '<line x1="18" y1="99" x2="102" y2="99" stroke="#E8643C" stroke-width="9" stroke-linecap="round"/>',
    '</g>',
    '<g class="fig">',
    '<path class="arm shirt-a" d="M285,100 L303,132"/><path class="arm dress" d="M322,108 L303,132"/><path class="arm dress" d="M358,108 L380,134"/><path class="arm shirt-b" d="M399,108 L380,134"/><path class="arm shirt-a" d="M239,100 L231,142"/><path class="arm shirt-b" d="M441,108 L462,152"/>',
    '<circle class="skin" cx="303" cy="132" r="5.5"/><circle class="skin" cx="380" cy="134" r="5.5"/><circle class="skin" cx="231" cy="143" r="5.5"/><circle class="skin" cx="462" cy="153" r="5.5"/>',
    '<rect class="pants" x="245" y="148" width="15" height="64" rx="6"/><rect class="pants" x="264" y="148" width="15" height="64" rx="6"/><rect class="shirt-a" x="238" y="92" width="48" height="62" rx="16"/>',
    '<circle class="skin" cx="262" cy="72" r="19"/><path class="hair-a" id="hr-panos" d="M243,70 C243,50 281,50 281,70 C275,60 252,60 243,70Z"/>',
    '<rect class="skin" x="334" y="168" width="9" height="44" rx="4"/><rect class="skin" x="346" y="168" width="9" height="44" rx="4"/><path class="dress" d="M322,104 Q340,98 358,104 L372,172 L308,172Z"/>',
    '<circle class="skin" cx="340" cy="84" r="18"/><path class="hair-b" id="hr-isa" d="M321,86 C318,60 362,60 359,86 C360,102 354,112 350,116 C354,96 352,76 340,74 C330,76 326,96 330,116 C324,108 321,98 321,86Z"/>',
    '<rect class="pants" x="410" y="152" width="14" height="60" rx="6"/><rect class="pants" x="426" y="152" width="14" height="60" rx="6"/><rect class="shirt-b" x="399" y="102" width="42" height="56" rx="15"/>',
    '<circle class="skin" cx="420" cy="82" r="17.5"/><path class="hair-a" id="hr-nico" d="M402,80 C402,58 438,58 438,80 C432,70 410,70 402,80Z"/>',
    '<g class="dog"><ellipse cx="490" cy="192" rx="24" ry="13"/><circle cx="515" cy="178" r="11"/><path d="M505,170 L500,160 L511,166Z"/><path d="M524,172 L532,166 L529,178Z"/><rect x="472" y="198" width="7" height="15" rx="3"/><rect x="500" y="198" width="7" height="15" rx="3"/><path d="M466,186 C455,178 456,168 462,162" fill="none" stroke-width="6" stroke-linecap="round"/><circle class="dog-spot" cx="486" cy="188" r="6"/><circle class="dog-nose" cx="525" cy="180" r="2.6"/></g>',
    '</g>',
    '<g class="hearts"><path transform="translate(300 40)" d="' + HEART + '"/><path transform="translate(362 24) scale(.8)" d="' + HEART + '"/><path transform="translate(414 48) scale(.6)" d="' + HEART + '"/></g>',
    '</svg>'
  ].join('');

  /* the four faces: centre and radius of each photo in the scene (viewBox 560 x 240) */
  var FAMILY = [
    { key: 'panos', name: 'Panos', cx: 262, cy: 68, r: 27, hair: 'hr-panos' },
    { key: 'isa', name: 'Isa', cx: 340, cy: 79, r: 26, hair: 'hr-isa' },
    { key: 'nico', name: 'Nico', cx: 420, cy: 78, r: 25, hair: 'hr-nico' },
    { key: 'feta', name: 'Feta', cx: 515, cy: 176, r: 20, hair: null }
  ];
  function familyScene() {
    var d = document.createElement('span'); d.className = 'scene';
    var extra = '', any = false;
    FAMILY.forEach(function (m) {
      var url = state.family && state.family[m.key];
      if (url) {
        extra += '<clipPath id="fcp-' + m.key + '"><circle cx="' + m.cx + '" cy="' + m.cy + '" r="' + m.r + '"/></clipPath>' +
          '<image href="' + url + '" x="' + (m.cx - m.r) + '" y="' + (m.cy - m.r) + '" width="' + (2 * m.r) + '" height="' + (2 * m.r) + '" preserveAspectRatio="xMidYMid slice" clip-path="url(#fcp-' + m.key + ')"/>' +
          '<circle cx="' + m.cx + '" cy="' + m.cy + '" r="' + m.r + '" fill="none" stroke="#fff" stroke-width="3"/>';
      } else any = true;
      extra += '<circle class="face-hit" data-k="' + m.key + '" cx="' + m.cx + '" cy="' + m.cy + '" r="' + (m.r + 4) + '" fill="transparent" style="cursor:pointer"><title>' + L('Change photo of ', 'Cambiar la foto de ') + m.name + '</title></circle>';
    });
    d.innerHTML = SCENE.replace('__ALT__', L('A happy family with their dog in front of their home', 'Una familia feliz con su perro frente a su casa')).replace('</svg>', extra + '</svg>');
    FAMILY.forEach(function (m) { if (state.family && state.family[m.key] && m.hair) { var hp = d.querySelector('#' + m.hair); if (hp) hp.style.display = 'none'; } });
    d.querySelectorAll('.face-hit').forEach(function (c) {
      var m = FAMILY.filter(function (x) { return x.key === c.getAttribute('data-k'); })[0];
      c.addEventListener('click', function () { openPhoto({ key: m.key, name: m.name }); });
    });
    d.setAttribute('data-any', any ? '1' : '0');
    return d;
  }
  var GEMO = { house: '🏡', isa: '💞', panos: '🧑', life: '✈️', eleni: '🌸' };
  function gcol(g) { return 'var(--g' + (Math.max(0, GROUPS.indexOf(g)) + 1) + ')'; }
  function M(n) {
    var a = Math.abs(n), loc = lang() === 'es' ? 'es-CO' : 'en-US', s;
    if (a >= 1e6) s = (a / 1e6).toLocaleString(loc, { maximumFractionDigits: 1 }) + ' M'; else if (a >= 1e3) s = Math.round(a / 1e3) + ' k'; else s = String(Math.round(a));
    return (n < 0 ? '−' : '') + s;
  }
  function monthShort(d) { return d.toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US', { month: 'short' }).replace('.', ''); }
  function monthName(d) { var t = d.toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US', { month: 'long' }); return lang() === 'es' ? t : cap(t); }
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function monthLong(ymv) { var p = (ymv || '').split('-'); if (p.length < 2) return ''; return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US', { month: 'long', year: 'numeric' }); }

  function donut(c) {
    var gs = GROUPS.filter(function (g) { return c.groups[g] && c.groups[g].cop > 0; }), R = 64, W = 26, C = 2 * Math.PI * R, off = 0;
    var svg = S('svg', { viewBox: '0 0 200 200', class: 'donut', role: 'img', 'aria-label': L('Share of monthly costs by group', 'Parte de los costos mensuales por grupo') });
    svg.append(S('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: 'var(--line)', 'stroke-width': W }));
    gs.forEach(function (g) {
      var f = c.groups[g].cop / c.total, len = Math.max(0, f * C - 2.5);
      svg.append(S('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: gcol(g), 'stroke-width': W, 'stroke-dasharray': len + ' ' + (C - len), 'stroke-dashoffset': -off, transform: 'rotate(-90 100 100)' }, S('title', null, groupInfo(g)[0] + ': ' + fmt(c.groups[g].cop) + ' (' + (f * 100).toFixed(1) + '%)')));
      off += f * C;
    });
    svg.append(S('text', { x: 100, y: 99, 'text-anchor': 'middle', class: 'dn-big' }, M(c.total)), S('text', { x: 100, y: 118, 'text-anchor': 'middle', class: 'dn-sub' }, L('a month', 'al mes')));
    return svg;
  }
  function ring(pct, tone, label) {
    var R = 46, C = 2 * Math.PI * R, v = Math.max(0, Math.min(1, pct / 100));
    return S('svg', { viewBox: '0 0 120 120', class: 'ring ' + tone, role: 'img', 'aria-label': label },
      S('circle', { cx: 60, cy: 60, r: R, fill: 'none', stroke: 'var(--line)', 'stroke-width': 12 }),
      S('circle', { cx: 60, cy: 60, r: R, fill: 'none', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': (v * C) + ' ' + C, transform: 'rotate(-90 60 60)', class: 'ring-arc' }),
      S('text', { x: 60, y: 67, 'text-anchor': 'middle', class: 'ring-t' }, Math.round(pct) + '%'));
  }
  function projChart(pj) {
    var W = 760, H = 290, ml = 62, mr = 44, mt = 34, mb = 34, pw = W - ml - mr, ph = H - mt - mb, ms = pj.months, n = ms.length, vals = [0];
    ms.forEach(function (m) { vals.push(m.cashNow, m.cashPlan); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), raw = (hi - lo || 1) / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var step = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (s) { return s >= raw; })[0];
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var x = function (i) { return ml + pw * i / (n - 1); }, y = function (v) { return mt + ph * (1 - (v - lo) / (hi - lo)); };
    var svg = S('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'proj', role: 'img', 'aria-label': L('Projected cash for the next twelve months, with and without the savings plan', 'Efectivo proyectado de los próximos doce meses, con y sin plan de ahorro') });
    [0, 1, 2, 3].forEach(function (q) { var x0 = x(q * 3 + 0.5), x1 = x(q * 3 + 3.5); if (q % 2 === 0) svg.append(S('rect', { x: x0, y: mt, width: x1 - x0, height: ph, class: 'band' })); svg.append(S('text', { x: (x0 + x1) / 2, y: mt - 14, 'text-anchor': 'middle', class: 'qlab' }, L('Q', 'T') + (q + 1) + ' · ' + monthShort(pj.quarters[q].from) + '–' + monthShort(pj.quarters[q].to))); });
    for (var v = lo; v <= hi + 1; v += step) { svg.append(S('line', { x1: ml, x2: W - mr, y1: y(v), y2: y(v), class: Math.abs(v) < 1 ? 'zero' : 'grid' }), S('text', { x: ml - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, M(v))); }
    ms.forEach(function (m, i) { svg.append(S('text', { x: x(i), y: H - 12, 'text-anchor': 'middle', class: 'tick' }, monthShort(m.label))); });
    var path = function (k) { return ms.map(function (m, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(m[k]).toFixed(1); }).join(''); };
    svg.append(S('path', { d: path('cashNow'), class: 'l-now', fill: 'none' }), S('path', { d: path('cashPlan'), class: 'l-plan', fill: 'none' }));
    ms.forEach(function (m, i) {
      if (m.one > 0) { var names = m.names.map(function (d) { return nm(d.name); }).join(', '); svg.append(S('rect', { x: x(i) - 5, y: y(m.cashPlan) - 5, width: 10, height: 10, class: 'dia', transform: 'rotate(45 ' + x(i) + ' ' + y(m.cashPlan) + ')' }, S('title', null, monthLong(m.key) + ': −' + fmt(m.one) + (names ? ' · ' + names : '')))); }
    });
    [3, 6, 9, 12].forEach(function (i) {
      var m = ms[i];
      svg.append(S('circle', { cx: x(i), cy: y(m.cashNow), r: 5, class: 'd-now' }), S('circle', { cx: x(i), cy: y(m.cashPlan), r: 5, class: 'd-plan' }),
        S('text', { x: x(i), y: y(m.cashPlan) - 11, 'text-anchor': 'middle', class: 'vlab' }, M(m.cashPlan)), S('text', { x: x(i), y: y(m.cashNow) + 19, 'text-anchor': 'middle', class: 'vlab dim' }, M(m.cashNow)));
    });
    var cur = S('line', { x1: 0, x2: 0, y1: mt, y2: mt + ph, class: 'cursor', visibility: 'hidden' }); svg.append(cur);
    var hit = S('rect', { x: ml, y: mt, width: pw, height: ph, fill: 'transparent' }); svg.append(hit);
    var tip = h('div', { class: 'tip', hidden: true }), wrap = h('div', { class: 'proj-wrap' }, h('div', { class: 'proj-in' }, svg, tip));
    function show(e) {
      var r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W, i = Math.max(0, Math.min(n - 1, Math.round((px - ml) / pw * (n - 1)))), m = ms[i];
      cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); cur.setAttribute('visibility', 'visible');
      tip.replaceChildren(h('b', { text: i === 0 ? L('End of this month', 'Fin de este mes') : monthLong(m.key) }), h('div', { text: L('With plan: ', 'Con plan: ') + fmt(m.cashPlan) }), h('div', { class: 'muted', text: L('Without cuts: ', 'Sin recortes: ') + fmt(m.cashNow) }),
        m.one > 0 ? h('div', { text: L('One-time: −', 'Únicos: −') + fmt(m.one) + (m.names.length ? ' · ' + m.names.map(function (d) { return nm(d.name); }).join(', ') : '') }) : null);
      tip.hidden = false; var left = x(i) / W * 100; tip.style.left = Math.min(Math.max(left, 14), 86) + '%';
    }
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', function () { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); });
    return wrap;
  }

  /* ---------- Savings plan proposal ---------- */
  /* ---------- WHAT IS LEFT TO PAY THIS MONTH ---------- */
  var REST_PRESET = { i01: 390000, i02: 660000, i03: 160000, i04: 350000, i05: 0, i06: 0, i07: 145000, i09: 0, i10: 200000, i13: 3640000, i14: 310000, i15: 160000, i16: 350000, i17: 70000, i18: 0, i22: 200000, i23: 0, i24: 0 };
  function openRest() {
    var c = state.calc, key = thisMonth(), items = Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).filter(function (it) { return c.rows[it.id] && (c.rows[it.id].native > 0 || (it.remKey === key && it.rem > 0)); });
    var active = items.some(function (it) { return it.remKey === key && it.rem != null; }), usePre = !active && items.some(function (it) { return REST_PRESET[it.id] != null; });
    var inputs = {}, totEl = h('b', { class: 'mono' }), box = h('div', { class: 'plan-scroll', style: 'max-height:52vh' });
    function val(it) { if (usePre && REST_PRESET[it.id] != null) return REST_PRESET[it.id]; var rw = c.rows[it.id], fx = BL.costFactor(it.cur, c.r) || 1; return Math.round(rw.left / fx * 100) / 100; }
    function num(x) { var v = parseFloat(String(x).replace(/\./g, '').replace(',', '.')); return isNaN(v) || v < 0 ? 0 : v; }
    function total() { var t = 0; items.forEach(function (it) { var v = parseFloat(String(inputs[it.id].value).replace(/\./g, '').replace(',', '.')); t += (isNaN(v) ? 0 : v) * BL.costFactor(it.cur, c.r); }); totEl.textContent = fmt(t) + ' COP'; }
    var rowsEl = items.map(function (it) {
      var i = h('input', { type: 'text', inputmode: 'decimal', class: 'num', value: plain(val(it)), 'aria-label': nm(it.name) }); inputs[it.id] = i; i.addEventListener('input', total);
      var rw = c.rows[it.id];
      return h('div', { class: 'crow' }, h('span', null, nm(it.name), h('small', { class: 'muted', text: '  ' + L('normal ', 'normal ') + fmt(c.rows[it.id].native) + ' ' + it.cur }), rw.paid > 0 ? h('small', { class: 'chip ' + (rw.state === 'paid' ? 'good' : 'warn'), style: 'margin-left:6px', text: rw.state === 'paid' ? L('✓ Paid', '✓ Pagada') : L('Paid ', 'Pagado ') + fmt(rw.paid) }) : null), h('span', { style: 'display:flex;gap:6px;align-items:center' }, i, h('small', { text: it.cur })));
    });
    box.append.apply(box, rowsEl); total();
    var init = {}; items.forEach(function (it) { init[it.id] = num(inputs[it.id].value); });
    var saveB = h('button', { class: 'btn', type: 'button', text: L('Save', 'Guardar') }), fullB = h('button', { class: 'btn sec', type: 'button', text: L('Use the full month', 'Usar el mes completo') }), closeB = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
    var card = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rest-title' },
      h('h2', { id: 'rest-title', text: L('What is left to pay this month', 'Lo que falta pagar este mes') }),
      h('p', { class: 'muted small', style: 'margin:0', text: L('Type what you still have to pay from today to the end of the month. Put 0 for what is already paid or will not be paid. From next month the normal monthly costs count again.', 'Escribe lo que todavía falta pagar de hoy a fin de mes. Pon 0 en lo que ya está pagado o no se va a pagar. Desde el mes que viene vuelven a contar los costos normales.') }),
      h('p', { class: 'small', style: 'margin:0', text: L('✓ Bills you log in the Log tab are subtracted from their own line automatically, so each line shows only what is still left.', '✓ Las cuentas que registras en la pestaña Registro se descuentan solas de su línea, así cada línea muestra solo lo que falta.') }),
      usePre ? h('p', { class: 'small', style: 'margin:0', text: L('I filled in what you told me. Lines you did not mention keep their normal amount (pet grooming, Wix). Check them and press Save.', 'Llené lo que me dijiste. Las líneas que no mencionaste quedan con su monto normal (peluquería de Feta, Wix). Revísalas y pulsa Guardar.') }) : null,
      box, c.unmatched > 0 ? h('p', { class: 'muted small', style: 'margin:0', text: L('Bills logged without a budget line (' + fmt(c.unmatched) + ') are also subtracted from the total until you save here.', 'Las cuentas registradas sin línea del presupuesto (' + fmt(c.unmatched) + ') también se restan del total hasta que guardes aquí.') }) : null, h('div', { class: 'crow tot' }, h('span', { text: L('Total left to pay', 'Total que falta pagar') }), totEl), h('div', { class: 'acts' }, closeB, fullB, saveB));
    var bg = h('div', { class: 'modal-bg' }, card), prev = document.activeElement;
    function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);
    closeB.addEventListener('click', close); bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    var base = 'users/' + state.user.uid + '/';
    saveB.addEventListener('click', function () {
      if (active && !items.some(function (it) { return Math.abs(num(inputs[it.id].value) - init[it.id]) > 0.005; })) { toast(L('Nothing changed.', 'No hay cambios.')); close(); return; }
      var b = state.db.batch();
      items.forEach(function (it) { b.update(state.db.doc(base + 'items/' + it.id), { rem: num(inputs[it.id].value), remKey: key }); });
      b.update(state.db.doc(base + 'config/main'), { restAt: Date.now() });
      saveB.disabled = true; b.commit().then(function () { toast(L('Saved. The month now counts from today.', 'Guardado. El mes ahora cuenta desde hoy.')); close(); }, function (e) { saveB.disabled = false; toast(e.message); });
    });
    fullB.addEventListener('click', function () {
      var b = state.db.batch(), F = firebase.firestore.FieldValue;
      Array.from(state.items.values()).forEach(function (it) { if (it.rem != null) b.update(state.db.doc(base + 'items/' + it.id), { rem: F ? F.delete() : null, remKey: F ? F.delete() : null }); });
      b.commit().then(function () { toast(L('Back to the full month.', 'Vuelve el mes completo.')); close(); }, function (e) { toast(e.message); });
    });
    document.body.append(bg); var f0 = card.querySelector('input'); if (f0) f0.focus();
  }

  function openPlan() {
    var goalSel = h('select', { id: 'plan-goal' }, h('option', { value: '0', text: L('Make the month close (balance of at least 0)', 'Que el mes cierre (balance de al menos 0)') }), h('option', { value: '0.05', text: L('Leave a cushion of 5% of income', 'Dejar un colchón del 5% del ingreso') }), h('option', { value: '0.1', text: L('Leave a cushion of 10% of income', 'Dejar un colchón del 10% del ingreso') }));
    goalSel.value = eph.planGoal || '0.1';
    var body = h('div', { class: 'plan-body' }), applyBtn = h('button', { class: 'btn', type: 'button' }), closeBtn = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
    var card = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'plan-title' },
      h('h2', { id: 'plan-title', text: '🌱 ' + L('Savings plan we propose', 'Plan de ahorro que proponemos') }),
      h('p', { class: 'muted small', style: 'margin:0', text: L('We cut what is not essential first: outings, clothes, platforms and trips. Home, family, health and insurance stay protected.', 'Recortamos primero lo que no es esencial: salidas, ropa, plataformas y viajes. Casa, familia, salud y seguros quedan protegidos.') }),
      h('label', { class: 'f', for: 'plan-goal' }, L('What should the plan achieve?', '¿Qué debe lograr el plan?'), goalSel), body, h('div', { class: 'acts' }, closeBtn, applyBtn));
    var bg = h('div', { class: 'modal-bg' }, card), prev = document.activeElement, pr = null;
    function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') { var f = card.querySelectorAll('button:not([disabled]),select,input'); if (!f.length) return; var a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    }
    function render() {
      var c = state.calc; eph.planGoal = goalSel.value;
      pr = BL.proposePlan(c, Array.from(state.items.values()), +goalSel.value);
      var box = function (l, v, cls) { return h('div', null, h('span', { text: l }), h('b', { class: cls || '', text: v })); };
      var summary = h('div', { class: 'strip' }, box(L('Spending today', 'Gasto hoy'), fmt(c.total)), box(L('Spending limit with the plan', 'Tope de gasto con el plan'), fmt(pr.maxTotal)), box(L('You save a month', 'Ahorras al mes'), fmt(pr.save)),
        box(L('Monthly balance', 'Balance mensual'), (pr.bal0 >= 0 ? '+' : '') + fmt(pr.bal0) + ' → ' + (pr.bal1 >= 0 ? '+' : '') + fmt(pr.bal1), pr.bal1 >= 0 ? 'pos' : 'neg'));
      var ok = pr.shortfall <= 0;
      var msg = h('div', { class: 'result ' + (ok ? 'good' : 'bad') }, h('span', { class: 'chip ' + (ok ? 'good' : 'bad'), text: ok ? L('The month closes', 'El mes cierra') : L('Not enough', 'No alcanza') }),
        h('div', { class: 'msg', text: ok ? L('With this plan the month closes with ', 'Con este plan el mes cierra con ') + fmt(pr.bal1) + L(' left over, which meets the goal of ', ' de sobra, y cumple la meta de ') + fmt(pr.goal) + '.' : L('Even cutting everything non-essential we are ', 'Aun recortando todo lo no esencial nos faltan ') + fmt(pr.shortfall) + L(' short of the goal. We need more income or a review of the essentials.', ' para la meta. Hace falta más ingreso o revisar lo esencial.') }));
      var tb = h('tbody');
      GROUPS.forEach(function (g) {
        var rows = pr.rows.filter(function (x) { return (GROUPS.indexOf(x.it.group) >= 0 ? x.it.group : 'house') === g; }); if (!rows.length) return;
        var t0 = 0, t1 = 0; rows.forEach(function (x) { t0 += x.cop; t1 += x.max; });
        tb.append(h('tr', { class: 'grp' }, h('td', { colspan: 2 }, h('b', { text: GEMO[g] + ' ' + groupInfo(g)[0] })), h('td', { class: 'n mono', text: fmt(t0) }), h('td', { class: 'n mono' }), h('td', { class: 'n mono', text: fmt(t1) }), h('td', { class: 'n mono', text: fmt(t0 - t1) })));
        rows.sort(function (a, b) { return b.cop - a.cop; }).forEach(function (x) {
          tb.append(h('tr', { class: x.changed ? 'chg' : '' }, h('td', null, nm(x.it.name), x.changed ? h('span', { class: 'chip warn', style: 'margin-left:8px', text: L('new', 'nuevo') }) : null), h('td', { class: 'muted small', text: tierName(x.tier) }),
            h('td', { class: 'n mono', text: fmt(x.cop) }), h('td', { class: 'n mono', text: x.cut1 > 0 ? '−' + Math.round(x.cut1 * 100) + '%' : '–' }), h('td', { class: 'n mono', text: fmt(x.max) }), h('td', { class: 'n mono', text: x.save > 0 ? fmt(x.save) : '–' })));
        });
      });
      var tbl = h('table', null, h('thead', null, h('tr', null, [L('Line', 'Concepto'), L('Type', 'Tipo'), L('Today', 'Hoy'), L('Cut', 'Recorte'), L('Spend at most', 'Gastar máximo'), L('Saves', 'Ahorra')].map(function (t, i) { return h('th', { class: i > 1 ? 'n' : '', text: t }); }))), tb);
      body.replaceChildren(summary, msg, h('div', { class: 'scroll plan-scroll' }, tbl),
        h('p', { class: 'muted small', style: 'margin:0', text: pr.changed ? L('Applying sets these limits on each line of your Budget. You can change any of them there later.', 'Al aplicar, estos topes quedan en cada línea de tu Presupuesto. Después puedes cambiar cualquiera allí.') : L('These are the limits you already have on your Budget lines.', 'Estos son los topes que ya tienes en las líneas de tu Presupuesto.') }));
      applyBtn.textContent = pr.changed ? L('Apply this plan', 'Aplicar este plan') : L('Already applied', 'Ya está aplicado'); applyBtn.disabled = !pr.changed;
    }
    goalSel.addEventListener('change', render);
    applyBtn.addEventListener('click', function () {
      if (!pr || !pr.changed) return; applyBtn.disabled = true;
      var b = state.db.batch(), base = 'users/' + state.user.uid + '/items/';
      pr.rows.filter(function (x) { return x.changed; }).forEach(function (x) { b.update(state.db.doc(base + x.id), { cut: x.cut1 }); });
      b.commit().then(function () { toast(L('Plan applied. The limits are on your Budget.', 'Plan aplicado. Los topes están en tu Presupuesto.')); close(); }, function (e) { applyBtn.disabled = false; toast(e.message); });
    });
    closeBtn.addEventListener('click', close); bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
    document.addEventListener('keydown', onKey, true); document.body.append(bg); render(); goalSel.focus();
  }

  /* ---------- Dashboard ---------- */
  function buildPanel() {
    var el = h('section');
    return {
      el: el,
      sync: function () {
        var c = state.calc, cfg = state.cfg, mult = c.mult, usd = function (n) { return fmt(n / cfg.usd) + ' USD'; };
        var sc = cfg.scenarios[Math.min(cfg.scenario | 0, cfg.scenarios.length - 1)], nodes = [];
        var hr = new Date().getHours(), greet = hr < 12 ? L('Good morning', 'Buenos días') : hr < 19 ? L('Good afternoon', 'Buenas tardes') : L('Good evening', 'Buenas noches');
        var first = ((state.profile && state.profile.name) || '').split(' ')[0];
        var mood = c.real >= 0 ? ['good', '🌿 ' + L('We are doing well this month', 'Vamos bien este mes')] : c.real + c.saving >= 0 ? ['warn', '🧡 ' + L('The month only closes if we follow the savings plan', 'El mes solo cierra si cumplimos el plan de ahorro')] : ['bad', '🌧️ ' + L('This month does not add up yet: we must cut and postpone', 'Este mes todavía no cuadra: hay que recortar y postergar')];
        nodes.push(h('div', { class: 'banner' }, h('div', { class: 'banner-txt' }, h('h1', { text: greet + (first ? ', ' + first : '') }), h('p', { class: 'tag', text: L('Always together. This is how our month looks.', 'Siempre juntos. Así se ve nuestro mes.') }),
          h('span', { class: 'chip ' + mood[0], text: mood[1] }), h('p', { class: 'muted small', style: 'margin:10px 0 0', text: L('Planning with: ', 'Planeando con: ') + nm(sc && sc.name) + ' · ' + L('cost level ', 'nivel de costo ') + levelName(cfg.level) }), h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('Tap a face to put a real photo.', 'Toca una cara para poner una foto real.') })), familyScene()));
        if (!(cfg.cashBase || 0) && !state.log.size) nodes.push(h('div', { class: 'notice' }, L('The app does not know yet how much money you have today or which bills are already paid, so the red numbers are not real. Type your cash on ', 'La app aún no sabe cuánta plata tienes hoy ni qué cuentas ya pagaste, así que los números en rojo no son reales. Escribe tu efectivo en '), h('a', { href: '#setup', text: L('Setup', 'Ajustes') }), L('.', '.')));
        if (state.profile && state.profile.role === 'owner' && window.PM_SEED && !state.items.size) {
          var sb = h('button', { class: 'btn', type: 'button', text: L('Load my existing family numbers', 'Cargar mis números familiares existentes') });
          sb.addEventListener('click', function () { loadSeed(sb); });
          nodes.push(h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { text: L('Your budget is empty', 'Tu presupuesto está vacío') }), h('p', { class: 'small', style: 'margin:0 0 10px', text: L('Load the family costs, income and planned purchases you already worked out. You can change everything afterwards.', 'Carga los costos, ingresos y compras planeadas de la familia que ya definiste. Después puedes cambiar todo.') }), sb));
        }
        if (state.profile && state.profile.role === 'owner') {
          var elItems = Array.from(state.items.values()).filter(function (i) { return i.group === 'eleni' && (i.amt || 0) > 0; });
          var elInc = (cfg.incomeLines || []).filter(function (x) { return /eleni/i.test((x.name && (x.name.en || x.name.es)) || '') && (x.amt || 0) > 0; });
          if (elItems.length || elInc.length) {
            var tb = h('button', { class: 'btn', type: 'button', text: L('Set Eleni to 0', 'Poner a Eleni en 0') });
            tb.addEventListener('click', function () {
              var b = state.db.batch(), base = 'users/' + state.user.uid + '/';
              elItems.forEach(function (i) { b.update(state.db.doc(base + 'items/' + i.id), { amt: 0 }); });
              if (elInc.length) { var lines = clone(cfg.incomeLines).map(function (x) { if (/eleni/i.test((x.name && (x.name.en || x.name.es)) || '')) x.amt = 0; return x; }); b.update(state.db.doc(base + 'config/main'), { incomeLines: lines }); }
              tb.disabled = true;
              b.commit().then(function () { toast(L('Done. Eleni is at 0 and still optional.', 'Listo. Eleni quedó en 0 y sigue como opción.')); }, function (e) { tb.disabled = false; toast(e.message); });
            });
            nodes.push(h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { text: L('Eleni is still counted in your numbers', 'Eleni todavía cuenta en tus números') }), h('p', { class: 'small', style: 'margin:0 0 10px', text: L('Her costs and her income are still in your saved budget. This sets both to 0 and changes nothing else. You can still add amounts for her later in Budget.', 'Sus costos y su ingreso siguen en tu presupuesto guardado. Esto pone ambos en 0 y no cambia nada más. Después puedes ponerle montos en Presupuesto.') }), tb));
          }
        }
        if (state.profile && state.profile.role === 'owner' && !cfg.adj2 && state.items.size) {
          var ab = h('button', { class: 'btn', type: 'button', text: L('Apply these changes', 'Aplicar estos cambios') });
          ab.addEventListener('click', function () {
            var b = state.db.batch(), base = 'users/' + state.user.uid + '/', U = function (id, p) { if (state.items.has(id)) b.update(state.db.doc(base + 'items/' + id), p); };
            ['i01', 'i02', 'i03', 'i06', 'i09', 'i14', 'i16'].forEach(function (id) { U(id, { cut: 0 }); });
            U('i05', { tier: 'ess', cut: 0 }); U('i07', { amt: 200000, tier: 'ess', cut: 0 }); U('i18', { tier: 'ess', cut: 0 }); U('i20', { tier: 'ess', cut: 0 }); U('i21', { amt: 0 });
            ['i22', 'i23', 'i24'].forEach(function (id) { U(id, { tier: 'flex', cut: 0.6 }); });
            if (state.items.has('i19')) b.delete(state.db.doc(base + 'items/i19'));
            if (!state.decs.has('d06')) b.set(state.db.doc(base + 'decisions/d06'), { name: { en: 'Severance for the 2 employees from last year (amount to be set)', es: 'Liquidación de los 2 empleados del año pasado (monto por definir)' }, cost: 0, cur: 'COP', type: 'one', status: 'plan', month: '2027-01', outcome: 'pending', boughtAt: 0 });
            b.update(state.db.doc(base + 'config/main'), { adj2: true });
            ab.disabled = true;
            b.commit().then(function () { toast(L('Done. Fixed costs are protected now.', 'Listo. Los costos fijos quedaron protegidos.')); }, function (e) { ab.disabled = false; toast(e.message); });
          });
          nodes.push(h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { text: L('Changes to make your list workable', 'Cambios para que tu lista sea más viable') }),
            h('ul', { class: 'small', style: 'margin:0 0 10px;padding-left:18px' },
              [L('Fixed and never cut: administration, power, internet, taxes and fines, house cleaning, both car insurances, Feta insurance, Claude and Wix.', 'Fijos y sin recortes: administración, energía, internet, impuestos y multas, aseo de la casa, los dos seguros del carro, seguro de Feta, Claude y Wix.'),
                L('Feta food goes from 300,000 to 200,000.', 'La comida de Feta baja de 300.000 a 200.000.'),
                L('ChatGPT is removed and Rambox goes to 0.', 'ChatGPT se quita y Rambox pasa a 0.'),
                L('Lifestyle and travel (outings, clothes, trips) can be cut down to 500,000 a month.', 'Estilo de vida y viajes (salidas, ropa, viajes) se pueden bajar hasta 500.000 al mes.'),
                L('The severance for the 2 employees is added on Decide as a one-time cost, amount to be set.', 'La liquidación de los 2 empleados se agrega en Decidir como gasto único, monto por definir.')].map(function (t) { return h('li', { text: t }); })), ab));
        }
        var incDay = Math.round(cfg.incomeDay || 0), noDay = 0, dueRaw = 0;
        if (incDay > 0) { state.items.forEach(function (it) { var rw = c.rows[it.id]; if (!rw || !(rw.left > 0.5)) return; if (!it.dueDay) { noDay++; dueRaw += rw.left; } else if (it.dueDay < incDay) dueRaw += rw.left; }); } else dueRaw = cfg.dueBefore || 0;
        var dueEff = Math.min(dueRaw, c.billsDue), balToday = c.cash - (cfg.reserve || 0) - dueEff;
        function balBox(title, v, sub) { return h('div', { class: 'bal2-box' }, h('div', { class: 'muted small', text: title }), h('div', { class: 'big' + (v < 0 ? ' neg' : '') }, (v < 0 ? '−' : '') + fmt(Math.abs(v)), h('span', { class: 'unit', text: 'COP' })), h('div', { class: 'muted small', text: sub })); }
        nodes.push(h('div', { class: 'hero' },
          h('div', { class: 'card' }, h('h2', { text: L('Where we stand', 'Dónde estamos') }),
            h('div', { class: 'bal2' },
              balBox(L('Today', 'Hoy'), balToday, L('What we have now, after what is due before the income arrives.', 'Lo que tenemos ahora, después de lo que vence antes de que llegue el ingreso.')),
              balBox(L('At month-end', 'A fin de mes'), c.real, L('If what we are waiting for arrives.', 'Si llega lo que estamos esperando.'))),
            h('p', { class: 'muted small', style: 'margin:8px 0 0', text: balToday < 0 ? L('The money in hand today does not cover what is due before the income arrives: ' + fmt(-balToday) + ' short.', 'La plata de hoy no alcanza para lo que vence antes de que llegue el ingreso: faltan ' + fmt(-balToday) + '.') : L('You can use ' + fmt(balToday) + ' today.' + (incDay ? ' Bills due on day ' + incDay + ' or later are paid with the income still to arrive.' : ''), 'Hoy puedes usar ' + fmt(balToday) + '.' + (incDay ? ' Las cuentas con pago del día ' + incDay + ' en adelante se pagan con el ingreso que todavía llega.' : '')) }),
            (incDay > 0 && noDay > 0) ? h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L(noDay + ' bill line(s) have no pay day, so they count as due before the income. Set the day on the Budget tab.', noDay + ' línea(s) sin día de pago cuentan como que vencen antes del ingreso. Pon el día en la pestaña Presupuesto.') }) : null,
            (incDay <= 0) ? h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('Set the day the income arrives on Setup, and a pay day on each Budget line, so Today is exact.', 'Pon en Ajustes el día en que llega el ingreso, y el día de pago en cada línea del Presupuesto, para que Hoy sea exacto.') }) : null,
            (function () { var nx = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, cfg.emergPct == null ? 0.5 : cfg.emergPct, cfg.contPct).months[1], nn = monthLong(nx.key).split(' ')[0]; return h('p', { class: 'small', style: 'margin:8px 0 0' }, h('b', { text: cap(nn) + ': ' }), h('span', { class: nx.netAvail < 0 ? 'neg' : '', text: nx.netAvail < 0 ? L('short ' + fmt(-nx.netAvail), 'faltan ' + fmt(-nx.netAvail)) : L('left over ' + fmt(nx.netAvail), 'sobran ' + fmt(nx.netAvail)) }), h('span', { class: 'muted', text: L(' with its costs, extras and savings. ', ' con sus costos, extras y ahorro. ') }), h('a', { href: '#months', class: 'link', text: L('See the months →', 'Ver los meses →') })); })(),
            unassignedCard(),
            h('div', { class: 'calc' },
              [[L('TODAY', 'HOY'), 1, 3], [L('Money we have today (after what we already paid)', 'Dinero que tenemos hoy (ya descontado lo pagado)'), c.cash, 1], [L('Family savings this month (pocket so far: ' + fmt(c.pocket) + ')', 'Ahorro familiar de este mes (acumulado en el bolsillo: ' + fmt(c.pocket) + ')'), cfg.reserve || 0, -1], [L('Bills due before the income arrives', 'Cuentas que vencen antes de que llegue el ingreso'), dueEff, -1], [L('= Balance today', '= Balance de hoy'), balToday, 2], [L('FROM THE INCOME TO MONTH-END', 'DEL INGRESO A FIN DE MES'), 1, 3], [L('Money still to arrive this month', 'Plata que todavía llega este mes'), cfg.confirmed || 0, 1], [L('Bills still to pay this month', 'Cuentas que faltan por pagar este mes'), c.billsDue - dueEff, -1], [L('Seasonal and surprise costs this month', 'Gastos de temporada e imprevistos de este mes'), c.seasonNow, -1], [L('Purchases you approved this month', 'Compras que aprobaste este mes'), c.committed - c.seasonNow + c.bought, -1], [L('= Balance at month-end', '= Balance a fin de mes'), c.real, 2]].filter(function (r) { return r[1] || r[2] === 2; }).map(function (r) { return r[2] === 3 ? h('div', { class: 'crow', style: 'margin-top:8px' }, h('b', { class: 'muted small', text: r[0] })) : r[2] === 2 ? h('div', { class: 'crow tot' }, h('span', { text: r[0] }), h('span', { class: 'mono' + (r[1] < 0 ? ' neg' : ''), text: (r[1] < 0 ? '−' : '') + fmt(Math.abs(r[1])) })) : h('div', { class: 'crow' }, h('span', { text: r[0] }), h('span', { class: 'mono', text: (r[2] > 0 ? (r[0].indexOf('arrive') > -1 || r[0].indexOf('llega') > -1 ? '+' : '') : '−') + fmt(r[1]) })); })),
            (function () { var rb = h('button', { class: 'btn sec small', type: 'button', text: c.remActive ? L('See or change what is left to pay this month', 'Ver o cambiar lo que falta pagar este mes') : L('Count only what is left to pay this month', 'Contar solo lo que falta pagar este mes') }); rb.addEventListener('click', openRest); return h('p', { style: 'margin:10px 0 0' }, rb, h('span', { class: 'muted small', style: 'margin-left:8px', text: c.remActive ? L('From next month the normal monthly costs count again.', 'Desde el mes que viene vuelven a contar los costos normales del mes.') : L('Today is mid-month, so most bills may be paid already.', 'Hoy ya vamos a mitad de mes: muchas cuentas pueden estar pagadas.') })); })(),
            c.paidLines > 0 ? h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('✓ ' + c.paidLines + (c.paidLines === 1 ? ' bill paid this month' : ' bills paid this month') + ' · ' + c.openLines + ' still to pay', '✓ ' + c.paidLines + (c.paidLines === 1 ? ' cuenta pagada este mes' : ' cuentas pagadas este mes') + ' · ' + c.openLines + ' por pagar') }) : null,
            c.pending > 0 ? h('p', { class: 'muted small', style: 'margin:8px 0 0', text: L('Not counted: ' + fmt(c.pending) + ' in purchases still waiting for your decision on the Decide tab.', 'No cuenta: ' + fmt(c.pending) + ' en compras que todavía esperan tu decisión en la pestaña Decidir.') }) : null,
            h('div', { class: 'close-gap' }, h('b', { text: L('Proposed budget, with the changes', 'Presupuesto propuesto, con los cambios') }),
              [[L('We would spend a month', 'Gastaríamos al mes'), c.after, ''], [L('Comes in a month', 'Entra al mes'), c.sel.income, ''], [L('Would be left over a month', 'Nos sobraría al mes'), c.sel.balAfter, c.sel.balAfter >= 0 ? 'pos' : 'neg']].map(function (r) { return h('div', { class: 'crow' }, h('span', { text: r[0] }), h('span', { class: 'mono ' + r[2], text: (r[2] === 'pos' ? '+' : '') + fmt(r[1]) })); }),
              c.real < 0 ? h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('Following the plan this month would be ' + (c.real + c.saving >= 0 ? 'covered: ' + fmt(c.real + c.saving) + ' left.' : 'still short by ' + fmt(-(c.real + c.saving)) + '.'), 'Cumpliendo el plan, este mes ' + (c.real + c.saving >= 0 ? 'cierra: quedan ' + fmt(c.real + c.saving) + '.' : 'aún faltarían ' + fmt(-(c.real + c.saving)) + '.')) }) : null)),
          h('div', { class: 'card' }, h('h2', { text: L('Biggest one-time purchase we can approve now', 'Mayor compra única que podemos aprobar ahora') }),
            h('div', { class: 'big' }, fmt(c.maxPurchase), h('span', { class: 'unit', text: 'COP' })),
            h('div', { class: 'status-line' }, h('span', { class: 'chip ' + (c.maxPurchase > 0 ? 'good' : 'bad'), text: c.maxPurchase > 0 ? L('Passes the rule', 'Pasa la regla') : L('No new purchases', 'Sin compras nuevas') }),
              h('span', { class: 'muted small', text: L('Rule: keep at least ' + mult + '× the cost.', 'Regla: quedar con al menos ' + mult + '× el costo.') })),
            (c.real >= 0 ? h('div', { style: 'margin:10px 0 0' },
              h('div', { class: 'crow' }, h('span', { text: L('Today you can buy up to (' + (mult === 2 ? 'half' : '1/' + mult) + ' of today\'s balance)', 'Hoy puedes comprar hasta (la ' + (mult === 2 ? 'mitad' : '1/' + mult) + ' de tu balance de hoy)') }), h('span', { class: 'mono', text: fmt(c.maxToday) })),
              h('div', { class: 'crow' }, h('span', { text: L('Up to month-end, in total', 'Hasta fin de mes, en total') }), h('span', { class: 'mono', text: fmt(c.maxMonth) })),
              h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('The big number is the smaller of the two: you cannot spend today what only arrives later in the month.', 'El número grande es el menor de los dos: hoy no puedes gastar lo que llega más adelante en el mes.') })) : null),
            (c.real < 0 ? h('p', { class: 'muted small', style: 'margin:8px 0 0', text: L('This month is in the red, so no new purchases yet.', 'Este mes está en rojo, así que todavía no se aprueban compras nuevas.') }) : null), h('p', { style: 'margin:10px 0 0' }, h('a', { href: '#decide', class: 'link', text: L('Check a purchase →', 'Revisar una compra →') })))));
        // prediction for next month
        (function () {
          var hasC = !!(cfg.cashBase) || state.log.size > 0, pctE = cfg.emergPct == null ? 0.5 : cfg.emergPct;
          var pjF = BL.project(c, Date.now(), hasC, pctE, cfg.contPct), f = BL.forecast(c, Array.from(state.items.values()), pjF, { emergPct: pctE, mult: mult });
          var m = f.m, mn = monthName(m.label), mn2 = monthName(f.m2.label), mnx = monthName(new Date(m.label.getFullYear(), m.label.getMonth() + 1, 1)), net = m.netAvail;
          var tone = f.tone, lines = [], rows = [];
          var headTxt = net < 0 ? L(cap(mn) + ' does not add up yet: ' + fmt(-net) + ' short.', cap(mn) + ' todavía no cuadra: faltan ' + fmt(-net) + '.')
            : m.cashPlan < 0 ? L(cap(mn) + ' adds up, but you would end up using the reserve.', cap(mn) + ' cuadra, pero terminarías usando la reserva.')
              : tone === 'warn' ? L(cap(mn) + ' adds up, but it depends on the commissions.', cap(mn) + ' cuadra, pero depende de las comisiones.')
                : L(cap(mn) + ' closes with ' + fmt(net) + ' to spare.', cap(mn) + ' cierra y sobran ' + fmt(net) + '.');
          rows.push([L('Money that comes in', 'Plata que entra'), m.income, 1]);
          if (m.carry > 0) rows.push([L('Left over from the current month', 'Sobrante del mes actual'), m.carry, 1]);
          rows.push([L('Monthly costs, following the plan', 'Costos del mes, cumpliendo el plan'), m.costPlan, -1]);
          if (m.season > 0) rows.push([L('Seasonal costs: ', 'Gastos de temporada: ') + m.seasonNames.map(function (x) { return nm(x.d.name); }).join(', '), m.season, -1]);
          if (m.other + m.mon > 0) rows.push([L('Planned purchases and commitments', 'Compras y compromisos planeados'), m.other + m.mon, -1]);
          if (m.pocket > 0) rows.push([L('Family savings pocket (every month)', 'Ahorro familiar al bolsillo (cada mes)'), m.pocket, -1]);
          rows.push([L('Cushion for surprises (' + Math.round((cfg.contPct || 0) * 100) + '%)', 'Colchón para imprevistos (' + Math.round((cfg.contPct || 0) * 100) + '%)'), m.cont, -1]);
          // recommendations
          if (f.short > 0) {
            var top3 = f.cuts.slice(0, 3).map(function (x) { return nm(x.it.name) + ' −' + fmt(x.extra); });
            lines.push(L('To make ' + mn + ' add up, about ' + fmt(f.short) + ' has to be cut or postponed.' + (top3.length ? ' The easiest cuts: ' + top3.join(', ') + '.' : '') + (f.remain > 0 ? ' Even so ' + fmt(f.remain) + ' would still be missing, so leave a purchase for later or bring in more income.' : ''),
              'Para que ' + mn + ' cuadre hay que recortar o postergar unos ' + fmt(f.short) + '.' + (top3.length ? ' Lo más fácil de recortar: ' + top3.join(', ') + '.' : '') + (f.remain > 0 ? ' Aun así faltarían ' + fmt(f.remain) + ': deja alguna compra para más adelante o consigue más ingreso.' : '')));
          }
          f.later.forEach(function (x) { lines.push(L('Leave “' + nm(x.d.name) + '” for ' + mnx + ': ' + mn + ' would end with ' + fmt(m.cashPlan) + ' and the rule asks for at least ' + mult + '× its cost (' + fmt(mult * x.cop) + ').', 'Deja «' + nm(x.d.name) + '» para ' + mnx + ': ' + mn + ' terminaría con ' + fmt(m.cashPlan) + ' y la regla pide al menos ' + mult + '× su costo (' + fmt(mult * x.cop) + ').')); });
          if (m.season > 0) lines.push(L('You already listed ' + fmt(m.season) + ' of seasonal costs for ' + mn + '. Start setting that money aside now.', 'Ya anotaste ' + fmt(m.season) + ' de gastos de temporada para ' + mn + '. Empieza a apartar esa plata desde ahora.'));
          else lines.push(L('No seasonal costs are listed for ' + mn + ' yet. Check the ideas on the Seasonal tab so nothing catches you by surprise.', 'Todavía no hay gastos de temporada para ' + mn + '. Mira las ideas en la pestaña Temporada para que nada te sorprenda.'));
          if (f.worst < 0 && net >= 0) lines.push(L('Careful: with no commissions (base pay only) ' + mn + ' would end at ' + fmt(f.worst) + '.', 'Ojo: si no hay comisiones (solo el sueldo base), ' + mn + ' quedaría en ' + fmt(f.worst) + '.'));
          if (net > 0 && f.emerg > 0 && m.cashPlan >= 0) lines.push(L('If it goes as planned, put ' + fmt(f.emerg) + ' into the emergency account.', 'Si sale como está planeado, aparta ' + fmt(f.emerg) + ' para la cuenta de emergencias.'));
          if (!(cfg.confirmed > 0) && !(cfg.cashBase || 0)) lines.push(L('Type your cash and confirmed income on Setup so this forecast uses real numbers.', 'Escribe tu efectivo y tu ingreso confirmado en Ajustes para que esta predicción use números reales.'));
          var mini = h('div', { class: 'fc-mini' }, [f.m, f.m2, f.m3].map(function (x, i) {
            return h('div', { class: 'fc-m' }, h('b', { text: cap(monthName(x.label)) }), h('span', { class: 'mono ' + ((x.netAvail == null ? x.netPlan : x.netAvail) < 0 ? 'neg' : 'pos'), text: ((x.netAvail == null ? x.netPlan : x.netAvail) > 0 ? '+' : '') + fmt(x.netAvail == null ? x.netPlan : x.netAvail) }), h('small', { class: 'muted', text: L('cash at the end ', 'efectivo al final ') + fmt(x.cashPlan) }));
          }));
          function openFix() {
            var nk = '';
            nk = (function () { var pp = m.key.split('-'), y = +pp[0], mo = +pp[1] + 1; if (mo > 12) { mo = 1; y++; } return y + '-' + String(mo).padStart(2, '0'); })();
            var cutRows = f.cuts.map(function (x) { return { x: x, on: true, cb: h('input', { type: 'checkbox', checked: true }) }; });
            var movable = m.otherNames.filter(function (x) { return x.cop > 0 && x.d.status !== 'bought'; }).sort(function (a, b) { var pa = (a.d.outcome || 'pending') === 'pending' ? 0 : 1, pb = (b.d.outcome || 'pending') === 'pending' ? 0 : 1; return pa - pb || b.cop - a.cop; });
            var cutSum0 = f.cuts.reduce(function (a, x) { return a + x.extra; }, 0), gap = f.short - cutSum0, auto = {};
            movable.forEach(function (x) { if (gap > 0 && !(x.paid > 0)) { auto[x.d.id] = true; gap -= x.cop; } });
            var mvRows = movable.map(function (x) { return { x: x, cb: h('input', { type: 'checkbox', checked: !!auto[x.d.id] }) }; });
            var res = h('div', { class: 'result' }), applyB = h('button', { class: 'btn', type: 'button', text: L('Apply this proposal', 'Aplicar esta propuesta') }), closeB = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
            function calc() {
              var cuts = 0, mv = 0; cutRows.forEach(function (r) { if (r.cb.checked) cuts += r.x.extra; }); mvRows.forEach(function (r) { if (r.cb.checked) mv += r.x.cop; });
              var nn = net + cuts + mv, nx = f.m2.netPlan - mv, okk = nn >= 0;
              res.className = 'result ' + (okk ? 'good' : 'bad');
              res.replaceChildren(h('span', { class: 'chip ' + (okk ? 'good' : 'bad'), text: okk ? L(cap(mn) + ' closes', cap(mn) + ' cierra') : L('Still short', 'Aún falta') }),
                h('div', { class: 'msg', text: (okk ? L(cap(mn) + ' would close with ' + fmt(nn) + ' left over.', cap(mn) + ' cerraría con ' + fmt(nn) + ' de sobra.') : L(cap(mn) + ' would still be ' + fmt(-nn) + ' short. Move another purchase, cut more or bring in more income.', cap(mn) + ' todavía tendría ' + fmt(-nn) + ' de falta. Mueve otra compra, recorta más o consigue más ingreso.')) + (mv > 0 ? ' ' + L(cap(mnx) + ' would go from ' + fmt(f.m2.netPlan) + ' to ' + fmt(nx) + '.', cap(mnx) + ' pasaría de ' + fmt(f.m2.netPlan) + ' a ' + fmt(nx) + '.') : '') }));
              applyB.disabled = !(cuts > 0 || mv > 0);
            }
            var lab2 = function (r, text, amt) { r.cb.addEventListener('change', calc); return h('label', { style: 'display:flex;gap:10px;align-items:center;padding:6px 0;cursor:pointer' }, r.cb, h('span', { style: 'flex:1', text: text }), h('span', { class: 'mono', text: amt })); };
            var body = h('div', null, res,
              cutRows.length ? h('h3', { class: 'fc-h', text: L('1. Cut here (saves every month)', '1. Recortar aquí (ahorra cada mes)') }) : null,
              cutRows.map(function (r) { return lab2(r, nm(r.x.it.name) + (r.x.cut ? ' (−' + Math.round(r.x.cut * 100) + '%)' : ''), '−' + fmt(r.x.extra)); }),
              mvRows.length ? h('h3', { class: 'fc-h', text: L('2. Leave for ' + mnx, '2. Dejar para ' + mnx) }) : null,
              mvRows.map(function (r) { return lab2(r, nm(r.x.d.name) + (r.x.paid > 0 ? L(' (partly paid)', ' (ya pagada en parte)') : ''), fmt(r.x.cop)); }));
            var card = h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true' }, h('h2', { text: '🌱 ' + L('How to make ' + mn + ' add up', 'Cómo hacer que ' + mn + ' cuadre') }),
              h('p', { class: 'muted small', style: 'margin:0', text: L('Pick what you accept. The result updates as you tick. Home, family, health and insurance stay protected.', 'Elige lo que aceptas. El resultado cambia al marcar. Casa, familia, salud y seguros quedan protegidos.') }), body, h('div', { class: 'acts' }, closeB, applyB));
            var bg = h('div', { class: 'modal-bg' }, card);
            function close() { bg.remove(); document.removeEventListener('keydown', onK, true); }
            function onK(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
            applyB.addEventListener('click', function () {
              applyB.disabled = true; var b = state.db.batch(), base = 'users/' + state.user.uid + '/';
              cutRows.forEach(function (r) { if (r.cb.checked) b.update(state.db.doc(base + 'items/' + r.x.it.id), { cut: r.x.cut }); });
              mvRows.forEach(function (r) { if (r.cb.checked) b.update(state.db.doc(base + 'decisions/' + r.x.d.id), { month: nk }); });
              b.commit().then(function () { toast(L('Applied. ' + cap(mn) + ' now adds up as shown.', 'Aplicado. ' + cap(mn) + ' ahora cuadra como se mostró.')); close(); }, function (e) { applyB.disabled = false; toast(e.message); });
            });
            closeB.addEventListener('click', close); bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
            document.addEventListener('keydown', onK, true); document.body.append(bg); calc();
          }
          var fixBtn = f.short > 0 ? h('button', { class: 'btn small', type: 'button', style: 'margin-top:10px', text: '🌱 ' + L('Propose how to make ' + mn + ' add up', 'Proponer cómo hacer que ' + mn + ' cuadre') }) : null;
          if (fixBtn) fixBtn.addEventListener('click', openNextPlan);
          nodes.push(h('div', { class: 'card fc', style: 'margin-top:14px' },
            h('h2', { text: '🔮 ' + L('How ' + mn + ' looks', 'Cómo viene ' + mn) }),
            h('p', { style: 'margin:0 0 10px' }, h('span', { class: 'chip ' + tone, text: headTxt }), fixBtn ? h('span', null, ' ') : null, fixBtn),
            h('div', { class: 'calc' }, rows.map(function (r) { return h('div', { class: 'crow' }, h('span', { text: r[0] }), h('span', { class: 'mono', text: (r[2] < 0 ? '−' : '') + fmt(r[1]) })); }),
              h('div', { class: 'crow tot' }, h('span', { text: L('= Left over or short in ' + mn, '= Sobra o falta en ' + mn) }), h('span', { class: 'mono' + (net < 0 ? ' neg' : ''), text: (net < 0 ? '−' : '') + fmt(Math.abs(net)) })),
              h('div', { class: 'crow' }, h('span', { text: L('Cash at the end of ' + mn + ' if it goes like this', 'Efectivo a fin de ' + mn + ' si sale así') }), h('span', { class: 'mono' + (m.cashPlan < 0 ? ' neg' : ''), text: (m.cashPlan < 0 ? '−' : '') + fmt(Math.abs(m.cashPlan)) }))),
            h('h3', { class: 'fc-h', text: L('What I recommend', 'Qué te recomiendo') }),
            h('ul', { class: 'small fc-ul' }, lines.map(function (t) { return h('li', { text: t }); })),
            h('h3', { class: 'fc-h', text: L('And the months after', 'Y los meses que siguen') }), mini,
            h('p', { class: 'muted small', style: 'margin:10px 0 0' }, L('Uses the scenario “', 'Usa el escenario «') + nm(sc && sc.name) + L('” and today\'s costs. ', '» y los costos de hoy. '), h('a', { href: '#season', class: 'link', text: L('Add seasonal costs →', 'Agregar gastos de temporada →') }))));
        })();
        var tile = function (label, v, sub, cls) { return h('div', { class: 'card tile' }, h('div', { class: 'label', text: label }), h('div', { class: 'val ' + (cls || ''), text: fmt(v) }), h('div', { class: 'sub', text: sub })); };
        var planBtn = h('button', { class: 'btn small', type: 'button', text: '🌱 ' + L('Propose a savings plan', 'Proponer plan de ahorro') }); planBtn.addEventListener('click', openPlan);
        var t4 = tile(L('Left over with the savings plan', 'Lo que sobra con el plan de ahorro'), c.sel.balAfter, usd(c.sel.balAfter), c.sel.balAfter < 0 ? 'neg' : 'pos');
        t4.append(h('div', { class: 'sub', text: L('if we keep the planned cuts: ', 'si cumplimos los recortes planeados: ') + '−' + fmt(c.saving) }), h('div', { style: 'margin-top:10px' }, planBtn));
        nodes.push(h('div', { class: 'grid g4', style: 'margin-top:14px' }, tile(L('What we spend a month', 'Lo que gastamos al mes'), c.total, usd(c.total)), tile(L('What comes in a month', 'Lo que entra al mes'), c.sel.income, usd(c.sel.income)), tile(L('In a normal month (no one-time purchases) left over or short', 'En un mes normal (sin compras únicas) sobra o falta'), c.sel.balNow, usd(c.sel.balNow), c.sel.balNow < 0 ? 'neg' : 'pos'), t4));
        // groups: donut + rows
        var gs = GROUPS.filter(function (g) { return c.groups[g] && c.groups[g].cop > 0; });
        var gcard = h('div', { class: 'card' }, h('h2', { text: L('Where the money goes, by group', 'A dónde va el dinero, por grupo') }));
        var gl = h('div', { class: 'grp-list' });
        gs.forEach(function (g) {
          var v = c.groups[g], info = groupInfo(g), pc = c.total ? v.cop / c.total * 100 : 0;
          gl.append(h('a', { href: '#budget', class: 'grp-row', title: info[1] }, h('span', { class: 'emo', 'aria-hidden': 'true', text: GEMO[g] }), h('span', { class: 'gn' }, h('b', { text: info[0] }), h('span', { class: 'track' }, h('i', { style: 'width:' + pc.toFixed(1) + '%;background:' + gcol(g) }))), h('span', { class: 'v mono' }, fmt(v.cop), h('small', { text: pc.toFixed(1) + '%' }))));
        });
        gcard.append(h('div', { class: 'grp-wrap' }, h('div', { class: 'donut-box' }, donut(c)), gl), h('p', { class: 'muted small', style: 'margin:10px 0 0', text: L('Costs range from ', 'Los costos van de ') + fmt(c.lowTotal) + L(' to ', ' a ') + fmt(c.highTotal) + L(' COP depending on the lines with a range.', ' COP según las líneas con rango.') }));
        var all = []; c.scenarios.forEach(function (s) { all.push(Math.abs(s.balNow), Math.abs(s.balAfter)); }); var mx = Math.max.apply(null, all.concat([1]));
        var dline = function (label, v) { var w = Math.abs(v) / mx * 50, left = v >= 0 ? 50 : 50 - w; return h('div', { class: 'div-line' }, h('span', { text: label }), h('div', { class: 'div-track' }, h('i', { class: v >= 0 ? 'pos' : 'neg', style: 'left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%' })), h('span', { class: 'vv', text: (v > 0 ? '+' : '') + fmt(v) })); };
        var scard = h('div', { class: 'card' }, h('h2', { text: L('What is left over each month, by how much comes in', 'Lo que sobra cada mes, según cuánto entre') }));
        c.scenarios.forEach(function (s, i) { scard.append(h('div', { class: 'div-row' }, h('div', { class: 't' }, h('span', { text: nm(cfg.scenarios[i].name) }), h('span', { class: 'muted small mono', text: L('income ', 'ingreso ') + fmt(s.income) })), dline(L('Spending the same', 'Gastando igual'), s.balNow), dline(L('With the plan', 'Con el plan'), s.balAfter))); });
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, gcard, scard));
        // coverage + this week
        var cov = c.total ? c.sel.income / c.total * 100 : 0, covPlan = (c.total - c.saving) ? c.sel.income / (c.total - c.saving) * 100 : 0, ct = cov >= 100 ? 'good' : cov >= 90 ? 'warn' : 'bad';
        var covCard = h('div', { class: 'card cov' }, h('h2', { text: L('Does our income cover the month?', '¿Nos alcanza el ingreso para el mes?') }), h('div', { class: 'cov-in' }, ring(cov, ct, L('Income covers ', 'El ingreso cubre ') + Math.round(cov) + L('% of the costs', '% de los costos')),
          h('div', null, h('p', { style: 'margin:0', text: L('Today our income covers ', 'Hoy el ingreso cubre el ') + Math.round(cov) + L('% of the costs.', '% de los costos.') }), h('p', { class: 'muted small', style: 'margin:6px 0 0', text: L('With the savings plan it covers ', 'Con el plan de ahorro cubre el ') + Math.round(covPlan) + '%.' }), h('span', { class: 'chip ' + ct, text: cov >= 100 ? L('It covers', 'Alcanza') : L('Falls short', 'No alcanza') }))));
        var ew = evalWeek(0), fc = { good: ['🌿', L('A good week so far', 'Buena semana hasta ahora')], warn: ['🧡', L('Keep an eye on it', 'Hay que cuidarlo')], bad: ['🌧️', L('A tough week', 'Una semana difícil')], mute: ['📝', L('No records yet this week', 'Aún sin registros esta semana')] }[ew.code];
        var wkCard = h('div', { class: 'card' }, h('h2', { text: L('This week', 'Esta semana') }), h('div', { class: 'wk-mini' }, h('span', { class: 'wk-face', 'aria-hidden': 'true', text: fc[0] }), h('div', null, h('b', { text: fc[1] }), h('p', { class: 'muted small', style: 'margin:4px 0 0', text: ew.recs.length ? ew.recs[0].text : '' }))), h('p', { style: 'margin:10px 0 0' }, h('a', { href: '#week', class: 'link', text: L('Open the weekly review →', 'Abrir la evaluación semanal →') })));
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, covCard, wkCard));
        (function () { var lc = limitCard(); if (lc) nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, lc)); })();
        // family savings pocket
        (function () {
          if (!(c.reserve > 0 || cfg.pocketBase > 0)) return;
          var p12 = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, cfg.emergPct == null ? 0.5 : cfg.emergPct, cfg.contPct), ms3 = p12.months[3], ms12 = p12.months[p12.months.length - 1];
          nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: '🏦 ' + L('Family savings pocket', 'Bolsillo de ahorro familiar') }),
            h('div', { class: 'big mono', style: 'font-size:28px;margin:4px 0', text: fmt(c.pocket) + ' COP' }),
            h('p', { class: 'muted small', style: 'margin:0 0 6px', text: L('Every month, from day 1, ' + fmt(c.reserve) + ' leaves the month and goes into this pocket, whatever the month brings. It does not count as money to spend.', 'Cada mes, desde el día 1, salen ' + fmt(c.reserve) + ' del mes y entran a este bolsillo, pase lo que pase. No cuenta como plata para gastar.') }),
            h('p', { class: 'small', style: 'margin:0', text: L('In ' + c.pocketMonths + ' month(s) so far' + (cfg.pocketBase ? ', starting from ' + fmt(cfg.pocketBase) : '') + '. By ' + monthLong(ms3.key) + ': ' + fmt(ms3.pocketBal) + '. By ' + monthLong(ms12.key) + ': ' + fmt(ms12.pocketBal) + '.', 'Van ' + c.pocketMonths + ' mes(es)' + (cfg.pocketBase ? ', desde ' + fmt(cfg.pocketBase) : '') + '. A ' + monthLong(ms3.key) + ': ' + fmt(ms3.pocketBal) + '. A ' + monthLong(ms12.key) + ': ' + fmt(ms12.pocketBal) + '.') })));
        })();
        // emergency account
        (function () {
          var pct = cfg.emergPct == null ? 0.5 : cfg.emergPct, left = c.sel.balAfter, mo = left > 0 ? left * pct : 0;
          var p12 = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, pct, cfg.contPct), tot = p12.months[p12.months.length - 1].emerg || 0;
          nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: '🛟 ' + L('Emergency account', 'Cuenta de emergencias') }),
            h('p', { style: 'margin:0 0 6px' }, left > 0
              ? L('Each month, of the ' + fmt(left) + ' that is left with the savings plan, ' + Math.round(pct * 100) + '% goes into a separate account: ', 'Cada mes, de los ' + fmt(left) + ' que sobran con el plan de ahorro, el ' + Math.round(pct * 100) + '% se aparta en una cuenta aparte: ')
              : L('With the savings plan nothing is left over yet. As soon as something is, ' + Math.round(pct * 100) + '% goes into a separate account for emergencies.', 'Con el plan de ahorro todavía no sobra. Apenas sobre algo, el ' + Math.round(pct * 100) + '% se aparta en una cuenta aparte para emergencias.'),
              left > 0 ? h('b', { class: 'mono', text: fmt(mo) + ' COP' }) : null),
            h('p', { class: 'muted small', style: 'margin:0', text: L('In twelve months that adds up to ' + fmt(tot) + ' COP. You can change the percentage on Setup.', 'En doce meses eso suma ' + fmt(tot) + ' COP. Puedes cambiar el porcentaje en Ajustes.') })));
        })();
        // projection
        var pj = BL.project(c, Date.now(), !!(cfg.cashBase) || state.log.size > 0, cfg.emergPct == null ? 0.5 : cfg.emergPct, cfg.contPct);
        var q = h('tbody');
        pj.quarters.forEach(function (qq) {
          q.append(h('tr', null, h('td', null, h('b', { text: L('Q', 'T') + qq.n }), h('span', { class: 'muted small', text: ' ' + monthShort(qq.from) + '–' + monthShort(qq.to) })), h('td', { class: 'n mono', text: fmt(qq.income) }), h('td', { class: 'n mono', text: fmt(qq.cost) }), h('td', { class: 'n mono', text: qq.one ? '−' + fmt(qq.one) : '–' }),
            h('td', { class: 'n mono ' + (qq.net < 0 ? 'neg' : 'pos'), text: (qq.net > 0 ? '+' : '') + fmt(qq.net) }), h('td', { class: 'n mono ' + (qq.cashPlan < 0 ? 'neg' : ''), text: fmt(qq.cashPlan) }), h('td', { class: 'n mono', text: fmt(qq.emerg) })));
        });
        var qt = h('table', null, h('thead', null, h('tr', null, [L('Quarter', 'Trimestre'), L('Comes in', 'Entra'), L('Goes out (with the plan)', 'Sale (con el plan)'), L('One-time expenses, surprises and family savings', 'Gastos únicos, imprevistos y ahorro familiar'), L('Left over or short', 'Sobra o falta'), L('Money saved up by the end', 'Plata acumulada al final'), L('Of that, set aside for emergencies', 'De eso, aparte para emergencias')].map(function (t, i) { return h('th', { class: i ? 'n' : '', text: t }); }))), q);
        var legend = h('div', { class: 'legend' }, h('span', null, h('i', { class: 'sw plan' }), L('If we follow the savings plan', 'Si seguimos el plan de ahorro')), h('span', null, h('i', { class: 'sw now' }), L('If we keep spending the same', 'Si seguimos gastando igual')), h('span', null, h('i', { class: 'sw dia' }), L('One-time expense', 'Gasto único')));
        nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: '📈 ' + L('The next twelve months, by quarter', 'Los próximos doce meses, por trimestre') }), h('p', { class: 'lead', style: 'margin:0 0 8px', text: (function () { var q1 = pj.quarters[0]; return L('From January to March, with the savings plan, ', 'De enero a marzo, con el plan de ahorro, ') + (q1.net >= 0 ? L('we have ' + fmt(q1.net) + ' left over.', 'nos sobran ' + fmt(q1.net) + '.') : L('we are ' + fmt(-q1.net) + ' short.', 'nos faltan ' + fmt(-q1.net) + '.')); })() }), legend, projChart(pj), h('div', { class: 'scroll', style: 'margin-top:10px' }, qt),
          h('p', { class: 'muted small', style: 'margin:10px 0 0', text: L('Uses the scenario “', 'Usa el escenario «') + nm(sc && sc.name) + L('”, today\'s costs and each one-time expense in its own month (the brakes in January), plus a cushion of ' + Math.round((cfg.contPct || 0) * 100) + '% of the costs for surprises. Cash starts from ', '», los costos de hoy y cada gasto único en su mes (los frenos en enero), más un colchón del ' + Math.round((cfg.contPct || 0) * 100) + '% de los costos para imprevistos. El efectivo parte de ') + fmt(pj.start) + L(' at the end of this month.', ' al final de este mes.') + ((cfg.cashBase || 0) ? '' : L(' Your cash on Setup is 0, so type the real figure for a truer projection.', ' Tu efectivo en Ajustes está en 0: escribe la cifra real para una proyección más cierta.')) })));
        // savings + one-offs
        var top = Array.from(state.items.values()).map(function (i) { return { i: i, r: c.rows[i.id] }; }).filter(function (x) { return x.r && x.r.saving > 0; }).sort(function (a, b) { return b.r.saving - a.r.saving; }).slice(0, 8);
        var sav = h('div', { class: 'card' }, h('h2', { text: L('Savings plan: biggest cuts', 'Plan de ahorro: los mayores recortes') })), lst = h('div', { class: 'list' });
        top.forEach(function (x) { lst.append(h('div', { class: 'li' }, h('span', { text: nm(x.i.name) + ' · ' + Math.round(x.r.cut * 100) + '%' }), h('span', { class: 'r', text: '−' + fmt(x.r.saving) }))); });
        if (!top.length) lst.append(h('div', { class: 'empty', text: L('No cuts set.', 'Sin recortes definidos.') }));
        var pb2 = h('button', { class: 'btn sec small', type: 'button', text: '🌱 ' + L('Propose a savings plan', 'Proponer plan de ahorro') }); pb2.addEventListener('click', openPlan);
        sav.append(lst, h('p', { style: 'margin:10px 0 0', class: 'small' }, L('Total saving: ', 'Ahorro total: '), h('b', { class: 'mono', text: fmt(c.saving) + ' COP' }), L(' a month. Edit cuts on ', ' al mes. Edita los recortes en '), h('a', { href: '#budget', text: L('Budget', 'Presupuesto') }), '.'), h('div', { style: 'margin-top:10px' }, pb2));
        var oo = h('div', { class: 'card' }, h('h2', { text: L('Planned purchases and commitments', 'Compras y compromisos planeados') })), ol = h('div', { class: 'list' });
        c.decs.filter(function (x) { return x.d.status !== 'bought' && x.d.outcome !== 'drop'; }).sort(function (a, b) { return (a.d.month || '').localeCompare(b.d.month || ''); }).forEach(function (x) { ol.append(h('div', { class: 'li' }, h('span', null, nm(x.d.name), ' ', x.d.kind ? h('span', { class: 'chip', text: x.d.kind === 'surprise' ? L('surprise', 'imprevisto') : L('seasonal', 'temporada') }) : chip(x.v.code), x.d.month ? h('div', { class: 'muted small', text: monthLong(x.d.month) }) : null), h('span', { class: 'r', text: fmt(x.cop) }))); });
        if (!ol.childNodes.length) ol.append(h('div', { class: 'empty', text: L('Nothing planned.', 'Nada planeado.') }));
        oo.append(ol, h('p', { style: 'margin:10px 0 0' }, h('a', { href: '#decide', class: 'link', text: L('Open Decide →', 'Abrir Decidir →') })));
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, sav, oo));
        var fx = h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Exchange-rate exposure', 'Exposición al tipo de cambio') }),
          h('div', { class: 'list' },
            h('div', { class: 'li' }, h('span', { text: L('Net euros per month (euro income − euro costs)', 'Euros netos por mes (ingreso en euros − costos en euros)') }), h('span', { class: 'r', text: '€ ' + fmt(c.fx.netEur) })),
            h('div', { class: 'li' }, h('span', { text: L('If EUR/COP rises 100 pesos, the balance changes by', 'Si EUR/COP sube 100 pesos, el balance cambia en') }), h('span', { class: 'r', text: (c.fx.netEur * 100 > 0 ? '+' : '') + fmt(c.fx.netEur * 100) })),
            h('div', { class: 'li' }, h('span', { text: L('Net dollars per month (base + commissions − dollar costs)', 'Dólares netos por mes (base + comisiones − costos en dólares)') }), h('span', { class: 'r', text: '$ ' + fmt(c.fx.netUsd) })),
            h('div', { class: 'li' }, h('span', { text: L('If USD/COP rises 100 pesos, the balance changes by', 'Si USD/COP sube 100 pesos, el balance cambia en') }), h('span', { class: 'r', text: (c.fx.netUsd * 100 > 0 ? '+' : '') + fmt(c.fx.netUsd * 100) }))),
          h('p', { class: 'muted small', style: 'margin:8px 0 0', text: L('Rates now: USD/COP ', 'Tasas ahora: USD/COP ') + plain(cfg.usd) + ' · EUR/COP ' + plain(cfg.eur) + (cfg.useBuffer ? ' · ' + L('safety margin ', 'margen ') + (cfg.buffer * 100).toFixed(1) + '%' : '') }));
        nodes.push(fx);
        el.replaceChildren.apply(el, nodes);
      }
    };
  }

  /* ---------- Excel copy ---------- */
  async function exportXlsx() {
    if (!window.XLSX) { toast(L('The Excel library did not load. Try again in a moment.', 'La librería de Excel no cargó. Intenta de nuevo en un momento.')); return; }
    var c = state.calc, cfg = state.cfg, X = window.XLSX, wb = X.utils.book_new();
    var bud = [[L('Group', 'Grupo'), L('Item', 'Concepto'), L('Currency', 'Moneda'), L('Amount / month', 'Monto / mes'), L('Tier', 'Nivel'), L('Monthly COP', 'COP mensual'), L('Cut %', '% recorte'), L('Saving COP', 'Ahorro COP'), L('Cost after cut COP', 'Costo tras recorte COP'), L('Note', 'Nota')]];
    GROUPS.forEach(function (g) {
      Array.from(state.items.values()).filter(function (i) { return i.group === g; }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function (i) {
        var r = c.rows[i.id]; bud.push([groupInfo(g)[0], nm(i.name), i.cur, Math.round(r.native * 100) / 100, tierName(i.tier), Math.round(r.cop), r.cut, Math.round(r.saving), Math.round(r.after), nm(i.note)]);
      });
    });
    bud.push([], [L('TOTAL', 'TOTAL'), '', '', '', '', Math.round(c.total), '', Math.round(c.saving), Math.round(c.after)]);
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(bud), L('Budget', 'Presupuesto'));
    var grp = [[L('Group', 'Grupo'), L('COP / month', 'COP / mes'), L('% of costs', '% de costos'), L('Saving plan COP', 'Plan de ahorro COP')]];
    GROUPS.forEach(function (g) { var v = c.groups[g]; grp.push([groupInfo(g)[0], Math.round(v.cop), c.total ? v.cop / c.total : 0, Math.round(v.saving)]); });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(grp), L('Groups', 'Grupos'));
    var sc = [[L('Scenario', 'Escenario'), L('Income COP', 'Ingreso COP'), L('Balance now', 'Balance actual'), L('Balance with plan', 'Balance con plan')]];
    c.scenarios.forEach(function (s, i) { sc.push([nm(cfg.scenarios[i].name), Math.round(s.income), Math.round(s.balNow), Math.round(s.balAfter)]); });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(sc), L('Scenarios', 'Escenarios'));
    var dc = [[L('What', 'Qué'), L('Cost', 'Costo'), L('Currency', 'Moneda'), L('Type', 'Tipo'), L('Status', 'Estado'), L('Cost in COP', 'Costo en COP'), L('Verdict', 'Veredicto')]];
    c.decs.forEach(function (x) { dc.push([nm(x.d.name), x.d.cost, x.d.cur, x.d.type === 'monthly' ? L('Monthly', 'Mensual') : L('One-time', 'Único'), x.d.status === 'bought' ? L('Bought', 'Comprado') : L('Plan', 'Planeado'), Math.round(x.cop), { A: L('Approved', 'Aprobado'), W: L('Wait', 'Esperar'), N: 'No', B: L('Bought', 'Comprado') }[x.v.code]]); });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(dc), L('Decisions', 'Decisiones'));
    var lg = [[L('Date', 'Fecha'), L('Type', 'Tipo'), L('Amount', 'Monto'), L('Currency', 'Moneda'), L('COP', 'COP'), L('Note', 'Nota')]];
    Array.from(state.log.values()).sort(function (a, b) { return b.at - a.at; }).forEach(function (e) { lg.push([new Date(e.at).toISOString().slice(0, 10), e.kind, e.amount, e.cur, Math.round(e.cop), e.note || '']); });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(lg), L('Log', 'Registro'));
    try { X.writeFile(wb, 'Panta Mazi export.xlsx'); toast(L('Excel copy saved.', 'Copia en Excel guardada.')); } catch (e) { toast(L('Could not save the file.', 'No se pudo guardar el archivo.')); }
  }

  /* ---------- My goals & tasks (private) ---------- */
  /* ---------- WEEKLY REVIEW ---------- */
  function weekRange(off) {
    var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * off);
    var e = new Date(d); e.setDate(e.getDate() + 7); return { s: d.getTime(), e: e.getTime(), sd: d, ed: new Date(e.getTime() - 86400000) };
  }
  function dayFmt(d) { return d.toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US', { day: 'numeric', month: 'short' }); }
  function evalWeek(off) {
    var c = state.calc, cfg = state.cfg, w = weekRange(off), mult = c.mult;
    var ent = Array.from(state.log.values()).filter(function (x) { return x.at >= w.s && x.at < w.e; });
    var spent = 0, inc = 0, bills = 0, byItem = {}, byTier = {};
    ent.forEach(function (x) {
      if (x.kind === 'income') inc += x.cop; else if (x.kind === 'bill' || x.decId) bills += x.cop;
      else { spent += x.cop; var it = x.itemId && state.items.get(x.itemId), t = it ? it.tier : 'flex', k = it ? nm(it.name) : (x.note || L('Other', 'Otro')); byTier[t] = (byTier[t] || 0) + x.cop; byItem[k] = (byItem[k] || 0) + x.cop; }
    });
    var pool = 0; state.items.forEach(function (it) { var r = c.rows[it.id]; if (r && (it.tier === 'flex' || it.tier === 'disc' || r.ranged)) pool += r.after; });
    var allow = pool * 7 / 30.4, ratio = allow ? spent / allow : 0;
    var top = Object.keys(byItem).sort(function (a, b) { return byItem[b] - byItem[a]; })[0];
    var checks = [], recs = [], pts = 0, max = 0;
    function chk(tone, title, text, p) { checks.push({ tone: tone, title: title, text: text }); max++; if (p) pts += p; }
    var hasData = ent.length > 0;
    // 1 variable spending
    if (hasData) {
      if (ratio <= 1) chk('good', L('Everyday spending', 'Gasto del día a día'), L('You spent ', 'Gastaron ') + fmt(spent) + L(' of a weekly limit of ', ' de un tope semanal de ') + fmt(allow) + '.', 1);
      else if (ratio <= 1.2) chk('warn', L('Everyday spending', 'Gasto del día a día'), L('Slightly over: ', 'Un poco por encima: ') + fmt(spent) + L(' against a limit of ', ' contra un tope de ') + fmt(allow) + '.', 0.5);
      else chk('bad', L('Everyday spending', 'Gasto del día a día'), L('Over the limit: ', 'Por encima del tope: ') + fmt(spent) + L(' against ', ' contra ') + fmt(allow) + ' (' + Math.round(ratio * 100) + '%).', 0);
      // 2 non-essential share
      var disc = byTier.disc || 0;
      if (spent > 0 && disc / spent > 0.4) chk('warn', L('Non-essentials', 'Lo no esencial'), Math.round(disc / spent * 100) + L('% of the spending went to non-essentials (', '% del gasto fue a lo no esencial (') + fmt(disc) + ').', 0);
      else chk('good', L('Non-essentials', 'Lo no esencial'), L('Non-essential spending stayed under control.', 'Lo no esencial se mantuvo bajo control.'), 1);
    }
    // 3 logging
    chk(hasData ? 'good' : (off === 0 ? 'warn' : 'bad'), L('Records', 'Registros'), hasData ? ent.length + L(' entries logged this week.', ' registros esta semana.') : L('Nothing was logged this week, so the brain cannot judge it.', 'No se registró nada esta semana, así que el cerebro no puede evaluarla.'), hasData ? 1 : 0);
    // 4 structure
    var bal = c.sel.balAfter;
    chk(bal >= 0 ? 'good' : 'bad', L('Monthly balance with the plan', 'Balance mensual con el plan'), (bal >= 0 ? '+' : '') + fmt(bal) + L(' a month', ' al mes') + (bal >= 0 ? L(': the month closes.', ': el mes cierra.') : L(': the month does not close.', ': el mes no cierra.')), bal >= 0 ? 1 : 0);
    // 5 purchases
    var boughtWk = c.decs.filter(function (x) { return x.d.status === 'bought' && (x.d.boughtAt || 0) >= w.s && (x.d.boughtAt || 0) < w.e; });
    if (boughtWk.length) chk(c.available >= 0 ? 'good' : 'warn', L('Purchases', 'Compras'), boughtWk.map(function (x) { return nm(x.d.name); }).join(', ') + (c.available >= 0 ? L(': still within the rule.', ': dentro de la regla.') : L(': the month is now in the red.', ': el mes quedó en rojo.')), c.available >= 0 ? 1 : 0);
    // 6 decisions against the rule
    var against = c.decs.filter(function (x) { return !x.d.kind && x.d.outcome === 'go' && x.d.status !== 'bought' && (x.v.code === 'N' || x.v.code === 'W'); });
    if (off === 0 && against.length) chk('warn', L('Decisions', 'Decisiones'), L('You decided to go ahead with ', 'Decidiste hacer ') + against.map(function (x) { return nm(x.d.name); }).join(', ') + L(' although the rule says wait or no.', ' aunque la regla dice esperar o no.'), 0);
    // recommendations
    var next = c.decs.filter(function (x) { return x.d.status !== 'bought' && x.d.type !== 'monthly' && (x.d.month || '') && x.d.month <= (function () { var n = new Date(); n.setMonth(n.getMonth() + 1); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); })(); });
    if (hasData && ratio > 1) recs.push({ tone: 'bad', text: L('Slow down on ', 'Frena ') + (top || L('everyday spending', 'el gasto diario')) + L(' (', ' (') + fmt(byItem[top] || 0) + L(' this week). Aim for ', ' esta semana). Apunta a ') + fmt(allow) + L(' next week.', ' la próxima semana.') });
    if (hasData && (byTier.disc || 0) / (spent || 1) > 0.4) recs.push({ tone: 'warn', text: L('Postpone outings, clothes and platforms for a week. They are the easiest cuts and touch nothing essential.', 'Aplaza salidas, ropa y plataformas por una semana. Son los recortes más fáciles y no tocan lo esencial.') });
    if (!hasData) recs.push({ tone: 'warn', text: L('Log what you spend on the Log page, even small things. Without it the brain only guesses.', 'Registra lo que gastas en Registro, aunque sea poco. Sin eso el cerebro solo adivina.'), link: ['#log', L('Open Log', 'Abrir Registro')] });
    if (bal < 0) recs.push({ tone: 'bad', text: L('With today\'s costs the month does not close. Review a savings plan.', 'Con los costos de hoy el mes no cierra. Revisa un plan de ahorro.'), plan: true });
    if (!(cfg.cashBase || 0) && !state.log.size) recs.push({ tone: 'warn', text: L('Type your real cash on Setup. Today it says 0, so every verdict is cautious.', 'Escribe tu efectivo real en Ajustes. Hoy dice 0, así que todo veredicto es cauteloso.'), link: ['#setup', L('Open Setup', 'Abrir Ajustes')] });
    if (against.length && off === 0) recs.push({ tone: 'warn', text: L('Before buying ', 'Antes de comprar ') + nm(against[0].d.name) + L(', wait until it passes the ', ', espera a que pase la regla de ') + mult + '×.' });
    if (next.length) { var tot = next.reduce(function (a, x) { return a + x.cop; }, 0); recs.push({ tone: 'warn', text: L('Set aside ', 'Separa ') + fmt(tot) + L(' for what is coming: ', ' para lo que viene: ') + next.slice(0, 3).map(function (x) { return nm(x.d.name); }).join(', ') + '.' }); }
    if (hasData && ratio <= 1) recs.unshift({ tone: 'good', text: L('Good control. Keep the same pace and the plan holds.', 'Buen control. Mantén el mismo ritmo y el plan se sostiene.') });
    var score = max ? pts / max : 0, code = !hasData ? 'mute' : score >= 0.8 ? 'good' : score >= 0.55 ? 'warn' : 'bad';
    return { w: w, ent: ent, spent: spent, inc: inc, bills: bills, allow: allow, ratio: ratio, checks: checks, recs: recs.slice(0, 5), code: code, hasData: hasData, top: top };
  }
  function buildWeek() {
    var el = h('section'); var offSel = h('select', { id: 'wk-off', 'aria-label': L('Week', 'Semana') });
    offSel.addEventListener('change', function () { eph.wk = +offSel.value; api.sync(); });
    var api = {
      el: el,
      sync: function () {
        var off = eph.wk || 0, ev = evalWeek(off), c = state.calc;
        var wl = function (o) { var w = weekRange(o); return (o === 0 ? L('This week', 'Esta semana') : o === 1 ? L('Last week', 'Semana pasada') : L(o + ' weeks ago', 'Hace ' + o + ' semanas')) + ' · ' + dayFmt(w.sd) + ' – ' + dayFmt(w.ed); };
        offSel.replaceChildren.apply(offSel, [0, 1, 2, 3, 4, 5].map(function (o) { return h('option', { value: String(o), text: wl(o) }); })); offSel.value = String(off);
        var face = { good: ['🌿', L('A good week', 'Una buena semana'), L('We handled the money well.', 'Manejamos bien el dinero.')], warn: ['🧡', L('Keep an eye on it', 'Hay que cuidarlo'), L('Mostly fine, with things to adjust.', 'En general bien, con cosas por ajustar.')], bad: ['🌧️', L('A tough week', 'Una semana difícil'), L('The money got away from us a bit. Here is how to fix it.', 'El dinero se nos fue un poco. Así se arregla.')], mute: ['📝', L('Not enough data', 'Faltan datos'), L('Log your spending to get the review.', 'Registra tus gastos para tener la evaluación.')] }[ev.code];
        var pct = ev.allow ? Math.min(100, ev.spent / ev.allow * 100) : 0;
        var tone = ev.ratio <= 1 ? 'good' : ev.ratio <= 1.2 ? 'warn' : 'bad';
        var nodes = [h('div', { class: 'page-title' }, h('h1', { text: L('Weekly review', 'Evaluación semanal') }), h('p', { text: L('Every week the brain checks whether we handled the money well.', 'Cada semana el cerebro revisa si manejamos bien el dinero.') })),
          h('div', { class: 'row', style: 'margin-bottom:12px;max-width:420px' }, h('label', { class: 'f', for: 'wk-off', style: 'flex:1' }, L('Week', 'Semana'), offSel)),
          h('div', { class: 'card wk-hero ' + ev.code }, h('div', { class: 'wk-face', 'aria-hidden': 'true', text: face[0] }), h('div', null, h('h2', { text: face[1] }), h('p', { text: face[2] }), h('span', { class: 'chip ' + (ev.code === 'mute' ? 'mute' : ev.code), text: wl(off) }))),
          h('div', { class: 'grid g4', style: 'margin-top:14px' },
            h('div', { class: 'card tile' }, h('div', { class: 'label', text: L('Everyday spending', 'Gasto del día a día') }), h('div', { class: 'val', text: fmt(ev.spent) }), h('div', { class: 'sub', text: L('limit ', 'tope ') + fmt(ev.allow) })),
            h('div', { class: 'card tile' }, h('div', { class: 'label', text: L('Income logged', 'Ingresos registrados') }), h('div', { class: 'val pos', text: '+' + fmt(ev.inc) }), h('div', { class: 'sub', text: L('this week', 'esta semana') })),
            h('div', { class: 'card tile' }, h('div', { class: 'label', text: L('Bills paid', 'Cuentas pagadas') }), h('div', { class: 'val', text: fmt(ev.bills) }), h('div', { class: 'sub', text: L('this week', 'esta semana') })),
            h('div', { class: 'card tile' }, h('div', { class: 'label', text: L('Entries', 'Registros') }), h('div', { class: 'val', text: String(ev.ent.length) }), h('div', { class: 'sub', text: ev.top ? L('most: ', 'más: ') + ev.top : '–' })))];
        if (ev.hasData) nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('Spending against the weekly limit', 'Gasto contra el tope semanal') }), h('div', { class: 'wk-bar' }, h('i', { class: tone, style: 'width:' + pct.toFixed(1) + '%' })), h('p', { class: 'muted small', style: 'margin:8px 0 0', text: Math.round(ev.ratio * 100) + '% · ' + (ev.ratio <= 1 ? L('within the limit', 'dentro del tope') : L('over the limit', 'por encima del tope')) + ' · ' + L('The limit is what the plan leaves for variable lines, spread over the week.', 'El tope es lo que el plan deja para las líneas variables, repartido en la semana.') })));
        var chk = h('div', { class: 'list' }); ev.checks.forEach(function (k) { chk.append(h('div', { class: 'li wk-li' }, h('span', { class: 'chip ' + k.tone, text: { good: L('Good', 'Bien'), warn: L('Watch', 'Ojo'), bad: L('Fix', 'Ajustar') }[k.tone] }), h('div', { class: 'wk-t' }, h('b', { text: k.title }), h('div', { class: 'muted small', text: k.text })))); });
        var rc = h('div', { class: 'list' });
        ev.recs.forEach(function (r) {
          var li = h('div', { class: 'li wk-li' }, h('span', { class: 'chip ' + r.tone, text: { good: '✓', warn: '!', bad: '!' }[r.tone], 'aria-label': r.tone }), h('div', { class: 'wk-t' }, h('div', { text: r.text })));
          if (r.link) li.lastChild.append(h('a', { href: r.link[0], class: 'link small', text: r.link[1] }));
          if (r.plan) { var pb = h('button', { class: 'btn small', type: 'button', text: L('Propose a savings plan', 'Proponer plan de ahorro') }); pb.addEventListener('click', function () { openPlan(); }); li.lastChild.append(pb); }
          rc.append(li);
        });
        if (!ev.recs.length) rc.append(h('div', { class: 'empty', text: L('Nothing to fix.', 'Nada por ajustar.') }));
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, h('div', { class: 'card' }, h('h2', { text: L('How the week went', 'Cómo salió la semana') }), chk), h('div', { class: 'card' }, h('h2', { text: L('What the brain recommends', 'Lo que recomienda el cerebro') }), rc)));
        var hist = h('div', { class: 'list' });
        [0, 1, 2, 3, 4, 5].forEach(function (o) {
          var e2 = evalWeek(o), nm2 = { good: L('Good', 'Buena'), warn: L('Watch', 'Ojo'), bad: L('Tough', 'Difícil'), mute: L('No data', 'Sin datos') }[e2.code];
          var b = h('button', { class: 'wk-row', type: 'button', 'aria-pressed': String(o === off) }, h('span', { text: wl(o) }), h('span', { class: 'mono small', text: e2.hasData ? fmt(e2.spent) + ' / ' + fmt(e2.allow) : '–' }), h('span', { class: 'chip ' + e2.code, text: nm2 }));
          b.addEventListener('click', function () { eph.wk = o; api.sync(); }); hist.append(b);
        });
        nodes.push(h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('The last six weeks', 'Las últimas seis semanas') }), hist));
        el.replaceChildren.apply(el, nodes);
      }
    };
    return api;
  }

  function checkBox(get, set) {
    var c = h('input', { type: 'checkbox' });
    c.addEventListener('change', function () { set(c.checked); });
    return { el: c, sync: function (it) { c.checked = !!get(it); } };
  }
  function dateField(get, set) {
    var d = h('input', { type: 'date' });
    d.addEventListener('change', function () { set(d.value); });
    return { el: d, sync: function (it) { if (document.activeElement !== d) d.value = get(it) || ''; } };
  }
  function monthField(get, set) {
    var d = h('input', { type: 'month', 'aria-label': L('Month it is paid', 'Mes en que se paga') });
    d.addEventListener('change', function () { set(d.value); });
    return { el: d, sync: function (it) { if (document.activeElement !== d) d.value = get(it) || ''; } };
  }
  function nextMonthKey() { var n = new Date(); n = new Date(n.getFullYear(), n.getMonth() + 1, 1); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); }
  // monthly spending limit: counts only 'Other spending' with no planned purchase
  function limitInfo(excludeId) {
    var lim = (state.cfg && state.cfg.spendLimit) || 0; if (!(lim > 0)) return null;
    var d = new Date(), st = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), spent = 0;
    state.log.forEach(function (e) { if (e.kind === 'spend' && !e.decId && e.at >= st && e.id !== excludeId) spent += e.cop || 0; });
    return { lim: lim, spent: spent, left: lim - spent, block: state.cfg.limitMode === 'block' };
  }
  function limitGate(add, excludeId) {
    var li = limitInfo(excludeId); if (!li || !li.block) return true;
    if (li.spent + add > li.lim + 0.5) {
      toast(li.left <= 0.5 ? L('Limit reached: ' + fmt(li.lim) + ' this month. No more spending can be logged. Raise the limit in Setup if you really need to.', 'Límite alcanzado: ' + fmt(li.lim) + ' este mes. No se pueden registrar más gastos. Sube el límite en Ajustes si de verdad lo necesitas.') : L('Not saved: this would pass the monthly limit. You only have ' + fmt(li.left) + ' left of ' + fmt(li.lim) + '.', 'No se guardó: esto pasaría el límite del mes. Solo te quedan ' + fmt(li.left) + ' de ' + fmt(li.lim) + '.'), 9000);
      return false;
    }
    return true;
  }
  function limitAfter(add, excludeId) {
    var li = limitInfo(excludeId); if (!li) return;
    if (li.spent + add >= li.lim - 0.5) toast(li.block ? L('⚠️ You reached the monthly limit of ' + fmt(li.lim) + '. No more spending will be accepted this month.', '⚠️ Llegaste al límite del mes: ' + fmt(li.lim) + '. No se aceptan más gastos este mes.') : L('⚠️ You reached the monthly limit of ' + fmt(li.lim) + '. Stop spending now.', '⚠️ Llegaste al límite del mes: ' + fmt(li.lim) + '. No gastes más.'), 9000);
  }
  function limitCard() {
    var li = limitInfo(); if (!li) return null;
    var pct = Math.min(100, Math.max(0, li.spent / li.lim * 100)), over = li.left <= 0.5, near = !over && pct >= 80;
    var col = over ? '#c0392b' : near ? '#d9822b' : '#2e8b57';
    return h('div', { class: 'lim-box', style: 'margin:0 0 12px' },
      h('div', { style: 'display:flex;justify-content:space-between;gap:8px;font-size:14px' }, h('b', { text: L('Spending limit this month', 'Límite de gasto del mes') }), h('span', { class: 'mono', text: fmt(li.spent) + ' / ' + fmt(li.lim) })),
      h('div', { style: 'height:8px;border-radius:6px;background:rgba(128,128,128,.25);margin:6px 0;overflow:hidden' }, h('div', { style: 'height:100%;width:' + pct + '%;background:' + col })),
      h('p', { class: 'small', style: 'margin:0;color:' + (over || near ? col : 'inherit'), text: over ? L('Limit reached. ' + (li.block ? 'New spending is blocked.' : 'Stop spending now.'), 'Límite alcanzado. ' + (li.block ? 'Los gastos nuevos están bloqueados.' : 'No gastes más.')) : L(fmt(li.left) + ' left to spend this month.', 'Quedan ' + fmt(li.left) + ' para gastar este mes.') }));
  }
  function thisMonth() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function buildMe() {
    var gRows = new Map(), tRows = new Map(), td = function (c, k) { return h('td', { class: c || '' }, k); };
    function goalRow(id) {
      var P = 'goals/' + id, f = {};
      f.name = txtField(function (i) { return i.title || ''; }, function (v) { save(P, { title: v }); }, 'c-name');
      f.target = numField(function (i) { return plain(i.target || 0); }, function (v) { save(P, { target: v }); }, { noconv: true, cls: 'c-amt' });
      f.saved = numField(function (i) { return plain(i.saved || 0); }, function (v) { save(P, { saved: v }); }, { noconv: true, cls: 'c-amt' });
      f.cur = selField(CURS, function (i) { return i.cur || 'COP'; }, function (v) { save(P, { cur: v }); });
      f.due = dateField(function (i) { return i.due; }, function (v) { save(P, { due: v }); });
      f.done = checkBox(function (i) { return i.done; }, function (v) { save(P, { done: v }); });
      var prog = h('span', { class: 'ro' });
      var tr = h('tr', null, td('c-name', f.name.el), td('c-amt', f.target.el), td('c-amt', f.saved.el), td('c-cur', f.cur.el), td('n', prog), td('', f.due.el), td('', f.done.el), td('c-del', delBtn(function () { save(P, null, 'delete'); })));
      return { tr: tr, sync: function (it) { Object.keys(f).forEach(function (k) { f[k].sync(it); }); prog.textContent = it.target ? Math.min(100, Math.round((it.saved || 0) / it.target * 100)) + '%' : '–'; } };
    }
    function taskRow(id) {
      var P = 'tasks/' + id, f = {};
      f.name = txtField(function (i) { return i.title || ''; }, function (v) { save(P, { title: v }); }, 'c-name');
      f.due = dateField(function (i) { return i.due; }, function (v) { save(P, { due: v }); });
      f.done = checkBox(function (i) { return i.done; }, function (v) { save(P, { done: v }); });
      var tr = h('tr', null, td('c-name', f.name.el), td('', f.due.el), td('', f.done.el), td('c-del', delBtn(function () { save(P, null, 'delete'); })));
      return { tr: tr, sync: function (it) { Object.keys(f).forEach(function (k) { f[k].sync(it); }); } };
    }
    var gTb = h('tbody'), tTb = h('tbody');
    var gTbl = h('table', null, h('thead', null, h('tr', null, [L('Goal', 'Meta'), L('Target', 'Objetivo'), L('Saved so far', 'Ahorrado'), L('Cur.', 'Mon.'), L('Progress', 'Avance'), L('By when', 'Para cuándo'), L('Done', 'Hecho'), ''].map(function (t) { return h('th', { text: t }); }))), gTb);
    var tTbl = h('table', null, h('thead', null, h('tr', null, [L('Task', 'Tarea'), L('By when', 'Para cuándo'), L('Done', 'Hecho'), ''].map(function (t) { return h('th', { text: t }); }))), tTb);
    var hello = h('p', { class: 'muted' });
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('My goals and tasks', 'Mis metas y tareas') }), hello),
      h('p', { class: 'muted small', text: L('Only you can see this page.', 'Solo tú puedes ver esta página.') }),
      h('h2', { class: 'muted', style: 'margin:14px 0 8px;font-size:14px', text: L('Goals (money you want to reach)', 'Metas (dinero que quieres lograr)') }),
      h('div', { class: 'scroll' }, gTbl),
      h('div', { style: 'margin:8px 0 0' }, h('button', { class: 'btn sec small', type: 'button', text: '+ ' + L('Add a goal', 'Agregar una meta'), onclick: function () { pendingFocus = 'g'; save('goals/' + newId('g'), { title: L('New goal', 'Nueva meta'), target: 0, saved: 0, cur: 'COP', due: '', done: false, at: Date.now() }, 'set'); } })),
      h('h2', { class: 'muted', style: 'margin:22px 0 8px;font-size:14px', text: L('Things to do', 'Cosas por hacer') }),
      h('div', { class: 'scroll' }, tTbl),
      h('div', { style: 'margin:8px 0 0' }, h('button', { class: 'btn sec small', type: 'button', text: '+ ' + L('Add a task', 'Agregar una tarea'), onclick: function () { pendingFocus = 't'; save('tasks/' + newId('t'), { title: L('New task', 'Nueva tarea'), due: '', done: false, at: Date.now() }, 'set'); } })));
    function syncMap(map, rows, tb, make) {
      var ids = new Set(map.keys());
      rows.forEach(function (r, id) { if (!ids.has(id)) { r.tr.remove(); rows.delete(id); } });
      Array.from(map.values()).sort(function (a, b) { return (a.at || 0) - (b.at || 0); }).forEach(function (it) {
        var r = rows.get(it.id), fresh = false; if (!r) { r = make(it.id); rows.set(it.id, r); tb.append(r.tr); fresh = true; }
        r.sync(it); if (fresh && pendingFocus) { var i = r.tr.querySelector('input[type=text]'); if (i) { i.focus(); i.select(); } pendingFocus = null; }
      });
    }
    return { el: el, sync: function () { hello.textContent = L('Hello, ', 'Hola, ') + (state.profile.name || ''); syncMap(state.goals, gRows, gTb, goalRow); syncMap(state.tasks, tRows, tTb, taskRow); } };
  }

  /* ---------- Members (owner only) ---------- */
  function buildMembers() {
    var name = h('input', { type: 'text', id: 'm-name', placeholder: L('e.g. Isa', 'p. ej. Isa') });
    var email = h('input', { type: 'email', id: 'm-email', placeholder: 'name@email.com' });
    var btn = h('button', { class: 'btn', type: 'button', text: L('Invite', 'Invitar') });
    var list = h('div', { class: 'list' }), inv = h('div', { class: 'list' });
    btn.addEventListener('click', function () {
      var e = email.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { toast(L('Type a valid email.', 'Escribe un correo válido.')); return; }
      state.db.doc('invites/' + e).set({ name: name.value.trim(), role: 'member', at: Date.now() }).then(function () { toast(L('Invited. Tell them to open the site and press Create account with this email.', 'Invitado. Dile que abra el sitio y pulse Crear cuenta con este correo.')); name.value = ''; email.value = ''; }, function (err) { toast(err.message); });
    });
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Members', 'Miembros') }), h('p', { text: L('Everyone has a separate, private space. You cannot see theirs and they cannot see yours. Use the ✕ (press twice) to remove someone.', 'Cada persona tiene su espacio privado y separado. Tú no ves el suyo y ellos no ven el tuyo. Usa la ✕ (dos veces) para retirar a alguien.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Invite someone', 'Invitar a alguien') }),
        h('div', { class: 'row' }, h('label', { class: 'f', for: 'm-name' }, L('Name', 'Nombre'), name), h('label', { class: 'f', for: 'm-email' }, L('Their email', 'Su correo'), email), btn),
        h('p', { class: 'muted small', text: L('They then create their own account with that exact email and choose their own password. On first login they set up their own numbers.', 'Luego crean su cuenta con ese mismo correo y eligen su propia clave. En el primer ingreso definen sus propios números.') })),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('People with an account', 'Personas con cuenta') }), h('div', { class: 'card' }, list),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('Invited, not yet signed up', 'Invitados que aún no se registran') }), h('div', { class: 'card' }, inv));
    return {
      el: el, sync: function () {
        list.replaceChildren();
        Array.from(state.users.values()).forEach(function (u) { list.append(h('div', { class: 'li' }, h('span', null, u.name || '', ' · ', h('span', { class: 'muted', text: u.email || '' })), h('span', { class: 'chip ' + (u.role === 'owner' ? 'good' : 'mute'), text: u.role === 'owner' ? L('Owner', 'Dueño') : L('Member', 'Miembro') }), (u.id !== state.user.uid ? delBtn(function () {
          var em = (u.email || '').toLowerCase(), b = state.db.batch();
          b.delete(state.db.doc('users/' + u.id)); if (em) b.delete(state.db.doc('invites/' + em));
          b.commit().then(function () { toast(L('Removed. They can no longer sign in to the app. To let them back, invite them again.', 'Retirado. Ya no puede entrar a la app. Para que vuelva, invítalo de nuevo.')); }, function (err) { toast(err.message); });
        }) : null))); });
        inv.replaceChildren();
        Array.from(state.invites.values()).filter(function (i) { return !Array.from(state.users.values()).some(function (u) { return u.email === i.id; }); }).forEach(function (i) {
          inv.append(h('div', { class: 'li' }, h('span', null, (i.name || '') + ' · ', h('span', { class: 'muted', text: i.id })), delBtnRaw(function () { state.db.doc('invites/' + i.id).delete(); })));
        });
        if (!inv.childNodes.length) inv.append(h('div', { class: 'empty', text: L('No pending invitations.', 'Sin invitaciones pendientes.') }));
      }
    };
  }
  function delBtnRaw(fn) { return delBtn(fn); }

  /* ---------- First-time setup (own numbers) ---------- */
  var DEFAULT_LINES = [
    ['Rent or mortgage', 'Arriendo o hipoteca', 'house', 'ess'], ['Electricity, water, gas', 'Energía, agua, gas', 'house', 'ess'], ['Internet and phone', 'Internet y celular', 'house', 'ess'],
    ['Food', 'Comida', 'house', 'ess'], ['Transport or fuel', 'Transporte o gasolina', 'panos', 'ess'], ['Insurance', 'Seguros', 'panos', 'ess'],
    ['Subscriptions', 'Suscripciones', 'panos', 'flex'], ['Support for family', 'Apoyo a la familia', 'isa', 'fam'], ['Going out', 'Salidas', 'life', 'disc'],
    ['Clothing', 'Ropa', 'life', 'disc'], ['Trips', 'Viajes', 'life', 'disc'], ['Taxes or fees', 'Impuestos o tarifas', 'house', 'ess']
  ];
  function loadSeed(btn) {
    var S = window.PM_SEED; if (!S || !state.user) return;
    var b = state.db.batch(), base = 'users/' + state.user.uid + '/';
    b.set(state.db.doc(base + 'config/main'), S.cfg);
    S.items.forEach(function (i) { var o = Object.assign({}, i); delete o.id; b.set(state.db.doc(base + 'items/' + i.id), o); });
    S.decisions.forEach(function (d) { var o = Object.assign({}, d); delete o.id; b.set(state.db.doc(base + 'decisions/' + d.id), o); });
    if (btn) btn.disabled = true;
    b.commit().then(function () { toast(L('Loaded.', 'Cargado.')); }, function (e) { if (btn) btn.disabled = false; toast(e.message); });
  }
  function buildOnboard(isOwner) {
    var rate = { usd: '3500', eur: '4000' };
    var cashI = h('input', { type: 'text', class: 'num', id: 'o-cash', inputmode: 'decimal', placeholder: '0' }), cashC = h('select', { class: 'cursel' }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); }));
    var usdI = h('input', { type: 'text', class: 'num', id: 'o-usd', value: rate.usd }), eurI = h('input', { type: 'text', class: 'num', id: 'o-eur', value: rate.eur });
    var inc = [0, 1, 2].map(function (i) { return { n: h('input', { type: 'text', placeholder: i === 0 ? L('e.g. Salary', 'p. ej. Salario') : L('Other income', 'Otro ingreso'), 'aria-label': L('Income name', 'Nombre del ingreso') }), c: h('select', { class: 'cursel', 'aria-label': L('Income currency', 'Moneda del ingreso') }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); })), a: h('input', { type: 'text', class: 'num', inputmode: 'decimal', placeholder: '0', 'aria-label': L('Income per month', 'Ingreso por mes') }) }; });
    var lines = DEFAULT_LINES.map(function (d) { return { d: d, n: h('input', { type: 'text', value: L(d[0], d[1]), 'aria-label': L('Cost name', 'Nombre del costo') }), c: h('select', { class: 'cursel', 'aria-label': L('Cost currency', 'Moneda del costo') }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); })), a: h('input', { type: 'text', class: 'num', inputmode: 'decimal', placeholder: '0', 'aria-label': L('Cost per month', 'Costo por mes') }) }; });
    var extra = h('tbody');
    var go = h('button', { class: 'btn', type: 'button', text: L('Save my numbers', 'Guardar mis números') });
    function pnum(v) { var x = BL.parseAmt(String(v || '').trim()); return (typeof x === 'number' && !isNaN(x)) ? x : 0; }
    function addExtra() { var r = { n: h('input', { type: 'text', placeholder: L('Another cost', 'Otro costo') }), c: h('select', { class: 'cursel' }, CURS().map(function (c) { return h('option', { value: c[0], text: c[1] }); })), a: h('input', { type: 'text', class: 'num', placeholder: '0' }) }; lines.push({ d: ['', '', 'house', 'ess'], n: r.n, c: r.c, a: r.a }); extra.append(h('tr', null, h('td', null, r.n), h('td', null, r.c), h('td', null, r.a))); }
    go.addEventListener('click', function () {
      var items = [], order = 0;
      lines.forEach(function (l) { var a = pnum(l.a.value); var nmv = l.n.value.trim(); if (a > 0 && nmv) { order++; items.push({ id: 'i' + String(order).padStart(2, '0'), group: l.d[2], name: { en: nmv, es: nmv }, note: { en: '', es: '' }, cur: l.c.value, amt: a, lo: null, hi: null, tier: l.d[3], cut: null, order: order }); } });
      var incomeLines = []; inc.forEach(function (r, i) { var a = pnum(r.a.value); if (a > 0) incomeLines.push({ id: 'n' + (i + 1), name: { en: r.n.value.trim() || L('Income', 'Ingreso'), es: r.n.value.trim() || L('Income', 'Ingreso') }, cur: r.c.value, amt: a }); });
      var usd = pnum(usdI.value) || 3500, eur = pnum(eurI.value) || 4000;
      var cashCop = pnum(cashI.value) * (cashC.value === 'USD' ? usd : cashC.value === 'EUR' ? eur : 1);
      var cfg = { usd: usd, eur: eur, buffer: 0.03, useBuffer: true, mult: 2, level: 'mid', scenario: 0, cashBase: cashCop, cashAt: Date.now(), confirmed: 0, billsPaid: 0, reserve: 0, tierCut: { ess: 0, fam: 0, flex: 0.15, disc: 0.35 }, incomeLines: incomeLines, scenarios: [{ id: 's1', name: { en: 'My income', es: 'Mi ingreso' }, insp: 0, conv: 0, avg: 0, pct: 0.0033 }] };
      var b = state.db.batch(), base = 'users/' + state.user.uid + '/';
      b.set(state.db.doc(base + 'config/main'), cfg);
      items.forEach(function (i) { var o = Object.assign({}, i); delete o.id; b.set(state.db.doc(base + 'items/' + i.id), o); });
      go.disabled = true;
      b.commit().then(function () { toast(L('Saved. You can change everything later.', 'Guardado. Puedes cambiar todo después.')); }, function (e) { go.disabled = false; toast(e.message); });
    });
    var tr = function (c) { return h('tr', null, h('td', null, c.n), h('td', null, c.c), h('td', null, c.a)); };
    var seedBtn = null;
    if (isOwner && window.PM_SEED) {
      seedBtn = h('button', { class: 'btn sec', type: 'button', text: L('Load my existing family numbers instead', 'Cargar mis números familiares existentes') });
      seedBtn.addEventListener('click', function () { loadSeed(seedBtn); });
    }
    return h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Welcome, ', 'Bienvenido, ') + (state.profile.name || '') }), h('p', { text: L('Set up your own numbers. Only you will see them.', 'Define tus propios números. Solo tú los verás.') })),
      seedBtn ? h('div', { class: 'card', style: 'margin-bottom:14px' }, h('p', { class: 'small', style: 'margin:0 0 10px', text: L('You are the owner and your numbers already exist.', 'Eres el dueño y tus números ya existen.') }), seedBtn) : null,
      h('div', { class: 'card' }, h('h2', { text: L('1. What you have today', '1. Lo que tienes hoy') }),
        h('div', { class: 'row' }, h('label', { class: 'f', for: 'o-cash' }, L('Cash in all your accounts', 'Efectivo en todas tus cuentas'), h('div', { class: 'pick-row' }, cashI, cashC)), h('label', { class: 'f', for: 'o-usd' }, 'USD / COP', usdI), h('label', { class: 'f', for: 'o-eur' }, 'EUR / COP', eurI))),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('2. Your income each month (leave empty what does not apply)', '2. Tu ingreso mensual (deja vacío lo que no aplique)') }), h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, [L('What', 'Qué'), L('Currency', 'Moneda'), L('Amount / month', 'Monto / mes')].map(function (t) { return h('th', { text: t }); }))), h('tbody', null, inc.map(tr))))),
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h2', { text: L('3. What you pay each month (type only what you pay)', '3. Lo que pagas cada mes (escribe solo lo que pagas)') }),
        h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, [L('Cost', 'Costo'), L('Currency', 'Moneda'), L('Amount / month', 'Monto / mes')].map(function (t) { return h('th', { text: t }); }))), h('tbody', null, lines.slice(0, DEFAULT_LINES.length).map(tr)), extra)),
        h('div', { style: 'margin:8px 0 0' }, h('button', { class: 'btn sec small', type: 'button', text: '+ ' + L('Add another cost', 'Agregar otro costo'), onclick: addExtra }))),
      h('div', { style: 'margin:16px 0' }, go));
  }

  /* ---------- Sign-in ---------- */
  function authText(e) {
    var c = e && e.code || '';
    if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found' || c === 'auth/invalid-login-credentials') return L('Wrong email or password.', 'Correo o clave incorrectos.');
    if (c === 'auth/email-already-in-use') return L('That email already has an account. Use Sign in.', 'Ese correo ya tiene cuenta. Usa Ingresar.');
    if (c === 'auth/weak-password') return L('Password must be at least 6 characters.', 'La clave debe tener al menos 6 caracteres.');
    if (c === 'auth/invalid-email') return L('That email does not look right.', 'Ese correo no parece correcto.');
    if (c === 'auth/too-many-requests') return L('Too many tries. Wait a few minutes.', 'Demasiados intentos. Espera unos minutos.');
    return (e && e.message) || L('Something went wrong.', 'Algo salió mal.');
  }
  var authMode = 'in', noAccess = false;
  function showAuth(mode) {
    mode = mode || 'in'; authMode = mode; noAccess = false;
    var email = h('input', { type: 'email', id: 'a-email', autocomplete: 'email' }), pass = h('input', { type: 'password', id: 'a-pass', autocomplete: mode === 'in' ? 'current-password' : 'new-password' }), nameI = h('input', { type: 'text', id: 'a-name', autocomplete: 'name' });
    var msg = h('p', { class: 'auth-msg', role: 'alert' }), go = h('button', { class: 'btn', type: 'submit', text: mode === 'in' ? L('Sign in', 'Ingresar') : L('Create account', 'Crear cuenta') });
    function doReset() {
      var e = email.value.trim(); if (!e) { msg.textContent = L('Type your email first.', 'Escribe primero tu correo.'); return; }
      msg.textContent = L('Sending…', 'Enviando…');
      state.auth.sendPasswordResetEmail(e).then(function () {
        msg.textContent = L('If ' + e + ' has an account, the link arrives in 1 or 2 minutes. Check Spam and Promotions too. No account yet? Tap Create account.', 'Si ' + e + ' tiene cuenta, el enlace llega en 1 o 2 minutos. Revisa también Spam y Promociones. ¿Aún no tienes cuenta? Toca Crear cuenta.');
      }, function (er) {
        msg.textContent = er && er.code === 'auth/user-not-found' ? L('There is no account with ' + e + '. Check the spelling, or tap Create account.', 'No existe una cuenta con ' + e + '. Revisa que esté bien escrito, o toca Crear cuenta.') : authText(er);
      });
    }
    var form = h('form', { class: 'auth-card' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'auth-logo', role: 'img', 'aria-label': 'I&P' }), h('div', { class: 'auth-title', text: 'I&P · Panta Mazi' }), h('div', { class: 'auth-sub', text: 'Πάντα μαζί' })),
      h('div', { class: 'seg', role: 'group' }, h('button', { type: 'button', 'aria-pressed': String(mode === 'in'), text: L('Sign in', 'Ingresar'), onclick: function () { showAuth('in'); } }), h('button', { type: 'button', 'aria-pressed': String(mode === 'up'), text: L('Create account', 'Crear cuenta'), onclick: function () { showAuth('up'); } })),
      mode === 'up' ? h('label', { class: 'f', for: 'a-name' }, L('Your name', 'Tu nombre'), nameI) : null,
      h('label', { class: 'f', for: 'a-email' }, L('Email', 'Correo'), email), h('label', { class: 'f', for: 'a-pass' }, L('Password', 'Clave'), h('span', { class: 'pw' }, pass, h('button', { class: 'pw-eye', type: 'button', 'aria-label': L('Show password', 'Mostrar clave'), text: L('Show', 'Ver'), onclick: function (ev) { var b = ev.currentTarget, sh = pass.type === 'password'; pass.type = sh ? 'text' : 'password'; b.textContent = sh ? L('Hide', 'Ocultar') : L('Show', 'Ver'); } }))), msg, go,
      mode === 'in' ? h('button', { class: 'link', type: 'button', text: L('Forgot my password', 'Olvidé mi clave'), onclick: function () { doReset(); } }) : h('p', { class: 'muted small', text: L('You can only create an account with an email that has been invited.', 'Solo puedes crear cuenta con un correo que haya sido invitado.') }));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); msg.textContent = ''; go.disabled = true;
      var p = mode === 'in' ? state.auth.signInWithEmailAndPassword(email.value.trim(), pass.value) : (function () { try { sessionStorage.setItem('pm_name', nameI.value.trim()); } catch (e) { } return state.auth.createUserWithEmailAndPassword(email.value.trim(), pass.value); })();
      p.catch(function (e) { msg.textContent = authText(e); go.disabled = false; });
    });
    $('#nav').replaceChildren(); document.body.classList.add('signed-out');
    $('#view').replaceChildren(form, h('div', { class: 'auth-scene' }, familyScene())); renderWho(); $('#out-btn').hidden = true;
  }
  function showNoAccess() {
    noAccess = true;
    $('#nav').replaceChildren(); $('#out-btn').hidden = false;
    $('#view').replaceChildren(h('div', { class: 'auth-card' }, h('div', { class: 'auth-brand' }, h('span', { class: 'auth-logo', role: 'img', 'aria-label': 'I&P' }), h('div', { class: 'auth-title', text: 'I&P · Panta Mazi' })), h('p', { text: L('This email has not been invited yet. Ask Panos to invite ' + (state.user.email || 'you') + ', then sign in again.', 'Este correo aún no ha sido invitado. Pídele a Panos que invite a ' + (state.user.email || 'ti') + ' y vuelve a ingresar.') })));
  }


  /* ---------- profile photo: private to each person, stored in their own Firestore tree ---------- */
  function initials(n) { var p = String(n || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
  function avatarEl(size) {
    var a = state.photo
      ? h('img', { class: 'avatar', src: state.photo, alt: '' })
      : h('span', { class: 'avatar', text: initials(state.profile && state.profile.name), 'aria-hidden': 'true' });
    if (size) { a.style.width = a.style.height = size + 'px'; }
    return a;
  }
  function renderWho() {
    var w = $('#who'); if (!w) return;
    if (!state.profile) { w.hidden = true; w.replaceChildren(); return; }
    w.hidden = false;
    w.setAttribute('aria-label', L('Your photo and profile: ', 'Tu foto y perfil: ') + (state.profile.name || ''));
    w.replaceChildren(avatarEl(), h('span', { class: 'wn', text: (state.profile.name || '').split(' ')[0] }));
  }
  /* ---------- My account: access email, change password ---------- */
  function openAccount() {
    var u = state.auth && state.auth.currentUser, email = (u && u.email) || (state.user && state.user.email) || '';
    var msg = h('p', { class: 'small', role: 'status', style: 'min-height:20px;margin:8px 0 0' });
    var say = function (t, bad) { msg.textContent = t; msg.style.color = bad ? 'var(--bad)' : 'var(--good)'; };
    var mk = function (ph) { return h('input', { type: 'password', autocomplete: 'off', placeholder: ph, style: 'width:100%;margin:6px 0' }); };
    var cur = mk(L('Current password', 'Clave actual')), n1 = mk(L('New password (6+ characters)', 'Clave nueva (6 o más caracteres)')), n2 = mk(L('Repeat the new password', 'Repite la clave nueva'));
    var showBtn = h('button', { class: 'ghost', type: 'button', text: L('Show', 'Ver') });
    showBtn.addEventListener('click', function () { var t = cur.type === 'password' ? 'text' : 'password'; cur.type = n1.type = n2.type = t; showBtn.textContent = t === 'text' ? L('Hide', 'Ocultar') : L('Show', 'Ver'); });
    var chg = h('button', { class: 'btn', type: 'button', text: L('Change my password', 'Cambiar mi clave') });
    chg.addEventListener('click', function () {
      if (!u) { say(L('Sign in again first.', 'Ingresa de nuevo primero.'), true); return; }
      if (!cur.value) { say(L('Type your current password.', 'Escribe tu clave actual.'), true); return; }
      if (n1.value.length < 6) { say(L('The new password needs at least 6 characters.', 'La clave nueva necesita al menos 6 caracteres.'), true); return; }
      if (n1.value !== n2.value) { say(L('The two new passwords are not the same.', 'Las dos claves nuevas no son iguales.'), true); return; }
      chg.disabled = true; say(L('Working…', 'Procesando…'));
      var cred = firebase.auth.EmailAuthProvider.credential(email, cur.value);
      u.reauthenticateWithCredential(cred).then(function () { return u.updatePassword(n1.value); }).then(function () {
        cur.value = n1.value = n2.value = ''; chg.disabled = false; say(L('Done. Use the new password next time you sign in.', 'Listo. La próxima vez ingresa con la clave nueva.'));
      }, function (e) { chg.disabled = false; say(authText(e), true); });
    });
    var newMail = h('input', { type: 'email', autocomplete: 'off', placeholder: L('New email to sign in', 'Correo nuevo para ingresar'), style: 'width:100%;margin:6px 0' });
    var mailBtn = h('button', { class: 'btn', type: 'button', text: L('Change my email', 'Cambiar mi correo') });
    mailBtn.addEventListener('click', function () {
      var ne = newMail.value.trim().toLowerCase();
      if (!u) { say(L('Sign in again first.', 'Ingresa de nuevo primero.'), true); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ne)) { say(L('That email does not look right.', 'Ese correo no parece correcto.'), true); return; }
      if (ne === email.toLowerCase()) { say(L('That is already your email.', 'Ese ya es tu correo.'), true); return; }
      if (!cur.value) { say(L('Type your current password above first.', 'Escribe arriba tu clave actual primero.'), true); return; }
      mailBtn.disabled = true; say(L('Working…', 'Procesando…'));
      u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(email, cur.value)).then(function () { return u.verifyBeforeUpdateEmail(ne); }).then(function () {
        mailBtn.disabled = false; say(L('We sent a link to ' + ne + '. Open it and your sign-in email changes. Then sign in with the new email.', 'Enviamos un enlace a ' + ne + '. Ábrelo y tu correo de ingreso cambia. Después ingresa con el correo nuevo.'));
      }, function (e) { mailBtn.disabled = false; say(authText(e), true); });
    });
    var rst = h('button', { class: 'ghost', type: 'button', text: L('Email me a link to reset it', 'Enviarme un correo para cambiarla') });
    rst.addEventListener('click', function () { rst.disabled = true; state.auth.sendPasswordResetEmail(email).then(function () { rst.disabled = false; say(L('Sent to ' + email + '. Check spam too.', 'Enviado a ' + email + '. Revisa también spam.')); }, function (e) { rst.disabled = false; say(authText(e), true); }); });
    /* export / import my own data (a backup, or a move to another account) */
    var base = 'users/' + (state.user && state.user.uid) + '/', COLS = ['items', 'decisions', 'log', 'goals', 'tasks'];
    var expBtn = h('button', { class: 'ghost', type: 'button', text: L('Export my data to a file', 'Exportar mis datos a un archivo') });
    expBtn.addEventListener('click', function () {
      expBtn.disabled = true; say(L('Preparing the file…', 'Preparando el archivo…'));
      var out = { app: 'panta-mazi', version: 1, exportedAt: new Date().toISOString(), from: email, config: {}, cols: {} };
      var jobs = [state.db.doc(base + 'config/main').get().then(function (d) { if (d.exists) out.config.main = d.data(); }), state.db.doc(base + 'config/profile').get().then(function (d) { if (d.exists) out.config.profile = d.data(); })];
      COLS.forEach(function (c) { out.cols[c] = []; jobs.push(state.db.collection(base + c).get().then(function (q) { q.forEach(function (d) { out.cols[c].push({ id: d.id, data: d.data() }); }); })); });
      Promise.all(jobs).then(function () {
        var a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })), download: 'panta-mazi-datos.json' });
        document.body.append(a); a.click(); a.remove(); expBtn.disabled = false;
        say(L('Done. The file has ' + out.cols.items.length + ' costs, ' + out.cols.decisions.length + ' decisions and ' + out.cols.log.length + ' log entries.', 'Listo. El archivo tiene ' + out.cols.items.length + ' costos, ' + out.cols.decisions.length + ' decisiones y ' + out.cols.log.length + ' registros.'));
      }, function (e) { expBtn.disabled = false; say(e.message || L('Could not export.', 'No se pudo exportar.'), true); });
    });
    var impFile = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    var impBtn = h('button', { class: 'ghost', type: 'button', text: L('Import my data from a file', 'Importar mis datos desde un archivo') });
    impBtn.addEventListener('click', function () { impFile.click(); });
    impFile.addEventListener('change', function () {
      var f = impFile.files && impFile.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var d; try { d = JSON.parse(rd.result); } catch (e) { d = null; }
        if (!d || d.app !== 'panta-mazi' || !d.cols) { say(L('That file is not a Panta Mazi export.', 'Ese archivo no es una exportación de Panta Mazi.'), true); impFile.value = ''; return; }
        var n = COLS.reduce(function (a, c) { return a + (d.cols[c] || []).length; }, 0);
        if (!window.confirm(L('Import ' + n + ' lines into THIS account? Lines with the same name are replaced.', '¿Importar ' + n + ' líneas a ESTA cuenta? Las que tengan el mismo nombre se reemplazan.'))) { impFile.value = ''; return; }
        say(L('Importing…', 'Importando…')); impBtn.disabled = true;
        var ops = [];
        if (d.config && d.config.main) ops.push([base + 'config/main', d.config.main, true]);
        if (d.config && d.config.profile) ops.push([base + 'config/profile', d.config.profile, true]);
        COLS.forEach(function (c) { (d.cols[c] || []).forEach(function (x) { ops.push([base + c + '/' + x.id, x.data, false]); }); });
        var chain = Promise.resolve();
        for (var i = 0; i < ops.length; i += 400) (function (part) {
          chain = chain.then(function () { var b = state.db.batch(); part.forEach(function (o) { if (o[2]) b.set(state.db.doc(o[0]), o[1], { merge: true }); else b.set(state.db.doc(o[0]), o[1]); }); return b.commit(); });
        })(ops.slice(i, i + 400));
        chain.then(function () { impBtn.disabled = false; impFile.value = ''; say(L('Done. ' + n + ' lines imported. Close this window to see them.', 'Listo. Se importaron ' + n + ' líneas. Cierra esta ventana para verlas.')); }, function (e) { impBtn.disabled = false; say(e.message || L('Could not import.', 'No se pudo importar.'), true); });
      };
      rd.readAsText(f);
    });
    var photoBtn = h('button', { class: 'ghost', type: 'button', text: L('Change my photo', 'Cambiar mi foto') });
    var closeBtn = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
    var role = state.profile && state.profile.role === 'owner' ? L('Owner', 'Dueño') : L('Member', 'Miembro');
    var card = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acct-title' },
      h('h2', { id: 'acct-title', text: L('My account', 'Mi cuenta') }),
      h('div', { class: 'crow' }, h('span', { text: L('Name', 'Nombre') }), h('span', { text: (state.profile && state.profile.name) || '' })),
      h('div', { class: 'crow' }, h('span', { text: L('Email to sign in', 'Correo para ingresar') }), h('b', { text: email })),
      h('div', { class: 'crow' }, h('span', { text: L('Role', 'Rol') }), h('span', { text: role })),
      h('h3', { style: 'margin:16px 0 4px;font-size:15px', text: L('Change password', 'Cambiar la clave') }), cur, n1, n2, h('div', { class: 'acts', style: 'justify-content:flex-start' }, chg, showBtn, rst),
      h('h3', { style: 'margin:16px 0 4px;font-size:15px', text: L('Change the email I sign in with', 'Cambiar el correo con el que ingreso') }), h('p', { class: 'muted small', style: 'margin:0', text: L('Uses the current password typed above. We send a link to the new email to confirm it.', 'Usa la clave actual escrita arriba. Enviamos un enlace al correo nuevo para confirmarlo.') }), newMail, h('div', { class: 'acts', style: 'justify-content:flex-start' }, mailBtn), msg,
      h('h3', { style: 'margin:16px 0 4px;font-size:15px', text: L('My data', 'Mis datos') }), h('p', { class: 'muted small', style: 'margin:0', text: L('A backup file of your budget, decisions, log, goals and tasks. You can also use it to move everything to another account.', 'Un archivo de respaldo con tu presupuesto, decisiones, registro, metas y tareas. También sirve para pasar todo a otra cuenta.') }), h('div', { class: 'acts', style: 'justify-content:flex-start' }, expBtn, impBtn), impFile,
      h('div', { class: 'acts' }, photoBtn, closeBtn));
    var bg = h('div', { class: 'modal-bg' }, card), prevFocus = document.activeElement;
    function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prevFocus && prevFocus.focus) prevFocus.focus(); }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    closeBtn.addEventListener('click', close); photoBtn.addEventListener('click', function () { close(); openPhoto(); });
    bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
    document.addEventListener('keydown', onKey, true); document.body.append(bg); cur.focus();
  }

  function openPhoto(opt) {
    var cur0 = opt ? ((state.family && state.family[opt.key]) || null) : state.photo;
    var S = 260, OUT = 256, img = null, rot = 0, zoom = 1, ox = 0, oy = 0, dirty = false;
    var cv = h('canvas', { width: S, height: S, 'aria-label': L('Photo preview. Drag to move.', 'Vista previa. Arrastra para mover.') });
    var wrap = h('div', { class: 'crop-wrap' }, cv);
    var zoomIn = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': L('Zoom', 'Zoom') });
    var file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    var saveBtn = h('button', { class: 'btn', type: 'button', text: L('Save photo', 'Guardar foto') });
    var rotBtn = h('button', { class: 'ghost', type: 'button', text: L('Rotate', 'Girar') });
    var pickBtn = h('button', { class: 'ghost', type: 'button', text: cur0 ? L('Choose another', 'Elegir otra') : L('Choose photo', 'Elegir foto') });
    var rmBtn = h('button', { class: 'ghost', type: 'button', text: L('Remove photo', 'Quitar foto') }); rmBtn.hidden = !cur0;
    var cancelBtn = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
    var ctl = h('div', { class: 'row' }, h('span', { text: '−' }), zoomIn, h('span', { text: '+' }), rotBtn);
    var title = h('h2', { id: 'photo-title', text: opt ? opt.name : L('Your photo', 'Tu foto') });
    var card = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'photo-title' },
      title, wrap, ctl,
      h('small', { text: L('Only you can see this photo. Drag to move it, use the slider to zoom.', 'Solo tú ves esta foto. Arrástrala para moverla y usa el control para el zoom.') }),
      h('div', { class: 'acts' }, rmBtn, pickBtn, cancelBtn, saveBtn), file);
    var bg = h('div', { class: 'modal-bg' }, card);
    var prevFocus = document.activeElement;
    function dims() { var w = img.width, hh = img.height; return rot % 2 ? [hh, w] : [w, hh]; }
    function scale() { var d = dims(); return Math.max(S / d[0], S / d[1]) * zoom; }
    function clamp() { var d = dims(), sc = scale(), mx = Math.max(0, (d[0] * sc - S) / 2), my = Math.max(0, (d[1] * sc - S) / 2); ox = Math.min(mx, Math.max(-mx, ox)); oy = Math.min(my, Math.max(-my, oy)); }
    function paint(c, size) {
      var g = c.getContext('2d'), k = size / S; g.fillStyle = '#ffffff'; g.fillRect(0, 0, size, size);
      if (!img) return;
      g.save(); g.translate(size / 2 + ox * k, size / 2 + oy * k); g.rotate(rot * Math.PI / 2); var sc = scale() * k; g.scale(sc, sc);
      g.imageSmoothingQuality = 'high'; g.drawImage(img, -img.width / 2, -img.height / 2); g.restore();
    }
    function draw() { if (img) clamp(); paint(cv, S); saveBtn.disabled = !(img && dirty); }
    function setEmpty() { wrap.classList.toggle('empty-crop', !img); if (!img) { cv.style.display = 'none'; if (!wrap.querySelector('span')) wrap.append(h('span', { text: L('Choose a photo from your device', 'Elige una foto de tu dispositivo') })); } else { cv.style.display = ''; var sp = wrap.querySelector('span'); if (sp) sp.remove(); } ctl.hidden = !img; }
    function close() { bg.remove(); document.removeEventListener('keydown', onKey, true); if (prevFocus && prevFocus.focus) prevFocus.focus(); }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') { var f = card.querySelectorAll('button:not([hidden]):not([disabled]),input:not([hidden])'); if (!f.length) return; var a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    }
    function useImage(im) { img = im; rot = 0; zoom = 1; ox = 0; oy = 0; zoomIn.value = '1'; setEmpty(); draw(); }
    function loadFile(f) {
      if (!f) return;
      if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)) { toast(L('Please choose an image file.', 'Elige un archivo de imagen.')); return; }
      if (f.size > 20 * 1024 * 1024) { toast(L('That photo is too large (max 20 MB).', 'La foto es muy grande (máx. 20 MB).')); return; }
      var bad = function () { toast(L('This image format cannot be opened here. Try a JPG or PNG.', 'Este formato no se puede abrir aquí. Prueba con JPG o PNG.')); };
      if (window.createImageBitmap) {
        createImageBitmap(f, { imageOrientation: 'from-image' }).then(function (b) { dirty = true; useImage(b); }, function () { createImageBitmap(f).then(function (b) { dirty = true; useImage(b); }, bad); });
      } else {
        var u = URL.createObjectURL(f), i = new Image();
        i.onload = function () { dirty = true; useImage(i); URL.revokeObjectURL(u); }; i.onerror = function () { URL.revokeObjectURL(u); bad(); }; i.src = u;
      }
    }
    var drag = null;
    wrap.addEventListener('pointerdown', function (e) { if (!img) return; drag = { x: e.clientX, y: e.clientY, ox: ox, oy: oy }; wrap.setPointerCapture(e.pointerId); wrap.style.cursor = 'grabbing'; });
    wrap.addEventListener('pointermove', function (e) { if (!drag) return; ox = drag.ox + (e.clientX - drag.x); oy = drag.oy + (e.clientY - drag.y); dirty = true; draw(); });
    var end = function () { drag = null; wrap.style.cursor = ''; };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
    wrap.addEventListener('wheel', function (e) { if (!img) return; e.preventDefault(); zoom = Math.min(4, Math.max(1, zoom * (e.deltaY < 0 ? 1.06 : 0.94))); zoomIn.value = String(zoom); dirty = true; draw(); }, { passive: false });
    zoomIn.addEventListener('input', function () { zoom = parseFloat(zoomIn.value) || 1; dirty = true; draw(); });
    rotBtn.addEventListener('click', function () { rot = (rot + 1) % 4; dirty = true; draw(); });
    pickBtn.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () { loadFile(file.files && file.files[0]); file.value = ''; });
    cancelBtn.addEventListener('click', close);
    bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
    rmBtn.addEventListener('click', function () { if (opt) { var pr = {}; pr[opt.key] = ''; state.family = Object.assign({}, state.family, pr); save('config/family', pr, 'merge'); if (views && views.panel) views.panel.sync(); } else { save('config/profile', null, 'delete'); state.photo = null; renderWho(); } toast(L('Photo removed.', 'Foto eliminada.')); close(); });
    saveBtn.addEventListener('click', function () {
      if (!img) return; var out = document.createElement('canvas'); out.width = out.height = OUT; paint(out, OUT);
      var url = out.toDataURL('image/jpeg', 0.86);
      if (opt) { var pr = {}; pr[opt.key] = url; state.family = Object.assign({}, state.family, pr); save('config/family', pr, 'merge'); if (views && views.panel) views.panel.sync(); }
      else { state.photo = url; renderWho(); save('config/profile', { photo: url, updatedAt: Date.now() }, 'set'); }
      toast(L('Photo saved.', 'Foto guardada.')); close();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.append(bg);
    if (cur0) { var im0 = new Image(); im0.onload = function () { img = im0; setEmpty(); draw(); }; im0.src = cur0; }
    setEmpty(); draw(); (cur0 ? cancelBtn : pickBtn).focus();
  }

  /* ---------- shell ---------- */
  function routesFor() {
    var r = [['panel', 'Dashboard', 'Panel'], ['budget', 'Budget', 'Presupuesto'], ['decide', 'Decide', 'Decidir'], ['season', 'Seasonal', 'Temporada'], ['months', 'Months', 'Meses'], ['log', 'Log', 'Registro'], ['week', 'Weekly', 'Semana'], ['me', 'Goals', 'Metas'], ['setup', 'Setup', 'Ajustes']];
    if (state.profile && state.profile.role === 'owner') r.push(['members', 'Members', 'Miembros']);
    return r;
  }
  function buildNav() {
    $('#nav').replaceChildren.apply($('#nav'), routesFor().map(function (r) { return h('a', { href: '#' + r[0], 'data-r': r[0], text: L(r[1], r[2]) }); }));
    $('#lang-btn').textContent = lang() === 'es' ? 'ES · en' : 'EN · es';
    $('#out-btn').textContent = L('Sign out', 'Salir'); $('#out-btn').hidden = false;
    renderWho();
    document.documentElement.lang = lang(); document.body.classList.remove('signed-out');
  }
  function showRoute() {
    var r = (location.hash || '').slice(1); if (!views[r]) r = 'panel'; route = r;
    Object.keys(views).forEach(function (k) { views[k].el.hidden = k !== r; });
    document.querySelectorAll('#nav a').forEach(function (a) { if (a.dataset.r === r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    window.scrollTo(0, 0);
  }
  function buildAll() {
    buildNav();
    views = { panel: buildPanel(), budget: buildBudget(), decide: buildDecide(), season: buildSeason(), months: buildMonths(), log: buildLog(), week: buildWeek(), me: buildMe(), setup: buildSetup() };
    if (state.profile.role === 'owner') views.members = buildMembers();
    var main = $('#view'); main.replaceChildren.apply(main, Object.keys(views).map(function (k) { return views[k].el; }));
    built = true; showRoute(); syncUI();
  }
  var raf = 0, onboardShown = false;
  function changed() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; refresh(); }); }
  /* ---------- live exchange rates (read-only; fetched every time the app opens) ---------- */
  var RATE_SRC = [
    { url: 'https://open.er-api.com/v6/latest/USD', parse: function (j) { return j && j.result === 'success' && j.rates && j.rates.COP && j.rates.EUR ? { cop: j.rates.COP, eur: j.rates.EUR, at: (j.time_last_update_unix || 0) * 1000, src: 'ExchangeRate-API' } : null; } },
    { url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', parse: function (j) { return j && j.usd && j.usd.cop && j.usd.eur ? { cop: j.usd.cop, eur: j.usd.eur, at: Date.parse(j.date) || 0, src: 'currency-api' } : null; } }
  ];
  var ratesTried = 0, ratesBusy = false;
  function loadRates(force) {
    if (ratesBusy || !state.user) return Promise.resolve();
    if (!force && Date.now() - ratesTried < 30 * 60 * 1000) return Promise.resolve();
    ratesBusy = true; ratesTried = Date.now(); state.ratesState = 'loading'; changed();
    var i = 0;
    function next() {
      if (i >= RATE_SRC.length) { state.ratesState = 'failed'; return Promise.resolve(null); }
      var s = RATE_SRC[i++];
      return fetch(s.url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { return s.parse(j) || next(); }, next);
    }
    return next().then(function (r) {
      ratesBusy = false;
      if (!r) { changed(); return; }
      var usd = Math.round(r.cop * 100) / 100, eur = Math.round(r.cop / r.eur * 100) / 100;
      state.rates = { usd: usd, eur: eur, at: r.at, src: r.src, fetched: Date.now() }; state.ratesState = 'ok';
      if (state.cfg && (Math.abs((state.cfg.usd || 0) - usd) > 0.005 || Math.abs((state.cfg.eur || 0) - eur) > 0.005)) save('config/main', { usd: usd, eur: eur, ratesAt: Date.now() });
      changed();
    });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadRates(false); });
  function normalize() {
    var c = state.cfg;
    c.tierCut = c.tierCut || { ess: 0, fam: 0, flex: 0.15, disc: 0.35 };
    c.incomeLines = c.incomeLines || []; c.scenarios = c.scenarios && c.scenarios.length ? c.scenarios : [{ id: 's0', name: { en: 'Base only', es: 'Solo base' }, insp: 0, conv: 0, avg: 0, pct: 0.0033 }];
    ['usd', 'eur'].forEach(function (k) { if (!c[k]) c[k] = 1; });
    if (c.emergPct == null) c.emergPct = 0.5; if (c.contPct == null) c.contPct = 0.03; if (c.buffer == null) c.buffer = 0.03; if (c.useBuffer == null) c.useBuffer = true; if (!c.mult) c.mult = 2; if (!c.level) c.level = 'mid';
  }
  var pocketWrote = false;
  function refresh() {
    if (!state.profile) return;
    if (!state.need.every(function (k) { return state.ready[k]; })) return;
    if (!state.cfg) { if (!onboardShown) { onboardShown = true; built = false; buildNav(); $('#view').replaceChildren(buildOnboard(state.profile.role === 'owner')); } syncUI(); return; }
    if (onboardShown) { onboardShown = false; built = false; }
    normalize();
    // the family savings pocket starts counting in the first month the app sees a monthly amount (fixed once, so it does not move every month)
    if (!state.cfg.pocketStart && state.cfg.reserve > 0 && !pocketWrote && state.profile.role === 'owner') { pocketWrote = true; state.cfg.pocketStart = thisMonth(); save('config/main', { pocketStart: thisMonth() }); }
    if (state.rates) { state.cfg.usd = state.rates.usd; state.cfg.eur = state.rates.eur; }
    var items = Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var decs = Array.from(state.decs.values()).sort(function (a, b) { return (a.boughtAt || 0) - (b.boughtAt || 0) || a.id.localeCompare(b.id); });
    var logArr = Array.from(state.log.values());
    state.calc = BL.compute(state.cfg, items, decs, logArr, Date.now());
    // every payment is crossed with the plan on its own: what has a clear match is counted inside that line or planned purchase (nothing is written to the data)
    var amap = {}, any = false;
    unassignedRaw(state.calc, logArr).forEach(function (e) { var g = guessLink(e); if (g) { amap[e.id] = g; any = true; } });
    state.auto = amap;
    if (any) { logArr = logArr.map(function (e) { return amap[e.id] ? Object.assign({}, e, amap[e.id]) : e; }); state.calc = BL.compute(state.cfg, items, decs, logArr, Date.now()); }
    // the biggest purchase cannot be more than the money available today, nor more than the month-end rule allows
    state.calc.maxMonth = state.calc.maxPurchase; state.calc.maxToday = Math.max(0, todayBalNow()) / (state.calc.mult || 2); state.calc.maxPurchase = Math.min(state.calc.maxMonth, state.calc.maxToday);
    window.__helpState = state;
    window.__pm = { guessLink: guessLink, parseQuick: parseQuick, quickAmt: quickAmt, buyName: buyName, evalBuy: evalBuy, buyNow: buyNow, buyLater: buyLater };
    if (!built) buildAll();
    Object.keys(views).forEach(function (k) { views[k].sync(); });
    syncUI();
    maybeAskNext();
  }
  function buildNavLabels() { }
  function setLang() {
    state.lang = lang() === 'es' ? 'en' : 'es';
    try { localStorage.setItem('pm_lang', state.lang); } catch (e) { }
    built = false;
    if (!state.user) {
      var ev = $('#a-email'), nv = $('#a-name'), keep = { e: ev ? ev.value : '', n: nv ? nv.value : '' };
      showAuth(authMode);
      if ($('#a-email')) $('#a-email').value = keep.e; if ($('#a-name')) $('#a-name').value = keep.n;
    } else if (noAccess) { showNoAccess(); buildNavLabels(); }
    else { if (onboardShown && state.cfg === null) onboardShown = false; refresh(); }
    $('#lang-btn').textContent = lang() === 'es' ? 'ES · en' : 'EN · es'; $('#out-btn').textContent = L('Sign out', 'Salir');
    document.documentElement.lang = lang(); var nv2 = $('#nav'); if (nv2) nv2.setAttribute('aria-label', L('Sections', 'Secciones'));
  }

  var unsubs = [];
  function resetData() {
    unsubs.forEach(function (u) { try { u(); } catch (e) { } }); unsubs = [];
    onboardShown = false; state.photo = null; state.family = {}; state.profile = null; state.cfg = null; state.ready = {}; state.need = []; built = false; views = {};
    ['items', 'decs', 'log', 'goals', 'tasks', 'users', 'invites'].forEach(function (k) { state[k] = new Map(); });
  }
  function sub(key, ref, isDoc) {
    state.need.push(key);
    var fail = function (e) { var l = $('#view'); if (l && !state.ready[key]) l.replaceChildren(h('div', { class: 'empty', text: L('Could not load: ', 'No se pudo cargar: ') + (e && e.message ? e.message : e) })); };
    if (isDoc) unsubs.push(ref.onSnapshot(function (s) { state.cfg = s.exists ? clone(s.data()) : null; state.ready[key] = true; changed(); }, fail));
    else unsubs.push(ref.onSnapshot(function (s) {
      var m = new Map(); s.docs.forEach(function (d) { var o = clone(d.data()); o.id = d.id; m.set(d.id, o); });
      state[{ items: 'items', decisions: 'decs', log: 'log', goals: 'goals', tasks: 'tasks', users: 'users', invites: 'invites' }[key]] = m; state.ready[key] = true; changed();
    }, fail));
  }
  function loadProfile(user) {
    var ref = state.db.doc('users/' + user.uid), name;
    try { name = sessionStorage.getItem('pm_name'); } catch (e) { }
    return ref.get().then(function (s) {
      if (s.exists) return s.data();
      var base = { name: name || (user.email || '').split('@')[0], email: (user.email || '').toLowerCase(), createdAt: Date.now() };
      return ref.set(Object.assign({ role: 'owner' }, base)).then(function () { return Object.assign({ role: 'owner' }, base); }, function () {
        return ref.set(Object.assign({ role: 'member' }, base)).then(function () { return Object.assign({ role: 'member' }, base); });
      });
    });
  }
  function onUser(user) {
    resetData(); state.user = user; noAccess = false; state.rates = null; ratesTried = 0; ratesBusy = false; setTimeout(function () { loadRates(true); }, 0);
    if (!user) { showAuth(); return; }
    loadProfile(user).then(function (p) {
      state.profile = p;
      try { var ue = (user.email || '').toLowerCase(); if (ue && p.email !== ue) { state.db.doc('users/' + user.uid).update({ email: ue }); p.email = ue; } } catch (e) { }
      var base = 'users/' + user.uid + '/';
      sub('cfg', state.db.doc(base + 'config/main'), true);
      sub('items', state.db.collection(base + 'items')); sub('decisions', state.db.collection(base + 'decisions')); sub('log', state.db.collection(base + 'log'));
      unsubs.push(state.db.doc(base + 'config/profile').onSnapshot(function (d) { state.photo = d.exists && d.data().photo ? d.data().photo : null; renderWho(); }, function () { }));
      unsubs.push(state.db.doc(base + 'config/family').onSnapshot(function (d) { state.family = d.exists ? d.data() : {}; if (built && views && views.panel && state.cfg) views.panel.sync(); }, function () { }));
      sub('goals', state.db.collection(base + 'goals')); sub('tasks', state.db.collection(base + 'tasks'));
      if (p.role === 'owner') { sub('users', state.db.collection('users')); sub('invites', state.db.collection('invites')); }
      changed();
    }, function () { showNoAccess(); });
  }
  function start() {
    var cfg = window.PM_FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || !window.firebase) { $('#view').replaceChildren(h('div', { class: 'empty', text: 'Firebase is not set up yet.' })); return; }
    firebase.initializeApp(cfg); state.auth = firebase.auth(); state.db = firebase.firestore();
    state.auth.onAuthStateChanged(onUser);
  }
  window.addEventListener('hashchange', function () { if (built) showRoute(); });
  $('#lang-btn').addEventListener('click', setLang);
  $('#who').addEventListener('click', openAccount);
  $('#out-btn').addEventListener('click', function () { state.auth.signOut(); });
  start();
})();
