// Qurʾān recitation: one EveryAyah file per verse, played in sequence for a range.
// Reciter: Maḥmūd Khalīl al-Ḥuṣarī, Muʿallim (slow teaching style), 128 kbps.
// Offline copies live in their own cache. The name starts with "tsk-audio-" so the
// app's service worker keeps it when it removes old "tsk-" shell caches, and it can
// never collide with the Arabic kit's "ask-" caches on the shared origin.
export const SOURCE = 'https://everyayah.com/data/Husary_Muallim_128kbps/';
export const CACHE_NAME = 'tsk-audio-husary-muallim-v1';
// 50 ms of silence (8 kHz), played inside a tap to unlock the element (see unlock below).
const SILENCE = `data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSAD${'A'.repeat(1070)}==`;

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
/** Unique verse URLs for every card and quiz item of a chapter, and for what its lesson and worksheet recite. */
export function chapterUrls(chapter) {
  const lesson = (chapter?.lesson?.sections || []).flatMap(s => (s?.blocks || []).filter(b => b?.type === 'cards').flatMap(b => b.items || []));
  const sheet = [...(chapter?.worksheet?.read || []), ...(chapter?.worksheet?.find || []).map(f => chapter.spot?.find(s => s.id === f?.spot))];
  return [...new Set([...(chapter?.cards || []), ...(chapter?.quiz || []), ...lesson, ...sheet].flatMap(x => refUrls(x?.quran)))];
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

/** Valid clip pieces [[verseIndex, startMs, endMs|null], ...] for a reference, else null (play whole verses). */
export function validClip(ref, clip) {
  const verses = parseRef(ref);
  if (!verses || !Array.isArray(clip) || !clip.length) return null;
  let last = -1;
  for (const p of clip) {
    if (!Array.isArray(p) || p.length !== 3 || !Number.isInteger(p[0]) || p[0] <= last || p[0] >= verses.length) return null;
    if (!Number.isFinite(p[1]) || p[1] < 0 || (p[2] !== null && (!Number.isFinite(p[2]) || p[2] <= p[1]))) return null;
    last = p[0];
  }
  return clip;
}
/** Player key: the reference, plus the cut when only part of it is played (two parts of a verse differ). */
export function clipKey(ref, clip) {
  const pieces = validClip(ref, clip);
  return pieces ? `${ref}#${pieces.flat().join(',')}` : ref;
}
/** Playlist [{url, from, to}] (seconds; `to` null = to the end of the file) for a reference and optional clip. */
export function playlist(ref, clip) {
  const verses = parseRef(ref) || [];
  const pieces = validClip(ref, clip);
  if (!pieces) return verses.map(v => ({ url: verseUrl(v), from: 0, to: null }));
  return pieces.map(([i, from, to]) => ({ url: verseUrl(verses[i]), from: from / 1000, to: to === null ? null : to / 1000 }));
}

/** Mono 16-bit WAV bytes of samples [fromMs, toMs) of the channels (averaged), sample-exact. */
export function wavBytes(channels, rate, fromMs, toMs) {
  const first = Math.floor(fromMs * rate / 1000), last = Math.min(channels[0].length, Math.floor(toMs * rate / 1000));
  if (!(first >= 0 && last > first)) throw new Error('empty cut');
  const bytes = new ArrayBuffer(44 + (last - first) * 2), view = new DataView(bytes);
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, (last - first) * 2, true);
  for (let i = first; i < last; i++) {
    let v = 0; for (const c of channels) v += c[i];
    view.setInt16(44 + (i - first) * 2, Math.max(-32768, Math.min(32767, Math.round(v / channels.length * 32768))), true);
  }
  return bytes;
}
const decoder = () => globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
/** An exact cut of a verse file as a blob URL (the caller revokes it); toMs null = to the end. Timed <audio> playback
 * starts and stops some tens of milliseconds off, so the file is decoded and cut here. Uses the saved copy when there is
 * one; decoding needs no user gesture. */
export async function cutClip(url, fromMs, toMs) {
  let response = null;
  try { response = await (await caches.open(CACHE_NAME)).match(url); } catch {}
  response ??= await fetch(url, { mode: 'cors' });
  if (response.status !== 200) throw new Error('unavailable');
  const Context = decoder();
  const data = await response.arrayBuffer();
  const audio = await new Promise((resolve, reject) => { new Context(1, 1, 44100).decodeAudioData(data, resolve, reject)?.catch(reject); });
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  return URL.createObjectURL(new Blob([wavBytes(channels, audio.sampleRate, fromMs, toMs ?? Infinity)], { type: 'audio/wav' }));
}

