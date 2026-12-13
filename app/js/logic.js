export const emptyProgress = () => ({ boxes: {}, mistakes: {}, history: [] });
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
const chapterOf = x => Number(/^ch(\d{2})-/.exec(x?.id)?.[1] ?? 99);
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
export function validateProgress(p) {
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!object(p) || !object(p.boxes) || !object(p.mistakes) || !Array.isArray(p.history)) return false;
  const id = s => /^ch\d{2}-[cq]\d{3}$/.test(s);
  return Object.entries(p.boxes).every(([k,v]) => id(k) && object(v) && Number.isInteger(v.box) && v.box >= 1 && v.box <= 5 && Number.isFinite(v.due) && v.due >= 0)
    && Object.entries(p.mistakes).every(([k,v]) => id(k) && (v === 0 || v === 1))
    && p.history.every(v => object(v) && Number.isInteger(v.score) && Number.isInteger(v.total) && v.total > 0 && v.score >= 0 && v.score <= v.total && Number.isFinite(v.at));
}
export function mergeProgress(a, b) {
  return { boxes: { ...a.boxes, ...b.boxes }, mistakes: { ...a.mistakes, ...b.mistakes }, history: [...a.history, ...b.history].sort((x,y) => x.at-y.at).slice(-20) };
}
