// Qurʾān recitation: one EveryAyah file per verse, played in sequence for a range.
// Reciter: Maḥmūd Khalīl al-Ḥuṣarī, Muʿallim (slow teaching style), 128 kbps.
// Offline copies live in their own cache. The name starts with "tsk-audio-" so the
// app's service worker keeps it when it removes old "tsk-" shell caches, and it can
// never collide with the Arabic kit's "ask-" caches on the shared origin.
export const SOURCE = 'https://everyayah.com/data/Husary_Muallim_128kbps/';
export const CACHE_NAME = 'tsk-audio-husary-muallim-v1';
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

const pad = n => String(n).padStart(3, '0');
/** "S:A" or "S:A-B" -> [{s,a},...]; null when malformed. */
export function parseRef(ref) {
  const m = /^(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/.exec(String(ref || '').trim());
  if (!m) return null;
  const s = Number(m[1]), a = Number(m[2]), b = Number(m[3] || m[2]);
  if (s < 1 || s > 114 || a < 1 || b < a || b - a > 20) return null;
  return Array.from({ length: b - a + 1 }, (_, i) => ({ s, a: a + i }));
}
export const verseUrl = ({ s, a }) => `${SOURCE}${pad(s)}${pad(a)}.mp3`;
export const refUrls = ref => (parseRef(ref) || []).map(verseUrl);
/** Unique verse URLs for every card and quiz item of a chapter. */
export function chapterUrls(chapter) {
  return [...new Set([...(chapter?.cards || []), ...(chapter?.quiz || [])].flatMap(x => refUrls(x.quran)))];
}
export const canPlayMp3 = () => { try { return typeof Audio === 'function' && new Audio().canPlayType('audio/mpeg') !== ''; } catch { return false; } };
const hasCache = () => typeof caches !== 'undefined';

export async function cachedSet() {
  if (!hasCache()) return new Set();
  try { return new Set((await (await caches.open(CACHE_NAME)).keys()).map(r => r.url)); } catch { return new Set(); }
}
export async function allCached(urls) {
  if (!urls.length) return false;
  const have = await cachedSet();
  return urls.every(u => have.has(u));
}
/** Saved verses and bytes for a list of URLs. */
export async function usage(urls) {
  let saved = 0, bytes = 0;
  if (!hasCache()) return { saved, bytes };
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const u of urls) { const r = await cache.match(u); if (r) { saved++; bytes += Number(r.headers.get('content-length')) || 0; } }
  } catch {}
  return { saved, bytes };
}
export async function downloadUrls(urls, onProgress, concurrency = 3) {
  const cache = await caches.open(CACHE_NAME);
  let done = 0, failed = 0, next = 0;
  async function worker() {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        if (!(await cache.match(url))) {
          const r = await fetch(url, { mode: 'cors' });
          if (!r.ok || r.status !== 200) throw new Error(r.status);
          await cache.put(url, r);
        }
        done++;
      } catch { failed++; }
      onProgress?.(done, failed, urls.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  try { await navigator.storage?.persist?.(); } catch {}
  return { done, failed };
}
/** Delete URLs from the audio cache, keeping any in `keep` (verses another chapter still needs). */
export async function removeUrls(urls, keep = new Set()) {
  const cache = await caches.open(CACHE_NAME);
  let removed = 0, kept = 0;
  for (const u of urls) { if (keep.has(u)) { kept++; continue; } if (await cache.delete(u)) removed++; }
  return { removed, kept };
}

/** One shared <audio> element; `onChange(state, ref)` fires on 'playing', 'stopped' and 'error'. */
export function createPlayer(onChange) {
  const audio = new Audio();
  audio.preload = 'auto';
  let generation = 0, blobUrl = null, current = null;
  const setBlob = url => { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = url; };
  async function cachedBlob(url) {
    try { const r = await (await caches.open(CACHE_NAME)).match(url); return r ? await r.blob() : null; } catch { return null; }
  }
  function playOne(url, token) {
    return new Promise((resolve, reject) => {
      let fellBack = false;
      const stale = () => token !== generation;
      const fromCache = async () => {
        if (fellBack || stale()) return; fellBack = true;
        const blob = await cachedBlob(url);
        if (stale()) return;
        if (!blob) { reject(new Error('unavailable')); return; }
        setBlob(URL.createObjectURL(blob)); audio.src = blobUrl;
        audio.play().catch(e => { if (!stale()) reject(e); });
      };
      audio.onended = () => { if (!stale()) resolve(); };
      audio.onerror = () => { if (!stale()) fromCache(); };
      if (navigator.onLine !== false) {
        // Called synchronously from the tap, so iOS accepts it as a user gesture.
        setBlob(null); audio.src = url;
        audio.play().catch(e => { if (stale()) return; if (e?.name === 'NotAllowedError') reject(e); else fromCache(); });
      } else {
        // Offline: unlock the element inside the gesture, then wait for the cache.
        if (!blobUrl) { audio.src = SILENCE; audio.play().catch(() => {}); }
        fromCache();
      }
    });
  }
  function stop() {
    generation++; audio.onended = audio.onerror = null;
    try { audio.pause(); } catch {}
    audio.removeAttribute('src'); setBlob(null);
    const previous = current; current = null; if (previous) onChange?.('stopped', previous);
  }
  async function play(ref) {
    const urls = refUrls(ref);
    if (!urls.length) return;
    stop();
    const token = generation; current = ref; onChange?.('playing', ref);
    try {
      for (const url of urls) { if (token !== generation) return; await playOne(url, token); }
      if (token === generation) stop();
    } catch (e) {
      if (token !== generation) return;
      stop(); onChange?.('error', ref);
    }
  }
  return {
    play, stop, toggle: ref => (current === ref ? stop() : play(ref)),
    get current() { return current; },
  };
}
