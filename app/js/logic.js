export const emptyProgress = () => ({ boxes: {}, mistakes: {}, history: [], scores: {} });
export function inScope(chapters, { mode, from = 0, to }) {
  const start = Math.min(from, to), end = Math.max(from, to);
  return chapters.filter(c => mode === 'range' ? start <= c.chapter && c.chapter <= end : c.chapter === to);
}
export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function record(progress, id, correct, card = false, now = Date.now()) {
  if (card) {
    const box = correct ? Math.min(5, (progress.boxes[id]?.box || 1) + 1) : 1;
    progress.boxes[id] = { box, due: now + [0, 0, 1, 3, 7, 14][box] * 86400000 };
  }
  if (!correct) progress.mistakes[id] = 0;
  else if (id in progress.mistakes) {
    progress.mistakes[id]++;
    if (progress.mistakes[id] >= 2) delete progress.mistakes[id];
  }
  return progress;
}
export function orderCards(cards, progress, now = Date.now(), random = Math.random) {
  return shuffle(cards, random).sort((a, b) => {
    const x = progress.boxes[a.id] || { box: 1, due: 0 };
    const y = progress.boxes[b.id] || { box: 1, due: 0 };
    return Number(x.due > now) - Number(y.due > now) || x.box - y.box;
  });
}
export const NEW_PER_SESSION = 15;
const stepOf = x => Number.isInteger(x?.step) && x.step >= 1 && x.step <= 4 ? x.step : 5;
export const chapterOf = x => Number(/^ch(\d{2})-/.exec(x?.id)?.[1] ?? 99);
export const isNew = (card, progress) => !(card.id in progress.boxes);
/** Flashcard session: due reviews, then up to 15 new cards in learning order (chapter, step, file position), then reviews not yet due. */
export function orderFlashcards(cards, progress, now = Date.now(), random = Math.random) {
  const seen = cards.filter(c => !isNew(c, progress)), fresh = cards.filter(c => isNew(c, progress));
  const reviews = orderCards(seen, progress, now, random);
  const due = reviews.filter(c => progress.boxes[c.id].due <= now), later = reviews.filter(c => progress.boxes[c.id].due > now);
  const learning = fresh.map((card, i) => ({ card, i })).sort((a, b) => chapterOf(a.card) - chapterOf(b.card) || stepOf(a.card) - stepOf(b.card) || a.i - b.i).map(x => x.card);
  return [...due, ...learning.slice(0, NEW_PER_SESSION), ...later];
}
/** Quiz order: by step ascending, shuffled only within a step. */
export function orderQuiz(items, random = Math.random) {
  return [1, 2, 3, 4, 5].flatMap(step => shuffle(items.filter(x => stepOf(x) === step), random));
}
/** Display only: Amiri Quran draws sukun U+0652 like the round zero U+06DF; the Madani mushaf prints U+06E1. Never apply to stored data, audio or speech. */
export const displayArabic = text => String(text ?? '').replaceAll('\u0652', '\u06e1').replace(/(^|[ \t])\u0640(?=[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08F0-\u08F2]+(?=$|[ \t]))/g, '$1\u00a0');
// Display only: an isolated sign (no-break space + marks, see displayArabic) keeps the height the font gives it
// above a letter, so it floats away from the line. Shift it (em, measured in Amiri Quran) to the middle of the line box.
const SIGN = /^\u00a0[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08F0-\u08F2]+(?:[ \t]+\u00a0[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08F0-\u08F2]+)*$/;
export const signShift = text => {
  if (!SIGN.test(text)) return 0;
  const c = text.codePointAt(1);
  return c >= 0x06D6 && c <= 0x06DC ? 0.9 : c === 0x0670 ? 0 : c === 0x06EB ? -0.2 : c === 0x06EA ? -1.2 : c === 0x06ED ? -1 : 0.33;
};
const SCORE_KINDS = ['quiz', 'spot', 'exercises'];
/** Candidate b replaces best a when its ratio is higher; equal ratio: larger total, then later (or equal) time. */
export function pickBest(a, b) {
  if (!a) return b; if (!b) return a;
  const d = b.score * a.total - a.score * b.total;
  return d > 0 || (d === 0 && (b.total > a.total || (b.total === a.total && b.at >= a.at))) ? b : a;
}
/** Finished quiz/spot/exercises session: split answers [{id, correct}] by chapter and update each chapter's last and best. */
export function recordScores(progress, kind, results, at = Date.now()) {
  progress.scores ??= {};
  const by = {};
  for (const r of results) { const n = chapterOf(r); (by[n] ??= { score: 0, total: 0 }); by[n].total++; if (r.correct) by[n].score++; }
  for (const [n, v] of Object.entries(by)) {
    const entry = { score: v.score, total: v.total, at }, slot = (progress.scores[n] ??= {})[kind];
    slot ? (slot.last = entry, slot.best = pickBest(slot.best, entry)) : (progress.scores[n][kind] = { last: entry, best: { ...entry } });
  }
  return progress;
}
/** Older saved progress has no scores: give it an empty map. */
export const normalizeProgress = p => ({ ...p, scores: p.scores ?? {} });
/** Whole-word split of text at the occ-th match of word: [before, word, after], or null. Whitespace is kept as is. */
export function splitWord(text, word, occ = 1) {
  const hay = ` ${text} `, needle = ` ${word} `;
  let i = word ? hay.indexOf(needle) : -1;
  for (let n = 1; i >= 0 && n < occ; n++) i = hay.indexOf(needle, i + 1);
  return i < 0 ? null : [hay.slice(1, i), word, hay.slice(i + needle.length, hay.length - 1)];
}
export const STEP_NAMES = ['', 'Recognise', 'Rule', 'Apply', 'Contrast'];
/** Per-chapter card numbers: seen = has a box entry, learned = box >= 3, due = seen with due <= end of today (local time). */
export function cardStats(cards, progress, now = Date.now()) {
  const end = new Date(now); end.setHours(23, 59, 59, 999);
  const seen = cards.filter(c => c.id in progress.boxes);
  return { total: cards.length, seen: seen.length, learned: seen.filter(c => progress.boxes[c.id].box >= 3).length,
    due: seen.filter(c => progress.boxes[c.id].due <= end.getTime()).length, step: Math.max(0, ...seen.map(c => stepOf(c) <= 4 ? stepOf(c) : 0)) };
}
export function validateProgress(p) {
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!object(p) || !object(p.boxes) || !object(p.mistakes) || !Array.isArray(p.history)) return false;
  const id = s => /^ch\d{2}-[cqse]\d{3}$/.test(s);
  const entry = v => object(v) && Number.isInteger(v.score) && Number.isInteger(v.total) && v.total > 0 && v.score >= 0 && v.score <= v.total && Number.isFinite(v.at);
  return Object.entries(p.boxes).every(([k,v]) => id(k) && object(v) && Number.isInteger(v.box) && v.box >= 1 && v.box <= 5 && Number.isFinite(v.due) && v.due >= 0)
    && Object.entries(p.mistakes).every(([k,v]) => id(k) && (v === 0 || v === 1))
    && p.history.every(entry)
    && (p.scores === undefined || (object(p.scores) && Object.entries(p.scores).every(([n, kinds]) => /^\d+$/.test(n) && object(kinds)
      && Object.entries(kinds).every(([k, v]) => SCORE_KINDS.includes(k) && object(v) && entry(v.last) && entry(v.best)))));
}
export function mergeProgress(a, b) {
  const scores = {};
  for (const src of [a.scores || {}, b.scores || {}]) for (const [n, kinds] of Object.entries(src)) for (const [k, v] of Object.entries(kinds)) {
    const have = (scores[n] ??= {})[k];
    scores[n][k] = have ? { last: v.last.at >= have.last.at ? v.last : have.last, best: pickBest(have.best, v.best) } : { last: v.last, best: v.best };
  }
  return { boxes: { ...a.boxes, ...b.boxes }, mistakes: { ...a.mistakes, ...b.mistakes }, history: [...a.history, ...b.history].sort((x,y) => x.at-y.at).slice(-20), scores };
}
/** Release A2: ch00/ch17 were dissolved into book chapters. Rewrites old item ids in boxes and mistakes through map (courses/<id>/idmap.json),
 * folds chapter 17 scores into chapter 12 and drops chapter 0 scores (its items went to many chapters). Ids with no map entry are dropped.
 * Without a map nothing changes. Returns { progress, changed }; the input is not modified. */
