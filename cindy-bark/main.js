/* global cindy */
(() => {
  'use strict';

  const HISTORY_DB = 'bark-push-history';
  const HISTORY_VERSION = 3;
  const HISTORY_STORE = 'records';
  const HISTORY_META_STORE = 'meta';
  const HISTORY_MAX = 1000;
  const MAX_TEXT = 2000;
  const MAX_TITLE = 200;
  const MAX_SHORT = 128;
  const MAX_URL = 512;
  const MAX_COPY = 512;
  const SESSION_META_TTL = 5 * 60 * 1000;
  const SESSION_MISS_TTL = 60 * 1000;
  const SESSION_CACHE_MAX = 256;
  const HOST_RETRY_BASE_MS = 15 * 1000;
  const HOST_RETRY_MAX_MS = 5 * 60 * 1000;

  let historyDbPromise = null;
  let writeChain = Promise.resolve();
  let idSeq = 0;
  let recordSeq = 0;
  let recordSkipped = false;
  let recordSkippedLoaded = false;
  let recordSkippedPromise = null;
  const DEFAULT_APP_SCHEME = 'cindycn';
  let appScheme = DEFAULT_APP_SCHEME;
  let appSchemeLoaded = false;
  let appSchemeRevision = 0;
  let historyConfigRevision = 0;
  let alertConfigRevision = 0;
  let globalCancelRevision = 0;
  const kindCancelRevision = new Map();

  function normalizeAppScheme(value) {
    return value === 'cindy' ? 'cindy' : DEFAULT_APP_SCHEME;
  }

  async function readKvConfig() {
    if (typeof fetch !== 'function') throw new Error('KV unavailable');
    const response = await fetch('/kv');
    if (!response?.ok) throw new Error('KV unavailable');
    return response.json();
  }

  // Reject common accidental disclosures. Shared across alert validation, summary
  // filtering and failed/blocked history sanitization.
  const unsafeText = /[\u0000-\u001f\u007f\u2028\u2029]|:\/\/|\bwww\.|(?:^|\s)(?:~?\/|[A-Z]:\\)|\S+@\S+\.\S+/i;
  const credentials = /\b(?:bearer\s+|gh[pousr]_|github_pat_)|(?:api[_-]?key|token|password|secret|密钥|密码)\s*[:：=]/i;
  const storedSensitiveValue = /\b(?:bearer\s+|gh[pousr]_|github_pat_|sk-[\w-]{8,}|AKIA[\w-]{8,}|eyJ[\w-]{8,})|(?:api[_-]?key|device_?key|bark_?token|token|password|passwd|secret|cookie|authorization|密钥|密码|口令|私钥|令牌)\s*[:：=]\s*(?!REDACTED\b)|-----BEGIN\b/i;
  const sensitiveQueryParam = /(?:device_?key|bark_?token|api[_-]?key|access_?token|refresh_?token|token|key|secret|pass(?:word|wd)?|auth(?:orization)?|sig(?:nature)?|code|credential|session|cookie|jwt|otp)/i;
  const sensitiveKeyName = /(?:device_?key|bark_?token|api[_-]?key|access_?token|refresh_?token|auth(?:orization)?|token|secret|password|passwd|cookie|credential|private_?key|session_?key|密钥|密码|口令|令牌|私钥)/i;
  const inlineUrlRe = /[a-z][a-z\d+.-]*:\/\/[^\s<>'")\]]+/gi;
  const allowedMetaKeys = new Set([
    'sound', 'soundUrl', 'badge', 'volume', 'call', 'action',
    'isArchive', 'ttl', 'copy', 'notifyId', 'hasCustomIcon', 'hasImage', 'opensSettings'
  ]);
  const secretLabel = /密码|密钥|口令|验证码|令牌|私钥|授权码|\b(?:token|password|passwd|api[ _-]?key|secret|cookie|authorization|otp)\b|-----BEGIN/i;
  const secretValue = /\b(?:sk-|AKIA|eyJ)[\w-]{8,}|[\w-]{28,}|\d{6,}|\d[\d .()-]{7,}\d/i;
  const permanentHostError = /UNSUPPORTED_CAPABILITY|METHOD_NOT_FOUND|PERMISSION_DENIED|FORBIDDEN|UNAUTHORIZED|NOT_ALLOWED|HOST_TOOL_DISABLED|CAPABILITY_DISABLED/i;
  const validLevels = new Set(['active', 'passive', 'timeSensitive', 'critical']);
  const numberMetaKeys = new Set(['badge', 'volume', 'call', 'isArchive', 'ttl']);
  const boolMetaKeys = new Set(['hasCustomIcon', 'hasImage', 'opensSettings']);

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

  function isCindyAppUrl(value) {
    if (typeof value !== 'string') return false;
    if (/^cindy(cn)?:\/\/$/.test(value)) return true;
    const match = /^cindy(cn)?:\/\/(session|plugins)\/([^\s?#]+)(?:\?device=([a-fA-F0-9]{64}))?$/.exec(value);
    if (!match) return false;
    const [, , kind, rawId, device] = match;
    if (kind === 'plugins' && device) return false;
    const decoded = safeDecode(rawId);
    if (/[?#&=/\\\s]/.test(decoded)) return false;
    if (storedSensitiveValue.test(rawId.normalize('NFKC')) || storedSensitiveValue.test(decoded.normalize('NFKC'))) return false;
    if (kind === 'plugins') return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(decoded);
    return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(decoded);
  }

  function isSensitiveForHistory(value) {
    if (typeof value !== 'string') return false;
    const check = value.normalize('NFKC');
    return unsafeText.test(check) || credentials.test(check) || secretLabel.test(check) || secretValue.test(check);
  }

  function sanitizeHistoryParams(params, { blocked = false, zh = false, fallbackTitle = 'Cindy', fallbackBody = null, safeUrl = null } = {}) {
    const safeParams = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    if (blocked) {
      return {
        title: fallbackTitle,
        body: fallbackBody || (zh ? '请求未通过校验，原始内容未保存。' : 'Blocked request; original content was not saved.'),
        group: 'Cindy',
        level: 'active',
        ...(safeUrl && isCindyAppUrl(safeUrl) ? { url: safeUrl } : {})
      };
    }
    const redacted = zh ? '[包含敏感内容，已脱敏]' : '[Sensitive content redacted]';
    const cleanText = (val, fallback = null) => {
      if (typeof val !== 'string' || !val.trim()) return fallback;
      return isSensitiveForHistory(val) ? redacted : val;
    };
    const out = {
      title: typeof safeParams.title === 'string' && safeParams.title.trim() && !isSensitiveForHistory(safeParams.title)
        ? safeParams.title : fallbackTitle,
      group: typeof safeParams.group === 'string' && safeParams.group.trim() && !isSensitiveForHistory(safeParams.group)
        ? safeParams.group : 'Cindy',
      level: typeof safeParams.level === 'string' && validLevels.has(safeParams.level) ? safeParams.level : 'active'
    };
    if (typeof safeParams.subtitle === 'string' && safeParams.subtitle.trim() && !isSensitiveForHistory(safeParams.subtitle)) {
      out.subtitle = safeParams.subtitle;
    }
    const body = cleanText(safeParams.body, null);
    const markdown = cleanText(safeParams.markdown, null);
    if (body !== null) out.body = body;
    if (markdown !== null) out.markdown = markdown;
    if (body === null && markdown === null && fallbackBody) out.body = fallbackBody;
    const urlCandidate = safeUrl ?? safeParams.url;
    if (isCindyAppUrl(urlCandidate)) out.url = urlCandidate;
    for (const key of ['badge', 'volume', 'call', 'action', 'isArchive', 'ttl', 'icon', 'image']) {
      if (safeParams[key] !== undefined) out[key] = safeParams[key];
    }
    for (const key of ['sound', 'id', 'copy']) {
      if (typeof safeParams[key] === 'string' && safeParams[key].trim() && !isSensitiveForHistory(safeParams[key])) {
        out[key] = safeParams[key];
      }
    }
    return out;
  }

  function enqueueHistoryWrite(task) {
    const next = writeChain.then(task, task);
    writeChain = next.catch(() => {});
    return next;
  }

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'h-' + Date.now() + '-' + (++idSeq) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function clipText(value) {
    if (typeof value !== 'string') return null;
    const chars = [...value];
    return chars.length <= MAX_TEXT ? value : chars.slice(0, MAX_TEXT - 1).join('') + '…';
  }

  function clipString(value, maxLen) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const chars = [...trimmed];
    return chars.length <= maxLen ? trimmed : chars.slice(0, maxLen - 1).join('') + '…';
  }

  function isSensitiveFragment(hash) {
    if (!hash) return false;
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!raw) return false;
    const rawNorm = raw.normalize('NFKC');
    const decodedNorm = safeDecode(raw).normalize('NFKC');
    return storedSensitiveValue.test(rawNorm) || storedSensitiveValue.test(decodedNorm) ||
      sensitiveQueryParam.test(rawNorm) || sensitiveQueryParam.test(decodedNorm);
  }

  function hasEncodedSensitivePath(pathname) {
    if (!pathname) return false;
    const decoded = safeDecode(pathname);
    const decodedNorm = decoded.normalize('NFKC');
    if (storedSensitiveValue.test(decodedNorm)) return true;
    const delim = decoded.search(/[?#]/);
    if (delim < 0) return false;
    const suffix = decoded.slice(delim + 1).normalize('NFKC');
    return sensitiveQueryParam.test(suffix) || storedSensitiveValue.test(suffix);
  }

  function sanitizeQueryStringFallback(qs) {
    return qs.split('&').map((part) => {
      const eq = part.indexOf('=');
      if (eq < 0) {
        const dec = safeDecode(part).normalize('NFKC');
        return (sensitiveQueryParam.test(dec) || storedSensitiveValue.test(dec)) ? 'REDACTED' : part;
      }
      const k = part.slice(0, eq);
      const v = part.slice(eq + 1);
      const decK = safeDecode(k).normalize('NFKC');
      const decV = safeDecode(v).normalize('NFKC');
      if (sensitiveQueryParam.test(k) || sensitiveQueryParam.test(decK) ||
          storedSensitiveValue.test(v) || storedSensitiveValue.test(decV)) {
        return k + '=REDACTED';
      }
      return part;
    }).join('&');
  }

  function sanitizeUrlForStore(url) {
    const raw = clipString(url, MAX_URL);
    if (!raw) return null;
    if (isCindyAppUrl(raw)) return raw;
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
        if (sensitiveQueryParam.test(k) || sensitiveQueryParam.test(decK) ||
            storedSensitiveValue.test(v) || storedSensitiveValue.test(decV)) {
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
      if (storedSensitiveValue.test(out.normalize('NFKC')) || storedSensitiveValue.test(finalDecoded)) {
        return '[REDACTED_URL]';
      }
      return clipString(out, MAX_URL);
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
      return storedSensitiveValue.test(scrubbed.normalize('NFKC')) || storedSensitiveValue.test(decoded)
        ? '[REDACTED_URL]'
        : clipString(scrubbed, MAX_URL);
    }
  }

  function sanitizeTextForStore(value, maxLen, trim = false) {
    const clipped = trim ? clipString(value, maxLen) : clipText(value);
    if (clipped === null) return null;
    const scrubbed = clipped.replace(inlineUrlRe, (match) => {
      const trailing = match.match(/[.,;:!?]+$/)?.[0] || '';
      const core = trailing ? match.slice(0, -trailing.length) : match;
      return (sanitizeUrlForStore(core) || '[REDACTED_URL]') + trailing;
    });
    const norm = scrubbed.normalize('NFKC');
    const decoded = safeDecode(scrubbed).normalize('NFKC');
    if (storedSensitiveValue.test(norm) || storedSensitiveValue.test(decoded)) return '[REDACTED]';
    return trim ? clipString(scrubbed, maxLen) : clipText(scrubbed);
  }

  function sanitizeStoredMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
    const clean = {};
    for (const [k, v] of Object.entries(meta)) {
      if (k.startsWith('_') || sensitiveKeyName.test(k) || !allowedMetaKeys.has(k)) continue;
      if (v === undefined || v === null) continue;
      if (numberMetaKeys.has(k)) {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
        continue;
      }
      if (boolMetaKeys.has(k)) {
        if (typeof v === 'boolean') clean[k] = v;
        continue;
      }
      if (typeof v !== 'string') continue;
      if (k === 'soundUrl') {
        const u = sanitizeUrlForStore(v);
        if (u) clean[k] = u;
      } else if (k === 'copy') {
        const c = sanitizeTextForStore(v, MAX_COPY, true);
        if (c) clean[k] = c;
      } else {
        const max = k === 'action' ? 32 : MAX_SHORT;
        const s = sanitizeTextForStore(v, max, true);
        if (s) clean[k] = s;
      }
    }
    return clean;
  }

  function sanitizeStoredRecord(rec, seq) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return {};
    return {
      id: clipString(rec.id, MAX_SHORT) || '',
      createdAt: Number.isFinite(rec.createdAt) ? rec.createdAt : 0,
      seq,
      latencyMs: Number.isFinite(rec.latencyMs) ? Math.max(0, Math.round(rec.latencyMs)) : null,
      source: clipString(rec.source, 32) || 'manual',
      alertKind: clipString(rec.alertKind, 32),
      status: clipString(rec.status, 32) || 'unknown',
      httpStatus: Number.isInteger(rec.httpStatus) ? rec.httpStatus : null,
      barkCode: Number.isInteger(rec.barkCode) ? rec.barkCode : null,
      errorCode: clipString(rec.errorCode, MAX_SHORT),
      errorReason: clipString(rec.errorReason, MAX_SHORT),
      errorMessage: sanitizeTextForStore(rec.errorMessage, MAX_TITLE, true),
      skipReason: clipString(rec.skipReason, MAX_SHORT),
      skipDetail: sanitizeTextForStore(rec.skipDetail, MAX_TITLE, true),
      title: sanitizeTextForStore(rec.title, MAX_TITLE, true) || 'Cindy',
      subtitle: sanitizeTextForStore(rec.subtitle, MAX_TITLE, true),
      body: sanitizeTextForStore(rec.body, MAX_TEXT, false),
      markdown: sanitizeTextForStore(rec.markdown, MAX_TEXT, false),
      group: sanitizeTextForStore(rec.group, MAX_SHORT, true) || 'Cindy',
      level: typeof rec.level === 'string' && validLevels.has(rec.level) ? rec.level : 'active',
      url: sanitizeUrlForStore(rec.url),
      sessionId: clipString(rec.sessionId, MAX_SHORT),
      sessionTitle: clipString(rec.sessionTitle, MAX_TITLE),
      projectName: clipString(rec.projectName, MAX_SHORT),
      workdir: clipString(rec.workdir, MAX_URL),
      summaryMode: clipString(rec.summaryMode, 32),
      summaryFallbackReason: clipString(rec.summaryFallbackReason, 32),
      delayMs: Number.isFinite(rec.delayMs) ? rec.delayMs : null,
      meta: sanitizeStoredMeta(rec.meta)
    };
  }

  function projectNameFromDir(dir) {
    if (typeof dir !== 'string') return null;
    const cleaned = dir.trim().replace(/[\\/]+$/, '');
    if (!cleaned) return null;
    const parts = cleaned.split(/[\\/]/).filter(Boolean);
    return parts.length ? clipString(parts[parts.length - 1], MAX_SHORT) : null;
  }

  function openHistoryDb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (historyDbPromise) return historyDbPromise;
    historyDbPromise = new Promise((resolve, reject) => {
      let settled = false;
      let req;
      try {
        req = indexedDB.open(HISTORY_DB, HISTORY_VERSION);
      } catch (err) {
        settled = true;
        historyDbPromise = null;
        return reject(err);
      }
      req.onupgradeneeded = (event) => {
        const db = req.result;
        let store;
        if (!db.objectStoreNames.contains(HISTORY_STORE)) {
          store = db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
        } else {
          store = req.transaction.objectStore(HISTORY_STORE);
        }
        if (!store.indexNames.contains('by_createdAt')) {
          store.createIndex('by_createdAt', 'createdAt');
        }
        if (!store.indexNames.contains('by_order')) {
          store.createIndex('by_order', ['createdAt', 'seq']);
        }
        let metaStore;
        if (!db.objectStoreNames.contains(HISTORY_META_STORE)) {
          metaStore = db.createObjectStore(HISTORY_META_STORE, { keyPath: 'key' });
        } else {
          metaStore = req.transaction.objectStore(HISTORY_META_STORE);
        }
        if (event && event.oldVersion > 0 && event.oldVersion < HISTORY_VERSION) {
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
            const excess = Math.max(0, items.length - HISTORY_MAX);
            for (let i = 0; i < excess; i++) {
              if (typeof items[i]?.id === 'string') store.delete(items[i].id);
            }
            let maxSeq = excess;
            for (let i = excess; i < items.length; i++) {
              const item = items[i];
              const seq = ++maxSeq;
              const clean = sanitizeStoredRecord(item, seq);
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
        db.onversionchange = () => { db.close(); historyDbPromise = null; };
        db.onclose = () => { historyDbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        if (settled) return;
        settled = true;
        historyDbPromise = null;
        reject(req.error || new Error('IndexedDB open failed'));
      };
      req.onblocked = () => {
        if (settled) return;
        settled = true;
        historyDbPromise = null;
        resolve(null);
      };
    });
    return historyDbPromise;
  }

  function notifyChannel(payload) {
    try {
      if (typeof channel?.postMessage === 'function') channel.postMessage(payload);
    } catch { /* Ignore closed channel. */ }
  }

  function writeHistory(record) {
    if (!record || typeof record.id !== 'string') return Promise.resolve();
    return enqueueHistoryWrite(() => openHistoryDb().then((db) => {
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const hasMeta = db.objectStoreNames && typeof db.objectStoreNames.contains === 'function'
            && db.objectStoreNames.contains(HISTORY_META_STORE);
          const tx = db.transaction(hasMeta ? [HISTORY_STORE, HISTORY_META_STORE] : HISTORY_STORE, 'readwrite');
          const store = tx.objectStore(HISTORY_STORE);
          let persistedRecord = record;
          tx.oncomplete = () => {
            notifyChannel({ type: 'history-updated', record: persistedRecord });
            resolve();
          };
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
          const commitWithSeq = (seq) => {
            persistedRecord = { ...record, seq };
            store.put(persistedRecord);
            const countReq = store.count();
            countReq.onsuccess = () => {
              let excess = countReq.result - HISTORY_MAX;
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
          };
          if (hasMeta) {
            const metaStore = tx.objectStore(HISTORY_META_STORE);
            const seqReq = metaStore.get('seq');
            seqReq.onsuccess = () => {
              const prev = Number.isFinite(seqReq.result?.value) ? seqReq.result.value : 0;
              const next = Math.max(prev, recordSeq) + 1;
              recordSeq = next;
              metaStore.put({ key: 'seq', value: next });
              commitWithSeq(next);
            };
          } else {
            commitWithSeq(++recordSeq);
          }
        } catch { resolve(); }
      });
    }).catch(() => {}));
  }

  function patchHistoryContext(id, meta) {
    if (!id || !meta) return Promise.resolve();
    const patch = {};
    const title = clipString(meta.sessionTitle, MAX_TITLE);
    const project = clipString(meta.projectName, MAX_SHORT);
    const dir = clipString(meta.workdir, MAX_URL);
    if (title) patch.sessionTitle = title;
    if (project) patch.projectName = project;
    if (dir) patch.workdir = dir;
    if (!Object.keys(patch).length) return Promise.resolve();
    return enqueueHistoryWrite(() => openHistoryDb().then((db) => {
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(HISTORY_STORE, 'readwrite');
          const store = tx.objectStore(HISTORY_STORE);
          let applied = false;
          const getReq = store.get(id);
          getReq.onsuccess = () => {
            const existing = getReq.result;
            if (!existing) return;
            const updated = {
              ...existing,
              sessionTitle: existing.sessionTitle || patch.sessionTitle || null,
              projectName: existing.projectName || patch.projectName || null,
              workdir: existing.workdir || patch.workdir || null
            };
            store.put(updated);
            applied = true;
          };
          tx.oncomplete = () => {
            if (applied) notifyChannel({ type: 'history-updated', id, patch });
            resolve();
          };
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch { resolve(); }
      });
    }).catch(() => {}));
  }

  // Local-only session metadata cache (never forwarded to Bark or worker).
  const sessionMetaCache = new Map();
  let inflightSessions = null;
  let historyUnsupported = false;
  let hostBackoffMs = 0;
  let hostRetryAfter = 0;

  function touchSessionMeta(id) {
    const cached = sessionMetaCache.get(id);
    if (!cached) return null;
    sessionMetaCache.delete(id);
    sessionMetaCache.set(id, cached);
    return cached;
  }

  function cacheSessionMeta(id, partial) {
    if (!validSession(id) || !partial) return null;
    const prev = sessionMetaCache.get(id) || {};
    const workdir = clipString(partial.workdir, MAX_URL) || prev.workdir || null;
    const projectName = clipString(partial.projectName, MAX_SHORT) || projectNameFromDir(workdir) || prev.projectName || null;
    const sessionTitle = clipString(partial.sessionTitle, MAX_TITLE) || prev.sessionTitle || null;
    const entry = {
      sessionTitle,
      projectName,
      workdir,
      fetchedAt: partial.fetchedAt ?? prev.fetchedAt ?? 0,
      hasHostData: Boolean(partial.hasHostData || prev.hasHostData)
    };
    sessionMetaCache.delete(id);
    if (sessionMetaCache.size >= SESSION_CACHE_MAX) {
      sessionMetaCache.delete(sessionMetaCache.keys().next().value);
    }
    sessionMetaCache.set(id, entry);
    return entry;
  }

  function extractSessionList(raw) {
    if (!raw || typeof raw !== 'object') return [];
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.devices)) {
      const merged = [];
      for (const dev of raw.devices) {
        if (Array.isArray(dev?.sessions)) merged.push(...dev.sessions);
      }
      return merged;
    }
    return [];
  }

  function hostErrorText(obj) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    const parts = [obj.errorCode, obj.code, obj.message];
    if (Array.isArray(obj.content)) {
      for (const item of obj.content) {
        if (typeof item?.text === 'string') parts.push(item.text);
      }
    }
    return parts.filter(Boolean).join(' ');
  }

  function recordTransientHostFailure() {
    hostBackoffMs = hostBackoffMs ? Math.min(hostBackoffMs * 2, HOST_RETRY_MAX_MS) : HOST_RETRY_BASE_MS;
    hostRetryAfter = Date.now() + hostBackoffMs;
  }

  async function refreshSessionMeta() {
    if (historyUnsupported || typeof cindy?.host?.call !== 'function') return false;
    if (hostRetryAfter && Date.now() < hostRetryAfter) return false;
    if (inflightSessions) return inflightSessions;
    inflightSessions = (async () => {
      try {
        const res = await cindy.host.call('cindy_helper', 'list_sessions', {
          device: 'local',
          time_field: 'activity',
          limit: 100,
          include_deleted: false,
          order: 'desc'
        });
        if (!res || res.isError || res.ok === false) {
          if (permanentHostError.test(hostErrorText(res))) historyUnsupported = true;
          else recordTransientHostFailure();
          return false;
        }
        const text = res.content?.find((item) => item?.type === 'text')?.text;
        if (!text) {
          recordTransientHostFailure();
          return false;
        }
        const parsed = JSON.parse(text);
        const sessions = extractSessionList(parsed);
        const now = Date.now();
        hostBackoffMs = 0;
        hostRetryAfter = 0;
        for (const item of sessions) {
          const sid = item?.id ?? item?.sessionId ?? item?.session_id;
          if (!validSession(sid)) continue;
          const dir = item.workingDir ?? item.workdir ?? null;
          cacheSessionMeta(sid, {
            sessionTitle: typeof item.title === 'string' ? item.title : null,
            workdir: typeof dir === 'string' ? dir : null,
            projectName: projectNameFromDir(dir),
            fetchedAt: now,
            hasHostData: true
          });
        }
        return true;
      } catch (err) {
        if (permanentHostError.test(hostErrorText(err))) historyUnsupported = true;
        else recordTransientHostFailure();
        return false;
      } finally {
        inflightSessions = null;
      }
    })();
    return inflightSessions;
  }

  async function resolveSessionMeta(id) {
    if (!validSession(id)) return null;
    const now = Date.now();
    const cached = sessionMetaCache.get(id);
    if (cached && cached.hasHostData && now - cached.fetchedAt < SESSION_META_TTL) {
      return touchSessionMeta(id);
    }
    if (cached && cached.fetchedAt && now - cached.fetchedAt < SESSION_MISS_TTL) {
      return touchSessionMeta(id);
    }
    await refreshSessionMeta();
    const updated = touchSessionMeta(id);
    if (updated?.hasHostData) return updated;
    return cacheSessionMeta(id, { fetchedAt: Date.now() });
  }

  function buildMetaFields(params, extra) {
    const meta = {};
    if (params && typeof params === 'object') {
      for (const key of numberMetaKeys) {
        if (typeof params[key] === 'number' && Number.isFinite(params[key])) meta[key] = params[key];
      }
      const sound = sanitizeTextForStore(params.sound, MAX_SHORT, true);
      if (sound) meta.sound = sound;
      const soundUrl = sanitizeUrlForStore(params.soundUrl);
      if (soundUrl) meta.soundUrl = soundUrl;
      const action = clipString(params.action, 32);
      if (action) meta.action = action;
      const copy = sanitizeTextForStore(params.copy, MAX_COPY, true);
      if (copy) meta.copy = copy;
      const notifyId = sanitizeTextForStore(params.id, MAX_SHORT, true);
      if (notifyId) meta.notifyId = notifyId;
      if (params.icon !== undefined) meta.hasCustomIcon = true;
      if (params.image !== undefined) meta.hasImage = true;
    }
    if (extra && typeof extra === 'object') {
      for (const [k, v] of Object.entries(extra)) {
        if (boolMetaKeys.has(k) && typeof v === 'boolean') meta[k] = v;
      }
    }
    return meta;
  }

  function buildHistoryRecord({
    params, status, latencyMs, httpStatus, barkCode, errorCode, errorReason, errorMessage,
    skipReason, skipDetail, source, alertKind, sessionId, summaryMode, summaryFallbackReason, delayMs, extraMeta
  }) {
    const cached = sessionId ? touchSessionMeta(sessionId) : null;
    const safeParams = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    return {
      id: makeId(),
      createdAt: Date.now(),
      seq: 0,
      latencyMs: Number.isFinite(latencyMs) ? Math.max(0, Math.round(latencyMs)) : null,
      source: clipString(source, 32) || 'manual',
      alertKind: clipString(alertKind, 32),
      status: clipString(status, 32) || 'unknown',
      httpStatus: Number.isInteger(httpStatus) ? httpStatus : null,
      barkCode: Number.isInteger(barkCode) ? barkCode : null,
      errorCode: clipString(errorCode, MAX_SHORT),
      errorReason: clipString(errorReason, MAX_SHORT),
      errorMessage: sanitizeTextForStore(errorMessage, MAX_TITLE, true),
      skipReason: clipString(skipReason, MAX_SHORT),
      skipDetail: sanitizeTextForStore(skipDetail, MAX_TITLE, true),
      title: sanitizeTextForStore(safeParams.title, MAX_TITLE, true) || 'Cindy',
      subtitle: sanitizeTextForStore(safeParams.subtitle, MAX_TITLE, true),
      body: sanitizeTextForStore(safeParams.body, MAX_TEXT, false),
      markdown: sanitizeTextForStore(safeParams.markdown, MAX_TEXT, false),
      group: sanitizeTextForStore(safeParams.group, MAX_SHORT, true) || 'Cindy',
      level: typeof safeParams.level === 'string' && validLevels.has(safeParams.level) ? safeParams.level : 'active',
      url: sanitizeUrlForStore(safeParams.url),
      sessionId: clipString(sessionId, MAX_SHORT),
      sessionTitle: clipString(cached?.sessionTitle, MAX_TITLE),
      projectName: clipString(cached?.projectName, MAX_SHORT),
      workdir: clipString(cached?.workdir, MAX_URL),
      summaryMode: clipString(summaryMode, 32),
      summaryFallbackReason: clipString(summaryFallbackReason, 32),
      delayMs: Number.isFinite(delayMs) ? delayMs : null,
      meta: buildMetaFields(safeParams, extraMeta)
    };
  }

  function recordAndEnrich(fields, metaPromise) {
    const rec = buildHistoryRecord(fields);
    const writePromise = writeHistory(rec);
    if (fields.sessionId && metaPromise) {
      Promise.all([writePromise, metaPromise]).then(([, meta]) => {
        if (!meta) return;
        const needsTitle = !rec.sessionTitle && meta.sessionTitle;
        const needsProject = !rec.projectName && meta.projectName;
        const needsDir = !rec.workdir && meta.workdir;
        if (needsTitle || needsProject || needsDir) {
          void patchHistoryContext(rec.id, meta);
        }
      }).catch(() => {});
    }
    return writePromise;
  }

  async function readAppScheme(configPromise = null) {
    if (typeof fetch !== 'function') {
      return { scheme: appScheme, known: appSchemeLoaded };
    }
    const startRev = appSchemeRevision;
    try {
      const config = await (configPromise ?? readKvConfig());
      if (config && typeof config === 'object' && !Array.isArray(config)) {
        if (startRev === appSchemeRevision) {
          appScheme = normalizeAppScheme(config.appScheme);
          appSchemeLoaded = true;
        }
        return { scheme: appScheme, known: true };
      }
    } catch { /* Fall back to cached or default cindycn scheme. */ }
    return { scheme: appScheme, known: appSchemeLoaded };
  }

  async function appContext(configPromise = null) {
    let context;
    const [schemeInfo] = await Promise.all([
      readAppScheme(configPromise),
      (async () => {
        try {
          const response = await cindy.request({ kind: 'app-context' });
          if (response?.ok) context = response.context;
        } catch { /* Fall back to English locale. */ }
      })()
    ]);
    const appUrl = schemeInfo.scheme + '://';
    return {
      zh: (context?.uiLocale ?? context?.locale) === 'zh-CN',
      appScheme: schemeInfo.scheme,
      appUrl,
      settingsUrl: schemeInfo.known ? appUrl + 'plugins/bark-push' : null
    };
  }

  function validSession(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id);
  }

  function sessionLink(appUrl, id, device = '') {
    if (!validSession(id)) return appUrl;
    return appUrl + 'session/' + encodeURIComponent(id).replaceAll('.', '%2E') +
      (device ? '?device=' + device : '');
  }

  // Proactive alerts may point only to a Cindy session. Rebuild the route using
  // the user's app preference, without forwarding arbitrary URLs or parameters.
  function alertTarget(url) {
    if (typeof url !== 'string') return null;
    const match = /^([a-zA-Z]+):\/\/session\/([^/?#]{1,384})(?:\?device=([a-fA-F0-9]{64}))?$/.exec(url);
    if (!match) return null;
    const scheme = match[1].toLowerCase();
    if (scheme !== 'cindy' && scheme !== 'cindycn') return null;
    let id;
    try { id = decodeURIComponent(match[2]); } catch { return null; }
    if (!validSession(id) || storedSensitiveValue.test(id)) return null;
    return { id, device: match[3] || '' };
  }

  function isCindyHomeUrl(url) {
    return typeof url === 'string' && /^cindy(?:cn)?:\/\/\/?$/i.test(url);
  }

  function isCindySchemeUrl(url) {
    return typeof url === 'string' && /^cindy(?:cn)?:\/\//i.test(url);
  }

  function hasValidCindySessionPath(url) {
    if (typeof url !== 'string') return false;
    const match = /^cindy(?:cn)?:\/\/session\/([^/?#]{1,384})(?:[?#]|$)/.exec(url);
    if (!match) return false;
    let id;
    try { id = decodeURIComponent(match[1]); } catch { return false; }
    return validSession(id);
  }

  function normalizeManualUrl(url, appUrl) {
    if (typeof url !== 'string') return url;
    const target = alertTarget(url);
    if (target) return sessionLink(appUrl, target.id, target.device);
    if (isCindyHomeUrl(url)) return appUrl;
    if (isCindySchemeUrl(url)) return url.replace(/^cindy(?:cn)?:\/\//i, appUrl);
    return url;
  }

  function chatNavigation(params) {
    if (typeof params !== 'object' || !params || Array.isArray(params)) return null;
    if (Object.hasOwn(params, 'url')) {
      if (typeof params.url === 'string') {
        if (hasValidCindySessionPath(params.url)) return 'session';
        if (/^cindy(?:cn)?:\/\/$/.test(params.url)) return 'app';
      }
      return 'custom';
    }
    if (Object.hasOwn(params, 'action')) return 'bark_action';
    return null;
  }

  function chatParams(args, { zh, appUrl }) {
    if (typeof args !== 'object' || !args || Array.isArray(args)) return args;
    // Session context is supplied by Cindy. Never forward the snapshot or
    // workdir to the worker, even when the caller supplies a custom URL.
    const { session_context: session, ...params } = args;
    if (session && validSession(session.session_id) && typeof session.workdir === 'string' && session.workdir.trim()) {
      cacheSessionMeta(session.session_id, { workdir: session.workdir });
    }
    if (!Object.hasOwn(params, 'body') && !Object.hasOwn(params, 'markdown')) {
      params.body = zh ? '你有一条来自 Cindy 的新通知。' : 'You have a new notification from Cindy.';
    }
    // Rewrite explicit Cindy links (cindy:// or cindycn://) to the configured
    // iOS app scheme. Bark gives url precedence over action, so leave explicit
    // actions alone when no url is provided.
    if (Object.hasOwn(params, 'url')) {
      params.url = normalizeManualUrl(params.url, appUrl);
    } else if (!Object.hasOwn(params, 'action')) {
      params.url = sessionLink(appUrl, session?.session_id);
    }
    return params;
  }

  const messages = {
    TOKEN_REQUIRED: [
      'Save the device key from Bark in the plugin settings. Paste the key alone.',
      '请在插件设置里保存 Bark 设备密钥，只填密钥本身。'
    ],
    TOKEN_REJECTED: [
      'Open Bark on the iPhone, check the api.day.app device key and save it again.',
      '设备密钥不可用。请在 iPhone 上打开 Bark，核对 api.day.app 的设备密钥并重新保存。'
    ],
    BARK_REJECTED: [
      'Bark rejected the request. Check the device key and notification fields.',
      'Bark 拒绝了请求，请检查设备密钥和推送参数。'
    ],
    INVALID_FIELD: [
      'Check the indicated field against the tool schema. Use either body or markdown.',
      '请按工具参数说明检查该字段。正文和 markdown 只能选一项。'
    ],
    OUTCOME_UNKNOWN: [
      'Delivery is uncertain. Check your iPhone before resending.',
      '暂时无法确认发送结果，请先查看 iPhone，避免重复推送。'
    ]
  };

  async function deliver(args, zh, callId, meta = {}) {
    const startedAt = Date.now();
    const sessionId = validSession(meta.sessionId) ? meta.sessionId : null;
    const metaPromise = sessionId ? resolveSessionMeta(sessionId) : null;
    let result;
    try {
      const rpc = await cindy.node.request({
        method: 'bark/push',
        params: args,
        timeoutMs: 20000,
        ...(callId ? { callId, cancelWithCall: true } : {})
      });
      if (rpc.ok) result = rpc.result;
      else if (rpc.errorCode === 'PERMISSION_DENIED') result = { errorCode: 'TOKEN_REQUIRED' };
    } catch {
      // A lost RPC response cannot establish whether Bark received the POST.
    }
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (result?.ok && result.code === 200) {
      await recordAndEnrich({
        params: args,
        status: 'delivered',
        latencyMs,
        httpStatus: result.status,
        barkCode: result.code,
        source: meta.source || 'manual',
        alertKind: meta.alertKind ?? null,
        sessionId,
        summaryMode: meta.summaryMode ?? 'explicit',
        summaryFallbackReason: meta.summaryFallbackReason ?? null,
        delayMs: meta.delayMs ?? null,
        extraMeta: meta.extraMeta
      }, metaPromise);
      return {
        ok: true,
        result: {
          accepted: true,
          status: result.status,
          code: result.code,
          ...(meta.navigation ? { navigation: meta.navigation } : {}),
          ...(meta.appScheme ? { appScheme: meta.appScheme } : {})
        }
      };
    }
    const errorCode = Object.hasOwn(messages, result?.errorCode) ? result.errorCode : 'OUTCOME_UNKNOWN';
    let message = messages[errorCode][zh ? 1 : 0];
    if (errorCode === 'INVALID_FIELD') message = result.field + ' · ' + message;
    if (result?.status) message += ' (HTTP ' + result.status + (result.code ? ', Bark ' + result.code : '') + ')';
    else if (result?.reason) message += ' (' + result.reason + ')';
    const source = meta.source || 'manual';
    const blocked = errorCode === 'INVALID_FIELD' || errorCode === 'TOKEN_REQUIRED';
    const fallbackTitle = source === 'manual'
      ? (errorCode === 'INVALID_FIELD' ? (zh ? 'Cindy · 请求被拦截' : 'Cindy · Blocked request') : 'Cindy')
      : (typeof args?.title === 'string' && args.title.trim() ? args.title : 'Cindy');
    const fallbackBody = errorCode === 'INVALID_FIELD'
      ? (zh ? '请求参数未通过校验，原始内容未保存。' : 'Request failed validation; original content was not saved.')
      : (errorCode === 'TOKEN_REQUIRED'
        ? (zh ? '未配置 Bark 设备密钥，原始内容未保存。' : 'Bark device key not configured; original content was not saved.')
        : null);
    const sanitizedParams = sanitizeHistoryParams(args, {
      blocked,
      zh,
      fallbackTitle,
      fallbackBody,
      safeUrl: isCindyAppUrl(args?.url) ? args.url : null
    });
    await recordAndEnrich({
      params: sanitizedParams,
      status: errorCode === 'OUTCOME_UNKNOWN' ? 'unknown' : 'failed',
      latencyMs: errorCode === 'INVALID_FIELD' ? 0 : latencyMs,
      httpStatus: result?.status ?? null,
      barkCode: result?.code ?? null,
      errorCode,
      errorReason: errorCode === 'INVALID_FIELD' ? (result?.field ?? null) : (result?.reason ?? null),
      errorMessage: message,
      source,
      alertKind: meta.alertKind ?? null,
      sessionId,
      summaryMode: blocked ? null : (meta.summaryMode ?? 'explicit'),
      summaryFallbackReason: blocked ? null : (meta.summaryFallbackReason ?? null),
      delayMs: meta.delayMs ?? null,
      extraMeta: meta.extraMeta
    }, metaPromise);
    return { ok: false, errorCode, message };
  }

  // Fallback copy when the current reply has no suitable summary.
  const waiting = {
    permission: ['Approval needed', 'An action needs your permission.', '等待授权', '有一项操作需要你批准。'],
    plan_review: ['Review a plan', 'The plan is ready for your review.', '计划确认', '执行计划已准备好，请确认。'],
    ask_user_question: ['Reply needed', 'Cindy has a question for you.', '等待回答', 'Cindy 有一个问题需要你回答。'],
    plugin_setup: ['Plugin setup', 'Finish setting up a plugin to continue.', '插件配置', '请完成插件配置以继续任务。'],
    input_handoff: ['Your input needed', 'Return to Cindy to take over.', '人工接管', '请返回 Cindy 完成人工操作。']
  };
  const notifications = {
    ...waiting,
    error: ['Task error', 'A task needs your attention.', '任务异常', '一项任务运行出错，请查看。'],
    completed: ['Task complete', 'This turn has finished.', '任务完成', '本轮任务已完成。']
  };

  let summaryRevision = 0;
  async function ensureRecordSkipped() {
    if (recordSkippedLoaded) return recordSkipped;
    if (typeof fetch !== 'function') return recordSkipped;
    if (!recordSkippedPromise) {
      const histRev = historyConfigRevision;
      recordSkippedPromise = (async () => {
        try {
          const config = await readKvConfig();
          if (config && typeof config === 'object' && !Array.isArray(config) && histRev === historyConfigRevision) {
            recordSkipped = config.history?.recordSkipped === true;
            recordSkippedLoaded = true;
          }
        } catch { /* Keep current value until /kv is readable. */ }
        finally { recordSkippedPromise = null; }
        return recordSkipped;
      })();
    }
    return recordSkippedPromise;
  }

  function wasCancelledSince(rev, kind) {
    if (globalCancelRevision > rev) return true;
    return (kindCancelRevision.get(kind) ?? 0) > rev;
  }

  // The host exposes a saved flag here. The device key stays with the worker.
  async function alertSettings(kind, configPromise = null) {
    const startRev = alertConfigRevision;
    const revision = summaryRevision;
    const histRev = historyConfigRevision;
    try {
      const config = await (configPromise ?? readKvConfig());
      if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
      if (histRev === historyConfigRevision) {
        recordSkipped = config.history?.recordSkipped === true;
        recordSkippedLoaded = true;
      }
      const { alerts = {} } = config;
      if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) return null;
      const includeSummary = revision === summaryRevision &&
        (!Object.hasOwn(alerts, 'includeSummary') || alerts.includeSummary === true);
      if (wasCancelledSince(startRev, kind)) {
        return { skip: 'disabled', recordSkipped, includeSummary, startRev, revision: alertConfigRevision };
      }
      const enabled = Object.hasOwn(alerts, kind) ? alerts[kind] : kind !== 'completed';
      if (enabled !== true) return { skip: 'disabled', recordSkipped, includeSummary, startRev, revision: alertConfigRevision };
      const keys = await fetch('/secrets');
      if (!keys.ok) return null;
      const saved = (await keys.json()).some(item => item.key === 'bark_token' && item.saved === true);
      const finalIncludeSummary = revision === summaryRevision &&
        (!Object.hasOwn(alerts, 'includeSummary') || alerts.includeSummary === true);
      if ((kindCancelRevision.get(kind) ?? 0) > startRev) {
        return { skip: 'disabled', recordSkipped, includeSummary: finalIncludeSummary, startRev, revision: alertConfigRevision };
      }
      if (!saved) {
        return { skip: 'not_configured', recordSkipped, includeSummary: finalIncludeSummary, startRev, revision: alertConfigRevision };
      }
      if (globalCancelRevision > startRev) {
        return { skip: 'disabled', recordSkipped, includeSummary: finalIncludeSummary, startRev, revision: alertConfigRevision };
      }
      const seconds = [0, 15, 30, 60, 180].includes(alerts.delaySeconds) ? alerts.delaySeconds : 15;
      const riskTimeSensitive = (kindCancelRevision.get('riskTimeSensitive') ?? 0) <= startRev &&
        (!Object.hasOwn(alerts, 'riskTimeSensitive') || alerts.riskTimeSensitive === true);
      return {
        delay: seconds * 1000,
        includeSummary: finalIncludeSummary,
        riskTimeSensitive,
        recordSkipped,
        startRev,
        revision: alertConfigRevision
      };
    } catch { return null; }
  }

  async function logSkipped({ source, alertKind, sessionId, title, body, level, url, skipReason, skipDetail, delayMs, skipConfigLoad = false }) {
    const enabled = skipConfigLoad ? recordSkipped : await ensureRecordSkipped();
    if (!enabled) return;
    const validId = validSession(sessionId) ? sessionId : null;
    const metaPromise = validId ? resolveSessionMeta(validId) : null;
    await recordAndEnrich({
      params: { title, body, ...(level ? { level } : {}), ...(url ? { url } : {}) },
      status: 'skipped',
      latencyMs: null,
      skipReason,
      skipDetail: skipDetail ?? null,
      source,
      alertKind,
      sessionId: validId,
      summaryMode: null,
      delayMs: Number.isFinite(delayMs) ? delayMs : null
    }, metaPromise);
  }

  const tasks = new Map();
  const maxAge = 60000;
  // Cindy can finish persisting the final reply just after the task-state event.
  const replyGrace = 500;

  // Take only visible assistant text. Never stringify an event, block or attachment.
  function replyText(content) {
    if (typeof content === 'string') {
      if (/^\s*[\[{]/.test(content)) {
        try { content = JSON.parse(content); }
        catch { return /^\s*(?:\{|\[\s*[\[{])/.test(content) ? '' : content; }
      } else return content;
    }
    if (Array.isArray(content)) return content
      .filter(block => block?.type === 'text' && typeof block.text === 'string')
      .map(block => block.text).join('\n');
    return (!content?.type || content.type === 'text') && typeof content?.text === 'string' ? content.text : '';
  }

  function shorten(text) {
    const chars = [...text];
    return chars.length <= 120 ? text : chars.slice(0, 119).join('').trimEnd() + '…';
  }

  // Filter before shortening, so truncating a credential cannot hide its format.
  const pathOrDomain = /[\/\\]|\b(?:[a-z\d-]+\.)+[a-z]{2,}\b/i;
  const commandOrLog = /^(?:[$%>]|\[|\{|\||Traceback\b|at \S+\s*\(|(?:DEBUG|INFO|WARN|ERROR)[: ]|(?:sudo|curl|git|npm|npx|ssh|bash|node|python3?|docker|kubectl)\s)/;
  function summarize(content) {
    const text = replyText(content);
    if (!text) return;
    if (/<\/?(?:think(?:ing)?|analysis|tool[_-]?use|system|private)\b/i.test(text)) return { filtered: true };
    const lines = [];
    let filtered = false;
    for (const raw of text.split(/\r?\n/, 64)) {
      if (raw.length > 4096 || /^\s*(?:\x60{3}|~~~)/.test(raw)) { filtered = true; break; }
      if (/^(?: {4}|\t)|^\s*(?:>|#{1,6}\s|\|)/.test(raw)) continue;
      const line = raw.trim().replace(/^(?:[-*+] |\d+[.)] )/, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*|__|~~/g, '').replace(/\x60(v?\d+(?:\.\d+)+)\x60/g, '$1').trim();
      if (!line || !/[\p{L}\p{N}]/u.test(line)) continue;
      const check = line.normalize('NFKC');
      if (unsafeText.test(check) || credentials.test(check) || secretLabel.test(check) || secretValue.test(check) ||
          pathOrDomain.test(check) || commandOrLog.test(check) || /[\x60<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(check)) {
        filtered = true;
        break;
      }
      lines.push(line);
      if (lines.length === 4) break;
    }
    if (!lines.length) return filtered ? { filtered: true } : undefined;
    const sentences = lines.flatMap(line => line.split(/(?<=[。！？?!])\s*|(?<=\.)\s+/u));
    const question = sentences.find(s => /[?？]/.test(s)) ??
      sentences.find(s => /请(?:确认|选择|提供|批准|授权|登录|完成)|\b(?:please|confirm|approve)\b/i.test(s));
    const issue = sentences.find(s => /失败|异常|出错|错误|无法|超时|中断|受阻|故障|\b(?:fail(?:s|ed|ure)?|error|unable|cannot|blocked|timed? out|unavailable)\b/i.test(s));
    return { lead: shorten(lines.join(' ')), question: question && shorten(question), issue: issue && shorten(issue), filtered };
  }

  function clearSummary(entry) {
    if (entry.expiry != null && typeof clearTimeout === 'function') clearTimeout(entry.expiry);
    entry.expiry = null;
    entry.reply = null;
  }

  async function onMessage(data) {
    const { sessionId: id, role, messageId, createdAt } = data ?? {};
    const entry = tasks.get(id);
    if (!entry || entry.cancelled || entry.finished) return;
    const at = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt);
    if (role === 'user') {
      if (Number.isFinite(at) && at < entry.since) return;
      entry.since = Number.isFinite(at) ? at : Date.now();
      clearSummary(entry);
      return;
    }
    if (role !== 'assistant' || typeof messageId !== 'string' || !messageId) return;
    if (!Number.isFinite(at) || at < entry.since || (entry.reply && at < entry.reply.at) ||
        at > Date.now() + replyGrace || Date.now() - at > maxAge) return;
    // Reserve the latest revision before the async reads. A later edit, reply
    // or settings change invalidates this object even if reads finish out of order.
    clearSummary(entry);
    const reply = { at };
    entry.reply = reply;
    if (entry.phase === 'running') entry.expiry = setTimeout(() => clearSummary(entry), maxAge);
    const options = await alertSettings('includeSummary');
    if (options?.includeSummary && tasks.get(id)?.reply === reply) reply.summary = summarize(data.content);
  }

  function summaryFor(entry) {
    const summary = entry.reply?.summary;
    if (entry.kind === 'completed') return summary?.lead;
    if (entry.kind === 'error') return summary?.issue;
    return summary?.question;
  }

  function cancel(entry, id, skipReason) {
    const wasWaiting = !entry.finished && !entry.cancelled && entry.phase === 'needs-interaction' && entry.waiting === true;
    const wasReadingInitial = !entry.finished && !entry.cancelled && entry.phase === 'needs-interaction' && entry.readingInitialSettings === true;
    const elapsedMs = (wasWaiting || wasReadingInitial) ? Math.max(0, Date.now() - entry.changed) : 0;
    const savedSummary = (wasWaiting || wasReadingInitial) && entry.includeSummary !== false ? summaryFor(entry) : null;
    if (entry.timer != null && typeof clearTimeout === 'function') clearTimeout(entry.timer);
    entry.timer = null;
    entry.waiting = false;
    clearSummary(entry);
    entry.cancelled = true;
    if (wasReadingInitial && skipReason && id && Object.hasOwn(notifications, entry.kind)) {
      entry.cancelledDuringRead = { reason: skipReason, elapsedMs, savedSummary };
      return;
    }
    if (wasWaiting && (recordSkipped || !recordSkippedLoaded) && skipReason && id && Object.hasOwn(notifications, entry.kind)) {
      const copy = notifications[entry.kind];
      const waitMs = entry.waitMs ?? 0;
      void ensureRecordSkipped().then(async (enabled) => {
        if (!enabled) return;
        const context = await appContext();
        const offset = context.zh ? 2 : 0;
        const sec = (elapsedMs / 1000).toFixed(1);
        const target = (waitMs / 1000).toFixed(0);
        const detail = waitMs > 0
          ? (context.zh ? `等待 ${target}s，第 ${sec}s 取消` : `Cancelled at ${sec}s / ${target}s`)
          : (context.zh ? `第 ${sec}s 取消` : `Cancelled at ${sec}s`);
        await logSkipped({
          source: 'auto',
          alertKind: entry.kind,
          sessionId: id,
          title: 'Cindy · ' + copy[offset],
          body: savedSummary || copy[offset + 1],
          url: sessionLink(context.appUrl, id),
          skipReason,
          skipDetail: detail,
          delayMs: waitMs,
          skipConfigLoad: true
        });
      });
    }
  }

  function forget(id, skipReason) {
    const entry = tasks.get(id);
    if (entry) cancel(entry, id, skipReason);
    tasks.delete(id);
  }

  async function notifyTask(id, entry, due) {
    entry.timer = null;
    const configPromise = readKvConfig();
    const [options, context] = await Promise.all([
      alertSettings(entry.kind, configPromise),
      appContext(configPromise)
    ]);
    // A reply, new turn or settings change may have arrived during either read.
    if (entry.cancelled) return;
    entry.waiting = false;
    const rawSummary = entry.reply?.summary;
    const summary = options?.includeSummary && summaryFor(entry);
    const fallbackReason = summary ? null
      : (!options?.includeSummary ? 'disabled' : (rawSummary?.filtered ? 'filtered' : 'empty'));
    entry.finished = true;
    clearSummary(entry);
    const offset = context.zh ? 2 : 0;
    const copy = notifications[entry.kind];
    const params = chatParams({
      title: 'Cindy · ' + copy[offset], body: summary || copy[offset + 1], session_context: { session_id: id }
    }, context);
    const stale = Date.now() - due > maxAge;
    if (!options || options.skip || stale) {
      const reason = stale ? 'stale' : (options?.skip ?? 'settings_unavailable');
      await logSkipped({
        source: 'auto',
        alertKind: entry.kind,
        sessionId: id,
        title: params.title,
        body: params.body,
        url: params.url,
        skipReason: reason,
        skipDetail: reason === 'disabled' ? 'alerts.' + entry.kind + ' === false' : reason,
        delayMs: entry.waitMs ?? 0,
        skipConfigLoad: reason === 'settings_unavailable' && !recordSkippedLoaded
      });
      return;
    }
    await deliver(params, context.zh, undefined, {
      source: 'auto',
      alertKind: entry.kind,
      sessionId: id,
      summaryMode: summary ? 'summary' : 'fallback',
      summaryFallbackReason: fallbackReason,
      delayMs: entry.waitMs ?? 0
    });
  }

  async function onTaskState(msg) {
    const { sessionId: id, state } = msg.data ?? {};
    if (!validSession(id) || !state) return;
    const a = state.activity;
    if (state.status === 'archived' || state.status === 'deleted' || a === null) return forget(id, 'cancelled_in_delay');
    if (!a) return;
    if ((a.sessionId && a.sessionId !== id) || (a.recordStatus && a.recordStatus !== 'active') ||
        (a.gracefulStopState && a.gracefulStopState !== 'none')) return forget(id, 'cancelled_in_delay');

    const previous = tasks.get(id);
    const now = Date.now();
    const changed = state.changedAtMs ?? msg.ts ?? now;
    if (!Number.isFinite(changed) || (previous && changed < previous.changed)) return;
    const phase = a.phase;
    const kind = phase === 'needs-interaction' ? a.interactionKind : phase;
    const turn = a.turnGeneration ?? a.startedAtMs;
    if (previous && previous.phase === phase && previous.kind === kind && previous.turn === turn) {
      if (phase === 'error' && a.attention !== true) cancel(previous, id);
      return;
    }
    // Only hand a reply from a running turn to its next notification. Never
    // reuse a prompt after resuming or moving to another interaction or turn.
    const sameRun = previous?.phase === 'running' && phase !== 'running' &&
      (previous.turn == null || turn == null || previous.turn === turn);
    const reply = sameRun && previous.reply && changed - previous.reply.at <= maxAge ? previous.reply : null;
    forget(id, 'cancelled_in_delay');
    if (phase !== 'running' && phase !== 'completed' && phase !== 'error' &&
        !(phase === 'needs-interaction' && typeof kind === 'string' && Object.hasOwn(waiting, kind))) return;
    if (phase === 'error' && a.attention !== true) return;
    // Unread snapshots on startup and group chat updates can also be completed.
    if (phase === 'completed' && !['running', 'needs-interaction'].includes(previous?.phase)) return;
    if (phase !== 'running' && (now - changed > maxAge ||
        (a.lastActivityAtMs > 0 && now - a.lastActivityAtMs > maxAge))) return;
    // Do not retain an unbounded history of closed tasks in the resident page.
    if (tasks.size >= 256) {
      const closed = [...tasks].find(([, task]) => task.phase === 'completed' || task.phase === 'error');
      forget(closed?.[0] ?? tasks.keys().next().value);
    }
    const since = sameRun ? previous.since : changed;
    const entry = {
      phase,
      kind,
      turn,
      changed,
      since,
      reply,
      waitMs: 0,
      readingInitialSettings: phase === 'needs-interaction',
      waiting: false,
      includeSummary: true,
      cancelledDuringRead: null
    };
    tasks.set(id, entry);
    if (phase === 'running') return;
    const options = await alertSettings(kind);
    entry.readingInitialSettings = false;
    if (!options || options.skip || entry.cancelled) {
      if (entry.cancelled && entry.cancelledDuringRead && options && Object.hasOwn(notifications, kind)) {
        const info = entry.cancelledDuringRead;
        entry.cancelledDuringRead = null;
        if (recordSkipped && (!options.skip || info.reason === 'disabled')) {
          const context = await appContext();
          const offset = context.zh ? 2 : 0;
          const copy = notifications[kind];
          const waitMs = options.delay ?? 0;
          const sec = (info.elapsedMs / 1000).toFixed(1);
          const target = (waitMs / 1000).toFixed(0);
          const detail = info.reason === 'disabled'
            ? 'alerts.' + kind + ' === false'
            : (waitMs > 0
              ? (context.zh ? `等待 ${target}s，第 ${sec}s 取消` : `Cancelled at ${sec}s / ${target}s`)
              : (context.zh ? `第 ${sec}s 取消` : `Cancelled at ${sec}s`));
          await logSkipped({
            source: 'auto',
            alertKind: kind,
            sessionId: id,
            title: 'Cindy · ' + copy[offset],
            body: (options.includeSummary ? info.savedSummary : null) || copy[offset + 1],
            url: sessionLink(context.appUrl, id),
            skipReason: info.reason,
            skipDetail: detail,
            delayMs: waitMs,
            skipConfigLoad: true
          });
        }
        return;
      }
      if (!entry.cancelled && Object.hasOwn(notifications, kind)) {
        const reason = options?.skip ?? 'settings_unavailable';
        if (recordSkipped) {
          const context = await appContext();
          const offset = context.zh ? 2 : 0;
          const copy = notifications[kind];
          const skipBody = options?.includeSummary ? (summaryFor(entry) || copy[offset + 1]) : copy[offset + 1];
          await logSkipped({
            source: 'auto',
            alertKind: kind,
            sessionId: id,
            title: 'Cindy · ' + copy[offset],
            body: skipBody,
            url: sessionLink(context.appUrl, id),
            skipReason: reason,
            skipDetail: reason === 'disabled' ? 'alerts.' + kind + ' === false' : reason,
            delayMs: 0,
            skipConfigLoad: true
          });
        }
      }
      return cancel(entry, id);
    }
    entry.includeSummary = options.includeSummary;
    if (!options.includeSummary) clearSummary(entry);
    const delay = phase === 'needs-interaction' ? options.delay : (options.includeSummary ? replyGrace : 0);
    entry.waitMs = phase === 'needs-interaction' ? options.delay : 0;
    entry.waiting = phase === 'needs-interaction';
    const due = Math.min(changed, now) + delay;
    if (due <= Date.now()) return notifyTask(id, entry, due);
    entry.timer = setTimeout(() => notifyTask(id, entry, due), due - Date.now());
  }

  // Keep the host-provided caller for history, separate from the tap target.
  const recent = new Set();
  async function alertUser(args, context, callId) {
    const rawArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const id = rawArgs.session_context?.session_id;
    const validId = validSession(id) ? id : null;
    if (validId && typeof rawArgs.session_context?.workdir === 'string' && rawArgs.session_context.workdir.trim()) {
      cacheSessionMeta(validId, { workdir: rawArgs.session_context.workdir });
    }
    const hasCategory = Object.hasOwn(rawArgs, 'category');
    const category = hasCategory ? rawArgs.category : 'issue';
    const isRisk = category === 'risk';
    const source = isRisk ? 'risk' : 'ai_alert';
    const alertKind = isRisk ? 'risk' : 'important';
    const title = isRisk
      ? (context.zh ? 'Cindy · 风险提示' : 'Cindy · Risk alert')
      : (context.zh ? 'Cindy · 重要提醒' : 'Cindy · Important');
    const fallbackBody = isRisk
      ? (context.zh ? '检测到一项风险需要你及时处理。' : 'A risk needs your immediate attention.')
      : (context.zh ? '有一项重要情况需要你查看。' : 'An important issue needs your attention.');
    const summary = typeof rawArgs.summary === 'string' ? rawArgs.summary.trim() : '';
    const target = Object.hasOwn(rawArgs, 'url') ? alertTarget(rawArgs.url) : { id: validId, device: '' };
    const link = target ? sessionLink(context.appUrl, target.id, target.device) : null;

    const skip = async (reason, detail, bodyText = fallbackBody, skipConfigLoad = false) => {
      const safeBody = typeof bodyText === 'string' && bodyText.trim() && !isSensitiveForHistory(bodyText)
        ? bodyText : fallbackBody;
      await logSkipped({
        source,
        alertKind,
        sessionId: validId,
        title,
        body: safeBody,
        url: link,
        skipReason: reason,
        skipDetail: detail ?? reason,
        skipConfigLoad
      });
      return { ok: true, result: { accepted: false, skipped: reason } };
    };

    if (!validId) return skip('no_session', 'no_session', fallbackBody);
    let invalidField, invalidMsg;
    if (!target) {
      invalidField = 'url';
      invalidMsg = context.zh ? 'url 仅接受待处理会话的 Cindy sessionUrl。' : 'Use the target task’s Cindy sessionUrl for url.';
    } else if (!['issue', 'risk'].includes(category)) {
      invalidField = 'category';
      invalidMsg = context.zh ? 'category 仅支持 issue 或 risk。' : 'category must be issue or risk.';
    } else if (Object.keys(rawArgs).some(key => !['summary', 'category', 'url', 'session_context'].includes(key))) {
      invalidField = 'parameters';
      invalidMsg = context.zh ? '仅支持 summary、category 和 url。' : 'Only summary, category and url are supported.';
    } else if (!summary || [...summary].length > 120 || unsafeText.test(summary) || credentials.test(summary)) {
      invalidField = 'summary';
      invalidMsg = context.zh
        ? '请提供 120 字以内、不含链接和敏感信息的单行摘要。'
        : 'Provide one line of up to 120 characters, without links or sensitive data.';
    }
    if (invalidField) {
      const blockedBody = context.zh
        ? '输入未通过安全校验，原始内容未保存。'
        : 'Blocked input; original content was not saved.';
      const metaPromise = resolveSessionMeta(validId);
      await recordAndEnrich({
        params: sanitizeHistoryParams(null, {
          blocked: true,
          zh: context.zh,
          fallbackTitle: title,
          fallbackBody: blockedBody,
          safeUrl: link
        }),
        status: 'failed',
        latencyMs: 0,
        errorCode: 'INVALID_FIELD',
        errorReason: invalidField,
        errorMessage: invalidMsg,
        source,
        alertKind,
        sessionId: validId,
        summaryMode: null
      }, metaPromise);
      return { ok: false, errorCode: 'INVALID_FIELD', message: invalidMsg };
    }
    const checkRev = alertConfigRevision;
    let options = await alertSettings(alertKind);
    if (options && !options.skip && (wasCancelledSince(checkRev, alertKind) || options.revision !== alertConfigRevision)) {
      if (wasCancelledSince(checkRev, alertKind)) {
        options = { skip: 'disabled', recordSkipped, includeSummary: false };
      } else {
        options = await alertSettings(alertKind);
        if (options && !options.skip && wasCancelledSince(checkRev, alertKind)) {
          options = { skip: 'disabled', recordSkipped, includeSummary: false };
        }
      }
    }
    if (!options || options.skip) {
      const reason = options?.skip ?? 'settings_unavailable';
      const skipBody = options?.includeSummary ? summary : fallbackBody;
      return skip(
        reason,
        reason === 'disabled' ? 'alerts.' + alertKind + ' === false' : reason,
        skipBody,
        reason === 'settings_unavailable' && !recordSkippedLoaded
      );
    }
    const key = JSON.stringify([target.id, target.device, category, summary]);
    if (recent.has(key)) {
      return skip(
        'duplicate',
        context.zh ? '同会话 60s 内重复摘要' : 'Duplicate within 60s',
        options.includeSummary ? summary : fallbackBody
      );
    }
    if (wasCancelledSince(options.startRev ?? checkRev, alertKind)) {
      return skip('disabled', 'alerts.' + alertKind + ' === false', fallbackBody);
    }
    recent.add(key);
    setTimeout(() => recent.delete(key), maxAge);
    const params = {
      title,
      body: options.includeSummary ? summary : fallbackBody,
      ...(isRisk && options.riskTimeSensitive ? { level: 'timeSensitive' } : {}),
      url: link
    };
    return deliver(params, context.zh, callId, {
      source,
      alertKind,
      sessionId: validId,
      summaryMode: options.includeSummary ? 'summary' : 'fallback',
      summaryFallbackReason: options.includeSummary ? null : 'disabled',
      navigation: 'session',
      appScheme: context.appScheme
    });
  }

  cindy.onHostMessage(async (msg) => {
    if (msg.type === 'event') {
      if (msg.dropped > 0) for (const id of tasks.keys()) forget(id);
      if (msg.topic === 'message' && msg.name === 'did-message-created') return onMessage(msg.data);
      if (msg.topic === 'task-state' && msg.name === 'did-task-state-changed') return onTaskState(msg);
      return;
    }
    if (msg.type !== 'tool-call' || !['bark_send', 'bark_alert'].includes(msg.tool)) return;
    const context = await appContext();
    let outcome;
    if (msg.tool === 'bark_alert') {
      outcome = await alertUser(msg.args, context, msg.callId);
    } else {
      const raw = msg.args ?? {};
      const sid = validSession(raw?.session_context?.session_id) ? raw.session_context.session_id : null;
      const params = chatParams(raw, context);
      outcome = await deliver(params, context.zh, msg.callId, {
        source: 'manual',
        alertKind: null,
        sessionId: sid,
        summaryMode: 'explicit',
        navigation: chatNavigation(params),
        appScheme: isCindySchemeUrl(params?.url) ? context.appScheme : null
      });
    }
    await cindy.send({ type: 'tool-result', callId: msg.callId, ...outcome });
  });

  // Only the readiness probe is repeated during a cold start. The settings
  // channel accepts no credentials, call IDs or user-specified message data.
  const channel = new BroadcastChannel('bark-push.settings');
  const seen = new Set();
  channel.onmessage = async ({ data }) => {
    if (data?.type === 'app-scheme-changed') {
      appSchemeRevision++;
      appScheme = normalizeAppScheme(data.appScheme);
      appSchemeLoaded = true;
      return;
    }
    if (data?.type === 'history-config-changed') {
      historyConfigRevision++;
      recordSkipped = data.recordSkipped === true;
      recordSkippedLoaded = true;
      return;
    }
    if (data?.type === 'alerts-config-changed') {
      alertConfigRevision++;
      if (data.alerts && typeof data.alerts === 'object') {
        if (data.alerts.includeSummary === false) summaryRevision++;
        const changedKey = typeof data.changedKey === 'string' ? data.changedKey : null;
        if (changedKey && data.alerts[changedKey] === false) {
          kindCancelRevision.set(changedKey, alertConfigRevision);
          for (const [id, entry] of tasks.entries()) {
            if (changedKey === 'includeSummary') {
              entry.includeSummary = false;
              clearSummary(entry);
            } else if (changedKey === entry.kind) {
              cancel(entry, id, 'disabled');
            }
          }
        }
      }
      return;
    }
    if (data?.type === 'cancel-reminders') {
      alertConfigRevision++;
      if (!data.kind) {
        summaryRevision++;
        globalCancelRevision = alertConfigRevision;
      } else if (data.kind === 'includeSummary') {
        summaryRevision++;
        kindCancelRevision.set('includeSummary', alertConfigRevision);
      } else if (typeof data.kind === 'string') {
        kindCancelRevision.set(data.kind, alertConfigRevision);
      }
      for (const [id, entry] of tasks.entries()) {
        if (data.kind === 'includeSummary') {
          entry.includeSummary = false;
          clearSummary(entry);
        } else if (!data.kind || data.kind === entry.kind) {
          cancel(entry, id, 'disabled');
        }
      }
      return;
    }
    if (!data || typeof data.id !== 'string' || data.id.length > 80) return;
    const { type, id } = data;
    if (type === 'probe') {
      notifyChannel({ type: 'ready', id });
      return;
    }
    if (type !== 'test' || seen.has(id)) return;
    seen.add(id);
    setTimeout(() => seen.delete(id), 60000);
    const { zh, appScheme: resolvedScheme, appUrl, settingsUrl } = await appContext();
    // A desktop route does not imply an iOS route. Only use this plugin's
    // exact destination if the settings page declares it for iOS.
    const opensSettings = settingsUrl !== null && Array.isArray(data.settingsLinks)
      && data.settingsLinks.includes(settingsUrl);
    const outcome = await deliver({
      url: opensSettings ? settingsUrl : appUrl,
      title: zh ? 'Cindy · Bark 测试' : 'Cindy · Bark test',
      body: zh ? '这是一条来自 bark-push 的测试通知。' : 'This is a test notification from bark-push.'
    }, zh, undefined, {
      source: 'test',
      alertKind: null,
      sessionId: null,
      summaryMode: 'explicit',
      extraMeta: { opensSettings }
    });
    notifyChannel({ type: 'result', id, opensSettings, appScheme: resolvedScheme, ...outcome });
  };
})();
