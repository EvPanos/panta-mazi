/* I&P Panta Mazi: screens, sign-in, saving and wiring. Calculations live in logic.js. */
(function () {
  'use strict';
  var BL = window.BrainLogic;
  var GROUPS = BL.GROUPS, TIERS = BL.TIERS;
  var $ = function (s) { return document.querySelector(s); };
  var state = { db: null, auth: null, user: null, profile: null, lang: 'en', cfg: null, items: new Map(), decs: new Map(), log: new Map(), goals: new Map(), tasks: new Map(), users: new Map(), invites: new Map(), ready: {}, need: [], calc: null, photo: null };
  try { state.lang = localStorage.getItem('pm_lang') || ((navigator.language || '').slice(0, 2) === 'es' ? 'es' : 'en'); } catch (e) { }
  var eph = { q: '', tryName: '', tryCost: '', tryCur: 'COP', tryType: 'one', lKind: 'spend', lAmt: '', lCur: 'COP', lNote: '', lItem: '', lDate: '' };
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
  function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, 4000); }
  function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /* ---------- labels ---------- */
  function groupInfo(g) {
    var m = {
      house: [L('Home & household', 'Casa y hogar'), L('rent or mortgage, bills, food, pets', 'arriendo o hipoteca, servicios, comida, mascotas')],
      isa: [L('Family & dependents', 'Familia y personas a cargo'), L('people you support', 'personas que apoyas')],
      panos: [L('Personal', 'Personal'), L('your own phone, car, tools, subscriptions', 'tu celular, carro, herramientas, suscripciones')],
      life: [L('Lifestyle & trips', 'Estilo de vida y viajes'), L('outings, clothes, trips', 'salidas, ropa, viajes')],
      eleni: [L('Other / abroad', 'Otros / exterior'), L('costs elsewhere or in other currencies', 'costos en otros lugares o monedas')]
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
      return mode === 'set' ? r.set(patch) : mode === 'delete' ? r.delete() : r.update(patch);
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
    var heads = [L('Item', 'Concepto'), L('Cur.', 'Mon.'), L('Amount / month', 'Monto / mes'), L('Low', 'Bajo'), L('High', 'Alto'), L('Tier', 'Nivel'), L('Group', 'Grupo'), L('Monthly COP', 'COP mensual'), L('% of total', '% del total'), L('Cut %', '% recorte'), L('Saving COP', 'Ahorro COP'), L('Note', 'Nota'), ''];
    var numCols = { 2: 1, 3: 1, 4: 1, 7: 1, 8: 1, 9: 1, 10: 1 };
    var tbl = h('table', null, h('thead', null, h('tr', null, heads.map(function (t, i) { return h('th', { class: numCols[i] ? 'n' : '', text: t }); }))));
    GROUPS.forEach(function (g) {
      var info = groupInfo(g);
      var gnInput = h('input', { type: 'text', class: 'gname-in', 'aria-label': L('Group name (click to rename)', 'Nombre del grupo (clic para renombrar)') });
      gnInput.addEventListener('change', function () { var v = gnInput.value.trim(); if (!v) return; var gnm = clone(state.cfg.groupNames || {}); GROUPS.forEach(function (k) { if (!gnm[k]) { var n0 = groupInfo(k)[0]; gnm[k] = { en: n0, es: n0 }; } }); gnm[g] = { en: v, es: v }; state.cfg.groupNames = gnm; save('config/main', { groupNames: gnm }); });
      gnInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') gnInput.blur(); });
      var gDesc = h('span', { class: 'gdesc', text: info[1] });
      var head = h('tr', { class: 'grp' }, h('td', { colspan: 13 }, gnInput, gDesc));
      var subCop = h('td', { class: 'n mono' }), subPct = h('td', { class: 'n mono' }), subSav = h('td', { class: 'n mono' });
      var sub = h('tr', { class: 'sub' }, h('td', { colspan: 7, text: L('Subtotal', 'Subtotal') }), subCop, subPct, h('td'), subSav, h('td', { colspan: 2 }));
      var add = h('tr', { class: 'addrow' }, h('td', { colspan: 13 }, h('button', { class: 'link', type: 'button', text: '+ ' + L('Add a line to ', 'Agregar una línea a ') + info[0], onclick: function () { addItem(g); } })));
      var tb = h('tbody', null, head, sub, add);
      gb[g] = { tb: tb, head: head, subCop: subCop, subPct: subPct, subSav: subSav, gn: gnInput, gd: gDesc };
      tbl.append(tb);
    });
    var totCop = h('td', { class: 'n mono' }), totPct = h('td', { class: 'n mono' }), totSav = h('td', { class: 'n mono' });
    tbl.append(h('tfoot', null, h('tr', { class: 'sub' }, h('td', { colspan: 7, text: L('TOTAL MONTHLY COSTS', 'TOTAL COSTOS MENSUALES') }), totCop, totPct, h('td'), totSav, h('td', { colspan: 2 }))));
    var note = h('p', { class: 'muted small' }, L('Type a number or a shortcut like 650k or 1.5M. Leave Low and High empty for a fixed amount; fill both for a range (the cost level on Setup picks Low, Mid or High). Cut % empty = the tier default.', 'Escribe un número o un atajo como 650k o 1.5M. Deja Bajo y Alto vacíos para un monto fijo; llena ambos para un rango (el nivel de costo en Ajustes elige Bajo, Medio o Alto). % recorte vacío = el del nivel.'));
    var el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Budget', 'Presupuesto') }), h('p', { id: 'b-sub' })),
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
      var cop = h('span', { class: 'ro' }), pct = h('span', { class: 'ro' }), sav = h('span', { class: 'ro' });
      var tr = h('tr', null, cell('c-name', f.name.el), cell('c-cur', f.cur.el), cell('c-amt', f.amt.el), cell('c-rng', f.lo.el), cell('c-rng', f.hi.el), cell('c-tier', f.tier.el), cell('c-grp', f.grp.el),
        cell('n', cop), cell('n', pct), cell('c-cut', f.cut.el), cell('n', sav), cell('c-note', f.note.el), cell('c-del', delBtn(function () { save(P, null, 'delete'); })));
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
      save('decisions/' + newId('d'), { name: { en: n, es: n }, cost: v, cur: tCur.value, type: tType.value, status: 'plan', boughtAt: 0 }, 'set');
      tName.value = ''; tCost.value = ''; tryNow();
    });
    var heads = [L('What', 'Qué'), L('Cost', 'Costo'), L('Cur.', 'Mon.'), L('Type', 'Tipo'), L('Status', 'Estado'), L('Cost in COP', 'Costo en COP'), L('Verdict', 'Veredicto'), L('Headroom (+) / short (−)', 'Holgura (+) / falta (−)'), L('What the brain says', 'Lo que dice el cerebro'), ''];
    var tb = h('tbody'), empty = h('tr', null, h('td', { colspan: 10, class: 'empty', text: L('Nothing planned yet. Use the box above to check a purchase, then add it here.', 'Nada planeado aún. Usa la caja de arriba para revisar una compra y agrégala aquí.') }));
    var tbl = h('table', null, h('thead', null, h('tr', null, heads.map(function (t, i) { return h('th', { class: (i === 1 || i === 5 || i === 7) ? 'n' : '', text: t }); }))), tb);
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
      h('div', { class: 'scroll' }, tbl),
      h('p', { class: 'muted small', text: L('Marking a line "Bought" subtracts it from the cash available. Do not also log it as spending on the Log page.', 'Marcar una línea como "Comprado" la resta del efectivo disponible. No la registres además como gasto en la página Registro.') }));
    tName.value = eph.tryName; tCost.value = eph.tryCost; tCur.value = eph.tryCur; tType.value = eph.tryType;

    function makeRow(id) {
      var P = 'decisions/' + id, f = {};
      f.name = txtField(function (d) { return nm(d.name); }, function (v) { save(P, { name: { en: v, es: v } }); }, 'c-name');
      f.cost = numField(function (d) { return plain(d.cost || 0); }, function (v) { save(P, { cost: v }); }, { cls: 'c-amt', cur: function (d) { return d.cur; } });
      f.cur = selField(CURS, function (d) { return d.cur; }, function (v) { save(P, { cur: v }); });
      f.type = selField(function () { return [['one', L('One-time', 'Único')], ['monthly', L('Monthly', 'Mensual')]]; }, function (d) { return d.type; }, function (v) { save(P, { type: v }); });
      f.status = selField(function () { return [['plan', L('Plan', 'Planeado')], ['bought', L('Bought', 'Comprado')]]; }, function (d) { return d.status; }, function (v) { save(P, { status: v, boughtAt: v === 'bought' ? Date.now() : 0 }); });
      var cop = h('span', { class: 'ro' }), verd = h('td'), room = h('span', { class: 'ro' }), msg = h('td', { class: 'small' });
      var td = function (cls, c) { return h('td', { class: cls || '' }, c); };
      var tr = h('tr', null, td('c-name', f.name.el), td('c-amt', f.cost.el), td('c-cur', f.cur.el), td('', f.type.el), td('', f.status.el), td('n', cop), verd, td('n', room), msg, td('c-del', delBtn(function () { save(P, null, 'delete'); })));
      return {
        tr: tr, sync: function (d, x) {
          Object.keys(f).forEach(function (k) { f[k].sync(d); });
          cop.textContent = fmt(x.cop); verd.replaceChildren(chip(x.v.code));
          room.textContent = x.v.code === 'B' ? '–' : (x.v.headroom >= 0 ? '+' : '') + fmt(x.v.headroom);
          msg.textContent = decMsg(x.v, d.type, state.calc.mult);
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
        var ids = new Set(c.decs.map(function (x) { return x.d.id; }));
        rows.forEach(function (r, id) { if (!ids.has(id)) { r.tr.remove(); rows.delete(id); } });
        c.decs.forEach(function (x) { var r = rows.get(x.d.id); if (!r) { r = makeRow(x.d.id); rows.set(x.d.id, r); tb.append(r.tr); } r.sync(x.d, x); });
        if (!c.decs.length) { if (!empty.parentNode) tb.append(empty); } else if (empty.parentNode) empty.remove();
        tryNow();
      }
    };
  }

  /* ---------- LOG ---------- */
  var STOP = { the: 1, for: 1, and: 1, del: 1, con: 1, car: 1, pet: 1, new: 1, one: 1, mes: 1, los: 1, las: 1, una: 1, que: 1 };
  function words(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 3 && !STOP[w] && !/^\d+$/.test(w); }); }
  function parseQuick(text) {
    var out = { kind: 'spend', amt: '', cur: 'COP', note: text.trim(), item: '' };
    var m = text.match(/(\d[\d.,]*)\s*(k|mil|m|millones|millon|mm)?\b/i);
    if (m) { var v = BL.parseAmt(m[1] + (m[2] || '')); if (v && !isNaN(v)) out.amt = String(v); }
    if (/\b(usd|dollars?|dolares|dólares)\b/i.test(text)) out.cur = 'USD'; else if (/\b(eur|euros?)\b|€/i.test(text)) out.cur = 'EUR';
    var tw = words(text), best = 0;
    state.items.forEach(function (it) {
      var iw = words(nm(it.name) + ' ' + (it.name && it.name.en || '') + ' ' + (it.name && it.name.es || '')), sc = 0;
      tw.forEach(function (w) { if (iw.indexOf(w) >= 0) sc++; });
      if (sc > best) { best = sc; out.item = it.id; }
    });
    if (/(received|got paid|arrived|income|commission|salary|deposit|cobr|recib|lleg|comisi|salario|ingreso|me pagaron)/i.test(text)) { out.kind = 'income'; out.item = ''; }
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
    var saveBtn = h('button', { class: 'btn', type: 'button', text: L('Save entry', 'Guardar registro') });
    var strip = h('div', { class: 'strip' }), list = h('div', { class: 'list' });
    var itemSig = '';
    function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function hintLog() { var r = convertInput(amt.value, cur.value === 'COP' ? 'COP' : 'COP'); var q2 = convertInput(amt.value + ' ' + cur.value, 'COP').v; amtHint.textContent = (cur.value !== 'COP' && typeof q2 === 'number' && !isNaN(q2) && q2) ? '≈ ' + fmt(q2) + ' COP' : ''; }
    function pull() { hintLog(); eph.q = q.value; eph.lKind = kind.value; eph.lAmt = amt.value; eph.lCur = cur.value; eph.lNote = note.value; eph.lItem = item.value; eph.lDate = date.value; }
    [q, kind, amt, cur, note, item, date].forEach(function (x) { x.addEventListener('input', pull); x.addEventListener('change', pull); });
    function doFill() {
      var p = parseQuick(q.value); kind.value = p.kind; amt.value = p.amt; cur.value = p.cur; note.value = p.note; item.value = p.item; pull();
      if (!p.amt) toast(L('I could not find an amount. Type it in the form.', 'No encontré un monto. Escríbelo en el formulario.'));
    }
    fill.addEventListener('click', doFill); q.addEventListener('keydown', function (e) { if (e.key === 'Enter') doFill(); });
    saveBtn.addEventListener('click', function () {
      var cv = convertInput(amt.value, cur.value), v = cv.v; if (cv.note) toast(cv.note);
      if (v === null || isNaN(v) || v <= 0) { toast(L('Type an amount first.', 'Escribe primero un monto.')); return; }
      var c = state.calc, f = kind.value === 'income' ? BL.incFactor(cur.value, c.r) : BL.costFactor(cur.value, c.r);
      var ds = date.value || today(), at = ds === today() ? Date.now() : new Date(ds + 'T12:00:00').getTime();
      save('log/' + newId('e'), { at: at, kind: kind.value, amount: v, cur: cur.value, cop: v * f, note: note.value.trim(), itemId: item.value || '' }, 'set');
      q.value = amt.value = note.value = ''; item.value = ''; pull();
    });
    el = h('section', null,
      h('div', { class: 'page-title' }, h('h1', { text: L('Log', 'Registro') }), h('p', { text: L('Write what happened in one line. The cash on the Dashboard follows.', 'Escribe lo que pasó en una línea. El efectivo del Panel lo sigue.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Quick entry', 'Registro rápido') }),
        h('div', { class: 'quick' }, q, fill, mic),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('label', { class: 'f', for: 'l-kind' }, L('Type', 'Tipo'), kind), h('label', { class: 'f', for: 'l-amt' }, L('Amount', 'Monto'), amt, amtHint), h('label', { class: 'f', for: 'l-cur' }, L('Currency', 'Moneda'), cur),
          h('label', { class: 'f', for: 'l-date' }, L('Date', 'Fecha'), date)),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('label', { class: 'f', for: 'l-note' }, L('Note', 'Nota'), note), h('label', { class: 'f', for: 'l-item' }, L('Budget line (for bills)', 'Línea del presupuesto (para cuentas)'), item)),
        h('div', { style: 'margin-top:12px' }, saveBtn)),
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
        var s = function (l, v) { return h('div', null, h('span', { text: l }), h('b', { text: v })); };
        var entries = Array.from(state.log.values()).sort(function (a, b) { return b.at - a.at; });
        var since = entries.filter(function (e) { return e.at >= (cfg.cashAt || 0); });
        var inc = 0, out = 0; since.forEach(function (e) { if (e.kind === 'income') inc += e.cop; else out += e.cop; });
        strip.replaceChildren(s(L('Cash today', 'Efectivo hoy'), fmt(c.cash)), s(L('Cash when last set', 'Efectivo al fijarlo'), fmt(cfg.cashBase || 0)), s(L('Income logged since', 'Ingresos registrados desde'), '+' + fmt(inc)), s(L('Spent since', 'Gastado desde'), '−' + fmt(out)), s(L('Bills paid this month', 'Cuentas pagadas este mes'), fmt(c.billsPaid)));
        list.replaceChildren();
        if (!entries.length) list.append(h('div', { class: 'empty', text: L('No entries yet.', 'Sin registros aún.') }));
        entries.slice(0, 120).forEach(function (e) {
          var it = e.itemId && state.items.get(e.itemId), d = new Date(e.at);
          var k = e.kind === 'income' ? ['good', L('Income', 'Ingreso')] : e.kind === 'bill' ? ['warn', L('Bill', 'Cuenta')] : ['mute', L('Spending', 'Gasto')];
          list.append(h('div', { class: 'li' },
            h('div', null, h('span', { class: 'chip ' + k[0], text: k[1] }), ' ', h('span', { text: (e.note || '') + (it ? ' · ' + nm(it.name) : '') }), h('div', { class: 'muted small', text: d.toLocaleDateString(lang() === 'es' ? 'es-CO' : 'en-US') + (e.cur !== 'COP' ? ' · ' + fmt(e.amount) + ' ' + e.cur : '') })),
            h('div', { class: 'r' }, (e.kind === 'income' ? '+' : '−') + fmt(e.cop) + ' ', delBtn(function () { save('log/' + e.id, null, 'delete'); }))));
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
    var cashNow = h('span', { class: 'mono' });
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
            lab(L('Untouchable reserve (COP)', 'Reserva intocable (COP)'), cfgNum('reserve'), L('Never counted as spendable.', 'Nunca se cuenta como gastable.')))),
        h('div', { class: 'card' }, h('h2', { text: L('The rule and the plan', 'La regla y el plan') }),
          h('div', { class: 'form' },
            lab(L('Month-end cash must be at least … × the cost', 'El efectivo a fin de mes debe ser al menos … × el costo'), cfgNum('mult', { noconv: true })),
            h('label', { class: 'f' }, L('Income scenario to plan with', 'Escenario de ingresos para planear'), scSel.el),
            h('div', null, h('div', { class: 'muted small', style: 'margin-bottom:4px', text: L('Cost level for lines with a range (EPM, gasoline, food)', 'Nivel de costo para líneas con rango (EPM, gasolina, comida)') }), lvl.el)))),
      h('div', { class: 'grid g2', style: 'margin-top:14px' },
        h('div', { class: 'card' }, h('h2', { text: L('Exchange rates', 'Tasas de cambio') }),
          h('div', { class: 'form' },
            h('div', { class: 'row' }, lab('USD / COP', cfgNum('usd', { noconv: true })), lab('EUR / COP', cfgNum('eur', { noconv: true }))),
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
        cashNow.textContent = fmt(c.cash) + ' COP';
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
  function buildPanel() {
    var el = h('section');
    return {
      el: el,
      sync: function () {
        var c = state.calc, cfg = state.cfg, mult = c.mult, usd = function (n) { return fmt(n / cfg.usd) + ' USD'; };
        var sc = cfg.scenarios[Math.min(cfg.scenario | 0, cfg.scenarios.length - 1)];
        var nodes = [];
        nodes.push(h('div', { class: 'page-title' }, h('h1', { text: L('Dashboard', 'Panel') }), h('p', { text: L('Planning with: ', 'Planeando con: ') + nm(sc && sc.name) + ' · ' + L('cost level ', 'nivel de costo ') + levelName(cfg.level) })));
        if (!(cfg.cashBase || cfg.confirmed) && !state.log.size) nodes.push(h('div', { class: 'notice' }, L('Enter your real cash and confirmed income on ', 'Escribe tu efectivo real y el ingreso confirmado en '), h('a', { href: '#setup', text: L('Setup', 'Ajustes') }), L(' to get real decisions. Until then every purchase says No.', ' para obtener decisiones reales. Mientras tanto toda compra dice No.')));
        if (state.profile && state.profile.role === 'owner' && window.PM_SEED && !state.items.size) {
          var sb = h('button', { class: 'btn', type: 'button', text: L('Load my existing family numbers', 'Cargar mis números familiares existentes') });
          sb.addEventListener('click', function () { loadSeed(sb); });
          nodes.push(h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { text: L('Your budget is empty', 'Tu presupuesto está vacío') }), h('p', { class: 'small', style: 'margin:0 0 10px', text: L('Load the family costs, income and planned purchases you already worked out. You can change everything afterwards.', 'Carga los costos, ingresos y compras planeadas de la familia que ya definiste. Después puedes cambiar todo.') }), sb));
        }
        nodes.push(h('div', { class: 'hero' },
          h('div', { class: 'card' }, h('h2', { text: L('Available at month-end, after bills', 'Disponible a fin de mes, después de cuentas') }),
            h('div', { class: 'big' + (c.available < 0 ? ' neg' : '') }, fmt(c.available), h('span', { class: 'unit', text: 'COP' })),
            h('p', { class: 'muted small', style: 'margin:8px 0 0', text: L('Cash ', 'Efectivo ') + fmt(c.cash) + ' + ' + L('confirmed income ', 'ingreso confirmado ') + fmt(cfg.confirmed || 0) + ' − ' + L('bills still due ', 'cuentas por pagar ') + fmt(c.billsDue) + ' − ' + L('reserve ', 'reserva ') + fmt(cfg.reserve || 0) + (c.bought ? ' − ' + L('bought ', 'comprado ') + fmt(c.bought) : '') })),
          h('div', { class: 'card' }, h('h2', { text: L('Biggest one-time purchase we can approve now', 'Mayor compra única que podemos aprobar ahora') }),
            h('div', { class: 'big' }, fmt(c.maxPurchase), h('span', { class: 'unit', text: 'COP' })),
            h('div', { class: 'status-line' }, h('span', { class: 'chip ' + (c.maxPurchase > 0 ? 'good' : 'bad'), text: c.maxPurchase > 0 ? L('Passes the rule', 'Pasa la regla') : L('No new purchases', 'Sin compras nuevas') }),
              h('span', { class: 'muted small', text: L('Rule: keep at least ' + mult + '× the cost.', 'Regla: quedar con al menos ' + mult + '× el costo.') })),
            h('p', { style: 'margin:10px 0 0' }, h('a', { href: '#decide', class: 'link', text: L('Check a purchase →', 'Revisar una compra →') })))));
        var tile = function (label, v, sub, cls) { return h('div', { class: 'card tile' }, h('div', { class: 'label', text: label }), h('div', { class: 'val ' + (cls || ''), text: fmt(v) }), h('div', { class: 'sub', text: sub })); };
        nodes.push(h('div', { class: 'grid g4', style: 'margin-top:14px' },
          tile(L('Monthly costs', 'Costos mensuales'), c.total, usd(c.total)),
          tile(L('Monthly income', 'Ingreso mensual'), c.sel.income, usd(c.sel.income)),
          tile(L('Balance', 'Balance'), c.sel.balNow, usd(c.sel.balNow), c.sel.balNow < 0 ? 'neg' : 'pos'),
          tile(L('Balance with the savings plan', 'Balance con el plan de ahorro'), c.sel.balAfter, usd(c.sel.balAfter), c.sel.balAfter < 0 ? 'neg' : 'pos')));
        // groups
        var gcard = h('div', { class: 'card' }, h('h2', { text: L('Where the money goes, by group', 'A dónde va el dinero, por grupo') }));
        GROUPS.forEach(function (g) {
          var v = c.groups[g] || { cop: 0, n: 0 }, info = groupInfo(g);
          gcard.append(h('div', { class: 'bar-row' }, h('a', { href: '#budget', title: info[1], text: info[0] }), h('div', { class: 'track' }, h('i', { style: 'width:' + (c.total ? Math.max(0, v.cop / c.total * 100) : 0).toFixed(1) + '%' })),
            h('div', { class: 'v' }, fmt(v.cop), h('small', { text: (c.total ? (v.cop / c.total * 100).toFixed(1) : '0') + '%' }))));
        });
        gcard.append(h('p', { class: 'muted small', style: 'margin:10px 0 0', text: L('Costs range from ', 'Los costos van de ') + fmt(c.lowTotal) + L(' to ', ' a ') + fmt(c.highTotal) + L(' COP depending on the lines with a range.', ' COP según las líneas con rango.') }));
        // scenarios
        var all = []; c.scenarios.forEach(function (s) { all.push(Math.abs(s.balNow), Math.abs(s.balAfter)); }); var mx = Math.max.apply(null, all.concat([1]));
        var dline = function (label, v) {
          var w = Math.abs(v) / mx * 50, left = v >= 0 ? 50 : 50 - w;
          return h('div', { class: 'div-line' }, h('span', { text: label }), h('div', { class: 'div-track' }, h('i', { class: v >= 0 ? 'pos' : 'neg', style: 'left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%' })), h('span', { class: 'vv', text: (v > 0 ? '+' : '') + fmt(v) }));
        };
        var scard = h('div', { class: 'card' }, h('h2', { text: L('Monthly balance by income scenario', 'Balance mensual por escenario de ingresos') }));
        c.scenarios.forEach(function (s, i) {
          scard.append(h('div', { class: 'div-row' }, h('div', { class: 't' }, h('span', { text: nm(cfg.scenarios[i].name) }), h('span', { class: 'muted small mono', text: L('income ', 'ingreso ') + fmt(s.income) })), dline(L('Now', 'Ahora'), s.balNow), dline(L('With plan', 'Con plan'), s.balAfter)));
        });
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, gcard, scard));
        // savings + one-offs
        var top = Array.from(state.items.values()).map(function (i) { return { i: i, r: c.rows[i.id] }; }).filter(function (x) { return x.r && x.r.saving > 0; }).sort(function (a, b) { return b.r.saving - a.r.saving; }).slice(0, 8);
        var sav = h('div', { class: 'card' }, h('h2', { text: L('Savings plan: biggest cuts', 'Plan de ahorro: los mayores recortes') }));
        var lst = h('div', { class: 'list' });
        top.forEach(function (x) { lst.append(h('div', { class: 'li' }, h('span', { text: nm(x.i.name) + ' · ' + Math.round(x.r.cut * 100) + '%' }), h('span', { class: 'r', text: '−' + fmt(x.r.saving) }))); });
        if (!top.length) lst.append(h('div', { class: 'empty', text: L('No cuts set.', 'Sin recortes definidos.') }));
        sav.append(lst, h('p', { style: 'margin:10px 0 0', class: 'small' }, L('Total saving: ', 'Ahorro total: '), h('b', { class: 'mono', text: fmt(c.saving) + ' COP' }), L(' a month. Edit cuts on ', ' al mes. Edita los recortes en '), h('a', { href: '#budget', text: L('Budget', 'Presupuesto') }), '.'));
        var oo = h('div', { class: 'card' }, h('h2', { text: L('Planned purchases and commitments', 'Compras y compromisos planeados') }));
        var ol = h('div', { class: 'list' });
        c.decs.filter(function (x) { return x.d.status !== 'bought'; }).forEach(function (x) { ol.append(h('div', { class: 'li' }, h('span', null, nm(x.d.name), ' ', chip(x.v.code)), h('span', { class: 'r', text: fmt(x.cop) }))); });
        if (!ol.childNodes.length) ol.append(h('div', { class: 'empty', text: L('Nothing planned.', 'Nada planeado.') }));
        oo.append(ol, h('p', { style: 'margin:10px 0 0' }, h('a', { href: '#decide', class: 'link', text: L('Open Decide →', 'Abrir Decidir →') })));
        nodes.push(h('div', { class: 'grid g2', style: 'margin-top:14px' }, sav, oo));
        // fx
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
      h('div', { class: 'page-title' }, h('h1', { text: L('Members', 'Miembros') }), h('p', { text: L('Everyone has a separate, private space. You cannot see theirs and they cannot see yours.', 'Cada persona tiene su espacio privado y separado. Tú no ves el suyo y ellos no ven el tuyo.') })),
      h('div', { class: 'card' }, h('h2', { text: L('Invite someone', 'Invitar a alguien') }),
        h('div', { class: 'row' }, h('label', { class: 'f', for: 'm-name' }, L('Name', 'Nombre'), name), h('label', { class: 'f', for: 'm-email' }, L('Their email', 'Su correo'), email), btn),
        h('p', { class: 'muted small', text: L('They then create their own account with that exact email and choose their own password. On first login they set up their own numbers.', 'Luego crean su cuenta con ese mismo correo y eligen su propia clave. En el primer ingreso definen sus propios números.') })),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('People with an account', 'Personas con cuenta') }), h('div', { class: 'card' }, list),
      h('h2', { class: 'muted', style: 'margin:18px 0 8px;font-size:14px', text: L('Invited, not yet signed up', 'Invitados que aún no se registran') }), h('div', { class: 'card' }, inv));
    return {
      el: el, sync: function () {
        list.replaceChildren();
        Array.from(state.users.values()).forEach(function (u) { list.append(h('div', { class: 'li' }, h('span', null, u.name || '', ' · ', h('span', { class: 'muted', text: u.email || '' })), h('span', { class: 'chip ' + (u.role === 'owner' ? 'good' : 'mute'), text: u.role === 'owner' ? L('Owner', 'Dueño') : L('Member', 'Miembro') }))); });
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
    var form = h('form', { class: 'auth-card' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'auth-logo', role: 'img', 'aria-label': 'I&P' }), h('div', { class: 'auth-title', text: 'I&P · Panta Mazi' }), h('div', { class: 'auth-sub', text: 'Πάντα μαζί' })),
      h('div', { class: 'seg', role: 'group' }, h('button', { type: 'button', 'aria-pressed': String(mode === 'in'), text: L('Sign in', 'Ingresar'), onclick: function () { showAuth('in'); } }), h('button', { type: 'button', 'aria-pressed': String(mode === 'up'), text: L('Create account', 'Crear cuenta'), onclick: function () { showAuth('up'); } })),
      mode === 'up' ? h('label', { class: 'f', for: 'a-name' }, L('Your name', 'Tu nombre'), nameI) : null,
      h('label', { class: 'f', for: 'a-email' }, L('Email', 'Correo'), email), h('label', { class: 'f', for: 'a-pass' }, L('Password', 'Clave'), pass), msg, go,
      mode === 'in' ? h('button', { class: 'link', type: 'button', text: L('Forgot my password', 'Olvidé mi clave'), onclick: function () { var e = email.value.trim(); if (!e) { msg.textContent = L('Type your email first.', 'Escribe primero tu correo.'); return; } state.auth.sendPasswordResetEmail(e).then(function () { msg.textContent = L('We sent you an email to reset your password.', 'Te enviamos un correo para cambiar tu clave.'); }, function (er) { msg.textContent = authText(er); }); } }) : h('p', { class: 'muted small', text: L('You can only create an account with an email that has been invited.', 'Solo puedes crear cuenta con un correo que haya sido invitado.') }));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); msg.textContent = ''; go.disabled = true;
      var p = mode === 'in' ? state.auth.signInWithEmailAndPassword(email.value.trim(), pass.value) : (function () { try { sessionStorage.setItem('pm_name', nameI.value.trim()); } catch (e) { } return state.auth.createUserWithEmailAndPassword(email.value.trim(), pass.value); })();
      p.catch(function (e) { msg.textContent = authText(e); go.disabled = false; });
    });
    $('#nav').replaceChildren(); document.body.classList.add('signed-out');
    $('#view').replaceChildren(form); renderWho(); $('#out-btn').hidden = true;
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
    w.replaceChildren(avatarEl(), h('span', { text: state.profile.name || '' }));
  }
  function openPhoto() {
    var S = 260, OUT = 256, img = null, rot = 0, zoom = 1, ox = 0, oy = 0, dirty = false;
    var cv = h('canvas', { width: S, height: S, 'aria-label': L('Photo preview. Drag to move.', 'Vista previa. Arrastra para mover.') });
    var wrap = h('div', { class: 'crop-wrap' }, cv);
    var zoomIn = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': L('Zoom', 'Zoom') });
    var file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    var saveBtn = h('button', { class: 'btn', type: 'button', text: L('Save photo', 'Guardar foto') });
    var rotBtn = h('button', { class: 'ghost', type: 'button', text: L('Rotate', 'Girar') });
    var pickBtn = h('button', { class: 'ghost', type: 'button', text: state.photo ? L('Choose another', 'Elegir otra') : L('Choose photo', 'Elegir foto') });
    var rmBtn = h('button', { class: 'ghost', type: 'button', text: L('Remove photo', 'Quitar foto') }); rmBtn.hidden = !state.photo;
    var cancelBtn = h('button', { class: 'ghost', type: 'button', text: L('Close', 'Cerrar') });
    var ctl = h('div', { class: 'row' }, h('span', { text: '−' }), zoomIn, h('span', { text: '+' }), rotBtn);
    var title = h('h2', { id: 'photo-title', text: L('Your photo', 'Tu foto') });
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
    rmBtn.addEventListener('click', function () { save('config/profile', null, 'delete'); state.photo = null; renderWho(); toast(L('Photo removed.', 'Foto eliminada.')); close(); });
    saveBtn.addEventListener('click', function () {
      if (!img) return; var out = document.createElement('canvas'); out.width = out.height = OUT; paint(out, OUT);
      var url = out.toDataURL('image/jpeg', 0.86); state.photo = url; renderWho();
      save('config/profile', { photo: url, updatedAt: Date.now() }, 'set'); toast(L('Photo saved.', 'Foto guardada.')); close();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.append(bg);
    if (state.photo) { var im0 = new Image(); im0.onload = function () { img = im0; setEmpty(); draw(); }; im0.src = state.photo; }
    setEmpty(); draw(); (state.photo ? cancelBtn : pickBtn).focus();
  }

  /* ---------- shell ---------- */
  function routesFor() {
    var r = [['panel', 'Dashboard', 'Panel'], ['budget', 'Budget', 'Presupuesto'], ['decide', 'Decide', 'Decidir'], ['log', 'Log', 'Registro'], ['me', 'Goals', 'Metas'], ['setup', 'Setup', 'Ajustes']];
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
    views = { panel: buildPanel(), budget: buildBudget(), decide: buildDecide(), log: buildLog(), me: buildMe(), setup: buildSetup() };
    if (state.profile.role === 'owner') views.members = buildMembers();
    var main = $('#view'); main.replaceChildren.apply(main, Object.keys(views).map(function (k) { return views[k].el; }));
    built = true; showRoute(); syncUI();
  }
  var raf = 0, onboardShown = false;
  function changed() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; refresh(); }); }
  function normalize() {
    var c = state.cfg;
    c.tierCut = c.tierCut || { ess: 0, fam: 0, flex: 0.15, disc: 0.35 };
    c.incomeLines = c.incomeLines || []; c.scenarios = c.scenarios && c.scenarios.length ? c.scenarios : [{ id: 's0', name: { en: 'Base only', es: 'Solo base' }, insp: 0, conv: 0, avg: 0, pct: 0.0033 }];
    ['usd', 'eur'].forEach(function (k) { if (!c[k]) c[k] = 1; });
    if (c.buffer == null) c.buffer = 0.03; if (c.useBuffer == null) c.useBuffer = true; if (!c.mult) c.mult = 2; if (!c.level) c.level = 'mid';
  }
  function refresh() {
    if (!state.profile) return;
    if (!state.need.every(function (k) { return state.ready[k]; })) return;
    if (!state.cfg) { if (!onboardShown) { onboardShown = true; built = false; buildNav(); $('#view').replaceChildren(buildOnboard(state.profile.role === 'owner')); } syncUI(); return; }
    if (onboardShown) { onboardShown = false; built = false; }
    normalize();
    var items = Array.from(state.items.values()).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var decs = Array.from(state.decs.values()).sort(function (a, b) { return (a.boughtAt || 0) - (b.boughtAt || 0) || a.id.localeCompare(b.id); });
    state.calc = BL.compute(state.cfg, items, decs, Array.from(state.log.values()), Date.now());
    if (!built) buildAll();
    Object.keys(views).forEach(function (k) { views[k].sync(); });
    syncUI();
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
    onboardShown = false; state.photo = null; state.profile = null; state.cfg = null; state.ready = {}; state.need = []; built = false; views = {};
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
    resetData(); state.user = user; noAccess = false;
    if (!user) { showAuth(); return; }
    loadProfile(user).then(function (p) {
      state.profile = p;
      var base = 'users/' + user.uid + '/';
      sub('cfg', state.db.doc(base + 'config/main'), true);
      sub('items', state.db.collection(base + 'items')); sub('decisions', state.db.collection(base + 'decisions')); sub('log', state.db.collection(base + 'log'));
      unsubs.push(state.db.doc(base + 'config/profile').onSnapshot(function (d) { state.photo = d.exists && d.data().photo ? d.data().photo : null; renderWho(); }, function () { }));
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
  $('#who').addEventListener('click', openPhoto);
  $('#out-btn').addEventListener('click', function () { state.auth.signOut(); });
  start();
})();
