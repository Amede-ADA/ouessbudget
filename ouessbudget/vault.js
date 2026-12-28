/* OuessBudget : chiffrement (PBKDF2-SHA256 + AES-256-GCM) et synchronisation GitHub. */
(function (root) {
  'use strict';
  const ITER = 600000, FILE = 'ouessbudget.json', API = 'https://api.github.com';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));

  async function derive(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: un64(salt), iterations: iter }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { key, salt, iter };
  }
  const newKey = password => derive(password, b64(rnd(16)), ITER);
  async function seal(k, obj) {
    const iv = rnd(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, enc.encode(JSON.stringify(obj)));
    return { app: 'OuessBudget', v: 1, kdf: 'PBKDF2-SHA256', iter: k.iter, salt: k.salt, iv: b64(iv), ct: b64(new Uint8Array(ct)) };
  }
  async function open(k, box) {
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(box.iv) }, k.key, un64(box.ct))));
  }
  function check(box) {
    if (!box || box.app !== 'OuessBudget' || box.v !== 1 || !box.salt || !box.ct || !(box.iter >= 100000 && box.iter <= 5000000)) throw new Error('Ce fichier n’est pas une sauvegarde OuessBudget.');
    return box;
  }
  const keyFor = (password, box) => derive(password, box.salt, box.iter);

  class GitError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function call(cfg, path, opt = {}) {
    let r;
    try {
      r = await fetch(API + path, { ...opt, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + cfg.token } });
    } catch (e) { throw new GitError(0, 'Pas de connexion. Vos saisies restent sur cet appareil et partiront au retour du réseau.'); }
    if (r.ok) return r.json();
    const msg = { 401: 'GitHub refuse le jeton : il a expiré ou a été révoqué. Créez-en un nouveau et reconnectez le dépôt.',
      403: 'Le jeton n’a pas le droit d’écrire. Il lui faut la permission « Contents : Read and write ».',
      404: 'Dépôt introuvable. Vérifiez son nom et que le jeton lui donne accès.' }[r.status] || 'GitHub a répondu par une erreur (' + r.status + '). Réessayez dans un instant.';
    throw new GitError(r.status, msg);
  }
  const repoPath = c => '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo);
  async function assertPrivate(c) {
    const r = await call(c, repoPath(c));
    if (r.private !== true) throw new GitError(-1, 'Ce dépôt est public. Rendez-le privé dans GitHub, puis réessayez. Rien n’a été envoyé.');
  }
  async function pull(c) {
    try {
      const r = await call(c, repoPath(c) + '/contents/' + FILE);
      return { sha: r.sha, box: check(JSON.parse(dec.decode(un64(r.content)))) };
    } catch (e) { if (e.status === 404) return null; throw e; }
  }
  async function push(c, box, sha) {
    const body = { message: 'Mise à jour', content: b64(enc.encode(JSON.stringify(box))) };
    if (sha) body.sha = sha;
    return (await call(c, repoPath(c) + '/contents/' + FILE, { method: 'PUT', body: JSON.stringify(body) })).content.sha;
  }
  root.Vault = { newKey, keyFor, seal, open, check, assertPrivate, pull, push };
  if (typeof module !== 'undefined') module.exports = root.Vault;
})(typeof self !== 'undefined' ? self : globalThis);
