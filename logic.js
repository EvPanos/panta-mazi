/* Calculation logic for the Family Financial Brain. Pure functions, no DOM. */
(function (root) {
  var GROUPS = ['house', 'isa', 'panos', 'life', 'eleni'];
  var TIERS = ['ess', 'fam', 'flex', 'disc'];

  function parseAmt(s) {
    if (typeof s === 'number') return s;
    s = String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, '');
    if (s === '') return null;
    var m = s.match(/^([\d.,]+)(k|m|mil|mm|millon|millones)?$/);
    if (!m) return NaN;
    var body = m[1], suf = m[2], mult = 1;
    if (suf === 'k' || suf === 'mil') mult = 1e3;
    else if (suf) mult = 1e6;
    var n;
    if (suf) { n = parseFloat(body.replace(',', '.')); }
    else if (/^\d{1,3}(\.\d{3})+$/.test(body)) { n = parseFloat(body.replace(/\./g, '')); }
    else { n = parseFloat(body.replace(/,/g, '')); }
    return n * mult;
  }

  function rates(cfg) {
    var b = cfg.useBuffer ? cfg.buffer : 0;
    return { usdInc: cfg.usd * (1 - b), eurInc: cfg.eur * (1 - b), usdCost: cfg.usd * (1 + b), eurCost: cfg.eur * (1 + b) };
  }
  function costFactor(cur, r) { return cur === 'USD' ? r.usdCost : cur === 'EUR' ? r.eurCost : 1; }
  function incFactor(cur, r) { return cur === 'USD' ? r.usdInc : cur === 'EUR' ? r.eurInc : 1; }

  function itemAmount(it, cfg) {
    if (it.lo != null && it.hi != null) {
      return cfg.level === 'low' ? it.lo : cfg.level === 'mid' ? (it.lo + it.hi) / 2 : it.hi;
    }
    return it.amt || 0;
  }

  function monthStart(nowMs) {
    var d = new Date(nowMs); return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }

  function verdict(cop, type, status, avail, mult, bal) {
    var code;
    if (status === 'bought') code = 'B';
    else if (type === 'monthly') code = bal >= cop ? (avail >= cop * mult ? 'A' : 'W') : 'N';
    else code = avail >= cop * mult ? 'A' : (avail >= cop ? 'W' : 'N');
    var need = cop * mult;
    var headroom = type === 'monthly' ? Math.min(avail - need, bal - cop) : avail - need;
    var months = null;
    if (type !== 'monthly' && code !== 'A' && code !== 'B') months = bal > 0 ? Math.ceil((need - avail) / bal) : null;
    return { code: code, need: need, headroom: headroom, months: months, shortCash: Math.max(0, need - avail), shortCost: Math.max(0, cop - avail) };
  }

  function compute(cfg, items, decisions, log, nowMs) {
    nowMs = nowMs || Date.now();
    var r = rates(cfg), rows = {}, total = 0, saving = 0, eurCosts = 0, usdCosts = 0;
    var groups = {}, tiers = {}, remKey = ym(new Date(nowMs)), remActive = false, remTotal = 0;
    GROUPS.forEach(function (g) { groups[g] = { cop: 0, saving: 0, n: 0 }; });
    TIERS.forEach(function (t) { tiers[t] = { cop: 0, saving: 0 }; });
    items.forEach(function (it) {
      var native = itemAmount(it, cfg), cop = native * costFactor(it.cur, r);
      var cut = (it.cut != null && it.cut !== '') ? it.cut : (cfg.tierCut[it.tier] || 0);
      var sv = cop * cut;
      rows[it.id] = { native: native, cop: cop, cut: cut, saving: sv, after: cop - sv, ranged: it.lo != null && it.hi != null, base: (it.remKey === remKey && it.rem != null) ? (+it.rem || 0) * costFactor(it.cur, r) : cop };
      total += cop; saving += sv;
      if (it.remKey === remKey && it.rem != null) { remActive = true; remTotal += (+it.rem || 0) * costFactor(it.cur, r); } else remTotal += cop;
      var gk = GROUPS.indexOf(it.group) >= 0 ? it.group : 'house', g = groups[gk];
      g.cop += cop; g.saving += sv; g.n++;
      var t = tiers[it.tier] || (tiers[it.tier] = { cop: 0, saving: 0 });
      t.cop += cop; t.saving += sv;
      if (it.cur === 'EUR') eurCosts += native;
      if (it.cur === 'USD') usdCosts += native;
    });
    // spread of ranged lines (low / high totals)
    var lowTotal = total, highTotal = total;
    items.forEach(function (it) {
      if (it.lo != null && it.hi != null) {
        var f = costFactor(it.cur, r), cur = rows[it.id].native;
        lowTotal += (it.lo - cur) * f; highTotal += (it.hi - cur) * f;
      }
    });
    // income
    var fixedCop = 0, usdInc = 0, eurInc = 0;
    cfg.incomeLines.forEach(function (l) {
      fixedCop += (l.amt || 0) * incFactor(l.cur, r);
      if (l.cur === 'USD') usdInc += l.amt || 0;
      if (l.cur === 'EUR') eurInc += l.amt || 0;
    });
    var scenarios = cfg.scenarios.map(function (s) {
      var commUsd = (s.insp || 0) * (s.conv || 0) * (s.avg || 0) * (s.pct || 0);
      var commCop = commUsd * r.usdInc, inc = fixedCop + commCop;
      return { id: s.id, commUsd: commUsd, commCop: commCop, income: inc, balNow: inc - total, balAfter: inc - (total - saving) };
    });
    var sel = scenarios[Math.min(Math.max(cfg.scenario | 0, 0), scenarios.length - 1)] || scenarios[0];
    // cash position
    var cashAt = cfg.cashAt || 0, ms = monthStart(nowMs), delta = 0, billsLogged = 0;
    log.forEach(function (e) {
      if (e.at >= cashAt) delta += (e.kind === 'income' ? 1 : -1) * e.cop;
      if (e.kind === 'bill' && e.at >= ms) billsLogged += e.cop;
    });
    var cash = (cfg.cashBase || 0) + delta;
    var billsPaid = (cfg.billsPaid || 0) + billsLogged;
    var restLogged = 0;
    log.forEach(function (e) { if (e.kind === 'bill' && e.at >= ms && e.at >= (cfg.restAt || 0)) restLogged += e.cop; });
    // each logged bill is subtracted from its own budget line; bills logged without a line are subtracted from the total
    var since = remActive ? Math.max(ms, cfg.restAt || 0) : ms, paidBy = {}, unmatched = 0, leftSum = 0, paidLines = 0, openLines = 0;
    log.forEach(function (e) {
      if (e.at < since) return;
      /* a bill, or spending logged against a budget line (food, gifts…), is subtracted from that line; spending with no line is not */
      if (e.kind !== 'bill' && !(e.kind === 'spend' && e.itemId && !e.decId)) return;
      if (e.itemId && rows[e.itemId]) paidBy[e.itemId] = (paidBy[e.itemId] || 0) + e.cop; else unmatched += e.cop;
    });
    items.forEach(function (it) {
      var rw = rows[it.id];
      rw.paid = paidBy[it.id] || 0; rw.left = Math.max(0, rw.base - rw.paid);
      rw.state = rw.base <= 0 ? 'none' : (rw.left <= 0.5 ? 'paid' : (rw.paid > 0 ? 'part' : 'open'));
      leftSum += rw.left;
      if (rw.state === 'paid') paidLines++; else if (rw.base > 0) openLines++;
    });
    var billsDue = Math.max(0, leftSum - unmatched - (remActive ? 0 : (cfg.billsPaid || 0)));
    // family savings pocket: every month, from day 1, the reserve goes into the pocket whatever happens
    var pkNow = ym(new Date(nowMs)), pkStart = cfg.pocketStart || pkNow, pkReserve = cfg.reserve || 0;
    var pkMonths = Math.max(0, (+pkNow.slice(0, 4) - +pkStart.slice(0, 4)) * 12 + (+pkNow.slice(5) - +pkStart.slice(5)) + 1);
    var pocket = (cfg.pocketBase || 0) + pkReserve * pkMonths;
    var projected = cash + (cfg.confirmed || 0) - billsDue - (cfg.reserve || 0);
    var bought = 0;
    // payments logged against a planned purchase (decId) count as planned spending and reduce what is still owed on that line
    var paidDec = {}, noteDec = {}, noteAt = {};
    log.forEach(function (e) { if (e.decId && e.kind !== 'income' && e.at >= cashAt) { paidDec[e.decId] = (paidDec[e.decId] || 0) + e.cop; if (e.note && e.at >= (noteAt[e.decId] || 0)) { noteAt[e.decId] = e.at; noteDec[e.decId] = e.note; } } });
    var decs = decisions.map(function (d) {
      var full = (d.cost || 0) * costFactor(d.cur, r), paid = Math.min(paidDec[d.id] || 0, full), cop = Math.max(0, full - paid);
      return { d: d, cop: cop, full: full, paid: paid, paidState: paid > 0 ? (cop <= 0.5 ? 'paid' : 'part') : '', paidNote: noteDec[d.id] || '' };
    });
    decs.forEach(function (x) {
      if (x.d.status === 'bought' && x.d.type !== 'monthly' && (x.d.boughtAt || 0) >= cashAt) bought += x.cop;
    });
    var available = projected - bought;
    var mult = cfg.mult || 2;
    // one-time purchases already planned for this month (or overdue) that are not bought and not dropped: they WILL leave the account
    var curKey = ym(new Date(nowMs)), committed = 0, committedList = [], seasonNow = 0;
    decs.forEach(function (x) {
      x.commit = false;
      if (x.d.type !== 'monthly' && x.d.status !== 'bought' && x.d.outcome === 'go' && (x.d.month || curKey) <= curKey) { x.commit = true; committed += x.cop; committedList.push(x); if (x.d.kind) seasonNow += x.cop; }
    });
    var pending = 0;
    decs.forEach(function (x) { if (x.d.type !== 'monthly' && x.d.status !== 'bought' && (x.d.outcome || 'pending') === 'pending' && (x.d.month || curKey) <= curKey) pending += x.cop; });
    var real = available - committed;
    var maxPurchase = Math.max(0, real / mult);
    decs.forEach(function (x) { x.v = verdict(x.cop, x.d.type, x.d.status, available - (committed - (x.commit ? x.cop : 0)), mult, sel.balNow); });
    return {
      r: r, rows: rows, total: total, saving: saving, after: total - saving, groups: groups, tiers: tiers,
      lowTotal: lowTotal, highTotal: highTotal, fixedCop: fixedCop, scenarios: scenarios, sel: sel,
      pocket: pocket, pocketMonths: pkMonths, reserve: pkReserve, remActive: remActive, remTotal: remTotal, unmatched: unmatched, paidLines: paidLines, openLines: openLines, cash: cash, billsPaid: billsPaid, billsDue: billsDue, projected: projected, bought: bought,
      available: available, committed: committed, seasonNow: seasonNow, pending: pending, committedList: committedList, real: real, maxPurchase: maxPurchase, mult: mult, decs: decs,
      fx: { netEur: eurInc - eurCosts, netUsd: usdInc + sel.commUsd - usdCosts, eurCosts: eurCosts, usdCosts: usdCosts }
    };
  }


  /* ---- Projection: next 12 months, in four quarters. One-off decisions carry a month ("YYYY-MM"). ---- */
  function ym(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function project(c, nowMs, hasCash, emergPct, contPct) {
    emergPct = emergPct == null ? 0.5 : emergPct; contPct = contPct || 0;
    var now = new Date(nowMs || Date.now()), cur = ym(now), sel = c.sel;
    var costNow = c.total, costPlan = c.total - c.saving;
    function plansFor(key, first) {
      var one = 0, mon = 0, names = [], season = 0, sNames = [], other = 0, oNames = [];
      c.decs.forEach(function (x) {
        if (x.d.status === 'bought' || x.d.outcome === 'drop') return;
        var m = x.d.month || cur; if (m < cur) m = cur;
        if (x.d.type === 'monthly') { if (m <= key) mon += x.cop; }
        else if (m === key) { one += x.cop; names.push(x.d); if (x.d.kind) { season += x.cop; sNames.push(x); } else { other += x.cop; oNames.push(x); } }
      });
      return { one: one, mon: mon, names: names, season: season, seasonNames: sNames, other: other, otherNames: oNames };
    }
    var p0 = plansFor(cur, true);
    var start = hasCash ? c.available - p0.one : 0;  // without real cash the line starts at zero and shows only what builds up
    var months = [{ key: cur, label: new Date(now.getFullYear(), now.getMonth(), 1), current: true, income: null, one: p0.one, names: p0.names, cashNow: start, cashPlan: start, emerg: 0 }];
    var cashNow = start, cashPlan = start, emerg = 0;
    for (var i = 1; i <= 12; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() + i, 1), key = ym(d), p = plansFor(key);
      var contNow = costNow * contPct, cont = costPlan * contPct;
      var pk = c.reserve || 0;
      var netNow = sel.income - costNow - p.one - p.mon - contNow - pk, netPlan = sel.income - costPlan - p.one - p.mon - cont - pk;
      cashNow += netNow; cashPlan += netPlan; if (netPlan > 0) emerg += netPlan * emergPct;
      months.push({ pocket: pk, pocketBal: (c.pocket || 0) + pk * i, key: key, label: d, income: sel.income, cost: costNow, costPlan: costPlan, one: p.one, mon: p.mon, cont: cont, season: p.season, seasonNames: p.seasonNames, other: p.other, otherNames: p.otherNames, names: p.names, netNow: netNow, netPlan: netPlan, carry: (i === 1 && hasCash) ? Math.max(0, start) : 0, netAvail: netPlan + ((i === 1 && hasCash) ? Math.max(0, start) : 0), cashNow: cashNow, cashPlan: cashPlan, emerg: emerg });
    }
    var quarters = [0, 1, 2, 3].map(function (q) {
      var ms = months.slice(1 + q * 3, 4 + q * 3), sum = function (k) { return ms.reduce(function (a, m) { return a + m[k]; }, 0); };
      return { n: q + 1, from: ms[0].label, to: ms[2].label, income: sum('income'), cost: sum('costPlan'), costNow: sum('cost'), one: sum('one') + sum('mon') + sum('cont') + sum('pocket'), pocketEnd: ms[2].pocketBal, net: sum('netPlan'), netNow: sum('netNow'), cashNow: ms[2].cashNow, cashPlan: ms[2].cashPlan, emerg: ms[2].emerg, months: ms };
    });
    return { months: months, quarters: quarters, start: start };
  }

  /* ---- Savings-plan proposal: never touches essential (ess) or family (fam) lines beyond cuts already set. ---- */
  function proposePlan(c, items, goalPct) {
    var caps = { disc: 1, flex: 0.6 }, goal = Math.max(0, goalPct || 0) * c.sel.income;
    var list = items.map(function (it) { var r = c.rows[it.id]; return { it: it, id: it.id, tier: it.tier, cop: r.cop, cut0: r.cut, cut1: r.cut }; }).filter(function (x) { return x.cop > 0; });
    var bal0 = c.sel.income - (c.total - c.saving), gap = goal - bal0;
    ['disc', 'flex'].forEach(function (t) {
      if (gap <= 0) return;
      var tl = list.filter(function (x) { return x.tier === t && x.cut0 < caps[t]; });
      var room = tl.reduce(function (a, x) { return a + x.cop * (caps[t] - x.cut0); }, 0);
      if (room <= 0) return;
      var k = Math.min(1, gap / room);
      tl.forEach(function (x) { x.cut1 = Math.min(caps[t], Math.ceil((x.cut0 + k * (caps[t] - x.cut0)) * 100 - 1e-9) / 100); });
      var got = tl.reduce(function (a, x) { return a + x.cop * (x.cut1 - x.cut0); }, 0);
      gap -= got;
    });
    list.forEach(function (x) { x.save = x.cop * x.cut1; x.max = x.cop - x.save; x.changed = Math.abs(x.cut1 - x.cut0) > 1e-9; });
    var save = list.reduce(function (a, x) { return a + x.save; }, 0), bal1 = c.sel.income - (c.total - save);
    return { rows: list, goal: goal, save: save, maxTotal: c.total - save, bal0: bal0, bal1: bal1, shortfall: Math.max(0, goal - bal1), changed: list.filter(function (x) { return x.changed; }).length };
  }


  /* ---- Prediction for the next month: what comes in, what goes out, what is left, and what to do about it ---- */
  function forecast(c, items, pj, o) {
    o = o || {};
    var mult = o.mult || c.mult || 2, m = pj.months[1], m2 = pj.months[2], m3 = pj.months[3];
    var lumps = m.one + m.mon, need = lumps + m.cont + (m.pocket || 0), short = Math.max(0, -m.netAvail);
    var lowInc = c.scenarios.reduce(function (a, s) { return Math.min(a, s.income); }, Infinity), worst = m.netAvail - (m.income - lowInc);
    var cuts = [], remain = 0;
    if (short > 0 && m.income > 0) {
      var pl = proposePlan(c, items, (need - m.carry) / m.income);
      cuts = pl.rows.filter(function (x) { return x.changed; }).map(function (x) { return { it: x.it, extra: x.cop * (x.cut1 - x.cut0), cut: x.cut1 }; }).sort(function (a, b) { return b.extra - a.extra; });
      remain = pl.shortfall;
    }
    var later = m.otherNames.filter(function (x) { return x.cop > 0 && (x.d.outcome || 'pending') === 'pending' && m.cashPlan < mult * x.cop; });
    var tone = (m.netAvail < 0 || m.cashPlan < 0) ? 'bad' : (worst < 0 ? 'warn' : 'good');
    return { m: m, m2: m2, m3: m3, lumps: lumps, need: need, short: short, worst: worst, lowInc: lowInc, cuts: cuts, remain: remain, later: later, tone: tone, emerg: m.netPlan > 0 ? m.netPlan * (o.emergPct == null ? 0.5 : o.emergPct) : 0 };
  }

  var api = { forecast: forecast, project: project, proposePlan: proposePlan, compute: compute, verdict: verdict, parseAmt: parseAmt, rates: rates, costFactor: costFactor, incFactor: incFactor, GROUPS: GROUPS, TIERS: TIERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BrainLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
