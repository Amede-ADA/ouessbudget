/* OuessBudget : règles de calcul. Montants en centièmes (12,50 = 1250), pourcentages en centièmes (10 % = 1000).
   step : plus petite part utilisable. 1 = le centime (euro), 100 = l'unité entière (franc CFA, sans centimes). */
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
  CATS.forEach(c => { c.k = c.n; }); // k : couleur, fixe pour la vie du poste ; n : position, donc numéro P1, P2…
  const MAX_CATS = 8;
  // Postes d'un budget ou d'un mois archivé. Sans personnalisation : les postes de départ.
  const catsOf = x => x && x.cats ? x.cats.map((c, i) => ({ ...c, n: i + 1 })) : CATS;
  const DEFAULT_PCT = { p1: 1000, p2: 6300, p3: 850, p4: 1350, p5: 250, p6: 250 };
  // true : l'excédent rejoint l'épargne ; false : il s'accumule dans sa propre réserve.
  const DEFAULT_POLICY = { p2: true, p3: false, p4: false, p5: true, p6: true };

  function newState(start) {
    return { v: 1, updatedAt: 0, income: 0, incomeLog: [], pct: { ...DEFAULT_PCT }, policy: { ...DEFAULT_POLICY },
      opening: { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0 }, start, active: start, draft: {}, closed: {} };
  }
  const nextMonth = m => { let [y, k] = m.split('-').map(Number); if (++k > 12) { k = 1; y++; } return y + '-' + String(k).padStart(2, '0'); };

  // Répartition au centime près : la somme des allocations est toujours égale aux entrées.
  function split(income, pct, step = 1, cats = CATS) {
    if (step > 1) { const u = split(Math.round(income / step), pct, 1, cats); for (const k in u) u[k] *= step; return u; }
    const out = {}, rest = []; let sum = 0;
    for (const c of cats) { const raw = income * pct[c.id]; out[c.id] = Math.floor(raw / 10000); sum += out[c.id]; rest.push([raw % 10000, c.id]); }
    const target = Math.round(income * cats.reduce((s, c) => s + pct[c.id], 0) / 10000);
    rest.sort((a, b) => b[0] - a[0]);
    for (let i = 0; i < target - sum; i++) out[rest[i % rest.length][1]]++;
    return out;
  }

  // Bilan d'un mois : P (prévu), D (dépensé), R = P - D, puis destination de chaque relicat.
  function review(x) {
    const cats = catsOf(x), P = split(x.income, x.pct, x.step, cats), D = {}, R = {}, own = {};
    let toSavings = 0, cover = 0, totalD = 0;
    for (const c of cats) {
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
    for (const id in rv.own) o[id] = (o[id] || 0) + (id === 'p1' ? rv.savingsDelta : rv.own[id]);
    return o;
  }
  // Les réserves sont toujours recalculées depuis les bilans archivés : corriger un mois corrige toute la suite.
  function ledger(state, override) {
    let res = { ...state.opening }; const rows = [], gone = { ...state.retired };
    // La réserve d'un poste supprimé rejoint l'épargne au mois de sa suppression.
    const retire = m => { for (const id in gone) if (!m || gone[id] <= m) { res = { ...res, p1: res.p1 + (res[id] || 0), [id]: 0 }; delete gone[id]; } };
    for (const m of Object.keys(state.closed).sort()) {
      retire(m);
      const x = override && override[m] || state.closed[m];
      const rv = review(x), before = res; res = apply(res, rv);
      rows.push({ m, x, rv, before, after: res });
    }
    retire();
    return { reserves: res, rows };
  }
  // Changer de devise ne convertit rien : les montants restent les mêmes, arrondis à l'unité pour le franc CFA.
  const stepOf = s => s.currency === 'XOF' ? 100 : 1;
  function setCurrency(s, code) {
    s.currency = code; const u = stepOf(s), r = v => Math.round(v / u) * u;
    s.income = r(s.income); for (const k in s.draft) s.draft[k] = r(s.draft[k]); for (const k in s.opening) s.opening[k] = r(s.opening[k]); for (const k in s.fixed) s.fixed[k] = r(s.fixed[k]);
    for (const e of [...(s.entries || []), ...(s.later || [])]) e.v = r(e.v);
  }
  // list : [{ id, k, name, items: [[clé, nom]], pct, policy }]. Ne touche pas aux mois archivés.
  function setCats(s, list) {
    const keep = new Set(list.map(c => c.id)), keys = new Set(list.flatMap(c => c.items.map(i => i[0])));
    for (const c of catsOf(s)) if (!keep.has(c.id)) s.retired = { ...s.retired, [c.id]: s.active };
    s.cats = list.map(c => ({ id: c.id, k: c.k, name: c.name, items: c.items.map(i => [i[0], i[1]]) }));
    s.pct = {}; s.policy = {};
    for (const c of list) { s.pct[c.id] = c.pct; if (c.id !== 'p1') s.policy[c.id] = !!c.policy; }
    for (const k in s.draft) if (!keys.has(k)) delete s.draft[k];
    for (const k in s.fixed) if (!keys.has(k)) delete s.fixed[k];
    for (const l of ['entries', 'later']) s[l] = (s[l] || []).filter(e => keys.has(e.k));
  }
  /* Dépenses notées au fil du mois. draft contient toujours le total de chaque case ;
     entries en est le journal, later les dépenses datées d'un mois pas encore ouvert. */
  const noted = (s, k) => (s.entries || []).reduce((t, e) => t + (e.k === k ? e.v : 0), 0);
  const monthFor = (s, d) => d.slice(0, 7) > s.active ? d.slice(0, 7) : s.active;
  function count(s, e) { s.entries = [...(s.entries || []), e]; s.draft[e.k] = (s.draft[e.k] || 0) + e.v; }
  function addEntry(s, e) { if (monthFor(s, e.d) > s.active) s.later = [...(s.later || []), e]; else count(s, e); }
  function delEntry(s, id) {
    const e = (s.entries || []).find(x => x.id === id);
    if (e) { s.entries = s.entries.filter(x => x !== e); s.draft[e.k] = Math.max(0, (s.draft[e.k] || 0) - e.v); }
    else s.later = (s.later || []).filter(x => x.id !== id);
  }
  // Dépenses fixes : remplissent le mois en cours si la case est vide ou contient encore l'ancien montant fixe.
  function setFixed(s, fixed) {
    const old = s.fixed || {};
    for (const k of new Set([...Object.keys(old), ...Object.keys(fixed)])) {
      const n = noted(s, k), base = (s.draft[k] || 0) - n;
      if (base === 0 || base === old[k]) { const v = n + (fixed[k] || 0); if (v) s.draft[k] = v; else delete s.draft[k]; }
    }
    s.fixed = fixed;
  }
  /* Fusion de deux versions modifiées depuis la même base (deux appareils).
     Renvoie null si le même réglage a été changé différemment des deux côtés : il faut alors choisir. */
  function merge(base, L, R) {
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = x => x === undefined ? x : JSON.parse(JSON.stringify(x));
    const pick = (b, l, r) => { if (eq(l, r) || eq(r, b)) return l; if (eq(l, b)) return r; throw 0; };
    const keys = (...o) => new Set(o.flatMap(x => Object.keys(x || {})));
    const list = n => { // ajouts des deux côtés gardés, suppressions respectées
      const b = base[n] || [], l = L[n] || [], r = R[n] || [], has = (a, e) => a.some(x => x.id === e.id);
      return [...l.filter(e => !has(b, e) || has(r, e)), ...r.filter(e => !has(l, e) && !has(b, e))];
    };
    try {
      if (!base || L.active !== R.active || (L.currency || 'EUR') !== (R.currency || 'EUR')) return null;
      const o = {};
      for (const k of keys(base, L, R)) if (!['draft', 'entries', 'later', 'closed', 'updatedAt'].includes(k)) { const v = pick(base[k], L[k], R[k]); if (v !== undefined) o[k] = v; }
      o.closed = {}; const c = x => x.closed || {};
      for (const m of keys(c(base), c(L), c(R))) { const v = pick(c(base)[m], c(L)[m], c(R)[m]); if (v) o.closed[m] = v; }
      o.entries = list('entries'); o.later = list('later'); o.draft = {};
      const hand = (s, k) => (s.draft[k] || 0) - noted(s, k); // part écrite à la main, hors dépenses notées
      for (const k of keys(base.draft, L.draft, R.draft)) { const v = Math.max(0, pick(hand(base, k), hand(L, k), hand(R, k)) + noted(o, k)); if (v) o.draft[k] = v; }
      const known = new Set(catsOf(o).flatMap(x => x.items.map(i => i[0])));
      if ([...o.entries, ...o.later].some(e => !known.has(e.k)) || Object.keys(o.draft).some(k => !known.has(k))) return null;
      o.updatedAt = Math.max(L.updatedAt, R.updatedAt);
      return clone(o);
    } catch (e) { if (e === 0) return null; throw e; }
  }
  const KEEP_ENTRIES = 12; // le détail des achats est gardé pour les 12 derniers mois archivés, les totaux toujours
  const current = s => ({ cats: s.cats, step: stepOf(s), income: s.income, pct: s.pct, policy: s.policy, actual: s.draft });
  function close(state, at) {
    const m = state.active;
    state.closed[m] = JSON.parse(JSON.stringify({ ...current(state), entries: state.entries || [], at, rev: 0 }));
    Object.keys(state.closed).sort().slice(0, -KEEP_ENTRIES).forEach(x => { delete state.closed[x].entries; });
    state.active = nextMonth(m); state.entries = []; state.draft = { ...state.fixed };
    const wait = state.later || []; state.later = [];
    wait.forEach(e => addEntry(state, e));
  }
  function revise(state, m, actual, income, at) {
    const x = state.closed[m];
    state.closed[m] = { ...x, actual: { ...actual }, income, at, rev: x.rev + 1 };
  }
  function parse(txt, max, step) { // "1 250,50 €" -> 125050 ; null si illisible
    let t = String(txt).replace(/[\s\u00a0\u202f€%]|F?\s?CFA/gi, '');
    if (t === '') return 0;
    if (step > 1) t = t.replace(/[.,](?=\d{3}(\D|$))/g, ''); // 150.000 = cent cinquante mille
    if (t.includes(',')) t = t.replace(/\.(?=\d{3})/g, '').replace(',', '.');
    if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
    const v = Math.round(parseFloat(t) * 100);
    return v <= (max || 1e11) && v % (step || 1) === 0 ? v : null;
  }
  root.Core = { CATS, newState, nextMonth, split, review, apply, ledger, current, close, revise, parse, stepOf, setCurrency, setCats, catsOf, MAX_CATS, addEntry, delEntry, setFixed, monthFor, merge };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof self !== 'undefined' ? self : globalThis);
