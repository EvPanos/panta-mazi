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
    var groups = {}, tiers = {};
    GROUPS.forEach(function (g) { groups[g] = { cop: 0, saving: 0, n: 0 }; });
    TIERS.forEach(function (t) { tiers[t] = { cop: 0, saving: 0 }; });
    items.forEach(function (it) {
      var native = itemAmount(it, cfg), cop = native * costFactor(it.cur, r);
      var cut = (it.cut != null && it.cut !== '') ? it.cut : (cfg.tierCut[it.tier] || 0);
      var sv = cop * cut;
      rows[it.id] = { native: native, cop: cop, cut: cut, saving: sv, after: cop - sv, ranged: it.lo != null && it.hi != null };
      total += cop; saving += sv;
      var g = groups[it.group] || (groups[it.group] = { cop: 0, saving: 0, n: 0 });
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
    var billsDue = Math.max(0, total - billsPaid);
    var projected = cash + (cfg.confirmed || 0) - billsDue - (cfg.reserve || 0);
    var bought = 0;
    var decs = decisions.map(function (d) {
      var cop = (d.cost || 0) * costFactor(d.cur, r);
      return { d: d, cop: cop };
    });
    decs.forEach(function (x) {
      if (x.d.status === 'bought' && x.d.type !== 'monthly' && (x.d.boughtAt || 0) >= cashAt) bought += x.cop;
    });
    var available = projected - bought;
    var mult = cfg.mult || 2;
    var maxPurchase = Math.max(0, available / mult);
    decs.forEach(function (x) { x.v = verdict(x.cop, x.d.type, x.d.status, available, mult, sel.balNow); });
    return {
      r: r, rows: rows, total: total, saving: saving, after: total - saving, groups: groups, tiers: tiers,
      lowTotal: lowTotal, highTotal: highTotal, fixedCop: fixedCop, scenarios: scenarios, sel: sel,
      cash: cash, billsPaid: billsPaid, billsDue: billsDue, projected: projected, bought: bought,
      available: available, maxPurchase: maxPurchase, mult: mult, decs: decs,
      fx: { netEur: eurInc - eurCosts, netUsd: usdInc + sel.commUsd - usdCosts, eurCosts: eurCosts, usdCosts: usdCosts }
    };
  }

  var api = { compute: compute, verdict: verdict, parseAmt: parseAmt, rates: rates, costFactor: costFactor, incFactor: incFactor, GROUPS: GROUPS, TIERS: TIERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BrainLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
