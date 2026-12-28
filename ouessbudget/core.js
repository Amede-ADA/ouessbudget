/* OuessBudget : règles de calcul. Montants en centimes, pourcentages en centièmes (10 % = 1000). */
(function (root) {
  'use strict';
  const CATS = [
    { id: 'p1', n: 1, name: 'Épargne', items: [['epargne', 'Épargne dépensée']] },
    { id: 'p2', n: 2, name: 'Loyer, factures et alimentation', short: 'Loyer et vie courante', items: [['loyer', 'Loyer'], ['factures', 'Factures'], ['alimentation', 'Alimentation']] },
    { id: 'p3', n: 3, name: 'Investissement et formation', items: [['investissement', 'Investissement'], ['formation', 'Formation']] },
    { id: 'p4', n: 4, name: 'Loisir et bien-être', items: [['loisir', 'Loisir'], ['bienetre', 'Bien-être']] },
    { id: 'p5', n: 5, name: 'Famille et charité', items: [['famille', 'Famille'], ['charite', 'Charité']] },
    { id: 'p6', n: 6, name: 'Santé et imprévus', items: [['sante', 'Santé'], ['imprevus', 'Imprévus']] }
  ];
  const DEFAULT_PCT = { p1: 1000, p2: 6300, p3: 850, p4: 1350, p5: 250, p6: 250 };
  // true : l'excédent rejoint l'épargne ; false : il s'accumule dans sa propre réserve.
  const DEFAULT_POLICY = { p2: true, p3: false, p4: false, p5: true, p6: true };

  function newState(start) {
    return { v: 1, updatedAt: 0, income: 0, incomeLog: [], pct: { ...DEFAULT_PCT }, policy: { ...DEFAULT_POLICY },
      opening: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0 }, start, active: start, draft: {}, closed: {} };
  }
  const nextMonth = m => { let [y, k] = m.split('-').map(Number); if (++k > 12) { k = 1; y++; } return y + '-' + String(k).padStart(2, '0'); };

  // Répartition au centime près : la somme des allocations est toujours égale aux entrées.
  function split(income, pct) {
    const out = {}, rest = []; let sum = 0;
    for (const c of CATS) { const raw = income * pct[c.id]; out[c.id] = Math.floor(raw / 10000); sum += out[c.id]; rest.push([raw % 10000, c.id]); }
    const target = Math.round(income * CATS.reduce((s, c) => s + pct[c.id], 0) / 10000);
    rest.sort((a, b) => b[0] - a[0]);
    for (let i = 0; i < target - sum; i++) out[rest[i % 6][1]]++;
    return out;
  }

  // Bilan d'un mois : P (prévu), D (dépensé), R = P - D, puis destination de chaque relicat.
  function review(x) {
    const P = split(x.income, x.pct), D = {}, R = {}, own = {};
    let toSavings = 0, cover = 0, totalD = 0;
    for (const c of CATS) {
      D[c.id] = c.items.reduce((s, [k]) => s + (x.actual[k] || 0), 0);
      totalD += D[c.id];
      const r = R[c.id] = P[c.id] - D[c.id];
      own[c.id] = 0;
      if (c.id === 'p1') own.p1 = r;
      else if (r < 0) cover += -r;
      else if (x.policy[c.id]) toSavings += r;
      else own[c.id] = r;
    }
    return { P, D, R, own, toSavings, cover, totalD, net: x.income - totalD, savingsDelta: own.p1 + toSavings - cover };
  }
  function apply(res, rv) {
    const o = { ...res };
    for (const c of CATS) o[c.id] += c.id === 'p1' ? rv.savingsDelta : rv.own[c.id];
    return o;
  }
  // Les réserves sont toujours recalculées depuis les bilans archivés : corriger un mois corrige toute la suite.
  function ledger(state, override) {
    let res = { ...state.opening }; const rows = [];
    for (const m of Object.keys(state.closed).sort()) {
      const x = override && override[m] || state.closed[m];
      const rv = review(x), before = res; res = apply(res, rv);
      rows.push({ m, x, rv, before, after: res });
    }
    return { reserves: res, rows };
  }
  const current = s => ({ income: s.income, pct: s.pct, policy: s.policy, actual: s.draft });
  function close(state, at) {
    const m = state.active;
    state.closed[m] = JSON.parse(JSON.stringify({ ...current(state), at, rev: 0 }));
    state.draft = {}; state.active = nextMonth(m);
  }
  function revise(state, m, actual, income, at) {
    const x = state.closed[m];
    state.closed[m] = { ...x, actual: { ...actual }, income, at, rev: x.rev + 1 };
  }
  function parse(txt, max) { // "1 250,50 €" -> 125050 ; null si illisible
    let t = String(txt).replace(/[\s\u00a0\u202f€%]/g, '');
    if (t === '') return 0;
    if (t.includes(',')) t = t.replace(/\.(?=\d{3})/g, '').replace(',', '.');
    if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
    const v = Math.round(parseFloat(t) * 100);
    return v <= (max || 1e11) ? v : null;
  }
  root.Core = { CATS, newState, nextMonth, split, review, apply, ledger, current, close, revise, parse };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof self !== 'undefined' ? self : globalThis);