const OLD_ID = /^ch(00|17)-/;
export function migrateProgress(p, map = {}) {
  if (!p || !Object.keys(map).length) return { progress: p, changed: false };
  const hasOld = Object.keys(p.boxes || {}).concat(Object.keys(p.mistakes || {})).some(k => OLD_ID.test(k)) || Boolean(p.scores?.['0'] || p.scores?.['17']);
  if (!hasOld) return { progress: p, changed: false };
  const boxes = {}, mistakes = {};
  for (const [k, v] of Object.entries(p.boxes)) {
    const to = OLD_ID.test(k) ? map[k] : k; if (!to) continue;
    const have = boxes[to]; boxes[to] = !have || v.box > have.box || (v.box === have.box && v.due < have.due) ? v : have;
  }
  for (const [k, v] of Object.entries(p.mistakes)) {
    const to = OLD_ID.test(k) ? map[k] : k; if (!to) continue;
    mistakes[to] = to in mistakes ? Math.min(mistakes[to], v) : v;
  }
  const scores = {};
  for (const [n, kinds] of Object.entries(p.scores || {})) {
    if (n === '0') continue;
    const target = n === '17' ? '12' : n;
    for (const [kind, v] of Object.entries(kinds)) {
      const have = (scores[target] ??= {})[kind];
      scores[target][kind] = have ? { last: v.last.at >= have.last.at ? v.last : have.last, best: pickBest(have.best, v.best) } : v;
    }
  }
  return { progress: { ...p, boxes, mistakes, scores }, changed: true };
}
/** Daily session (step 18): due cards (max 10), up to 5 new cards in learning order, 5 spot items, up to 5 recent mistakes; no id twice.
 * cards/spots/others = the pools in scope (others = quiz items); mistakes come from cards, quiz and spot items in scope. */
export const DAILY = { due: 10, fresh: 5, spot: 5, mistakes: 5 };
export function buildDaily({ cards = [], spots = [], quiz = [] }, progress, now = Date.now(), random = Math.random) {
  const seen = cards.filter(c => !isNew(c, progress)), fresh = cards.filter(c => isNew(c, progress));
  const due = orderCards(seen.filter(c => progress.boxes[c.id].due <= now), progress, now, random).slice(0, DAILY.due);
  const learning = fresh.map((card, i) => ({ card, i })).sort((a, b) => chapterOf(a.card) - chapterOf(b.card) || stepOf(a.card) - stepOf(b.card) || a.i - b.i).map(x => x.card).slice(0, DAILY.fresh);
  const used = new Set([...due, ...learning].map(x => x.id));
  const spot = shuffle(spots.filter(s => !(s.id in progress.mistakes)), random).slice(0, DAILY.spot);
  spot.forEach(s => used.add(s.id));
  const missed = shuffle([...cards, ...quiz, ...spots].filter(x => x.id in progress.mistakes && !used.has(x.id)), random).slice(0, DAILY.mistakes);
  return [...due, ...learning, ...spot, ...missed];
}