(() => {
  'use strict';

  const DB_NAME = 'bark-push-history';
  const DB_VERSION = 3;
  const STORE_NAME = 'records';
  const META_STORE = 'meta';
  const MAX_RECORDS = 1000;
  const MAX_TEXT = 2000;
  const MAX_TITLE = 200;
  const MAX_SHORT = 128;
  const MAX_URL = 512;
  const MAX_COPY = 512;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const SENSITIVE_KEY_RE = /(?:device_?key|bark_?token|api[_-]?key|access_?token|refresh_?token|auth(?:orization)?|token|secret|password|passwd|cookie|credential|private_?key|session_?key|密钥|密码|口令|令牌|私钥)/i;
  const SENSITIVE_VALUE_RE = /\b(?:bearer\s+|gh[pousr]_|github_pat_|sk-[\w-]{8,}|AKIA[\w-]{8,}|eyJ[\w-]{8,})|(?:api[_-]?key|device_?key|bark_?token|token|password|passwd|secret|cookie|authorization|密钥|密码|口令|私钥|令牌)\s*[:：=]\s*(?!REDACTED\b)|-----BEGIN\b/i;
  const SENSITIVE_QUERY_RE = /(?:device_?key|bark_?token|api[_-]?key|access_?token|refresh_?token|token|key|secret|pass(?:word|wd)?|auth(?:orization)?|sig(?:nature)?|code|credential|session|cookie|jwt|otp)/i;
  const INLINE_URL_RE = /[a-z][a-z\d+.-]*:\/\/[^\s<>'")\]]+/gi;
  const ALLOWED_META_KEYS = new Set([
    'sound', 'soundUrl', 'badge', 'volume', 'call', 'action',
    'isArchive', 'ttl', 'copy', 'notifyId', 'hasCustomIcon', 'hasImage', 'opensSettings'
  ]);
  const NUMBER_META_KEYS = new Set(['badge', 'volume', 'call', 'isArchive', 'ttl']);
  const BOOL_META_KEYS = new Set(['hasCustomIcon', 'hasImage', 'opensSettings']);

  let dbPromise = null;
  let fallbackSeq = 0;

  function clipRaw(value, maxLen) {
    if (typeof value !== 'string') return null;
    const chars = [...value];
    return chars.length <= maxLen ? value : chars.slice(0, maxLen - 1).join('') + '…';
  }

  function clipTrimmed(value, maxLen) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const chars = [...trimmed];
    return chars.length <= maxLen ? trimmed : chars.slice(0, maxLen - 1).join('') + '…';
  }

  function compareRecordsDesc(a, b) {
    const dt = (b?.createdAt || 0) - (a?.createdAt || 0);
    if (dt !== 0) return dt;
    return (b?.seq || 0) - (a?.seq || 0);
  }

  function safeDecode(value) {
    if (typeof value !== 'string') return '';
    let cur = value;
    for (let round = 0; round < 2; round++) {
      let next;
      try {
        next = decodeURIComponent(cur);
      } catch {
        next = cur.replace(/%(?:[0-9a-fA-F]{2})+/g, (m) => {
          try { return decodeURIComponent(m); } catch { return m; }
        });
      }
      if (next === cur) break;
      cur = next;
    }
    return cur;
  }

  function isSensitiveFragment(hash) {
    if (!hash) return false;
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!raw) return false;
    const rawNorm = raw.normalize('NFKC');
    const decodedNorm = safeDecode(raw).normalize('NFKC');
    return SENSITIVE_VALUE_RE.test(rawNorm) || SENSITIVE_VALUE_RE.test(decodedNorm) ||
      SENSITIVE_QUERY_RE.test(rawNorm) || SENSITIVE_QUERY_RE.test(decodedNorm);
  }

  function sanitizeQueryStringFallback(qs) {
    return qs.split('&').map((part) => {
      const eq = part.indexOf('=');
      if (eq < 0) {
        const dec = safeDecode(part).normalize('NFKC');
        return (SENSITIVE_QUERY_RE.test(dec) || SENSITIVE_VALUE_RE.test(dec)) ? 'REDACTED' : part;
      }
      const k = part.slice(0, eq);
      const v = part.slice(eq + 1);
      const decK = safeDecode(k).normalize('NFKC');
      const decV = safeDecode(v).normalize('NFKC');
      if (SENSITIVE_QUERY_RE.test(k) || SENSITIVE_QUERY_RE.test(decK) ||
          SENSITIVE_VALUE_RE.test(v) || SENSITIVE_VALUE_RE.test(decV)) {
        return k + '=REDACTED';
      }
      return part;
    }).join('&');
  }

  function isSafeCindyAppUrl(value) {
    if (typeof value !== 'string') return false;
    if (/^cindy(cn)?:\/\/$/.test(value)) return true;
    const match = /^cindy(cn)?:\/\/(session|plugins)\/([^\s?#]+)(?:\?device=([a-fA-F0-9]{64}))?$/.exec(value);
    if (!match) return false;
    const [, , kind, rawId, device] = match;
    if (kind === 'plugins' && device) return false;
    const decoded = safeDecode(rawId);
    if (/[?#&=/\\\s]/.test(decoded)) return false;
    if (SENSITIVE_VALUE_RE.test(rawId.normalize('NFKC')) || SENSITIVE_VALUE_RE.test(decoded.normalize('NFKC'))) return false;
    if (kind === 'plugins') return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(decoded);
    return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(decoded);
  }

  function hasEncodedSensitivePath(pathname) {
    if (!pathname) return false;
    const decoded = safeDecode(pathname);
    const decodedNorm = decoded.normalize('NFKC');
    if (SENSITIVE_VALUE_RE.test(decodedNorm)) return true;
    const delim = decoded.search(/[?#]/);
    if (delim < 0) return false;
    const suffix = decoded.slice(delim + 1).normalize('NFKC');
    return SENSITIVE_QUERY_RE.test(suffix) || SENSITIVE_VALUE_RE.test(suffix);
  }

  function sanitizeUrl(url) {
    const raw = clipTrimmed(url, MAX_URL);
    if (!raw) return null;
    if (isSafeCindyAppUrl(raw)) return raw;
    try {
      const parsed = new URL(raw);
      let changed = false;
      if (parsed.username || parsed.password) {
        parsed.username = '';
        parsed.password = '';
        changed = true;
      }
      const decodedPath = safeDecode(parsed.pathname);
      if ((parsed.hostname.toLowerCase() === 'api.day.app' && decodedPath !== '/push') ||
          hasEncodedSensitivePath(parsed.pathname)) {
        parsed.pathname = '/[REDACTED]';
        changed = true;
      }
      for (const [k, v] of [...parsed.searchParams.entries()]) {
        const decK = safeDecode(k).normalize('NFKC');
        const decV = safeDecode(v).normalize('NFKC');
        if (SENSITIVE_QUERY_RE.test(k) || SENSITIVE_QUERY_RE.test(decK) ||
            SENSITIVE_VALUE_RE.test(v) || SENSITIVE_VALUE_RE.test(decV)) {
          parsed.searchParams.set(k, 'REDACTED');
          changed = true;
        }
      }
      if (parsed.hash && isSensitiveFragment(parsed.hash)) {
        parsed.hash = '';
        changed = true;
      }
      const out = changed ? parsed.toString() : raw;
      const finalDecoded = safeDecode(out).normalize('NFKC');
      if (SENSITIVE_VALUE_RE.test(out.normalize('NFKC')) || SENSITIVE_VALUE_RE.test(finalDecoded)) {
        return '[REDACTED_URL]';
      }
      return clipTrimmed(out, MAX_URL);
    } catch {
      const hashIdx = raw.indexOf('#');
      let base = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
      const frag = hashIdx >= 0 ? raw.slice(hashIdx) : '';
      const qIdx = base.indexOf('?');
      let pathPart = qIdx >= 0 ? base.slice(0, qIdx) : base;
      const queryPart = qIdx >= 0 ? sanitizeQueryStringFallback(base.slice(qIdx + 1)) : '';
      pathPart = pathPart
        .replace(/([a-z][a-z\d+.-]*:\/\/)[^/\s@]+@/gi, '$1[REDACTED]@')
        .replace(/(https?:\/\/api\.day\.app\/)(?!push(?:[/?#\s]|$))[^\s?#]+/gi, '$1[REDACTED]');
      if (hasEncodedSensitivePath(pathPart)) {
        pathPart = pathPart.replace(/^([a-z][a-z\d+.-]*:\/\/[^/?#]+).*$/i, '$1/[REDACTED]');
      }
      base = queryPart ? pathPart + '?' + queryPart : pathPart;
      const safeFrag = frag && !isSensitiveFragment(frag) ? frag : '';
      const scrubbed = base + safeFrag;
      const decoded = safeDecode(scrubbed).normalize('NFKC');
      return SENSITIVE_VALUE_RE.test(scrubbed.normalize('NFKC')) || SENSITIVE_VALUE_RE.test(decoded)
        ? '[REDACTED_URL]'
        : clipTrimmed(scrubbed, MAX_URL);
    }
  }

  function sanitizeText(value, maxLen, trim = false) {
    const clipped = trim ? clipTrimmed(value, maxLen) : clipRaw(value, maxLen);
    if (clipped === null) return null;
    const scrubbed = clipped.replace(INLINE_URL_RE, (match) => {
      const trailing = match.match(/[.,;:!?]+$/)?.[0] || '';
      const core = trailing ? match.slice(0, -trailing.length) : match;
      return (sanitizeUrl(core) || '[REDACTED_URL]') + trailing;
    });
    const norm = scrubbed.normalize('NFKC');
    const decoded = safeDecode(scrubbed).normalize('NFKC');
    if (SENSITIVE_VALUE_RE.test(norm) || SENSITIVE_VALUE_RE.test(decoded)) return '[REDACTED]';
    return trim ? clipTrimmed(scrubbed, maxLen) : clipRaw(scrubbed, maxLen);
  }

  function sanitizeMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
    const clean = {};
    for (const [k, v] of Object.entries(meta)) {
      if (k.startsWith('_') || SENSITIVE_KEY_RE.test(k) || !ALLOWED_META_KEYS.has(k)) continue;
      if (v === undefined || v === null) continue;
      if (NUMBER_META_KEYS.has(k)) {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
        continue;
      }
      if (BOOL_META_KEYS.has(k)) {
        if (typeof v === 'boolean') clean[k] = v;
        continue;
      }
      if (typeof v !== 'string') continue;
      if (k === 'soundUrl') {
        const u = sanitizeUrl(v);
        if (u) clean[k] = u;
      } else if (k === 'copy') {
        const c = sanitizeText(v, MAX_COPY, true);
        if (c) clean[k] = c;
      } else {
        const max = k === 'action' ? 32 : MAX_SHORT;
        const s = sanitizeText(v, max, true);
        if (s) clean[k] = s;
      }
    }
    return clean;
  }

  function openDb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let settled = false;
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        settled = true;
        dbPromise = null;
        return reject(err);
      }
      req.onupgradeneeded = (event) => {
        const db = req.result;
        let store;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        } else {
          store = req.transaction.objectStore(STORE_NAME);
        }
        if (!store.indexNames.contains('by_createdAt')) {
          store.createIndex('by_createdAt', 'createdAt');
        }
        if (!store.indexNames.contains('by_order')) {
          store.createIndex('by_order', ['createdAt', 'seq']);
        }
        let metaStore;
        if (!db.objectStoreNames.contains(META_STORE)) {
          metaStore = db.createObjectStore(META_STORE, { keyPath: 'key' });
        } else {
          metaStore = req.transaction.objectStore(META_STORE);
        }
        if (event && event.oldVersion > 0 && event.oldVersion < DB_VERSION) {
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const items = Array.isArray(allReq.result) ? allReq.result : [];
            items.sort((a, b) => {
              const dt = (Number.isFinite(a?.createdAt) ? a.createdAt : 0) - (Number.isFinite(b?.createdAt) ? b.createdAt : 0);
              if (dt !== 0) return dt;
              const ds = (Number.isFinite(a?.seq) ? a.seq : 0) - (Number.isFinite(b?.seq) ? b.seq : 0);
              if (ds !== 0) return ds;
              return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
            });
            const excess = Math.max(0, items.length - MAX_RECORDS);
            for (let i = 0; i < excess; i++) {
              if (typeof items[i]?.id === 'string') store.delete(items[i].id);
            }
            let maxSeq = excess;
            for (let i = excess; i < items.length; i++) {
              const item = items[i];
              const createdAt = Number.isFinite(item?.createdAt) ? item.createdAt : 0;
              const seq = ++maxSeq;
              const clean = stripPrivate({ ...item, createdAt, seq });
              if (clean.id) store.put(clean);
              else if (typeof item?.id === 'string') store.delete(item.id);
            }
            metaStore.put({ key: 'seq', value: maxSeq });
          };
        } else if (!event || event.oldVersion === 0) {
          metaStore.put({ key: 'seq', value: 0 });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (settled) {
          try { db.close(); } catch { /* Ignore */ }
          return;
        }
        settled = true;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        if (settled) return;
        settled = true;
        dbPromise = null;
        reject(req.error || new Error('IndexedDB open failed'));
      };
      req.onblocked = () => {
        if (settled) return;
        settled = true;
        dbPromise = null;
        resolve(null);
      };
    });
    return dbPromise;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }

  function reqPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
  }

  function trimStoreInTx(store, max = MAX_RECORDS) {
    const countReq = store.count();
    countReq.onsuccess = () => {
      let excess = countReq.result - max;
      if (excess <= 0) return;
      const idx = store.indexNames && typeof store.indexNames.contains === 'function' && store.indexNames.contains('by_order')
        ? store.index('by_order')
        : store.index('by_createdAt');
      const curReq = idx.openCursor(null, 'next');
      curReq.onsuccess = () => {
        const cursor = curReq.result;
        if (!cursor || excess <= 0) return;
        cursor.delete();
        excess--;
        cursor.continue();
      };
    };
  }

  async function loadAll() {
    const db = await openDb();
    if (!db) return [];
    const tx = db.transaction(STORE_NAME, 'readonly');
    const items = await reqPromise(tx.objectStore(STORE_NAME).getAll());
    items.sort(compareRecordsDesc);
    return items;
  }

  async function putRecords(records) {
    const db = await openDb();
    if (!db || !Array.isArray(records) || records.length === 0) return [];
    const hasMeta = db.objectStoreNames.contains(META_STORE);
    const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE] : [STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const metaStore = hasMeta ? tx.objectStore(META_STORE) : null;
    const written = [];
    const ordered = records
      .map((rec, idx) => ({ rec, idx }))
      .filter(({ rec }) => rec && typeof rec.id === 'string')
      .sort((a, b) => {
        const dt = (Number.isFinite(a.rec.createdAt) ? a.rec.createdAt : 0) - (Number.isFinite(b.rec.createdAt) ? b.rec.createdAt : 0);
        if (dt !== 0) return dt;
        const ds = (Number.isFinite(a.rec.seq) ? a.rec.seq : 0) - (Number.isFinite(b.rec.seq) ? b.rec.seq : 0);
        if (ds !== 0) return ds;
        return a.idx - b.idx;
      });
    const applyBatch = (startSeq) => {
      let nextSeq = startSeq;
      for (const { rec } of ordered) {
        const seq = ++nextSeq;
        const clean = stripPrivate({ ...rec, seq });
        if (clean.id) {
          store.put(clean);
          written.push(clean);
        }
      }
      if (metaStore) metaStore.put({ key: 'seq', value: nextSeq });
      else if (nextSeq > fallbackSeq) fallbackSeq = nextSeq;
      trimStoreInTx(store, MAX_RECORDS);
    };
    if (metaStore) {
      const seqReq = metaStore.get('seq');
      seqReq.onsuccess = () => {
        const prev = Number.isFinite(seqReq.result?.value) ? seqReq.result.value : 0;
        applyBatch(prev);
      };
    } else {
      applyBatch(fallbackSeq);
    }
    await txDone(tx);
    return written;
  }

  async function deleteByIds(ids) {
    const db = await openDb();
    if (!db || !Array.isArray(ids) || ids.length === 0) return;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      if (typeof id === 'string') store.delete(id);
    }
    await txDone(tx);
  }

  async function clearAll() {
    const db = await openDb();
    if (!db) return;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    await txDone(tx);
  }

  async function tryAcquireLock(lockKey, ownerId, ttlMs = api.LOCK_TTL_MS) {
    const db = await api.openDb();
    if (!db || !db.objectStoreNames.contains(META_STORE)) return false;
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    let acquired = false;
    const getReq = store.get(lockKey);
    getReq.onsuccess = () => {
      const now = Date.now();
      const existing = getReq.result;
      if (!existing || !Number.isFinite(existing.expiresAt) || existing.expiresAt <= now || existing.owner === ownerId) {
        store.put({ key: lockKey, owner: ownerId, expiresAt: now + ttlMs });
        acquired = true;
      }
    };
    await txDone(tx);
    return acquired;
  }

  async function renewLock(lockKey, ownerId, ttlMs = api.LOCK_TTL_MS) {
    const db = await api.openDb();
    if (!db || !db.objectStoreNames.contains(META_STORE)) return false;
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    let renewed = false;
    const getReq = store.get(lockKey);
    getReq.onsuccess = () => {
      const now = Date.now();
      const existing = getReq.result;
      if (existing && existing.owner === ownerId && Number.isFinite(existing.expiresAt) && existing.expiresAt > now) {
        store.put({ key: lockKey, owner: ownerId, expiresAt: now + ttlMs });
        renewed = true;
      }
    };
    await txDone(tx);
    return renewed;
  }

  async function isLockHeld(lockKey, ownerId) {
    const db = await api.openDb();
    if (!db || !db.objectStoreNames.contains(META_STORE)) return false;
    const tx = db.transaction(META_STORE, 'readonly');
    const existing = await reqPromise(tx.objectStore(META_STORE).get(lockKey));
    return Boolean(existing && existing.owner === ownerId && Number.isFinite(existing.expiresAt) && existing.expiresAt > Date.now());
  }

  async function releaseLock(lockKey, ownerId) {
    const db = await api.openDb();
    if (!db || !db.objectStoreNames.contains(META_STORE)) return;
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    const getReq = store.get(lockKey);
    getReq.onsuccess = () => {
      if (getReq.result?.owner === ownerId) store.delete(lockKey);
    };
    await txDone(tx);
  }

  function stripPrivate(rec) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return {};
    return {
      id: clipTrimmed(rec.id, MAX_SHORT) || '',
      createdAt: Number.isFinite(rec.createdAt) ? rec.createdAt : Date.now(),
      seq: Number.isFinite(rec.seq) && rec.seq > 0 ? rec.seq : ++fallbackSeq,
      latencyMs: Number.isFinite(rec.latencyMs) ? Math.max(0, Math.round(rec.latencyMs)) : null,
      source: clipTrimmed(rec.source, 32) || 'manual',
      alertKind: clipTrimmed(rec.alertKind, 32),
      status: clipTrimmed(rec.status, 32) || 'unknown',
      httpStatus: Number.isInteger(rec.httpStatus) ? rec.httpStatus : null,
      barkCode: Number.isInteger(rec.barkCode) ? rec.barkCode : null,
      errorCode: clipTrimmed(rec.errorCode, MAX_SHORT),
      errorReason: clipTrimmed(rec.errorReason, MAX_SHORT),
      errorMessage: sanitizeText(rec.errorMessage, MAX_TITLE, true),
      skipReason: clipTrimmed(rec.skipReason, MAX_SHORT),
      skipDetail: sanitizeText(rec.skipDetail, MAX_TITLE, true),
      title: sanitizeText(rec.title, MAX_TITLE, true) || 'Cindy',
      subtitle: sanitizeText(rec.subtitle, MAX_TITLE, true),
      body: sanitizeText(rec.body, MAX_TEXT, false),
      markdown: sanitizeText(rec.markdown, MAX_TEXT, false),
      group: sanitizeText(rec.group, MAX_SHORT, true) || 'Cindy',
      level: clipTrimmed(rec.level, 32) || 'active',
      url: sanitizeUrl(rec.url),
      sessionId: clipTrimmed(rec.sessionId, MAX_SHORT),
      sessionTitle: clipTrimmed(rec.sessionTitle, MAX_TITLE),
      projectName: clipTrimmed(rec.projectName, MAX_SHORT),
      workdir: clipTrimmed(rec.workdir, MAX_URL),
      summaryMode: clipTrimmed(rec.summaryMode, 32),
      summaryFallbackReason: clipTrimmed(rec.summaryFallbackReason, 32),
      delayMs: Number.isFinite(rec.delayMs) ? rec.delayMs : null,
      meta: sanitizeMeta(rec.meta)
    };
  }

  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }

  function indexRecord(rec, nowMs = Date.now()) {
    const createdAt = Number.isFinite(rec.createdAt) ? rec.createdAt : nowMs;
    const group = clipTrimmed(rec.group, MAX_SHORT) || 'Cindy';
    const projectName = clipTrimmed(rec.projectName, MAX_SHORT);
    const sessionId = clipTrimmed(rec.sessionId, MAX_SHORT);
    const sessionTitle = clipTrimmed(rec.sessionTitle, MAX_TITLE);

    rec._group = group;
    rec._projectKey = projectName || '__none__';
    rec._sessionKey = sessionId || '__none__';
    rec._dayKey = dayKey(createdAt);
    rec._haystack = [
      clipTrimmed(rec.title, MAX_TITLE), clipTrimmed(rec.subtitle, MAX_TITLE),
      clipRaw(rec.body, MAX_TEXT), clipRaw(rec.markdown, MAX_TEXT),
      group, projectName, clipTrimmed(rec.workdir, MAX_URL), sessionTitle, sessionId,
      clipTrimmed(rec.errorCode, MAX_SHORT), clipTrimmed(rec.errorReason, MAX_SHORT),
      clipTrimmed(rec.errorMessage, MAX_TITLE), clipTrimmed(rec.skipReason, MAX_SHORT),
      clipTrimmed(rec.skipDetail, MAX_TITLE), clipTrimmed(rec.url, MAX_URL),
      clipTrimmed(rec.alertKind, 32), clipTrimmed(rec.source, 32)
    ].filter(Boolean).join(' ').toLowerCase();
    return rec;
  }

  function parseLocalDateTimeMs(value, isEnd = false) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const ms = new Date(value).getTime();
    if (!Number.isFinite(ms)) return null;
    return isEnd ? ms + 59999 : ms;
  }

  function filterRecords(records, criteria = {}, nowMs = Date.now()) {
    const status = criteria.status || 'all';
    const source = criteria.source || 'all';
    const group = criteria.group || 'all';
    const project = criteria.project || 'all';
    const session = criteria.session || 'all';
    const time = criteria.time || 'all';
    const query = typeof criteria.query === 'string' ? criteria.query.trim().toLowerCase() : '';
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

    const todayKey = dayKey(nowMs);
    const cutoff3d = nowMs - 3 * DAY_MS;
    const cutoff7d = nowMs - 7 * DAY_MS;
    const cutoff30d = nowMs - 30 * DAY_MS;

    let cFrom = null;
    let cTo = null;
    let rangeInvalid = false;
    if (time === 'custom') {
      cFrom = Number.isFinite(criteria.customFromMs) ? criteria.customFromMs : parseLocalDateTimeMs(criteria.customFrom, false);
      cTo = Number.isFinite(criteria.customToMs) ? criteria.customToMs : parseLocalDateTimeMs(criteria.customTo, true);
      if (cFrom !== null && cTo !== null && cFrom > cTo) rangeInvalid = true;
    }

    if (rangeInvalid) return { items: [], rangeInvalid: true };

    const out = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r._haystack) indexRecord(r, nowMs);
      if (status !== 'all' && r.status !== status) continue;
      if (source !== 'all' && r.source !== source) continue;
      if (group !== 'all' && r._group !== group) continue;
      if (project !== 'all' && r._projectKey !== project) continue;
      if (session !== 'all' && r._sessionKey !== session) continue;
      if (time === 'today' && r._dayKey !== todayKey) continue;
      if (time === '3d' && r.createdAt < cutoff3d) continue;
      if (time === '7d' && r.createdAt < cutoff7d) continue;
      if (time === '30d' && r.createdAt < cutoff30d) continue;
      if (time === 'custom') {
        if (cFrom !== null && r.createdAt < cFrom) continue;
        if (cTo !== null && r.createdAt > cTo) continue;
      }
      if (tokens.length > 0) {
        let matched = true;
        for (let j = 0; j < tokens.length; j++) {
          if (!r._haystack.includes(tokens[j])) { matched = false; break; }
        }
        if (!matched) continue;
      }
      out.push(r);
    }
    return { items: out, rangeInvalid: false };
  }

  function computeFacets(records, projectFilter = 'all') {
    const counts = { total: records.length, delivered: 0, failed: 0, unknown: 0, skipped: 0 };
    const groups = new Map();
    const projects = new Map();
    const sessions = new Map();
    const sessionLabels = new Map();

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r._haystack) indexRecord(r);
      if (r.status === 'delivered') counts.delivered++;
      else if (r.status === 'failed') counts.failed++;
      else if (r.status === 'unknown') counts.unknown++;
      else if (r.status === 'skipped') counts.skipped++;

      groups.set(r._group, (groups.get(r._group) || 0) + 1);
      projects.set(r._projectKey, (projects.get(r._projectKey) || 0) + 1);

      if (projectFilter === 'all' || r._projectKey === projectFilter) {
        sessions.set(r._sessionKey, (sessions.get(r._sessionKey) || 0) + 1);
        if (!sessionLabels.has(r._sessionKey)) {
          sessionLabels.set(r._sessionKey, r.sessionTitle || (r.sessionId ? '#' + r.sessionId.slice(-8) : null));
        }
      }
    }

    return { counts, groups, projects, sessions, sessionLabels };
  }

  function classifyNavigation(url, action) {
    if (url) {
      if (/^cindy(cn)?:\/\/session\//.test(url)) return 'session';
      if (/^cindy(cn)?:\/\/plugins\//.test(url)) return 'settings';
      if (/^cindy(cn)?:\/\/$/.test(url)) return 'app';
      return 'custom';
    }
    if (action) return 'bark_action';
    return null;
  }

  function buildDiagnosticPayload(rec) {
    const safeMeta = sanitizeMeta(rec.meta);
    const title = sanitizeText(rec.title, MAX_TITLE, true) || 'Cindy';
    const subtitle = sanitizeText(rec.subtitle, MAX_TITLE, true);
    const body = sanitizeText(rec.body, MAX_TEXT, false);
    const markdown = sanitizeText(rec.markdown, MAX_TEXT, false);
    const group = sanitizeText(rec._group || rec.group, MAX_SHORT, true) || 'Cindy';
    const url = sanitizeUrl(rec.url);
    const navigation = classifyNavigation(url, safeMeta.action);
    const payload = {
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(body ? { body } : {}),
      ...(markdown ? { markdown } : {}),
      group,
      level: clipTrimmed(rec.level, 32) || 'active',
      ...(url ? { url } : {}),
      ...safeMeta
    };
    return {
      id: clipTrimmed(rec.id, MAX_SHORT) || null,
      createdAt: new Date(Number.isFinite(rec.createdAt) ? rec.createdAt : 0).toISOString(),
      source: clipTrimmed(rec.source, MAX_SHORT) || null,
      alertKind: clipTrimmed(rec.alertKind, MAX_SHORT),
      status: clipTrimmed(rec.status, 32) || null,
      navigation,
      latencyMs: Number.isFinite(rec.latencyMs) ? rec.latencyMs : null,
      httpStatus: Number.isInteger(rec.httpStatus) ? rec.httpStatus : null,
      barkCode: Number.isInteger(rec.barkCode) ? rec.barkCode : null,
      errorCode: clipTrimmed(rec.errorCode, MAX_SHORT),
      errorReason: clipTrimmed(rec.errorReason, MAX_SHORT),
      skipReason: clipTrimmed(rec.skipReason, MAX_SHORT),
      skipDetail: sanitizeText(rec.skipDetail, MAX_TITLE, true),
      summaryMode: clipTrimmed(rec.summaryMode, 32),
      summaryFallbackReason: clipTrimmed(rec.summaryFallbackReason, 32),
      delayMs: Number.isFinite(rec.delayMs) ? rec.delayMs : null,
      context: {
        projectName: sanitizeText(rec.projectName, MAX_SHORT, true),
        sessionId: clipTrimmed(rec.sessionId, MAX_SHORT),
        sessionTitle: sanitizeText(rec.sessionTitle, MAX_TITLE, true)
      },
      payload
    };
  }

  const api = {
    DB_NAME,
    DB_VERSION,
    STORE_NAME,
    META_STORE,
    MAX_RECORDS,
    MAX_TEXT,
    MAX_TITLE,
    MAX_SHORT,
    MAX_URL,
    MAX_COPY,
    LOCK_TTL_MS: 10000,
    LOCK_RENEW_MS: 3000,
    LOCK_WAIT_MS: 15000,
    openDb,
    loadAll,
    putRecords,
    deleteByIds,
    clearAll,
    tryAcquireLock,
    renewLock,
    isLockHeld,
    releaseLock,
    stripPrivate,
    sanitizeMeta,
    compareRecordsDesc,
    dayKey,
    indexRecord,
    parseLocalDateTimeMs,
    filterRecords,
    computeFacets,
    classifyNavigation,
    buildDiagnosticPayload
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.BarkHistory = api;
  }
})();
