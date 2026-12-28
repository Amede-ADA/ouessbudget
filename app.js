/* OuessBudget : interface. Aucune donnée personnelle dans ce fichier. */
(function () {
  'use strict';
  const { CATS } = Core, $ = s => document.querySelector(s), app = $('#app');
  const LOCK_MS = 5 * 60000, MIN_PW = 12;
  const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }), ent = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const cfa = () => !!st && st.currency === 'XOF', U = () => cfa() ? 'FCFA' : '€', step = () => cfa() ? 100 : 1;
  const E = c => cfa() ? ent.format(Math.round(c / 100) || 0) + '\u00a0FCFA' : eur.format(c / 100), S = c => (c > 0 ? '+' : '') + E(c === 0 ? 0 : c).replace('-', '−');
  const plain = c => (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');
  const pc = bp => String(bp / 100).replace('.', ',') + ' %';
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const mdate = m => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1);
  const M = m => mdate(m).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const Mo = m => mdate(m).toLocaleDateString('fr-FR', { month: 'long' });
  const cap = s => s[0].toUpperCase() + s.slice(1), de = s => (/^[aeiouéèâo]/i.test(s) ? 'd’' : 'de ') + s;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  // Postes du budget en cours (ou d'un mois archivé), noms protégés pour l'affichage.
  const Y = (x = st) => Core.catsOf(x).map(c => ({ ...c, raw: c.name, name: esc(c.name), low: esc(c.name[0].toLowerCase() + c.name.slice(1)), items: c.items.map(([k, l]) => [k, esc(l), l]) }));
  const rid = p => p + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(36)).join('');

  /* ---------- stockage local (toujours chiffré) ---------- */
  const mem = {};
  let durable = true;
  const store = {
    get(k) { try { return localStorage.getItem('ob.' + k); } catch (e) { return mem[k] || null; } },
    set(k, v) { try { localStorage.setItem('ob.' + k, v); } catch (e) { mem[k] = v; durable = false; } },
    del(k) { try { localStorage.removeItem('ob.' + k); } catch (e) { } delete mem[k]; }
  };
  try { localStorage.setItem('ob.t', '1'); localStorage.removeItem('ob.t'); } catch (e) { durable = false; }
  const getJ = k => { const v = store.get(k); return v ? JSON.parse(v) : null; };

  /* ---------- état ---------- */
  let st = null, key = null, cfg = null, demo = false;
  let ui = { tab: 'budget', view: null };
  let sync = { s: 'off', msg: '' }, dirtyN = 0, saveT = null, pushT = null, chain = Promise.resolve(), syncing = null, checkedRepo = false, lastUse = Date.now();
  const meta = () => getJ('meta') || { sha: null, dirty: false };
  const setMeta = x => store.set('meta', JSON.stringify({ ...meta(), ...x }));

  function touch() { // à appeler après chaque modification
    st.updatedAt = Date.now(); dirtyN++;
    if (demo) return;
    setMeta({ dirty: true }); if (cfg) setSync('wait');
    clearTimeout(saveT); saveT = setTimeout(saveLocal, 300);
    clearTimeout(pushT); if (cfg) pushT = setTimeout(syncNow, 5000);
  }
  function saveLocal() {
    clearTimeout(saveT); saveT = null;
    if (demo || !st) return chain;
    const k = key, snap = JSON.parse(JSON.stringify(st));
    return chain = chain.then(async () => store.set('vault', JSON.stringify(await Vault.seal(k, snap)))).catch(() => toast('Enregistrement impossible sur cet appareil.'));
  }
  async function saveCfg() { if (cfg) store.set('sync', JSON.stringify(await Vault.seal(key, cfg))); else store.del('sync'); }

  /* ---------- synchronisation ---------- */
  function setSync(s, msg) {
    sync = { s, msg: msg || '' };
    const p = $('#sync'); if (p) p.innerHTML = syncLabel();
    const e = $('#syncmsg'); if (e) { e.textContent = sync.msg; e.hidden = !sync.msg; }
  }
  const syncLabel = () => { const [c, t] = demo ? ['', 'Démo'] : { off: ['', 'Cet appareil'], ok: ['ok', 'À jour'], wait: ['wait', 'À envoyer'], run: ['wait', 'Envoi…'], err: ['err', 'Non envoyé'] }[sync.s]; return `<i class="dot ${c}"></i>${t}`; };
  function syncNow() {
    if (!cfg || !st || demo) return Promise.resolve();
    if (syncing) return syncing;
    clearTimeout(pushT);
    return syncing = doSync().catch(e => { if (st) setSync('err', e.status !== undefined ? e.message : 'La synchronisation a échoué. ' + (e.message || '')); }).finally(() => {
      syncing = null; if (st && cfg && sync.s === 'ok' && meta().dirty) { setSync('wait'); pushT = setTimeout(syncNow, 3000); }
    });
  }
  async function doSync() {
    const c = cfg; setSync('run');
    if (!checkedRepo) { await Vault.assertPrivate(c); checkedRepo = true; }
    const remote = await Vault.pull(c);
    if (!st) return;
    if (remote && remote.sha !== meta().sha) {
      const got = await openRemote(remote.box);
      if (!st) return;
      if (!got) return setSync('err', 'Le mot de passe du budget enregistré sur GitHub est nécessaire pour synchroniser.');
      const m = meta();
      let useRemote = !m.dirty && !!m.sha || got.state.updatedAt === st.updatedAt || (!st.income && !Object.keys(st.closed).length);
      if (!useRemote) {
        const f = t => new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
        const a = await ask({ title: 'Deux versions de votre budget', body: `Un autre appareil a aussi modifié ce budget. Laquelle garder ?<br><br>Cet appareil : ${f(st.updatedAt)}<br>GitHub : ${f(got.state.updatedAt)}<br><br>L’autre version sera remplacée.`, buttons: [['local', 'Garder cet appareil'], ['remote', 'Garder GitHub', 'sec']], must: true });
        if (!st || !a) return;
        useRemote = a.b === 'remote';
      }
      key = got.k; await saveCfg();
      if (useRemote) { st = got.state; setMeta({ sha: remote.sha, dirty: false }); await saveLocal(); setSync('ok'); ui.view = null; render(); return; }
      await saveLocal();
      setMeta({ sha: remote.sha, dirty: true });
    }
    if (remote && !meta().dirty) return setSync('ok');
    const n = dirtyN, box = await Vault.seal(key, st);
    const sha = await Vault.push(c, box, remote ? remote.sha : null);
    setMeta({ sha, dirty: dirtyN !== n });
    if (st) setSync('ok');
  }
  async function openRemote(box) {
    if (box.salt === key.salt) return { k: key, state: await Vault.open(key, box) };
    let err = '';
    for (;;) {
      const a = await ask({ title: 'Mot de passe du budget sur GitHub', body: 'Le budget enregistré sur GitHub utilise un autre mot de passe. Saisissez-le : il deviendra celui de cet appareil.' + err, fields: [['pw', 'Mot de passe', 'password']], buttons: [['ok', 'Déverrouiller'], ['no', 'Annuler', 'sec']] });
      if (!a || a.b !== 'ok') return null;
      try { const k = await Vault.keyFor(a.pw, box); return { k, state: await Vault.open(k, box) }; }
      catch (e) { err = '<br><span class="bad">Mot de passe incorrect.</span>'; }
    }
  }

  /* ---------- petits outils ---------- */
  let toastT;
  function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3200); }
  let closeAsk = null;
  function ask({ title, body = '', html = '', fields = [], buttons, must, init, check }) {
    if (closeAsk) closeAsk(null);
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog"><h2>${title}</h2>${body ? `<p>${body}</p>` : ''}${html}<p class="errline" role="alert" hidden></p>${fields.map(([n, l, t]) => `<label class="lbl">${l}<input class="txt" name="${n}" type="${t}" autocomplete="${n === 'pw' ? 'current-password' : 'new-password'}" required></label>`).join('')}${buttons.map(([v, l, c]) => `<button class="btn ${c || ''}" value="${v}" ${c === 'sec' ? 'formnovalidate' : ''}>${l}</button>`).join('')}</form>`;
    return new Promise(res => {
      const end = v => { closeAsk = null; d.onclose = d.oncancel = null; if (d.open) d.close(); d.innerHTML = ''; res(v); };
      closeAsk = end;
      d.oncancel = e => { e.preventDefault(); if (!must) end(null); };
      d.querySelector('form').onsubmit = e => { e.preventDefault(); const o = { b: e.submitter ? e.submitter.value : buttons[0][0] }; new FormData(e.target).forEach((v, k) => o[k] = v); const bad = check && o.b === buttons[0][0] && check(o); if (bad) { const p = d.querySelector('.errline'); p.hidden = false; p.textContent = bad; return; } end(o); };
      d.querySelector('form').oninput = () => { d.querySelector('.errline').hidden = true; };
      if (init) init(d);
      d.showModal();
    });
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function ring(alloc, cls, cats = CATS) { // le « O » de OuessBudget : la répartition des entrées
    const tot = cats.reduce((s, c) => s + alloc[c.id], 0) || 1, r = 44, L = 2 * Math.PI * r, vis = cats.filter(c => alloc[c.id] > 0), gap = 1.6;
    let o = 0;
    return `<svg class="${cls || ''}" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)" fill="none" stroke-width="9">${vis.map(c => { const l = alloc[c.id] / tot * L, s = `<circle cx="50" cy="50" r="${r}" stroke="var(--p${c.k})" stroke-dasharray="${Math.max(.6, l - gap).toFixed(2)} ${L.toFixed(2)}" stroke-dashoffset="${(-o - gap / 2).toFixed(2)}"/>`; o += l; return s; }).join('') || `<circle cx="50" cy="50" r="${r}" stroke="#3a5a80"/>`}</g></svg>`;
  }
  const LOGO = { p1: 22, p2: 30, p3: 14, p4: 16, p5: 9, p6: 9 };
  const field = (id, label, val, unit, attrs = '', cls = '') => `<div class="f"><label for="${id}">${label}</label><span class="inp ${cls}"><input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${val}" placeholder="0" ${attrs}><span class="muted" aria-hidden="true">${unit}</span></span></div>`;
  function readField(el, max) { const v = Core.parse(el.value, max, max ? 1 : step()); el.parentNode.classList.toggle('bad', v === null); el.setAttribute('aria-invalid', v === null); return v; }

  /* ---------- écrans ---------- */
  function render(keep) {
    const y = scrollY;
    document.documentElement.classList.toggle('cfa', cfa());
    if (!st) return gate();
    const v = ui.view;
    app.innerHTML = v ? (v.t === 'bilan' ? bilan() : v.t === 'cats' ? postes() : v.t === 'fixed' ? fixes() : mois()) : { budget, depenses, historique, reglages }[ui.tab]() + navbar();
    scrollTo(0, keep ? y : 0);
    if (!v && ui.tab === 'reglages') progLive();
    if (v && v.t === 'cats') catsLive();
    if ((v && v.t === 'edit') || (!v && ui.tab === 'depenses')) depLive();
  }
  const ICON = {
    budget: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12l6 6"/>', depenses: '<path d="M5 3.5h14v17l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8.5h6M9 12.5h6"/>',
    historique: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>', reglages: '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>'
  };
  const navbar = () => `<nav aria-label="Navigation principale"><div>${[['budget', 'Budget'], ['depenses', 'Dépenses'], ['historique', 'Historique'], ['reglages', 'Réglages']].map(([k, l]) => `<button data-a="tab" data-v="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${l}</button>`).join('')}</div></nav>`;
  const header = inner => `<header class="top"><div class="wrap"><div class="bar"><span class="brand">${ring(LOGO)}OuessBudget</span><button class="pill" id="sync" data-a="syncbtn">${syncLabel()}</button></div>${inner}</div></header>`;
  const backbar = (inner, label) => `<header class="top"><div class="wrap"><div class="bar"><button class="link" data-a="back">‹ ${label}</button><span class="brand">${ring(LOGO)}</span></div>${inner}</div></header>`;
  const demoNote = () => demo ? `<div class="note">Mode démo : chiffres fictifs, rien n’est enregistré. <button class="link" data-a="quitdemo">Quitter la démo</button></div>` : !durable ? `<div class="note warn">Ce navigateur bloque l’enregistrement : tout sera perdu à la fermeture. Ouvrez l’application depuis son adresse GitHub Pages, hors navigation privée.</div>` : '';
  const late = () => today() > st.active;

  function budget() {
    const now = Core.review(Core.current(st)), P = now.P, sv = Core.ledger(st).reserves, nx = Core.nextMonth(st.active);
    return header(`<h1>${cap(M(st.active))}</h1><p class="muted">Votre prévision pour le mois</p><div class="ringbox">${ring(P, '', Y())}<div class="ringtxt"><span class="muted small">Entrées</span><b class="num"${E(st.income).length > 11 ? ' style="font-size:min(22px,5.8vw)"' : ''}>${E(st.income)}</b><button class="link small" data-a="tab" data-v="reglages">Modifier</button></div></div>`) + `<main class="wrap">${demoNote()}
    ${needBackup() ? `<div class="note warn">Votre dernier bilan n’est pas sauvegardé. Si cet appareil est perdu, il le sera aussi.<button class="btn" data-a="backup">Télécharger une sauvegarde</button></div>` : ''}
    ${!st.income ? `<div class="note">Indiquez le montant de vos entrées pour voir ce que vous pouvez allouer à chaque poste.<button class="btn" data-a="tab" data-v="reglages">Saisir mes entrées</button></div>` : ''}
    ${late() ? `<div class="note warn">${cap(Mo(st.active))} est terminé. Faites son bilan pour ouvrir la prévision ${de(M(nx))}.<button class="btn" data-a="tab" data-v="depenses">Saisir les dépenses ${de(Mo(st.active))}</button></div>` : ''}
    <section class="panel" aria-label="Montants alloués">${Y().map(c => `<div class="row"><i class="sw" style="background:var(--p${c.k})"></i><span class="grow"><b>${c.name}</b><br><span class="muted small">P${c.n}, ${pc(st.pct[c.id])} des entrées</span>${{ over: `<br><span class="small bad">Dépassé de ${E(-now.R[c.id])}</span>`, near: `<br><span class="small near">${now.R[c.id] ? `${share(P[c.id], now.D[c.id])} utilisés, reste ${E(now.R[c.id])}` : 'Budget atteint'}</span>` }[level(c.id, P[c.id], now.D[c.id])] || (now.D[c.id] && c.id !== 'p1' ? `<br><span class="small muted">Reste ${E(now.R[c.id])}</span>` : '')}</span><b class="num">${E(P[c.id])}</b></div>`).join('')}</section>
    <section class="panel"><button class="row" data-a="tab" data-v="historique"><span class="grow"><b>Réserve d’épargne</b><br><span class="muted small">Cumul des bilans archivés</span></span><b class="num ${sv.p1 < 0 ? 'bad' : ''}">${E(sv.p1)}</b></button></section>
    ${late() ? '' : `<p class="muted small">${cap(M(nx))} s’ouvrira après le bilan ${de(Mo(st.active))}.</p>`}</main>` + fab();
  }

  const needBackup = () => { const l = Object.values(st.closed); return !demo && (!cfg || sync.s === 'err') && l.length > 0 && Math.max(...l.map(x => x.at)) > (meta().backup || 0); };
  const fab = () => st.income ? '<button class="fab" data-a="note" aria-label="Noter une dépense" title="Noter une dépense"><span aria-hidden="true">+</span></button>' : '';
  const labels = x => Object.fromEntries(Y(x).flatMap(c => c.items.map(([k, l]) => [k, [l, c.k]])));
  // Journal des dépenses notées ; del : les lignes peuvent être supprimées.
  function journal(list, x, del) {
    if (!list || !list.length) return '';
    const L = labels(x), day = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    return `<section class="panel"><details ${del ? 'open' : ''}><summary class="row"><span class="grow"><b>Dépenses notées</b><br><span class="muted small num">${list.length} pour ${E(list.reduce((s, e) => s + e.v, 0))}</span></span><span class="chev" aria-hidden="true">›</span></summary>${[...list].sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : 0).map(e => { const [l, k] = L[e.k] || ['Dépense', 1]; return `<div class="row"><i class="sw" style="background:var(--p${k})"></i><span class="grow">${e.note ? esc(e.note) : l}<br><span class="muted small">${e.note ? l + ', ' : ''}${day(e.d)}${del && Core.monthFor(st, e.d) > st.active ? `, comptera en ${Mo(e.d.slice(0, 7))}` : ''}</span></span><b class="num">${E(e.v)}</b>${del ? `<button class="del" data-a="delnote" data-v="${e.id}" aria-label="Supprimer ${l}, ${E(e.v)}">✕</button>` : ''}</div>`; }).join('')}</details></section>`;
  }

  const editing = () => ui.view && ui.view.t === 'edit';
  const work = () => editing() || (ui.view && ui.view.m) ? { m: ui.view.m, ...st.closed[ui.view.m], actual: ui.view.actual, income: ui.view.income } : { m: st.active, ...Core.current(st) };
  function depForm(w) {
    return Y(w).map(c => `<section class="panel" data-cat="${c.id}"><div class="pad"><div class="head"><i class="sw" style="background:var(--p${c.k})"></i><div class="grow"><h2>${c.name}</h2><p class="small muted" data-rest></p></div><div class="right"><b class="num" data-d></b><br><span class="small muted num" data-p></span></div></div><div class="meter"><i style="background:var(--p${c.k})"></i></div></div>
      ${c.items.map(([k, l]) => field('d-' + k, l + (k === 'epargne' ? '<br><span class="muted small">0 si vous n’y avez pas touché</span>' : !editing() && st.fixed && st.fixed[k] ? `<br><span class="muted small">Fixe : ${E(st.fixed[k])}</span>` : ''), w.actual[k] !== undefined ? plain(w.actual[k]) : '', U(), `data-dep="${k}"`)).join('')}</section>`).join('');
  }
  function depenses() {
    const w = work();
    return header(`<h1>Dépenses ${de(M(w.m))}</h1><p class="muted" id="deptot"></p>`) + `<main class="wrap">${demoNote()}
      <p class="muted small" style="margin-bottom:14px">Notez vos dépenses une par une avec le bouton +, ou écrivez directement le total de chaque case.</p>${depForm(w)}${journal([...(st.entries || []), ...(st.later || [])], st, true)}
      <button class="btn" data-a="bilan">Faire le bilan ${de(Mo(w.m))}</button></main>` + fab();
  }
  // Alerte dès 80 % du montant prévu (sauf l'épargne, qui n'est pas une dépense courante).
  function level(id, P, D) { return D > P ? 'over' : id !== 'p1' && D > 0 && D >= P * .8 ? 'near' : ''; }
  const share = (P, D) => P ? Math.floor(D / P * 100) + ' %' : '';
  function depLive() {
    const w = work(), rv = Core.review(w), t = $('#deptot');
    if (t) t.textContent = `${E(rv.totalD)} dépensés sur ${E(w.income)}`;
    for (const c of Y(w)) {
      const s = document.querySelector(`[data-cat=${c.id}]`); if (!s) continue;
      const P = rv.P[c.id], D = rv.D[c.id], R = rv.R[c.id], r = s.querySelector('[data-rest]');
      s.querySelector('[data-d]').textContent = E(D); s.querySelector('[data-p]').textContent = 'sur ' + E(P);
      const lv = level(c.id, P, D);
      r.textContent = R < 0 ? 'Dépassé de ' + E(-R) : lv === 'near' ? (R ? `Attention, ${share(P, D)} utilisés. Reste ${E(R)}` : 'Budget atteint') : 'Reste ' + E(R); r.className = 'small ' + (R < 0 ? 'bad' : lv === 'near' ? 'near' : 'muted'); s.dataset.lv = lv;
      s.querySelector('.meter i').style.width = (P ? Math.min(100, D / P * 100) : D ? 100 : 0) + '%';
    }
  }
  function invalidFields() { const b = [...document.querySelectorAll('.inp.bad input')]; if (b.length) { b[0].focus(); toast('Corrigez le montant en rouge, par exemple ' + (cfa() ? '12500.' : '125,50.')); } return b.length > 0; }

  const table = (rv, x) => `<section class="panel" aria-label="Prévu et dépensé par poste">${Y(x).map(c => { const R = rv.R[c.id]; return `<details><summary class="row"><i class="sw" style="background:var(--p${c.k})"></i><span class="grow"><b>${c.name}</b><br><span class="muted small num">${E(rv.D[c.id])} sur ${E(rv.P[c.id])}</span></span><span class="right"><b class="num ${R < 0 ? 'bad' : R > 0 ? 'good' : ''}">${S(R)}</b><br><span class="small muted">${R < 0 ? 'Dépassé' : R > 0 ? 'Reste' : 'Équilibré'}</span></span><span class="chev" aria-hidden="true">›</span></summary><div class="lines">${c.items.map(([k, l]) => `<div><span>${l}</span><span class="num">${E(rv.actual[k] || 0)}</span></div>`).join('')}<div class="tot"><span>D${c.n}, total dépensé</span><span class="num">${E(rv.D[c.id])}</span></div><div><span>P${c.n}, prévu</span><span class="num">${E(rv.P[c.id])}</span></div><div class="tot"><span>R${c.n}, relicat</span><span class="num">${S(R)}</span></div></div></details>`; }).join('')}</section>`;
  const line = (l, v, cls = '') => `<div class="${cls}"><span>${l}</span><span class="num">${v}</span></div>`;

  function bilan() {
    const v = ui.view, w = work(), rv = Core.review(w); rv.actual = w.actual;
    const past = v.m, before = past ? Core.ledger(st).rows.find(r => r.m === w.m).before : Core.ledger(st).reserves, after = Core.apply(before, rv);
    const mid = before.p1 + rv.own.p1 + rv.toSavings, needS = rv.toSavings > 0, needC = rv.cover > 0;
    const okS = !needS || v.s, okC = !needC || v.c, ready = okS && okC;
    const CW = Y(w), up = CW.filter(c => c.n > 1 && rv.R[c.id] > 0 && w.policy[c.id]), ow = CW.filter(c => c.n > 1 && rv.R[c.id] > 0 && !w.policy[c.id]), ko = CW.filter(c => c.n > 1 && rv.R[c.id] < 0);
    return backbar(`<h1>Bilan ${de(M(w.m))}</h1><p class="muted">${rv.net >= 0 ? `Il reste ${E(rv.net)} sur ${E(w.income)}` : `Vous avez dépassé vos entrées de ${E(-rv.net)}`}</p>`, 'Modifier les dépenses') + `<main class="wrap" style="padding-bottom:40px">${demoNote()}
      ${!past && today() <= w.m ? `<div class="note warn">${cap(Mo(w.m))} n’est pas encore terminé. Vous pourrez revenir corriger ce bilan depuis l’historique.</div>` : ''}
      ${table(rv, w)}
      <section class="panel pad"><div class="step ${okS ? 'done' : ''}"><i>${okS ? '✓' : '1'}</i><div class="grow"><h2>Reverser les excédents dans l’épargne</h2>
        ${needS ? `<div class="lines">${up.map(c => line(c.name, S(rv.R[c.id]))).join('')}${line('À reverser', S(rv.toSavings), 'tot')}</div>${v.s ? '<p class="good">Reversement validé</p>' : `<button class="btn" data-a="valS">Valider le reversement de ${E(rv.toSavings)}</button>`}` : '<p class="muted">Aucun excédent à reverser ce mois-ci.</p>'}
        <div class="lines">${line(rv.own.p1 < 0 ? 'Épargne puisée au-delà du prévu' : 'Relicat d’épargne ajouté à la réserve', S(rv.own.p1))}${ow.map(c => line(c.name + ', gardé dans sa réserve', S(rv.R[c.id]))).join('')}</div></div></div></section>
      <section class="panel pad ${okS ? '' : 'off'}"><div class="step ${okC ? 'done' : ''}"><i>${okC ? '✓' : '2'}</i><div class="grow"><h2>Compenser les dépassements</h2>
        ${!needC ? '<p class="muted">Aucun dépassement à compenser.</p>' : `<div class="lines">${ko.map(c => line(c.name, S(rv.R[c.id]))).join('')}${line('À prendre dans l’épargne', S(-rv.cover), 'tot')}</div>
        ${v.sim || v.c ? `<div class="lines">${line('Réserve avant compensation', E(mid))}${line('Réserve après compensation', E(mid - rv.cover), 'tot' + (mid - rv.cover < 0 ? ' bad' : ''))}</div>${mid - rv.cover < 0 ? '<p class="bad small" style="margin-top:8px">La réserve ne suffit pas. Le manque sera rattrapé par l’épargne des prochains mois.</p>' : ''}` : ''}
        ${v.c ? '<p class="good">Compensation validée</p>' : v.sim ? `<button class="btn" data-a="valC" ${okS ? '' : 'disabled'}>Valider la compensation de ${E(rv.cover)}</button>` : `<button class="btn sec" data-a="sim" ${okS ? '' : 'disabled'}>Simuler la compensation</button>`}`}</div></div></section>
      <section class="panel pad ${ready ? '' : 'off'}"><div class="step"><i>3</i><div class="grow"><h2>${past ? 'Enregistrer la correction' : 'Archiver le mois'}</h2><div class="lines">${CW.filter(c => c.id === 'p1' || before[c.id] || after[c.id]).map(c => line('Réserve ' + (c.id === 'p1' ? 'd’épargne' : c.low), `${E(before[c.id] || 0)} › <b>${E(after[c.id] || 0)}</b>`)).join('')}</div>
        ${past ? '<p class="muted small">Les réserves des mois suivants seront recalculées.</p>' : ''}
        <button class="btn" data-a="archive" ${ready ? '' : 'disabled'}>${past ? `Enregistrer le bilan ${de(Mo(w.m))}` : `Archiver ${Mo(w.m)} et ouvrir ${Mo(Core.nextMonth(w.m))}`}</button></div></div></section></main>`;
  }

  function chart(rows) {
    if (rows.length < 2) return '';
    const d = rows.slice(-12), W = 330, H = 150, top = 24, bot = 22, vals = d.map(r => r.after.p1), hi = Math.max(0, ...vals), lo = Math.min(0, ...vals), k = (H - top - bot) / ((hi - lo) || 1), y0 = top + hi * k, sw = W / d.length, bw = Math.min(24, sw - 8);
    const sel = ui.bar !== undefined && ui.bar < d.length ? ui.bar : d.length - 1;
    return `<div class="pad"><h2>Réserve d’épargne, mois par mois</h2><svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Réserve d’épargne à la fin de chaque mois"><line x1="0" x2="${W}" y1="${y0}" y2="${y0}" stroke="var(--line)"/>${d.map((r, i) => {
      const v = vals[i], h = Math.max(2, Math.abs(v) * k), x = i * sw + (sw - bw) / 2, y = v >= 0 ? y0 - h : y0, q = Math.min(4, h), hw = Math.max(34, E(v).length * 4), tx = Math.min(W - hw, Math.max(hw, x + bw / 2));
      const p = v >= 0 ? `M${x} ${y0}V${y + q}q0-${q} ${q}-${q}h${bw - 2 * q}q${q} 0 ${q} ${q}V${y0}z` : `M${x} ${y0}V${y + h - q}q0 ${q} ${q} ${q}h${bw - 2 * q}q${q} 0 ${q}-${q}V${y0}z`;
      return `<g><path class="b" d="${p}" fill="var(--p1)" opacity="${i === sel ? 1 : .5}"/>${i === sel ? `<text x="${tx}" y="${v >= 0 ? y - 7 : y0 - 7}" text-anchor="middle" style="fill:var(--ink);font-weight:650;font-size:13px">${E(v)}</text>` : ''}<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${mdate(r.m).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '').slice(0, 4)}</text><rect class="hit" tabindex="0" role="button" aria-label="${M(r.m)} : ${E(v)}" data-a="bar" data-v="${i}" x="${i * sw}" y="0" width="${sw}" height="${H}"/></g>`; }).join('')}</svg></div>`;
  }
  function historique() {
    const l = Core.ledger(st), r = l.reserves;
    return header(`<h1>Historique</h1><p class="muted">Vos réserves et vos mois archivés</p>`) + `<main class="wrap">${demoNote()}<section class="panel">
      ${Y().filter(c => r[c.id] || !st.policy[c.id]).map(c => `<div class="row"><i class="sw" style="background:var(--p${c.k})"></i><span class="grow"><b>Réserve ${c.id === 'p1' ? 'd’épargne' : c.low}</b><br><span class="muted small">R${c.n} cumulé</span></span><b class="num ${r[c.id] < 0 ? 'bad' : ''}">${E(r[c.id] || 0)}</b></div>`).join('')}</section>
      ${l.rows.length > 1 ? `<section class="panel">${chart(l.rows)}</section>` : ''}
      ${l.rows.length ? `<section class="panel" aria-label="Mois archivés">${[...l.rows].reverse().map(x => `<button class="row" data-a="month" data-v="${x.m}"><span class="grow"><b>${cap(M(x.m))}</b><br><span class="muted small num">${E(x.rv.totalD)} dépensés sur ${E(x.x.income)}</span></span><span class="right"><b class="num ${x.rv.net < 0 ? 'bad' : 'good'}">${S(x.rv.net)}</b><br><span class="muted small">${x.rv.net < 0 ? 'Dépassé' : 'Reste'}</span></span><span class="muted" aria-hidden="true">›</span></button>`).join('')}</section>` : `<div class="note">Aucun mois archivé pour l’instant. Le premier apparaîtra ici après le bilan ${de(M(st.active))}.<button class="btn" data-a="tab" data-v="depenses">Saisir les dépenses</button></div>`}</main>`;
  }
  function mois() {
    const v = ui.view;
    if (v.t === 'edit') {
      return backbar(`<h1>Corriger ${M(v.m)}</h1><p class="muted" id="deptot"></p>`, 'Annuler') + `<main class="wrap" style="padding-bottom:40px"><section class="panel">${field('rev-income', 'Entrées du mois', plain(v.income), U())}</section>${depForm(work())}<button class="btn" data-a="bilan">Refaire le bilan ${de(Mo(v.m))}</button></main>`;
    }
    const r = Core.ledger(st).rows.find(x => x.m === v.m), rv = { ...r.rv, actual: r.x.actual };
    return backbar(`<h1>${cap(M(v.m))}</h1><p class="muted">${E(rv.totalD)} dépensés sur ${E(r.x.income)}</p>`, 'Historique') + `<main class="wrap" style="padding-bottom:40px">${table(rv, r.x)}
      <section class="panel pad"><h2>Ce que ce mois a changé</h2><div class="lines">${line('Relicat d’épargne', S(rv.own.p1))}${line('Excédents reversés dans l’épargne', S(rv.toSavings))}${line('Dépassements compensés', S(-rv.cover))}${line('Réserve d’épargne', `${E(r.before.p1)} › <b>${E(r.after.p1)}</b>`, 'tot')}${Y(r.x).filter(c => c.n > 1 && (r.before[c.id] || r.after[c.id])).map(c => line('Réserve ' + c.low, `${E(r.before[c.id] || 0)} › <b>${E(r.after[c.id] || 0)}</b>`)).join('')}</div>
      <p class="muted small" style="margin-top:10px">${r.x.rev ? 'Bilan corrigé' : 'Bilan archivé'} le ${new Date(r.x.at).toLocaleDateString('fr-FR', { dateStyle: 'long' })}</p></section>
      ${journal(r.x.entries, r.x)}
      <button class="btn sec" data-a="edit" data-v="${v.m}">Corriger ce bilan</button></main>`;
  }

  function reglages() {
    const fx = Object.values(st.fixed || {}).filter(Boolean), log = [...st.incomeLog].reverse().slice(0, 6);
    return header(`<h1>Réglages</h1><p class="muted">Programme de vos entrées et dépenses</p>`) + `<main class="wrap">${demoNote()}
      <section class="panel"><div class="pad"><h2>Entrées et répartition</h2><p class="muted small">S’applique à partir ${de(M(st.active))}, jusqu’à votre prochaine modification. Les mois archivés ne changent pas.</p></div>
        <div class="f"><label for="cur">Devise</label><select class="sel" id="cur"><option value="EUR">Euro (€)</option><option value="XOF" ${cfa() ? 'selected' : ''}>Franc CFA (FCFA)</option></select></div>
        ${field('income', '<b>Entrées du mois</b>', st.income ? plain(st.income) : '', U())}
        ${Y().map(c => field('pct-' + c.id, `${c.name}<br><span class="muted small num" data-pe="${c.id}"></span>`, String(st.pct[c.id] / 100).replace('.', ','), '%', `data-pct="${c.id}"`, 'pct')).join('')}
        <div class="pad"><p id="pctmsg"></p><button class="btn" id="saveprog" data-a="saveprog">Enregistrer le programme</button><button class="btn sec" data-a="cats">Personnaliser les postes</button></div></section>
      <section class="panel"><button class="row" data-a="fixed"><span class="grow"><b>Dépenses fixes</b><br><span class="muted small">${fx.length ? `${fx.length} chaque mois, soit ${E(fx.reduce((a, b) => a + b, 0))}` : 'Loyer, abonnements : préremplis chaque mois'}</span></span><span class="muted" aria-hidden="true">›</span></button></section>
      ${log.length ? `<section class="panel pad"><h2>Évolution des entrées</h2><div class="lines">${log.map(x => line('Depuis ' + M(x.m), E(x.v))).join('')}</div></section>` : ''}
      <section class="panel"><div class="pad"><h2>Excédents reversés dans l’épargne</h2><p class="muted small">Activé : l’excédent du mois rejoint l’épargne. Désactivé : il s’accumule dans la réserve du poste.</p></div>
        ${Y().slice(1).map(c => `<div class="f"><label for="pol-${c.id}">${c.name}</label><input class="switch" type="checkbox" role="switch" id="pol-${c.id}" data-pol="${c.id}" ${st.policy[c.id] ? 'checked' : ''}></div>`).join('')}</section>
      <section class="panel"><div class="pad"><h2>Réserves de départ</h2><p class="muted small">Ce que vous aviez déjà de côté avant ${M(st.start)}.</p></div>${Y().filter(c => !st.policy[c.id] || st.opening[c.id]).map(c => field('open-' + c.id, c.name, st.opening[c.id] ? plain(st.opening[c.id]) : '', U(), `data-open="${c.id}"`)).join('')}</section>
      ${demo ? '' : `<section class="panel pad"><h2>Synchronisation GitHub</h2>${cfg ? `<p class="muted small">Dépôt privé ${esc(cfg.owner)}/${esc(cfg.repo)}. Vos données sont chiffrées avant l’envoi.</p><p id="syncmsg" class="errline" ${sync.msg ? '' : 'hidden'}>${esc(sync.msg)}</p><button class="btn" data-a="sync">Synchroniser maintenant</button><button class="btn sec" data-a="disconnect">Déconnecter ce dépôt</button>` : `<p class="muted small">Retrouvez votre budget sur tous vos appareils grâce à un dépôt privé. Vos données sont chiffrées avant l’envoi.</p>${repoFields()}<p id="syncmsg" class="errline" hidden></p><button class="btn" data-a="connect">Connecter le dépôt</button>`}</section>`}
      <section class="panel pad"><h2>Données et sécurité</h2>${demo ? '' : `<p class="muted small">Verrouillage automatique après 5 minutes d’inactivité.</p><button class="btn" data-a="lock">Verrouiller maintenant</button><button class="btn sec" data-a="chpw">Changer le mot de passe</button><button class="btn sec" data-a="backup">Télécharger une sauvegarde chiffrée</button><button class="btn sec" data-a="restore">Restaurer une sauvegarde</button>`}
        <button class="btn sec" data-a="csv">Exporter en CSV (non chiffré)</button>${demo ? '' : '<button class="btn risk" data-a="wipe">Effacer les données de cet appareil</button>'}</section></main>`;
  }
  // Personnalisation des postes : on travaille sur une copie, enregistrée d'un coup quand tout est valable.
  function postes() {
    const L = ui.view.list;
    return backbar(`<h1>Personnaliser les postes</h1><p class="muted">À partir ${de(M(st.active))}. Les mois archivés ne changent pas.</p>`, 'Réglages') + `<main class="wrap">${demoNote()}
      ${L.map((c, i) => `<section class="panel pad"><div class="head"><i class="sw" style="background:var(--p${c.k})"></i><h2 class="grow">Poste P${i + 1}</h2>${c.id === 'p1' ? '' : `<button class="link bad" data-a="delcat" data-v="${i}">Supprimer</button>`}</div>
        ${c.id === 'p1' ? `<p style="margin-top:8px"><b>Épargne</b></p><p class="muted small">Ce poste est fixe : il reçoit les excédents et couvre les dépassements.</p>` : `<label class="lbl" for="cn-${i}">Nom du poste</label><input class="txt" id="cn-${i}" data-cn="${i}" maxlength="40" autocomplete="off" value="${esc(c.name)}" placeholder="Par exemple : Voyages">`}
        <div class="f flat"><label for="cp-${i}"><b>Part des entrées</b><br><span class="muted small num" data-ce="${i}"></span></label><span class="inp pct"><input id="cp-${i}" data-cp="${i}" type="text" inputmode="decimal" autocomplete="off" value="${esc(c.p)}" placeholder="0"><span class="muted" aria-hidden="true">%</span></span></div>
        ${c.id === 'p1' ? '' : `<p class="lbl">Dépenses à saisir chaque mois</p>${c.items.map((it, j) => `<div class="irow"><input class="txt" data-ci="${i}.${j}" maxlength="40" autocomplete="off" aria-label="Dépense ${j + 1} du poste P${i + 1}" value="${esc(it[1])}" placeholder="Nom de la dépense">${c.items.length > 1 ? `<button class="del" data-a="delitem" data-v="${i}.${j}" aria-label="Supprimer la dépense ${j + 1} du poste P${i + 1}">✕</button>` : ''}</div>`).join('')}${c.items.length < 8 ? `<button class="link" data-a="additem" data-v="${i}">+ Ajouter une dépense</button>` : ''}
        <div class="f flat"><label for="cs-${i}">Excédent reversé dans l’épargne</label><input class="switch" type="checkbox" role="switch" id="cs-${i}" data-cs="${i}" ${c.policy ? 'checked' : ''}></div>`}</section>`).join('')}
      ${L.length < Core.MAX_CATS ? '<button class="btn sec" data-a="addcat">+ Ajouter un poste</button>' : `<p class="muted small">Vous avez atteint le maximum de ${Core.MAX_CATS} postes.</p>`}
      </main><div class="foot"><div class="wrap"><p id="catmsg" role="status"></p><button class="btn" id="savecats" data-a="savecats">Enregistrer les postes</button></div></div>`;
  }
  function fixes() {
    return backbar(`<h1>Dépenses fixes</h1><p class="muted">Écrites automatiquement au début de chaque mois</p>`, 'Réglages') + `<main class="wrap">${demoNote()}<p class="muted small" style="margin-bottom:14px">Laissez vide ce qui change d’un mois à l’autre. Vous pourrez toujours corriger le montant dans Dépenses.</p>
      ${Y().slice(1).map(c => `<section class="panel"><div class="row"><i class="sw" style="background:var(--p${c.k})"></i><b class="grow">${c.name}</b></div>${c.items.map(([k, l]) => field('fx-' + k, l, st.fixed && st.fixed[k] ? plain(st.fixed[k]) : '', U(), `data-fx="${k}"`)).join('')}</section>`).join('')}</main>
      <div class="foot"><div class="wrap"><button class="btn" data-a="savefixed">Enregistrer les dépenses fixes</button></div></div>`;
  }
  function readCats() {
    let sum = 0, bad = '';
    const list = ui.view.list.map((c, i) => {
      const v = Core.parse(c.p, 10000); sum += v || 0;
      const items = c.items.map(([k, l]) => [k, l.trim()]), name = c.name.trim();
      if (v === null) bad = bad || `Corrigez le pourcentage du poste P${i + 1}.`;
      if (!name) bad = bad || `Donnez un nom au poste P${i + 1}.`;
      if (items.some(x => !x[1])) bad = bad || `Donnez un nom à chaque dépense du poste P${i + 1}.`;
      return { ...c, name, items, pct: v || 0 };
    });
    return { list, sum, bad };
  }
  function catsLive() {
    const r = readCats(), d = 10000 - r.sum, pct = {}; r.list.forEach(c => pct[c.id] = c.pct);
    const P = Core.split(st.income, pct, step(), r.list);
    r.list.forEach((c, i) => { document.querySelector(`[data-ce="${i}"]`).textContent = st.income ? 'soit ' + E(P[c.id]) : ''; const e = $('#cp-' + i); e.parentNode.classList.toggle('bad', Core.parse(e.value, 10000) === null); });
    const m = $('#catmsg');
    m.textContent = d > 0 ? `Total : ${pc(r.sum)}. Il reste ${pc(d)} à répartir.` : d < 0 ? `Total : ${pc(r.sum)}. Retirez ${pc(-d)}.` : r.bad || 'Total : 100 %. Tout est réparti.';
    m.className = d || r.bad ? 'bad' : 'good'; $('#savecats').disabled = !!(d || r.bad);
  }
  const repoFields = () => `<label class="lbl">Propriétaire (votre nom GitHub)<input class="txt" id="g-owner" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></label><label class="lbl">Nom du dépôt privé<input class="txt" id="g-repo" value="ouessbudget-donnees" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></label><label class="lbl">Jeton d’accès GitHub<input class="txt" id="g-token" type="password" autocomplete="off"></label>`;
  function readRepo() {
    const g = i => $('#g-' + i).value.trim(), c = { owner: g('owner'), repo: g('repo'), token: g('token') };
    if (!c.owner || !c.repo || !c.token) throw new Error('Remplissez les trois champs du dépôt.');
    return c;
  }
  function readProg() {
    const income = readField($('#income')), pct = {}; let sum = 0, bad = income === null;
    for (const c of Y()) { const v = readField($('#pct-' + c.id), 10000); if (v === null) bad = true; pct[c.id] = v || 0; sum += v || 0; }
    return { income, pct, sum, bad };
  }
  function progLive() {
    const p = readProg(), P = Core.split(p.income || 0, p.pct, step(), Y()), m = $('#pctmsg'), d = 10000 - p.sum;
    for (const c of Y()) document.querySelector(`[data-pe=${c.id}]`).textContent = `P${c.n}, soit ${E(P[c.id])}`;
    m.textContent = p.bad ? 'Corrigez le champ en rouge.' : d === 0 ? 'Total : 100 %. Tout est réparti.' : d > 0 ? `Total : ${pc(p.sum)}. Il reste ${pc(d)} à répartir.` : `Total : ${pc(p.sum)}. Retirez ${pc(-d)}.`;
    m.className = p.bad || d ? 'bad' : 'good'; $('#saveprog').disabled = p.bad || d !== 0;
  }

  /* ---------- entrée dans l'application ---------- */
  let mode = null, gateErr = '', busy = false;
  function gate() {
    const has = !!store.get('vault'), m = mode || (has ? 'unlock' : 'new');
    const pw = (id, l, ac) => `<label class="lbl">${l}<input class="txt" id="${id}" type="password" autocomplete="${ac}"></label>`;
    const body = {
      unlock: `<h2>Déverrouiller</h2>${pw('pw', 'Mot de passe', 'current-password')}`,
      new: `<h2>Créer mon budget</h2><p class="muted small">Votre mot de passe chiffre toutes vos données. Prenez une longue phrase et gardez-la en lieu sûr : si vous l’oubliez, personne ne pourra récupérer le budget.</p>${pw('pw', `Mot de passe (${MIN_PW} caractères minimum)`, 'new-password')}${pw('pw2', 'Répéter le mot de passe', 'new-password')}`,
      join: `<h2>Retrouver mon budget</h2><p class="muted small">Pour un appareil supplémentaire : indiquez le dépôt privé qui contient déjà votre budget.</p>${repoFields()}${pw('pw', 'Mot de passe du budget', 'current-password')}`
    }[m];
    app.innerHTML = `<div class="gate"><div class="wrap">${ring(LOGO, 'logo')}<h1>OuessBudget</h1><p class="muted">Prévoir, dépenser, faire le bilan.</p><form class="panel pad" id="gate" data-m="${m}">${durable ? '' : '<div class="note warn">Ce navigateur bloque l’enregistrement. Essayez la démo ici, puis créez votre budget depuis l’adresse GitHub Pages.</div>'}${body}<p class="errline" role="alert" ${gateErr ? '' : 'hidden'}>${esc(gateErr)}</p><button class="btn">${{ unlock: 'Ouvrir mon budget', new: 'Créer mon budget', join: 'Retrouver mon budget' }[m]}</button></form>
      ${m === 'new' ? '<button class="link" data-a="mode" data-v="join">J’ai déjà un budget sur un autre appareil</button>' : m === 'join' ? '<button class="link" data-a="mode" data-v="">Retour</button>' : ''}<button class="link" data-a="demo">Essayer avec des chiffres fictifs</button></div></div>`;
  }
  async function enter(e) {
    e.preventDefault(); if (busy) return;
    const f = e.target, m = f.dataset.m, pw = $('#pw').value, btn = f.querySelector('.btn'), old = btn.textContent;
    const fail = t => { busy = false; btn.disabled = false; btn.textContent = old; const p = f.querySelector('.errline'); p.hidden = false; p.textContent = t; };
    busy = true; btn.disabled = true; btn.textContent = 'Un instant…';
    try {
      if (!crypto.subtle) throw new Error('Le chiffrement exige une adresse en https. Ouvrez l’application depuis GitHub Pages.');
      if (m === 'new') {
        if (pw.length < MIN_PW) return fail(`Il faut au moins ${MIN_PW} caractères. Quatre ou cinq mots sans lien font une bonne phrase.`);
        if (pw !== $('#pw2').value) return fail('Les deux mots de passe sont différents.');
        key = await Vault.newKey(pw); st = Core.newState(today()); st.updatedAt = Date.now(); cfg = null;
        setMeta({ sha: null, dirty: true }); await saveLocal(); ui = { tab: 'reglages', view: null }; setSync('off');
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
      } else if (m === 'unlock') {
        const box = getJ('vault'), k = await Vault.keyFor(pw, box);
        try { st = await Vault.open(k, box); } catch (x) { return fail('Mot de passe incorrect.'); }
        key = k; const c = getJ('sync'); cfg = null;
        if (c) { try { cfg = await Vault.open(k, c); } catch (x) { store.del('sync'); toast('Reconnectez votre dépôt GitHub dans Réglages.'); } }
        setSync(cfg ? (meta().dirty ? 'wait' : 'ok') : 'off'); ui = { tab: 'budget', view: null };
      } else {
        const c = readRepo(); await Vault.assertPrivate(c);
        const r = await Vault.pull(c); if (!r) return fail('Ce dépôt ne contient pas encore de budget. Créez-le d’abord sur votre premier appareil.');
        const k = await Vault.keyFor(pw, r.box); let s;
        try { s = await Vault.open(k, r.box); } catch (x) { return fail('Mot de passe incorrect.'); }
        key = k; st = s; cfg = c; checkedRepo = true; await saveCfg(); setMeta({ sha: r.sha, dirty: false }); await saveLocal(); setSync('ok'); ui = { tab: 'budget', view: null };
      }
      busy = false; mode = null; gateErr = ''; lastUse = Date.now(); render(); syncNow();
    } catch (x) { st = null; key = null; fail(x.message || 'L’ouverture a échoué.'); }
  }
  async function lock() {
    if (!st) return;
    if (demo) { demo = false; st = null; return render(); }
    clearTimeout(pushT); if (closeAsk) closeAsk(null);
    const p = saveLocal(); st = null; app.innerHTML = ''; await p;
    key = null; cfg = null; checkedRepo = false; ui = { tab: 'budget', view: null }; render();
  }
  function startDemo() {
    demo = true; let m = today(); const back = x => { let [y, k] = x.split('-').map(Number); if (--k < 1) { k = 12; y--; } return y + '-' + String(k).padStart(2, '0'); };
    for (let i = 0; i < 3; i++) m = back(m);
    st = Core.newState(m); st.income = 240000; st.opening.p1 = 50000; st.incomeLog = [{ m, v: 240000 }];
    const d = [[0, 78000, 14200, 41000, 15000, 4900, 21000, 9800, 5000, 1500, 2200, 0], [0, 78000, 15100, 46800, 20000, 0, 26000, 9900, 4000, 1000, 3500, 9000], [12000, 78000, 13900, 43500, 10000, 6000, 24500, 5200, 6000, 0, 1800, 2000], [0, 78000, 14600, 47500, 12000, 4000, 29500, 7400, 3000, 1500, 7800, 0]];
    const ks = CATS.flatMap(c => c.items.map(i => i[0]));
    d.forEach((r, i) => { ks.forEach((k, j) => st.draft[k] = r[j]); if (i < 3) Core.close(st, mdate(st.active).getTime() + 30 * 864e5); });
    st.fixed = { loyer: 78000 };
    st.entries = [['alimentation', 6240, 'Marché', 5], ['loisir', 2400, 'Cinéma', 12], ['alimentation', 3815, '', 18]].map(([k, v, note, d], i) => ({ id: 'demo' + i, k, v, note, d: `${st.active}-${String(d).padStart(2, '0')}` }));
    ui = { tab: 'budget', view: null }; render();
  }

  function saveIncome(v) { st.incomeLog = st.incomeLog.filter(x => x.m !== st.active); st.incomeLog.push({ m: st.active, v }); st.income = v; touch(); }

  async function remind(m) { // après un bilan, si rien ne part sur GitHub
    if (!needBackup()) return;
    const a = await ask({ title: `Sauvegarder le bilan ${de(Mo(m))}`, body: 'Votre budget est seulement sur cet appareil. Téléchargez une sauvegarde chiffrée et rangez-la ailleurs.', buttons: [['ok', 'Télécharger une sauvegarde'], ['no', 'Plus tard', 'sec']] });
    if (a && a.b === 'ok' && st) A.backup();
  }

  /* ---------- actions ---------- */
  const A = {
    tab: v => { ui.tab = v; ui.view = null; render(); },
    syncbtn: () => { if (demo) return; if (cfg) syncNow().then(() => sync.msg && toast(sync.msg)); else { ui.tab = 'reglages'; render(); const g = $('#g-owner'); if (g) g.scrollIntoView({ block: 'center' }); } },
    mode: v => { mode = v || null; gateErr = ''; gate(); }, demo: startDemo, quitdemo: lock,
    cats: () => {
      const p = readProg(); // garde ce qui vient d'être tapé dans Réglages
      if (p.income && p.income !== st.income) saveIncome(p.income);
      const list = Core.catsOf(st).map(c => ({ id: c.id, k: c.k, name: c.name, items: c.items.map(i => [...i]), p: $('#pct-' + c.id).value, policy: !!st.policy[c.id] }));
      ui.view = { t: 'cats', list, ini: JSON.stringify(list) }; render();
    },
    fixed: () => { const p = readProg(); if (p.income && p.income !== st.income) saveIncome(p.income); ui.view = { t: 'fixed' }; render(); },
    savefixed: () => {
      const f = {}; for (const e of document.querySelectorAll('[data-fx]')) { const v = readField(e); if (v) f[e.dataset.fx] = v; }
      if (invalidFields()) return;
      Core.setFixed(st, f); ui.view = null; touch(); render(); toast('Dépenses fixes enregistrées');
    },
    note: async () => {
      if (invalidFields()) return;
      const C = Y(), last = (st.entries || []).slice(-1)[0], sel = last && last.k, d0 = new Date(), iso = today() + '-' + String(d0.getDate()).padStart(2, '0');
      const opt = c => `<optgroup label="${c.name}">${c.items.map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('')}</optgroup>`;
      const a = await ask({
        title: 'Noter une dépense',
        html: `<label class="lbl">Montant (${U()})<input class="txt big num" name="v" type="text" inputmode="decimal" autocomplete="off" placeholder="0"></label>
          <label class="lbl">Dépense<select class="txt" name="k"><option value="">Choisir</option>${C.slice(1).map(opt).join('')}${opt(C[0])}</select></label>
          <label class="lbl">Note (facultatif)<input class="txt" name="note" type="text" maxlength="60" autocomplete="off" placeholder="Par exemple : marché"></label>
          <label class="lbl">Date<input class="txt" name="d" type="date" value="${iso}" required></label><p class="small muted" data-info></p>`,
        buttons: [['ok', 'Noter la dépense'], ['no', 'Annuler', 'sec']],
        init: dlg => {
          const f = dlg.querySelector('form'), info = dlg.querySelector('[data-info]');
          const up = () => {
            const m = f.d.value.slice(0, 7), t = [];
            if (m && m > st.active) t.push(`Elle comptera en ${Mo(m)}, à l’ouverture de ce mois.`);
            else if (m && m < st.active) t.push(`${cap(Mo(m))} est déjà archivé : elle comptera en ${Mo(st.active)}.`);
            if (st.fixed && st.fixed[f.k.value]) t.push(`${E(st.fixed[f.k.value])} sont déjà comptés comme dépense fixe.`);
            info.textContent = t.join(' ');
          };
          f.addEventListener('input', up); up(); f.v.focus();
        },
        check: o => { const v = Core.parse(o.v, 0, step()); return v === null ? `Écrivez un montant comme ${cfa() ? '12500' : '12,50'}.` : !v ? 'Écrivez le montant de la dépense.' : !o.k ? 'Choisissez la dépense concernée.' : !/^\d{4}-\d\d-\d\d$/.test(o.d) ? 'Choisissez une date.' : ''; }
      });
      if (!a || a.b !== 'ok' || !st) return;
      const e = { id: rid('e'), k: a.k, v: Core.parse(a.v, 0, step()), d: a.d, note: a.note.trim() }, wait = Core.monthFor(st, e.d) > st.active;
      Core.addEntry(st, e); touch(); render(1);
      const c = C.find(x => x.items.some(i => i[0] === e.k)), rv = Core.review(Core.current(st)), lv = level(c.id, rv.P[c.id], rv.D[c.id]);
      toast(wait ? `Notée pour ${Mo(e.d.slice(0, 7))}` : `${E(e.v)} notés. ${c.raw} : ` + (lv === 'over' ? `dépassé de ${E(-rv.R[c.id])}` : lv ? `${share(rv.P[c.id], rv.D[c.id])} utilisés` : `reste ${E(rv.R[c.id])}`));
    },
    delnote: async v => {
      const e = [...(st.entries || []), ...(st.later || [])].find(x => x.id === v); if (!e) return;
      const a = await ask({ title: 'Supprimer cette dépense ?', body: `${(labels(st)[e.k] || ['Dépense'])[0]} : ${E(e.v)}. Le total sera corrigé.`, buttons: [['ok', 'Supprimer', 'risk'], ['no', 'Annuler', 'sec']] });
      if (a && a.b === 'ok' && st) { Core.delEntry(st, v); touch(); render(1); toast('Dépense supprimée'); }
    },
    addcat: () => {
      const L = ui.view.list, k = [1, 2, 3, 4, 5, 6, 7, 8].find(n => !L.some(c => c.k === n));
      L.push({ id: rid('c'), k, name: '', items: [[rid('i'), '']], p: '', policy: false }); render(1); const e = $('#cn-' + (L.length - 1)); e.focus(); e.scrollIntoView({ block: 'center' });
    },
    delcat: v => { ui.view.list.splice(+v, 1); render(1); },
    additem: v => { const c = ui.view.list[+v]; c.items.push([rid('i'), '']); render(1); document.querySelector(`[data-ci="${v}.${c.items.length - 1}"]`).focus(); },
    delitem: v => { const [i, j] = v.split('.'); ui.view.list[i].items.splice(+j, 1); render(1); },
    savecats: async () => {
      const r = readCats(); if (r.bad || r.sum !== 10000) return;
      const keep = r.list.map(c => c.id), keys = r.list.flatMap(c => c.items.map(i => i[0])), res = Core.ledger(st).reserves;
      const gone = Y().filter(c => !keep.includes(c.id) && res[c.id]), lost = Y().flatMap(c => c.items).filter(([k]) => !keys.includes(k) && (st.draft[k] || (st.later || []).some(e => e.k === k)));
      if (gone.length || lost.length) {
        const a = await ask({ title: 'Enregistrer ces changements ?', body: [...gone.map(c => `La réserve ${c.low} (${E(res[c.id])}) rejoindra l’épargne.`), ...lost.map(([k, l]) => `${l} : ${E((st.draft[k] || 0) + (st.later || []).reduce((t, e) => t + (e.k === k ? e.v : 0), 0))} déjà saisis seront effacés.`)].join('<br>'), buttons: [['ok', 'Enregistrer les postes'], ['no', 'Annuler', 'sec']] });
        if (!a || a.b !== 'ok' || !st) return;
      }
      Core.setCats(st, r.list); ui.view = null; touch(); render(); toast('Postes enregistrés');
    },
    back: async () => { const v = ui.view; if (v.t === 'cats' && JSON.stringify(v.list) !== v.ini) { const a = await ask({ title: 'Quitter sans enregistrer ?', body: 'Vos changements de postes seront perdus.', buttons: [['ok', 'Quitter sans enregistrer'], ['no', 'Continuer', 'sec']] }); if (!a || a.b !== 'ok' || !st) return; } if (v.t === 'bilan' && v.m) ui.view = { ...v, t: 'edit' }; else if (v.t === 'edit') ui.view = { t: 'month', m: v.m }; else ui.view = null; render(); },
    bilan: () => { if (invalidFields()) return; const w = work(); if (!w.income) return toast('Indiquez d’abord vos entrées dans Réglages.'); ui.view = editing() ? { ...ui.view, t: 'bilan', s: 0, c: 0, sim: 0 } : { t: 'bilan' }; render(); },
    valS: () => { ui.view.s = 1; render(1); }, sim: () => { ui.view.sim = 1; render(1); }, valC: () => { ui.view.c = 1; render(1); },
    archive: async () => {
      const v = ui.view, m = v.m || st.active;
      if (v.m) { Core.revise(st, v.m, v.actual, v.income, Date.now()); ui.view = { t: 'month', m }; touch(); render(); toast('Bilan corrigé, réserves recalculées'); return remind(m); }
      if (today() <= m) { const a = await ask({ title: `Archiver ${Mo(m)} avant la fin du mois ?`, body: `La prévision passera à ${M(Core.nextMonth(m))}. Les dépenses ${de(Mo(m))} resteront modifiables dans l’historique.`, buttons: [['ok', `Archiver ${Mo(m)}`], ['no', 'Annuler', 'sec']] }); if (!a || a.b !== 'ok' || !st) return; }
      Core.close(st, Date.now()); ui = { tab: 'budget', view: null }; touch(); render(); toast(`${cap(Mo(m))} archivé, ${Mo(st.active)} ouvert`); remind(m);
    },
    month: v => { ui.view = { t: 'month', m: v }; render(); }, bar: v => { ui.bar = +v; render(1); },
    edit: v => { const x = st.closed[v]; ui.view = { t: 'edit', m: v, actual: { ...x.actual }, income: x.income }; render(); },
    saveprog: () => {
      const p = readProg(); if (p.bad || p.sum !== 10000) return;
      if (p.income !== st.income) saveIncome(p.income);
      st.pct = p.pct; touch(); render(1); toast(`Programme enregistré à partir ${de(M(st.active))}`);
    },
    connect: async (v, b) => {
      const err = t => { const e = $('#syncmsg'); if (e) { e.hidden = !t; e.textContent = t; } }; err('');
      let c; try { c = readRepo(); } catch (e) { return err(e.message); }
      b.disabled = true;
      try { await Vault.assertPrivate(c); } catch (e) { b.disabled = false; return err(e.message); }
      if (!st) return;
      cfg = c; checkedRepo = true; setMeta({ sha: null, dirty: true }); await saveCfg(); render(1); await syncNow(); if (sync.s === 'ok') toast('Dépôt connecté et synchronisé');
    },
    sync: async () => { await syncNow(); if (sync.s === 'ok') toast('Budget à jour'); },
    disconnect: async () => { const a = await ask({ title: 'Déconnecter ce dépôt ?', body: 'Le budget reste sur cet appareil et sur GitHub, mais ils ne seront plus synchronisés. Pensez à révoquer le jeton dans GitHub.', buttons: [['ok', 'Déconnecter'], ['no', 'Annuler', 'sec']] }); if (a && a.b === 'ok') { cfg = null; clearTimeout(pushT); await saveCfg(); setMeta({ sha: null, dirty: true }); setSync('off'); render(1); } },
    lock,
    chpw: async () => {
      const a = await ask({ title: 'Changer le mot de passe', body: `${MIN_PW} caractères minimum. Vos autres appareils le demanderont à la prochaine synchronisation. Les anciennes versions gardées par GitHub restent protégées par l’ancien.`, fields: [['pw', 'Mot de passe actuel', 'password'], ['n1', 'Nouveau mot de passe', 'password'], ['n2', 'Répéter le nouveau', 'password']], buttons: [['ok', 'Changer le mot de passe'], ['no', 'Annuler', 'sec']] });
      if (!a || a.b !== 'ok') return;
      if (a.n1.length < MIN_PW || a.n1 !== a.n2) return toast(a.n1 !== a.n2 ? 'Les deux nouveaux mots de passe sont différents.' : `Il faut au moins ${MIN_PW} caractères.`);
      await saveLocal(); const box = getJ('vault');
      try { await Vault.open(await Vault.keyFor(a.pw, box), box); } catch (e) { return toast('Mot de passe actuel incorrect. Rien n’a changé.'); }
      if (syncing) await syncing;
      const k = await Vault.newKey(a.n1); if (!st) return;
      key = k; await saveCfg(); touch(); await saveLocal(); syncNow(); toast('Mot de passe changé');
    },
    backup: async () => { const box = await Vault.seal(key, st); if (!st) return; download(`OuessBudget-sauvegarde-${today()}-${String(new Date().getDate()).padStart(2, '0')}.json`, JSON.stringify(box), 'application/json'); setMeta({ backup: Date.now() }); if (!ui.view) render(1); toast('Sauvegarde téléchargée. Rangez-la hors de cet appareil.'); },
    restore: () => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
      i.onchange = async () => {
        let box; try { box = Vault.check(JSON.parse(await i.files[0].text())); } catch (e) { return toast('Ce fichier n’est pas une sauvegarde OuessBudget.'); }
        const a = await ask({ title: 'Restaurer cette sauvegarde ?', body: 'Elle remplacera le budget actuel. Saisissez le mot de passe utilisé au moment de la sauvegarde.', fields: [['pw', 'Mot de passe', 'password']], buttons: [['ok', 'Restaurer'], ['no', 'Annuler', 'sec']] });
        if (!a || a.b !== 'ok') return;
        try { const s = await Vault.open(await Vault.keyFor(a.pw, box), box); if (!st) return; st = s; touch(); ui = { tab: 'budget', view: null }; render(); toast('Sauvegarde restaurée'); } catch (e) { toast('Mot de passe incorrect. Rien n’a changé.'); }
      }; i.click();
    },
    csv: async () => {
      const a = await ask({ title: 'Exporter en CSV ?', body: 'Le fichier s’ouvre dans Excel, mais il n’est pas chiffré : toute personne qui y accède peut le lire.', buttons: [['ok', 'Exporter'], ['no', 'Annuler', 'sec']] }); if (!a || a.b !== 'ok') return;
      const csv = t => '"' + String(t).replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""') + '"'; // nom libre : ni séparateur ni formule
      const n = c => cfa() ? String(Math.round(c / 100)) : (c / 100).toFixed(2).replace('.', ','), out = [['Mois', 'Poste', 'Prévu (' + U() + ')', 'Dépensé', 'Relicat', 'Détail', 'Réserve épargne fin de mois'].join(';')];
      for (const r of Core.ledger(st).rows) for (const c of Y(r.x)) out.push([r.m, csv(c.raw), n(r.rv.P[c.id]), n(r.rv.D[c.id]), n(r.rv.R[c.id]), csv(c.items.map(([k, , l]) => l + ' ' + n(r.x.actual[k] || 0)).join(' / ')), n(r.after.p1)].join(';'));
      download('OuessBudget-historique.csv', '\ufeff' + out.join('\r\n'), 'text/csv');
    },
    wipe: async () => { const a = await ask({ title: 'Effacer les données de cet appareil ?', body: cfg ? 'La copie sur GitHub reste en place. Les saisies pas encore envoyées seront perdues.' : 'Aucun dépôt n’est connecté : votre budget sera définitivement perdu si vous n’avez pas de sauvegarde.', buttons: [['ok', 'Effacer', 'risk'], ['no', 'Annuler', 'sec']] }); if (a && a.b === 'ok') { clearTimeout(saveT); clearTimeout(pushT); await chain; st = null; key = null; cfg = null; ['vault', 'sync', 'meta'].forEach(store.del); render(); } }
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b.dataset.v, b); });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'cur' || !st) return;
    const code = e.target.value, nom = code === 'XOF' ? 'francs CFA' : 'euros';
    if (st.income || Object.keys(st.closed).length || Object.keys(st.draft).length) {
      const a = await ask({ title: `Passer en ${nom} ?`, body: 'Vos montants ne seront pas convertis : 1 000 reste 1 000. Vous devrez les ressaisir si besoin.' + (code === 'XOF' ? ' Les centimes seront arrondis.' : ''), buttons: [['ok', `Passer en ${nom}`], ['no', 'Annuler', 'sec']] });
      if (!st) return;
      if (!a || a.b !== 'ok') { const s = $('#cur'); if (s) s.value = cfa() ? 'XOF' : 'EUR'; return; }
    }
    Core.setCurrency(st, code); touch(); render(1); toast(`Montants affichés en ${nom}`);
  });
  document.addEventListener('submit', e => { if (e.target.id === 'gate') enter(e); });
  document.addEventListener('input', e => {
    const t = e.target, d = t.dataset; if (!st) return;
    if (d.dep) { const v = readField(t); if (v === null) return; const a = editing() ? ui.view.actual : st.draft; if (t.value.trim() === '') delete a[d.dep]; else a[d.dep] = v; if (!editing()) touch(); depLive(); }
    else if (t.id === 'rev-income') { const v = readField(t); if (v !== null) { ui.view.income = v; depLive(); } }
    else if (t.id === 'income' || d.pct) progLive();
    else if (d.open) { const v = readField(t); if (v !== null) { st.opening[d.open] = v; touch(); } }
    else if (d.cn) { ui.view.list[d.cn].name = t.value; catsLive(); }
    else if (d.cp) { ui.view.list[d.cp].p = t.value; catsLive(); }
    else if (d.ci) { const [i, j] = d.ci.split('.'); ui.view.list[i].items[j][1] = t.value; catsLive(); }
    else if (d.cs) ui.view.list[d.cs].policy = t.checked;
    else if (d.pol) { st.policy[d.pol] = t.checked; touch(); render(1); toast(t.checked ? 'Excédent reversé dans l’épargne' : 'Excédent gardé dans sa réserve'); }
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('hit')) { e.preventDefault(); const v = e.target.dataset.v; A.bar(v); const n = document.querySelector(`.hit[data-v="${v}"]`); if (n) n.focus(); } });
  ['pointerdown', 'keydown', 'input'].forEach(n => document.addEventListener(n, () => lastUse = Date.now(), true));
  const idle = () => { if (st && !demo && Date.now() - lastUse > LOCK_MS) { lock(); return true; } };
  setInterval(idle, 10000);
  document.addEventListener('visibilitychange', () => { if (!st || demo) return; if (document.hidden) { saveLocal(); if (meta().dirty) syncNow(); } else if (!idle()) syncNow(); });
  addEventListener('online', () => syncNow());
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:' && document.querySelector('link[rel=manifest]')) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