/**
 * One shared <audio> element; `onChange(state, key)` fires on 'playing', 'stopped' and 'error'.
 * A key is clipKey(): the reference, plus the cut when only part of it is played.
 */
export function createPlayer(onChange) {
  const audio = new Audio();
  audio.preload = 'auto';
  let generation = 0, blobUrl = null, current = null, timer = null;
  const setBlob = url => { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = url; };
  async function cachedBlob(url) {
    try { const r = await (await caches.open(CACHE_NAME)).match(url); return r ? await r.blob() : null; } catch { return null; }
  }
  const detach = () => { clearInterval(timer); timer = null; audio.onended = audio.onerror = audio.onloadedmetadata = audio.onseeked = null; };
  // iOS lets an element play only once play() has been called on it inside a tap. Whatever has to wait first (a cache
  // read, a cut) calls this while still inside the tap.
  const unlock = () => { audio.muted = false; audio.src = SILENCE; audio.play().catch(() => {}); };
  // A fragment of a verse is played from an exact cut; the timed playback of the whole file is the fallback.
  const playOne = (piece, token) => !piece.url.startsWith('blob:') && (piece.from > 0 || piece.to !== null) && decoder()
    ? playCut(piece, token) : playFile(piece, token);
  async function playCut(piece, token) {
    unlock();
    let url = null;
    try { url = await cutClip(piece.url, piece.from * 1000, piece.to === null ? null : piece.to * 1000); } catch {}
    if (token !== generation) { if (url) URL.revokeObjectURL(url); return; }
    if (url) {
      setBlob(url); // revoked by stop()
      try { await playFile({ url, from: 0, to: null }, token); return; }
      catch (e) { if (token !== generation || e?.name === 'NotAllowedError') throw e; }
    }
    await playFile(piece, token);
  }
  function playFile({ url, from, to }, token) {
    return new Promise((resolve, reject) => {
      let fellBack = false, finished = false;
      const stale = () => token !== generation;
      const done = () => { if (finished || stale()) return; finished = true; detach(); resolve(); };
      // Start inside the file: stay muted until the seek has landed, so the start of the verse is never heard.
      const arm = () => {
        audio.muted = from > 0;
        audio.onended = done; // only once the real source is next: the silent unlock must not end the piece
        if (from > 0) {
          audio.onloadedmetadata = () => { audio.currentTime = from; };
          audio.onseeked = () => { audio.muted = false; audio.onseeked = null; };
        } else audio.onloadedmetadata = null;
        clearInterval(timer);
        if (to !== null) timer = setInterval(() => { if (!stale() && audio.currentTime >= to) done(); }, 20);
      };
      const fromCache = async () => {
        if (fellBack || stale()) return; fellBack = true;
        const blob = await cachedBlob(url);
        if (stale()) return;
        if (!blob) { reject(new Error('unavailable')); return; }
        arm(); setBlob(URL.createObjectURL(blob)); audio.src = blobUrl;
        audio.play().catch(e => { if (!stale()) reject(e); });
      };
      audio.onended = null;
      if (url.startsWith('blob:')) { // held in memory: a cut, or the learner's own recording
        audio.onerror = () => { if (!stale()) reject(new Error('unplayable')); };
        arm(); if (url !== blobUrl) setBlob(null); audio.src = url;
        audio.play().catch(e => { if (!stale()) reject(e); });
        return;
      }
      audio.onerror = () => { if (!stale()) fromCache(); };
      if (navigator.onLine !== false) {
        // Called synchronously from the tap, so iOS accepts it as a user gesture.
        arm(); setBlob(null); audio.src = url;
        audio.play().catch(e => { if (stale()) return; if (e?.name === 'NotAllowedError') reject(e); else fromCache(); });
      } else {
        // Offline: unlock the element inside the gesture, then wait for the cache.
        if (!blobUrl) unlock();
        fromCache();
      }
    });
  }
  function stop() {
    generation++; detach();
    try { audio.pause(); } catch {}
    audio.muted = false; audio.removeAttribute('src'); setBlob(null);
    const previous = current; current = null; if (previous) onChange?.('stopped', previous);
  }
  /** Play pieces [{url, from, to}] in order under one key. */
  async function playList(key, list) {
    if (!list.length) return;
    stop();
    const token = generation; current = key; onChange?.('playing', key);
    try {
      for (const item of list) { if (token !== generation) return; await playOne(item, token); }
      if (token === generation) stop();
    } catch (e) {
      if (token !== generation) return;
      stop(); onChange?.('error', key);
    }
  }
  const play = (ref, clip) => playList(clipKey(ref, clip), playlist(ref, clip));
  return {
    play, playList, stop, toggle: (ref, clip) => (current === clipKey(ref, clip) ? stop() : play(ref, clip)),
    get current() { return current; },
  };
}
