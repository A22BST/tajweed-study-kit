// Step 34: the same progress on every device. The copy on this device is the working copy; the online copy is one JSON file in a
// private GitHub repository of the learner (docs/SYNC.md). Reading, merging and writing again is always safe, so any error only
// means "later". The token is kept in this device's storage and is sent to api.github.com only.
import { stable, validateProgress } from './logic.js';
const API = 'https://api.github.com';
/** Same shape and number as an exported backup, so the online file can be imported by hand too. */
export const FORMAT = 5;
export const CONFIG = 'tsk:sync:v1', STATE = 'tsk:sync-state:v1';
/** code: offline | down | busy | conflict | refused (try again later), token | denied | missing | public | newer | damaged (needs the learner). */
export class SyncError extends Error { constructor(code, wait = 0) { super(code); this.code = code; this.wait = wait; } }
/** Browsers finish at most 64 KB after the page is gone. */
const KEEPALIVE = 60000;
const NEEDS_YOU = ['token', 'denied', 'missing', 'public', 'newer', 'damaged'];
export const needsYou = code => NEEDS_YOU.includes(code);
export const validRepo = repo => /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo) && !/\/\.{1,2}$/.test(repo);
const toBase64 = text => { const bytes = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const fromBase64 = text => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), c => c.charCodeAt(0)));

/** The one repository, through GitHub's REST API. */
export function createRepo({ repo, token }, { fetch = globalThis.fetch.bind(globalThis), timeout = 20000 } = {}) {
  async function call(path, { method = 'GET', body, keepalive = false } = {}) {
    const control = new AbortController(), timer = setTimeout(() => control.abort(), timeout);
    let response, data = null;
    try {
      // GitHub lets the browser keep an answer for a minute: always ask again.
      response = await fetch(API + path, { method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', ...(keepalive && { keepalive }), signal: control.signal,
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2026-03-10', ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
      const text = await response.text(); try { data = JSON.parse(text); } catch { data = null; }
    } catch { throw new SyncError(response || control.signal.aborted ? 'down' : 'offline'); }
    finally { clearTimeout(timer); }
    if (response.ok) { if (!data) throw new SyncError('down'); return data; }
    const status = response.status, after = Number(response.headers.get('retry-after')) || 0;
    if (status === 401) throw new SyncError('token');
    if (status === 429 || (status === 403 && (after || response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(data?.message || '')))) throw new SyncError('busy', Math.max(after, 60) * 1000);
    if (status === 403) throw new SyncError('denied');
    if (status === 404) throw new SyncError('missing');
    if (status === 409 || status === 422) throw new SyncError('conflict');
    throw new SyncError('down');
  }
  const file = name => `/repos/${repo}/contents/${encodeURIComponent(name)}`;
  return {
    /** Nothing is ever sent to a repository that others can read. */
    async check() { if ((await call(`/repos/${repo}`)).private !== true) throw new SyncError('public'); },
    /** Can this token also open other private repositories? (Then it was not limited to this one.) */
    async reachesMore() {
      const list = await call('/user/repos?visibility=private&per_page=5');
      return Array.isArray(list) && list.some(r => r?.private === true && String(r.full_name).toLowerCase() !== repo.toLowerCase());
    },
    /** { sha, data }: data = the parsed file, null when there is none yet. */
    async read(name) {
      let found;
      try { found = await call(file(name)); } catch (e) { if (e.code === 'missing') return { sha: null, data: null }; throw e; }
      // Above 1 MB the content comes separately.
      const blob = found.encoding === 'base64' ? found : found.size ? await call(`/repos/${repo}/git/blobs/${found.sha}`) : null;
      try { return { sha: found.sha, data: blob?.content ? JSON.parse(fromBase64(blob.content)) : null }; } catch { throw new SyncError('damaged'); }
    },
    /** sha = the version that was read. GitHub refuses the write (conflict) when the file has changed since. Returns the new version. */
    async write(name, text, sha, last = false) {
      const content = toBase64(text);
      try { return (await call(file(name), { method: 'PUT', body: { message: 'Update study progress', content, ...(sha && { sha }) }, keepalive: last && content.length < KEEPALIVE })).content?.sha || null; }
      catch (e) { throw e.code === 'missing' ? new SyncError('denied') : e; }
    }
  };
}

/** ctx: { course() -> id or null while loading, progress(), take(progress) merges an online copy into the device copy, show() after every change of state,
 * store: { get(key), set(key, value), remove(key) } }. */
export function createSync(ctx, { fetch, now = Date.now, wait = ms => new Promise(r => setTimeout(r, ms)), times = {} } = {}) {
  const T = { answers: 3000, atMost: 20000, between: 10000, calm: 10000, poll: 120000, tries: 6, trust: 600000, ...times };
  let running = null, timer = 0, dirtySince = 0, changes = 0, lastRun = 0, notBefore = 0, conflicts = 0, again = false;
  let known = null; // the online version this device's copy already contains: { settings, course, sha, at }
  const config = () => { const c = ctx.store.get(CONFIG); return c && validRepo(c.repo || '') && typeof c.token === 'string' && c.token ? c : null; };
  const saved = () => ctx.store.get(STATE) || {};
  const remember = change => { if (config()) ctx.store.set(STATE, { ...saved(), ...change }); ctx.show(); };
  const pack = course => JSON.stringify({ version: FORMAT, courseId: course, progress: ctx.progress() });
  const knows = (settings, course) => known && known.course === course && stable(known.settings) === stable(settings) && now() - known.at < T.trust;
  /** The app is being left: one single request, which the browser can finish by itself. A conflict means nothing is written; the next sync does it. */
  async function goodbye(settings, course) {
    const seen = changes, sha = await createRepo(settings, { fetch }).write(`${course}.json`, pack(course), known.sha, true);
    known = sha && { ...known, sha }; dirtySince = seen === changes ? 0 : now(); return true;
  }
  async function exchange(settings, course) {
    const repo = createRepo(settings, { fetch }), name = `${course}.json`;
    const stopped = () => ctx.course() !== course || stable(config()) !== stable(settings);
    await repo.check();
    for (let i = 0; i < T.tries; i++) {
      if (i) await wait(400 * 2 ** (i - 1) * (0.5 + Math.random()));
      const online = await repo.read(name);
      if (stopped()) return false;
      if (online.data) {
        if (online.data.version > FORMAT) throw new SyncError('newer');
        if (online.data.courseId !== course || !validateProgress(online.data.progress)) throw new SyncError('damaged');
        ctx.take(online.data.progress);
      }
      const seen = changes, progress = ctx.progress(); let sha = online.sha;
      if (!online.data || stable(progress) !== stable(online.data.progress)) {
        try { sha = await repo.write(name, pack(course), online.sha); }
        catch (e) { if (e.code === 'conflict') continue; throw e; }
      }
      known = sha && { settings, course, sha, at: now() };
      if (seen === changes) dirtySince = 0; else dirtySince = now();
      return true;
    }
    throw ++conflicts < 3 ? new SyncError('conflict', T.between) : new SyncError('refused', 600000);
  }
  function run(how = exchange) {
    if (running) return running;
    const settings = config(), course = ctx.course();
    if (!settings || !course) return Promise.resolve();
    clearTimeout(timer); timer = 0; lastRun = now(); again = false;
    running = (async () => {
      try { if (await how(settings, course)) { conflicts = 0; remember({ last: now(), error: null }); } }
      catch (e) {
        const error = e instanceof SyncError ? e : new SyncError('down');
        if (how === goodbye) { known = null; if (error.code === 'conflict') return; }
        if (error.wait) notBefore = now() + error.wait;
        if (stable(config()) === stable(settings)) remember({ error: error.code });
      } finally { running = null; ctx.show(); if (again && saved().error && !needsYou(saved().error) && now() >= notBefore) run(); else if (dirtySince) later(); }
    })();
    ctx.show();
    return running;
  }
  function later() {
    if (!config() || running || needsYou(saved().error)) return;
    clearTimeout(timer);
    const t = now(), due = Math.max(Math.min(t + T.answers, dirtySince + T.atMost), lastRun + T.between, notBefore);
    timer = setTimeout(() => run(), Math.max(due - t, 0));
  }
  return {
    /** Something was answered here. */
    changed() { changes++; const first = !dirtySince; dirtySince ||= now(); later(); if (first) ctx.show(); },
    /** The app was opened, came back to the front or went online. A request that was cut off while the app was away is made again. */
    wake() {
      if (running) { again = true; return running; }
      if (config() && now() >= notBefore && ((dirtySince && !needsYou(saved().error)) || now() - lastRun >= T.calm)) return run();
    },
    /** Now and then while the app is on screen: the other device may have written. */
    poll() { if (config() && now() >= notBefore && !needsYou(saved().error) && now() - lastRun >= T.poll) return run(); },
    /** The app goes to the background: send what is waiting while it still can. */
    leave() {
      const settings = config(); if (!settings || !dirtySince || now() < notBefore || needsYou(saved().error)) return;
      return run(knows(settings, ctx.course()) ? goodbye : exchange);
    },
    now: () => run(),
    /** First check that it works, then keep the token on this device. Throws a SyncError; 'wide' = the token opens other private repositories too. */
    async connect(repo, token, { anyway = false } = {}) {
      const settings = { repo, token }, client = createRepo(settings, { fetch });
      await client.check();
      if (!anyway && await client.reachesMore().catch(() => false)) throw new SyncError('wide');
      if (running) await running;
      ctx.store.set(CONFIG, settings); ctx.store.remove(STATE); notBefore = 0; conflicts = 0;
      if (stable(config()) !== stable(settings)) throw new SyncError('storage');
      await run();
    },
    /** Forgets the token. The progress stays here, and the online copy stays where it is. */
    turnOff() { clearTimeout(timer); timer = 0; known = null; ctx.store.remove(CONFIG); ctx.store.remove(STATE); ctx.show(); },
    status() { const c = config(), s = saved(); return { on: Boolean(c), repo: c?.repo, running: Boolean(running), waiting: Boolean(dirtySince), last: s.last, error: s.error || null }; }
  };
}
