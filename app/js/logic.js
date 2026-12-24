export const emptyProgress = () => ({ boxes: {}, mistakes: {}, history: [], scores: {} });
/** Step 34. Every change that can be undone carries a time, so two copies can be merged again and again: the later change
 * wins, also when it is a removal. A change always gets a later time than the one it replaces, even if this device's clock is behind. */
const after = (now, ...before) => Math.max(now, ...before.map(t => (t ?? -1) + 1));
/** Counts are kept per device (by[device] = [right, total]) and added up. Without a device they count as shared. */
let device = '';
export const setDevice = id => { device = id || ''; };
function addCount(slot, right, total) {
  slot.right += right; slot.total += total;
  if (device) { const mine = (slot.by ??= {})[device] ??= [0, 0]; mine[0] += right; mine[1] += total; }
}
const sumBy = (by, i) => Object.values(by || {}).reduce((n, v) => n + v[i], 0);
/** What was counted before devices were told apart (step 33 and older) is the same history in both copies: the longer one counts. */
function mergeCounts(x, y) {
  const more = (p, q) => q[1] > p[1] || (q[1] === p[1] && q[0] > p[0]) ? q : p;
  const shared = v => [v.right - sumBy(v.by, 0), v.total - sumBy(v.by, 1)], base = more(shared(x), shared(y)), by = {};
  for (const id of new Set([...Object.keys(x.by || {}), ...Object.keys(y.by || {})])) by[id] = [...more(x.by?.[id] || [0, 0], y.by?.[id] || [0, 0])];
  return { right: base[0] + sumBy(by, 0), total: base[1] + sumBy(by, 1), ...(Object.keys(by).length && { by }) };
}
/** Text that is equal for equal data, whatever the order of the keys. */
export const stable = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
const BOX_DAYS = [0, 0, 1, 3, 7, 14];
/** When a card was last answered: its due date minus the interval of its box, so old saved progress has it too. `at` is only
 * there when the clock of this device was behind the answer it replaced; the due date always follows this device's clock. */
const boxTime = v => v.at ?? v.due - BOX_DAYS[v.box] * 86400000;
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
    const before = progress.boxes[id], at = after(now, before && boxTime(before));
    progress.boxes[id] = { box, due: now + BOX_DAYS[box] * 86400000, ...(at !== now && { at }) };
  }
  if (!correct || id in progress.mistakes) {
    // The time stays when the mistake is cleared: an older copy must not bring it back.
    const times = progress.mistakeTimes ??= {}; times[id] = after(now, times[id]);
    if (!correct) progress.mistakes[id] = 0;
    else if (++progress.mistakes[id] >= 2) delete progress.mistakes[id];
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
const SCORE_KINDS = ['quiz', 'spot', 'exercises', 'test'];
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
    const slot = (progress.scores[n] ??= {})[kind], entry = { score: v.score, total: v.total, at: after(at, slot?.last.at) };
    slot ? (slot.last = entry, slot.best = pickBest(slot.best, entry)) : (progress.scores[n][kind] = { last: entry, best: { ...entry } });
  }
  return progress;
}
export const TEST_SIZE = 15;
/** Step 26: what a chapter test can ask. Quiz, spot, and the exercise items the answer key decides that the app can check. */
export const testPool = data => [...data.quiz, ...(data.spot || []), ...(data.exercises || []).filter(x => (x.kind === 'choice' || x.kind === 'multi') && x.answer && !x.notInKey)];
/** Up to 15 questions, one rule (item.rules[0]) at a time in turn so the test spreads over the chapter; no question twice; shuffled. */
export function buildTest(data, random = Math.random, size = TEST_SIZE) {
  const seen = new Set(), groups = new Map();
  for (const item of shuffle(testPool(data), random)) {
    const text = JSON.stringify([item.prompt?.en ?? item.prompt, item.prompt?.ar ?? item.ar, item.highlight ?? item.word, item.occurrence ?? 1]);
    if (seen.has(item.id) || seen.has(text)) continue;
    seen.add(item.id); seen.add(text);
    const rule = item.rules?.[0] ?? '';
    if (!groups.has(rule)) groups.set(rule, []);
    groups.get(rule).push(item);
  }
  const queues = shuffle([...groups.values()], random), picked = [];
  while (picked.length < size && queues.some(q => q.length)) for (const q of queues) if (q.length && picked.length < size) picked.push(q.shift());
  return shuffle(picked, random);
}
/** picks = chosen option indexes. A multi item needs exactly the right set, or one of its `accept` sets (where the printed key
 * and the chapter disagree, both answers count). */
export function isRightAnswer(item, picks) {
  const right = Array.isArray(item.correct) ? item.correct : [item.correct];
  return [right, ...(item.accept || [])].some(set => picks.length === set.length && set.every(i => picks.includes(i)));
}
/** Records a finished test: every answer counts as in the quiz (wrong ones go to Mistakes) and the chapter's last and best test score. */
export function finishTest(progress, items, picks, at = Date.now()) {
  const results = items.map((item, i) => ({ id: item.id, correct: isRightAnswer(item, picks[i]) }));
  for (const r of results) record(progress, r.id, r.correct, false, at);
  recordScores(progress, 'test', results, at);
  const wrong = items.filter((_, i) => !results[i].correct);
  return { score: items.length - wrong.length, total: items.length, wrong, rules: [...new Set(wrong.map(x => x.rules?.[0]).filter(Boolean))] };
}
/** Step 27: Prepare for class. rules = the chapter's rules in learning (file) order. Only existing content, less of it where the chapter has less. */
export const PREPARE = { rules: 5, examples: 3, questions: 5 };
export function buildPrepare(data, rules = [], random = Math.random) {
  const main = rules.slice(0, PREPARE.rules);
  const examples = [], seen = new Set();
  const add = e => { const key = `${e.quran} ${e.ar}`; if (examples.length < PREPARE.examples && !seen.has(key)) { seen.add(key); examples.push(e); } };
  for (const rule of main) add({ rule, quran: rule.example.quran, ar: rule.example.ar });
  // Too few rule examples: cards that show a verse fragment.
  for (const card of data.cards) { const ar = card.front?.ar || card.back?.ar; if (card.quran && ar) add({ card, quran: card.quran, ar, translit: card.translit }); }
  // Easy questions: one per main rule in turn, together with the questions on none of them.
  const easy = shuffle(data.quiz.filter(x => x.step === 1 || x.step === 2), random), ids = main.map(r => r.id);
  const queues = [...ids.map(id => easy.filter(x => x.rules?.[0] === id)), easy.filter(x => !ids.includes(x.rules?.[0]))];
  const questions = [];
  while (questions.length < PREPARE.questions && queues.some(q => q.length)) for (const q of queues) if (q.length && questions.length < PREPARE.questions) questions.push(q.shift());
  questions.sort((a, b) => a.step - b.step);
  const numbered = (kind, key, list) => list.map((x, i) => ({ kind, [key]: x, n: i + 1, of: list.length }));
  const core = data.sheet?.coreIdea;
  return { main, more: rules.length - main.length, screens: [...(core ? [{ kind: 'core', text: core }] : []),
    ...numbered('rule', 'rule', main), ...numbered('example', 'example', examples), ...numbered('question', 'item', questions), { kind: 'end' }] };
}
/** Step 28: Look-alike sounds. A pair is named "ض/ظ"; it is offered on its own only when each letter has two or more words
 * (with one word the answer is known after hearing it once). */
export const pairKey = pair => pair.letters.join('/');
export const lookalikeItems = (data, key = 'all') => key === 'all' ? data.items : data.items.filter(x => x.pairs.includes(key));
export const lookalikePairs = data => data.pairs.filter(pair => pair.letters.every(l => lookalikeItems(data, pairKey(pair)).filter(x => x.letter === l).length >= 2));
/** One round: every word of the pair (or of all pairs) once, shuffled. Each question has its two letters in the pair's fixed
 * order and one word with the other letter to compare with afterwards. In "all", a word of two pairs takes one at random. */
export function buildLookalike(data, key = 'all', random = Math.random) {
  return shuffle(lookalikeItems(data, key), random).map(item => {
    const name = key === 'all' ? item.pairs[Math.floor(random() * item.pairs.length)] : key;
    const letters = name.split('/'), other = letters.find(l => l !== item.letter);
    return { item, pair: name, letters, compare: shuffle(lookalikeItems(data, name).filter(x => x.letter === other), random)[0] };
  });
}
/** progress.lookalike[letter] = { right, total, at, by? }: counted by the letter that was played. */
export function recordLookalike(progress, letter, right, at = Date.now()) {
  const slot = (progress.lookalike ??= {})[letter] ??= { right: 0, total: 0, at };
  addCount(slot, right ? 1 : 0, 1); slot.at = at;
  return progress;
}
function mergeLookalike(a = {}, b = {}) {
  const out = {};
  for (const letter of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[letter] || b[letter], y = b[letter] || a[letter];
    out[letter] = { ...mergeCounts(x, y), at: Math.max(x.at, y.at) };
  }
  return out;
}
/** Word split at the letter (with its vowel signs): [before, letter, after], or null. Zero-width joiners keep the Arabic
 * joined across the three pieces in browsers that shape each piece alone. */
export function splitLetter(word, letter) {
  const hit = new RegExp(`${letter}\\p{M}*`, 'u').exec(word); if (!hit) return null;
  const before = word.slice(0, hit.index), after = word.slice(hit.index + hit[0].length);
  const dual = /[\u0626\u0628\u062A-\u062E\u0633-\u063A\u0640-\u0647\u0649\u064A]/, base = /[\u0621-\u063A\u0640-\u064A\u0671]/g;
  const joinsBefore = letter !== '\u0621' && dual.test((before.match(base) || []).at(-1) || ' ');
  const joinsAfter = dual.test(letter) && ![undefined, '\u0621'].includes((after.match(base) || [])[0]);
  const zwj = '\u200D', l = joinsBefore ? zwj : '', r = joinsAfter ? zwj : '';
  return [before && before + l, l + hit[0] + r, after && r + after];
}
/** The letters of one written word: each base letter with its signs. start/end = offsets in the word; show = the letter with
 * zero-width joiners, so that it keeps the shape it has inside the word when it stands alone on a button. */
export function wordLetters(word) {
  const list = [...word.matchAll(/\P{M}\p{M}*/gu)].map(m => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
  const dual = /^[\u0626\u0628\u062A-\u062E\u0633-\u063A\u0640-\u0647\u0649\u064A]/, joins = /^[\u0622-\u063A\u0640-\u064A\u0671]/;
  return list.map((x, i) => ({ ...x, show: (i && dual.test(list[i - 1].text) && joins.test(x.text) ? '\u200D' : '') + x.text + (dual.test(x.text) && list[i + 1] && joins.test(list[i + 1].text) ? '\u200D' : '') }));
}
/** Tap questions. A place is [passage, word, letter] or, for whole words, [passage, word]; as a key "p.w.l" / "p.w". */
export const tapKey = place => place.join('.');
/** marks = Map(key -> label index | true). A target is met by any one of its places (with a right label, where there are labels).
 * Optional targets never count for or against. Every other mark is an extra. states = Map(key -> right | missed | wrong | also). */
export function gradeTap(item, marks) {
  const states = new Map(), extras = [], used = new Set();
  let found = 0, total = 0, bad = 0;
  const fits = (t, v) => t.label === undefined || !item.labels || [t.label].flat().includes(v);
  for (const t of item.targets) {
    const keys = t.at.map(tapKey), hit = keys.filter(k => marks.has(k)); hit.forEach(k => used.add(k));
    const right = hit.filter(k => fits(t, marks.get(k))), wrong = hit.filter(k => !right.includes(k));
    if (!t.optional) { total++; if (right.length && !wrong.length) found++; }
    if (wrong.length) bad++;
    right.forEach(k => states.set(k, t.optional ? 'also' : 'right')); wrong.forEach(k => states.set(k, 'wrong'));
    if (!hit.length && !t.optional) states.set(keys[0], 'missed');
  }
  const missed = new Set([...states].filter(([, s]) => s === 'missed').map(([k]) => k));
  for (const key of marks.keys()) if (!used.has(key)) {
    const [p, w, l] = key.split('.').map(Number), trap = (item.traps || []).find(t => t.at.some(k => tapKey(k) === key));
    const near = l !== undefined && [l - 1, l + 1].some(n => missed.has(`${p}.${w}.${n}`));
    states.set(key, 'wrong'); extras.push({ key, near, note: trap?.note });
  }
  return { ok: found === total && !bad && !extras.length, found, total, extras, states };
}
/** A hint for the marks so far. Level 1 says how much is left and where, later ones point at one word (key "p.w"). */
export function tapHint(item, marks, level) {
  const g = gradeTap(item, marks), wrong = [...g.states].filter(([, s]) => s === 'wrong').map(([k]) => k);
  const word = key => key.split('.').slice(0, 2).join('.');
  if (item.given) {
    const open = g.total - g.found - wrong.length;
    if (level === 1 || !wrong.length) return { text: wrong.length ? `${wrong.length} of your answers so far ${wrong.length === 1 ? 'is' : 'are'} not right.` : open > 0 ? 'Everything you have answered so far is right.' : 'All your answers are right.' };
    return { text: 'Look at this one again.', word: word(wrong[0]) };
  }
  const missed = [...g.states].filter(([, s]) => s === 'missed').map(([k]) => k);
  if (!missed.length && !wrong.length) return { text: g.total ? 'You have them all, and nothing extra.' : 'There is nothing to mark here.' };
  if (level === 1) {
    const per = new Map(); missed.forEach(k => { const ref = item.passages[Number(k.split('.')[0])].quran; per.set(ref, (per.get(ref) || 0) + 1); });
    const places = item.layout === 'words' ? '' : ` (${[...per].map(([ref, n]) => `${ref}: ${n}`).join(', ')})`;
    return { text: [missed.length && `Still to find: ${missed.length}${places}.`, wrong.length && `${wrong.length} of your marks ${wrong.length === 1 ? 'is' : 'are'} not right.`].filter(Boolean).join(' ') };
  }
  const missing = missed.length > 0;
  return { text: missing ? 'There is one in this word.' : 'Look at this mark again.', word: word(missing ? missed[0] : wrong[0]) };
}
/** What the learner answered, kept to talk about with a teacher: responses[id] = { first, last }, each { at, ok, picks | marks | text, hints? }.
 * Unlike `answers` it survives "Do it again". */
export function saveResponse(progress, n, id, ok, response = {}, now = Date.now()) {
  const state = (progress.discussion ??= {})[n] ??= { answers: {}, attempt: 1, firstTry: {} };
  const have = (state.responses ??= {})[id], entry = { at: after(now, have?.last.at), ok, ...response };
  state.responses[id] = { first: have?.first || entry, last: entry };
  return progress;
}
/** The learner's own question for the teacher at one item; an empty one is removed. questionTimes[id] = last change, removal included. */
export function saveQuestion(progress, n, id, text, now = Date.now()) {
  const state = (progress.discussion ??= {})[n] ??= { answers: {}, attempt: 1, firstTry: {} }, value = text.trim().slice(0, 500);
  if (value === (state.questions?.[id] || '')) return progress;
  (state.questionTimes ??= {})[id] = after(now, state.questionTimes[id]);
  if (value) (state.questions ??= {})[id] = value; else if (state.questions) delete state.questions[id];
  return progress;
}
const plainText = s => String(s || '').replace(/\*\*/g, '').trim();
const optionText = (item, i) => plainText([item.options[i]?.en, item.options[i]?.ar && displayArabic(item.options[i].ar)].filter(Boolean).join(' '));
/** One saved answer in words: { mine: [lines], right: [lines] }. */
export function describeResponse(item, r) {
  if (r.text && item.kind !== 'self') { const d = describeResponse(item, { ...r, text: undefined }); return { ...d, mine: [...d.mine, `I wrote: ${r.text}`] }; }
  if (item.kind === 'choice' || item.kind === 'multi') return { mine: (r.picks || []).map(i => optionText(item, i)), right: r.ok ? [] : [item.correct].flat().map(i => optionText(item, i)) };
  if (item.kind === 'self') return { mine: [r.text || '(answered aloud, nothing written)', r.ok ? 'I marked it: right' : 'I marked it: missed'], right: [] };
  if (item.kind === 'recite') return { mine: [r.ok ? 'Recited, I marked it: good' : 'Recited, I marked it: practise again'], right: [] };
  const marks = new Map(r.marks || []), g = gradeTap(item, marks), lines = { right: [], missed: [], wrong: [], also: [] };
  for (const [key, s] of g.states) {
    const [p, w, l] = key.split('.').map(Number), word = item.passages[p]?.ar.split(' ')[w]; if (!word) continue;
    const t = item.targets.find(x => x.at.some(k => tapKey(k) === key)), v = marks.get(key);
    const is = item.labels && t?.label !== undefined ? [t.label].flat().map(i => plainText(item.labels[i])).join(' / ') : '';
    const place = displayArabic(word) + (l === undefined ? '' : ` (${displayArabic(wordLetters(word)[l].text)})`);
    lines[s].push(place + (s === 'wrong' && Number.isInteger(v) && item.labels ? `: I chose ${plainText(item.labels[v])}${is ? `, it is ${is}` : ''}` : is ? `: ${is}` : ''));
  }
  const mine = [`${g.found} of ${g.total} right`]; if (lines.right.length) mine.push(`Right: ${lines.right.join('; ')}`); if (lines.wrong.length) mine.push(`Wrong: ${lines.wrong.join('; ')}`);
  return { mine, right: lines.missed.length ? [`Missed: ${lines.missed.join('; ')}`] : [] };
}
/** All saved answers of one chapter as plain text for the teacher. */
export function answersText({ chapter, title, discussion, exercises, state, onlyWrong = false }) {
  const out = [`Tajweed homework answers: Chapter ${chapter}${title ? `, ${title}` : ''}`, `DISCUSSION, book ${discussion.pages}`], byId = new Map(exercises.map(x => [x.id, x]));
  for (const t of discussion.tasks) t.items.forEach((id, i) => {
    const item = byId.get(id), r = state.responses?.[id]?.last, q = state.questions?.[id];
    if (!item || (!r && !q) || (onlyWrong && r?.ok && !q)) return;
    out.push('', `${t.task}, no. ${i + 1}: ${plainText(item.prompt.en)}${item.prompt.ar ? ` ${displayArabic(item.prompt.ar).replace(/\*\*/g, '')}` : ''}`);
    if (r) { const d = describeResponse(item, r); out.push(...d.mine.map((x, k) => (k ? `  ${x}` : `My answer: ${x}`)), ...d.right.map(x => `Right answer: ${x}`)); if (r.hints) out.push(`Hints used: ${r.hints}`); }
    if (q) out.push(`My question: ${q}`);
  });
  return out.join('\n');
}
/** The open mistakes that can be reviewed. Items that were taken out of a loaded chapter do not count. */
export function liveMistakes(progress, chapters) {
  const live = new Map(chapters.flatMap(c => [['c', c.cards], ['q', c.quiz], ['s', c.spot], ['e', c.exercises]].map(([k, list]) => [`ch${String(c.chapter).padStart(2, '0')}-${k}`, new Set((list || []).map(x => x.id))])));
  return Object.keys(progress.mistakes).filter(id => live.get(id.slice(0, 6))?.has(id) ?? true);
}
/** Removes the others from this device's copy. Not used on a merged copy that is sent back: a device with older chapters would put them in again. */
export function pruneMistakes(progress, chapters) {
  const live = new Set(liveMistakes(progress, chapters)), dead = Object.keys(progress.mistakes).filter(id => !live.has(id));
  for (const id of dead) { delete progress.mistakes[id]; delete progress.mistakeTimes?.[id]; }
  return dead.length > 0;
}
/** progress.prepared[chapter] = when its preparation was last finished. */
export function markPrepared(progress, n, at = Date.now()) {
  (progress.prepared ??= {})[n] = at;
  return progress;
}
/** Exercise items per chapter before step 24 (ids e001..eNNN): only these can be credited from old sessions. */
export const LEGACY_EXERCISES = { 2: 12, 3: 4, 4: 20, 5: 21, 6: 25, 7: 21, 8: 23, 9: 14, 10: 11, 11: 17, 12: 12, 13: 8 };
/** progress.discussion[chapter] = { answers: { id: true | false | null }, attempt, first?, last?, times?, restarted? }; null = answered,
 * result not saved. times[id] = when the answer was given or taken back ("Do this task again"); restarted = the last "Do it again". */
export const discussionState = (progress, n) => progress.discussion?.[n] || { answers: {}, attempt: 1 };
export function taskStatus(task, answers = {}) {
  const done = task.items.filter(id => id in answers);
  return { total: task.items.length, answered: done.length, right: done.filter(id => answers[id] === true).length,
    unknown: done.filter(id => answers[id] === null).length, done: done.length === task.items.length };
}
/** Status of a chapter's discussion. Optional tasks (challenges) are counted apart and never block completion. */
export function discussionStatus(discussion, state) {
  const tasks = discussion.tasks.map(t => ({ ...t, ...taskStatus(t, state.answers) }));
  const required = tasks.filter(t => !t.optional), optional = tasks.filter(t => t.optional);
  const requiredDone = required.filter(t => t.done).length;
  return { tasks, required: required.length, requiredDone, optional: optional.length, optionalDone: optional.filter(t => t.done).length,
    complete: required.length > 0 && requiredDone === required.length, started: tasks.some(t => t.answered > 0),
    first: state.first, last: state.last, attempt: state.attempt || 1 };
}
/** First answer of an item in this attempt; dates the chapter when it becomes complete. firstTry keeps the very first result
 * of each item (never overwritten, survives redo); noFirst = that history is gone for this chapter, so none is recorded. */
export function answerDiscussion(progress, n, discussion, id, correct, now = Date.now()) {
  progress.discussion ??= {};
  const state = progress.discussion[n] ??= { answers: {}, attempt: 1, firstTry: {} };
  if (id in state.answers) return progress;
  if (!state.noFirst && !(id in (state.firstTry ??= {}))) state.firstTry[id] = correct;
  const was = discussionStatus(discussion, state).complete;
  state.answers[id] = correct; (state.times ??= {})[id] = after(now, state.times[id], state.restarted);
  if (!was && discussionStatus(discussion, state).complete) { state.first ??= now; state.last = now; }
  return progress;
}
export function clearTask(progress, n, ids, now = Date.now()) {
  const state = progress.discussion?.[n];
  if (state) for (const id of ids) if (id in state.answers) { delete state.answers[id]; (state.times ??= {})[id] = after(now, state.times[id], state.restarted); }
  return progress;
}
/** "Do it again": a new attempt; the completion dates stay. */
export function restartDiscussion(progress, n, now = Date.now()) {
  const state = progress.discussion?.[n];
  if (state) { state.restarted = after(now, state.restarted, ...Object.values(state.times || {})); state.answers = {}; delete state.times; state.attempt = (state.attempt || 1) + 1; }
  return progress;
}
/** Progress saved before step 24: credit only what the old Exercises mode shows was answered. A finished session of a whole
 * chapter counts every item of that session; otherwise only missed items (still in Mistakes) count. Returns { progress, changed }. */
export function seedDiscussion(progress, chapters = []) {
  if (progress.discussion !== undefined) return { progress, changed: false };
  const discussion = {};
  for (const [n, count] of Object.entries(LEGACY_EXERCISES)) {
    const ids = Array.from({ length: count }, (_, i) => `ch${n.padStart(2, '0')}-e${String(i + 1).padStart(3, '0')}`);
    const scores = progress.scores?.[n]?.exercises;
    const full = [scores?.last, scores?.best].find(s => s?.total === count);
    const answers = {};
    if (full) {
      const wrong = count - full.score, listed = ids.filter(id => id in progress.mistakes).length;
      for (const id of ids) answers[id] = !wrong ? true : listed === wrong ? !(id in progress.mistakes) : null;
    } else for (const id of ids) if (id in progress.mistakes) answers[id] = false;
    if (!Object.keys(answers).length) continue;
    const state = discussion[n] = { answers, attempt: 1 };
    const meta = chapters.find(c => c.chapter === Number(n))?.discussion;
    if (meta && full && discussionStatus(meta, state).complete) state.first = state.last = full.at;
  }
  return { progress: { ...progress, discussion }, changed: Object.keys(discussion).length > 0 };
}
/** Progress saved before first results were kept (step 25): nothing is invented. A redone chapter, or one played in the old
 * repeatable Exercises mode, gets noFirst. Otherwise the saved answers are first results, except that an item still in
 * Mistakes without a saved wrong answer was tried before (result of the first try unknown). Mutates; true if changed. */
export function seedFirstTry(progress) {
  let changed = false;
  for (const [n, state] of Object.entries(progress.discussion || {})) {
    if (state.firstTry) continue;
    changed = true;
    if (state.attempt > 1 || progress.scores?.[n]?.exercises) { state.noFirst = true; state.firstTry = {}; continue; }
    state.firstTry = { ...state.answers };
    for (const id of Object.keys(progress.mistakes))
      if (id.startsWith(`ch${n.padStart(2, '0')}-e`) && state.firstTry[id] !== false) state.firstTry[id] = null;
  }
  return changed;
}
const dayOf = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** Step 25: the plain-text homework summary of one chapter. No personal data. Only choice, multi and tap items are checked by the
 * app, so only they count as "right first time"; recite and self items are reported as self-marked. */
export function homeworkSummary({ chapter, title, discussion, exercises, state, note = '' }) {
  const s = discussionStatus(discussion, state), firstTry = state.firstTry || {};
  const kind = new Map(exercises.map(x => [x.id, x.kind]));
  const tried = id => id in state.answers || id in firstTry;
  const all = s.tasks.flatMap(t => t.items.map((id, i) => ({ id, no: i + 1, task: t.task, optional: Boolean(t.optional), kind: kind.get(id) })));
  const checkable = x => ['choice', 'multi', 'tap'].includes(x.kind);
  const main = all.filter(x => !x.optional);
  const lines = [`Tajweed homework: Chapter ${chapter}${title ? `, ${title}` : ''}`, `DISCUSSION, book ${discussion.pages}`,
    s.complete || s.first ? `Completed${s.first ? ` ${dayOf(s.first)}` : ''}` : `In progress, ${s.requiredDone} of ${s.required} tasks`];
  const done = list => list.filter(x => tried(x.id) || Boolean(s.first)).length;
  const answered = main.filter(x => checkable(x) && x.id in firstTry);
  const known = !state.noFirst && answered.every(x => firstTry[x.id] !== null)
    // Every item answered now must have a first result, or the numbers would be incomplete.
    && all.every(x => !(x.id in state.answers) || x.id in firstTry);
  if (known && answered.length) {
    const right = answered.filter(x => firstTry[x.id] === true).length, total = main.filter(checkable).length;
    lines.push(answered.length === total ? `Right first time: ${right} of ${total} items with a checkable answer`
      : `Right first time: ${right} of ${answered.length} checkable items answered so far (${total} in all)`);
  }
  for (const [label, k] of [['Recited, self-marked', 'recite'], ['Written answers, self-marked', 'self']]) {
    const list = main.filter(x => x.kind === k);
    if (list.length) lines.push(`${label}: ${done(list)} of ${list.length}`);
  }
  if (s.optional) {
    const tasks = s.tasks.filter(t => t.optional);
    lines.push(`Challenges (optional, counted apart): ${tasks.filter(t => t.items.every(tried)).length} of ${tasks.length} done`);
  }
  if (known) {
    const places = list => [...new Set(list.map(x => x.task))].map(task => `${task} no. ${list.filter(x => x.task === task).map(x => x.no).join(', ')}`).join('; ');
    const wrong = all.filter(x => checkable(x) && firstTry[x.id] === false);
    if (wrong.length) lines.push(`Wrong first time: ${places(wrong)}`);
    else if (answered.length) lines.push('Wrong first time: none');
    const own = all.filter(x => !checkable(x) && firstTry[x.id] === false);
    if (own.length) lines.push(`Marked by me as not right first time: ${places(own)}`);
  }
  const extra = note.replace(/\s+/g, ' ').trim();
  if (extra) lines.push(`Note: ${extra}`);
  return lines.join('\n');
}
/** After a merge two half-done copies can add up to a finished chapter: give it the date of the latest answer (the same on every device). */
export function stampDiscussion(progress, chapters, now = Date.now()) {
  for (const c of chapters) {
    const state = progress.discussion?.[c.chapter];
    if (state && c.discussion && !state.first && discussionStatus(c.discussion, state).complete) {
      const times = Object.keys(state.answers).map(id => state.times?.[id]).filter(Number.isFinite);
      state.first = state.last = times.length ? Math.max(...times) : now;
    }
  }
  return progress;
}
/** The best of two by an order: [numbers], compared from the left. */
const best = (list, rank) => list.reduce((p, q) => { const x = rank(p), y = rank(q), i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && y[i] > x[i] ? q : p; });
const keysOf = (...maps) => new Set(maps.flatMap(m => Object.keys(m || {})));
/** Two copies of open and cleared mistakes: the later change wins. Without times (older progress) an open mistake stays. */
function mergeMistakes(a, b) {
  const mistakes = {}, mistakeTimes = {};
  for (const id of keysOf(a.mistakes, b.mistakes, a.mistakeTimes, b.mistakeTimes)) {
    const copies = [a, b].map(p => ({ at: p.mistakeTimes?.[id] ?? -1, count: p.mistakes[id] })).filter(c => c.at >= 0 || c.count !== undefined);
    const win = best(copies, c => [c.at, c.count === undefined ? 0 : 2 - c.count]);
    if (win.count !== undefined) mistakes[id] = win.count;
    if (win.at >= 0) mistakeTimes[id] = win.at;
  }
  return { mistakes, ...(Object.keys(mistakeTimes).length && { mistakeTimes }) };
}
/** Answers of one chapter: per question the later answer or removal wins. "Do it again" ends every answer given before it.
 * Older progress has no times: the higher attempt counts, and the same attempt adds up (a result beats "unknown", wrong beats right). */
function mergeAnswers(x, y) {
  const attempt = Math.max(x.attempt, y.attempt), restarted = Math.max(x.restarted ?? -1, y.restarted ?? -1), answers = {}, times = {};
  for (const id of keysOf(x.answers, y.answers, x.times, y.times)) {
    const copies = [x, y].map(s => ({ at: s.times?.[id] ?? -1, has: id in s.answers, ok: s.answers[id], attempt: s.attempt }))
      .filter(c => c.at >= 0 ? c.at >= restarted : c.has && restarted < 0 && c.attempt === attempt);
    if (!copies.length) continue;
    const win = best(copies, c => [c.at, !c.has ? 0 : c.ok === null ? 1 : c.ok ? 2 : 3]);
    if (win.has) answers[id] = win.ok;
    if (win.at >= 0) times[id] = win.at;
  }
  return { answers, attempt, ...(Object.keys(times).length && { times }), ...(restarted >= 0 && { restarted }) };
}
/** Questions for the teacher: the later text or removal wins. Two different texts from before step 34 are both kept. */
function mergeQuestions(x, y) {
  const questions = {}, questionTimes = {};
  const join = (p, q) => {
    if (p === q) return p;
    const parts = [...new Set([p, q].flatMap(t => t.split(' / ')))].sort();
    return parts.filter(t => !parts.some(u => u !== t && u.includes(t))).join(' / ').slice(0, 500);
  };
  for (const id of keysOf(x.questions, y.questions, x.questionTimes, y.questionTimes)) {
    const [p, q] = [x, y].map(s => ({ at: s.questionTimes?.[id] ?? -1, text: s.questions?.[id] || '' }));
    const at = Math.max(p.at, q.at), text = p.at !== q.at ? (p.at > q.at ? p : q).text : !p.text || !q.text ? p.text || q.text : at < 0 ? join(p.text, q.text) : p.text > q.text ? p.text : q.text;
    if (text) questions[id] = text;
    if (at >= 0) questionTimes[id] = at;
  }
  return { ...(Object.keys(questions).length && { questions }), ...(Object.keys(questionTimes).length && { questionTimes }) };
}
function mergeDiscussion(a = {}, b = {}) {
  const out = {};
  for (const n of keysOf(a, b)) {
    const x = a[n] || b[n], y = b[n] || a[n];
    const first = [x.first, y.first].filter(Number.isFinite), last = [x.last, y.last].filter(Number.isFinite);
    // First results from two copies: never claim more than either one does (wrong beats unknown beats right).
    let firstTry;
    if (x.firstTry || y.firstTry) {
      firstTry = { ...x.firstTry };
      for (const [id, v] of Object.entries(y.firstTry || {})) firstTry[id] = !(id in firstTry) ? v : firstTry[id] === false || v === false ? false : firstTry[id] === null || v === null ? null : true;
    }
    const responses = {};
    for (const id of keysOf(x.responses, y.responses)) {
      const r = x.responses?.[id] || y.responses[id], h = y.responses?.[id] || r;
      const pick = (p, q, sign) => p.at !== q.at ? ((q.at - p.at) * sign > 0 ? q : p) : stable(q) > stable(p) ? q : p;
      responses[id] = { first: pick(r.first, h.first, -1), last: pick(r.last, h.last, 1) };
    }
    out[n] = { ...(Object.keys(responses).length && { responses }), ...mergeQuestions(x, y), ...mergeAnswers(x, y), ...(first.length && { first: Math.min(...first) }), ...(last.length && { last: Math.max(...last) }),
      ...(firstTry && { firstTry }), ...((x.noFirst || y.noFirst) && { noFirst: true }) };
  }
  return out;
}
/** Step 33, "Practise what I missed". The places of one missed Discussion answer and the rules each one is about.
 * A tap answer counts only the places that were missed or wrong: the rule of the right label there (a target's own `rule`
 * wins; an unlabelled item has its `rules`), plus the rule of a wrongly chosen label (the two get mixed up). */
export function missedPlaces(item, response) {
  const all = item.rules || [];
  if (response?.ok) return response.hints > 0 ? [{ rules: all }] : [];
  if (item.kind !== 'tap' || !response?.marks) return [{ rules: all }];
  const marks = new Map(response.marks), graded = gradeTap(item, marks), targets = new Map(), out = [];
  item.targets.forEach(t => t.at.forEach(k => targets.set(tapKey(k), t)));
  const labelled = Boolean(item.labels && item.labelRules), ruleOf = i => (labelled ? item.labelRules[i] : null) || null;
  for (const [key, state] of graded.states) {
    if (state !== 'missed' && state !== 'wrong') continue;
    const t = targets.get(key), v = marks.get(key);
    if (!t) { const note = graded.extras.find(x => x.key === key)?.note; out.push({ key, rules: all, extra: true, ...(note && { note }) }); continue; }
    const right = t.rule ? [t.rule] : labelled ? [ruleOf([t.label].flat()[0])].filter(Boolean) : all;
    const chose = state === 'wrong' && Number.isInteger(v) ? ruleOf(v) : null;
    out.push({ key, rules: right, ...(chose && !right.includes(chose) && { chose }), ...(t.note && { note: t.note }) });
  }
  return out.length ? out : [{ rules: all }];
}
/** What is missed in the Discussion of these chapters, from the latest answer to each question. { rules, other }: rules
 * sorted by number of misses (an answer that needed hints counts half), then most recent, each
 * { rule, misses, weak, at, places: [{ item, chapter, key?, weak, chose?, note?, at }], items: [ids], mixedWith: [rules] };
 * other = missed questions that are about no rule. */
export function missedRules(progress, chapters) {
  const rules = new Map(), other = [];
  const entry = rule => rules.get(rule) || rules.set(rule, { rule, misses: 0, weak: 0, at: 0, places: [], items: [], mixedWith: [] }).get(rule);
  const link = (a, b) => { const list = entry(a).mixedWith; if (a !== b && !list.includes(b)) list.push(b); };
  for (const c of chapters) {
    const state = progress.discussion?.[c.chapter]; if (!state) continue;
    for (const item of c.exercises || []) {
      const response = state.responses?.[item.id]?.last;
      if (response ? response.ok && !(response.hints > 0) : state.answers?.[item.id] !== false) continue;
      const weak = Boolean(response?.ok), at = response?.at ?? state.last ?? 0;
      let used = false;
      for (const place of missedPlaces(item, response)) {
        for (const rule of new Set([...place.rules, ...(place.chose ? [place.chose] : [])])) {
          const e = entry(rule); used = true;
          e[weak ? 'weak' : 'misses']++; e.at = Math.max(e.at, at);
          e.places.push({ item: item.id, chapter: c.chapter, weak, at, ...(place.key && { key: place.key }), ...(place.chose && { chose: place.chose }), ...(place.note && { note: place.note }), ...(place.extra && { extra: true }) });
          if (!e.items.includes(item.id)) e.items.push(item.id);
        }
        if (place.chose) for (const rule of place.rules) { link(rule, place.chose); link(place.chose, rule); }
      }
      if (!used) other.push({ item: item.id, chapter: c.chapter, weak, at });
    }
  }
  const score = e => e.misses + e.weak / 2;
  return { rules: [...rules.values()].sort((a, b) => score(b) - score(a) || b.at - a.at || a.rule.localeCompare(b.rule)), other: other.sort((a, b) => b.at - a.at) };
}
const dayOfPractice = t => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
/** The latest time per half hour, the last sixty: always enough to see two days, and the same on devices in different time zones. */
function cleanTimes(times) {
  const slots = new Map();
  for (const t of times) { const slot = Math.floor(t / 1800000); slots.set(slot, Math.max(t, slots.get(slot) ?? t)); }
  return [...slots.values()].sort((a, b) => a - b).slice(-60);
}
/** A missed rule is done when, after the last miss, its new āyāt were all right without hints in sessions on two days. */
export const ruleDone = (entry, lastMiss) => new Set((entry?.clean || []).filter(t => t > lastMiss).map(dayOfPractice)).size >= 2;
export const openMissed = (missed, progress) => missed.rules.filter(r => !ruleDone(progress.practice?.[r.rule], r.at));
/** progress.practice[rule] = { right, total, at, clean: [times], seen: { itemId: time }, by? }. result = { right, total, clean, ids }. */
export function recordPractice(progress, rule, { right, total, clean, ids = [] }, at = Date.now()) {
  const e = (progress.practice ??= {})[rule] ??= { right: 0, total: 0, at, clean: [], seen: {} };
  addCount(e, right, total); e.at = at;
  e.clean = cleanTimes(clean ? [...(e.clean || []), at] : e.clean || []);
  for (const id of ids) (e.seen ??= {})[id] = at;
  return progress;
}
function mergePractice(a = {}, b = {}) {
  const out = {};
  for (const rule of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[rule] || b[rule], y = b[rule] || a[rule], seen = {};
    for (const id of Object.keys({ ...x.seen, ...y.seen }).sort()) seen[id] = Math.max(x.seen?.[id] ?? 0, y.seen?.[id] ?? 0);
    out[rule] = { ...mergeCounts(x, y), at: Math.max(x.at, y.at), clean: cleanTimes([...(x.clean || []), ...(y.clean || [])]), seen };
  }
  return out;
}
/** A session: at most three rules, about ten minutes. */
export const MISSED = { rules: 3, cards: 3, fresh: 3, other: 2 };
/** entries = open rules from missedRules (in their order); pools = { cards, spots, quiz, practice, exercises } (arrays).
 * Per rule: what was missed, the how-to, cards not yet known first, new āyāt to tap (else spot, then quiz items), then
 * the missed question again. No item twice. Returns { rules: [ids], steps: [{ kind, rule, item?, entry?, check? }] };
 * check marks the items that decide whether the session counted for the rule. */
export function buildMissed(entries, pools, progress, { other = [], random = Math.random } = {}) {
  const used = new Set(), steps = [], byId = new Map((pools.exercises || []).map(x => [x.id, x]));
  const list = entries.slice(0, MISSED.rules);
  const take = (from, n) => { const got = []; for (const x of from) { if (got.length >= n) break; if (!used.has(x.id)) { used.add(x.id); got.push(x); } } return got; };
  const wordCount = x => (x.passages || []).reduce((n, p) => n + p.ar.split(' ').length, 0);
  for (const entry of list) {
    const rule = entry.rule, has = x => x.rules?.includes(rule), seen = progress.practice?.[rule]?.seen || {};
    const mixed = x => entry.mixedWith.some(r => x.rules.includes(r)) ? 0 : 1;
    steps.push({ kind: 'missed', rule, entry }, { kind: 'howto', rule });
    const known = x => Number((progress.boxes[x.id]?.box || 1) >= 3);
    const cards = take(shuffle((pools.cards || []).filter(has), random).sort((a, b) => known(a) - known(b) || stepOf(a) - stepOf(b)), MISSED.cards);
    for (const item of cards) steps.push({ kind: 'card', rule, item });
    // New āyāt: both of two mixed-up rules first, then the ones not yet practised, short ones first.
    const fresh = take(shuffle((pools.practice || []).filter(has), random).sort((a, b) => mixed(a) - mixed(b) || (seen[a.id] || 0) - (seen[b.id] || 0) || wordCount(a) - wordCount(b)), MISSED.fresh)
      .map(item => ({ kind: 'tap', rule, item, check: true }));
    for (const [kind, pool] of [['spot', pools.spots], ['quiz', pools.quiz]]) {
      if (fresh.length >= 2) break;
      const more = take(shuffle((pool || []).filter(has), random).sort((a, b) => (seen[a.id] || 0) - (seen[b.id] || 0)), MISSED.fresh - fresh.length);
      for (const item of more) fresh.push({ kind, rule, item, check: true });
    }
    steps.push(...fresh);
    const again = take([...entry.places].sort((a, b) => b.at - a.at).map(p => byId.get(p.item)).filter(Boolean), 1);
    for (const item of again) steps.push({ kind: 'again', rule, item, ...(!fresh.length && { check: true }) });
  }
  for (const item of take(other.map(x => byId.get(x.item)).filter(Boolean), MISSED.other)) steps.push({ kind: 'again', item });
  return { rules: list.map(x => x.rule), steps };
}
/** Older saved progress has no scores: give it an empty map. */
export const normalizeProgress = p => ({ ...p, scores: p.scores ?? {},
  ...(p.practice && { practice: Object.fromEntries(Object.entries(p.practice).map(([rule, e]) => [rule, { ...e, clean: cleanTimes(e.clean || []), seen: { ...e.seen } }])) }) });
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
  const id = s => /^ch\d{2}-[cqsep]\d{3}$/.test(s), count = v => Number.isInteger(v) && v >= 0;
  const times = (v, ok) => v === undefined || (object(v) && Object.entries(v).every(([k, at]) => ok.test(k) && Number.isFinite(at) && at >= 0));
  const anyId = /^ch\d{2}-[cqsep]\d{3}$/, exerciseId = /^ch\d{2}-e\d{3}$/;
  // Counts per device never add up to more than the whole.
  const shares = v => v.by === undefined || (object(v.by) && Object.entries(v.by).every(([k, c]) => /^[a-z0-9]{4,32}$/.test(k) && Array.isArray(c) && c.length === 2 && c.every(count) && c[0] <= c[1])
    && sumBy(v.by, 0) <= v.right && sumBy(v.by, 1) <= v.total && v.right - sumBy(v.by, 0) <= v.total - sumBy(v.by, 1));
  const entry = v => object(v) && Number.isInteger(v.score) && Number.isInteger(v.total) && v.total > 0 && v.score >= 0 && v.score <= v.total && Number.isFinite(v.at);
  return Object.entries(p.boxes).every(([k,v]) => id(k) && object(v) && Number.isInteger(v.box) && v.box >= 1 && v.box <= 5 && Number.isFinite(v.due) && v.due >= 0 && (v.at === undefined || (Number.isFinite(v.at) && v.at >= 0)))
    && Object.entries(p.mistakes).every(([k,v]) => id(k) && (v === 0 || v === 1))
    && times(p.mistakeTimes, anyId)
    && p.history.every(entry)
    && (p.scores === undefined || (object(p.scores) && Object.entries(p.scores).every(([n, kinds]) => /^\d+$/.test(n) && object(kinds)
      && Object.entries(kinds).every(([k, v]) => SCORE_KINDS.includes(k) && object(v) && entry(v.last) && entry(v.best)))))
    && (p.lookalike === undefined || (object(p.lookalike) && Object.entries(p.lookalike).every(([letter, v]) => /^[\u0621-\u064A]$/.test(letter) && object(v)
      && Number.isInteger(v.right) && Number.isInteger(v.total) && v.total > 0 && v.right >= 0 && v.right <= v.total && Number.isFinite(v.at) && shares(v))))
    && (p.practice === undefined || (object(p.practice) && Object.entries(p.practice).every(([rule, v]) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(rule) && object(v)
      && count(v.right) && count(v.total) && v.right <= v.total && Number.isFinite(v.at) && shares(v)
      && (v.clean === undefined || (Array.isArray(v.clean) && v.clean.every(Number.isFinite)))
      && (v.seen === undefined || (object(v.seen) && Object.entries(v.seen).every(([k, at]) => id(k) && Number.isFinite(at)))))))
    && (p.prepared === undefined || (object(p.prepared) && Object.entries(p.prepared).every(([n, at]) => /^\d+$/.test(n) && Number.isFinite(at))))
    && (p.discussion === undefined || (object(p.discussion) && Object.entries(p.discussion).every(([n, s]) => /^\d+$/.test(n) && object(s)
      && Number.isInteger(s.attempt) && s.attempt >= 1 && object(s.answers)
      && Object.entries(s.answers).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && (v === true || v === false || v === null))
      && times(s.times, exerciseId) && times(s.questionTimes, exerciseId) && (s.restarted === undefined || (Number.isFinite(s.restarted) && s.restarted >= 0))
      && ['first', 'last'].every(k => s[k] === undefined || Number.isFinite(s[k]))
      && (s.noFirst === undefined || typeof s.noFirst === 'boolean')
      && (s.questions === undefined || (object(s.questions) && Object.entries(s.questions).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && typeof v === 'string')))
      && (s.responses === undefined || (object(s.responses) && Object.entries(s.responses).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && object(v) && [v.first, v.last].every(r => object(r)
        && Number.isFinite(r.at) && typeof r.ok === 'boolean' && (r.text === undefined || typeof r.text === 'string') && (r.picks === undefined || (Array.isArray(r.picks) && r.picks.every(Number.isInteger)))
        && (r.marks === undefined || (Array.isArray(r.marks) && r.marks.every(m => Array.isArray(m) && /^\d+\.\d+(\.\d+)?$/.test(m[0]) && (m[1] === true || Number.isInteger(m[1])))))))))
      && (s.firstTry === undefined || (object(s.firstTry) && Object.entries(s.firstTry).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && (v === true || v === false || v === null)))))));
}
/** Two copies of the progress as one. The order does not matter, merging again changes nothing, and an older copy never undoes
 * a newer change (step 34; tested as such in tests-app/merge.test.mjs). The inputs are not modified. */
export function mergeProgress(a, b) {
  const scores = {};
  for (const src of [a.scores || {}, b.scores || {}]) for (const [n, kinds] of Object.entries(src)) for (const [k, v] of Object.entries(kinds)) {
    const have = (scores[n] ??= {})[k];
    scores[n][k] = have ? { last: best([have.last, v.last], e => [e.at, e.total, e.score]), best: pickBest(have.best, v.best) } : { last: v.last, best: v.best };
  }
  const boxes = {};
  for (const id of keysOf(a.boxes, b.boxes)) boxes[id] = { ...best([a.boxes[id], b.boxes[id]].filter(Boolean), v => [boxTime(v), -v.box]) };
  const history = [...new Map([...a.history, ...b.history].map(h => [`${h.at} ${h.total} ${h.score}`, h])).values()].sort((x, y) => x.at - y.at || x.total - y.total || x.score - y.score).slice(-20);
  const prepared = { ...a.prepared };
  for (const [n, at] of Object.entries(b.prepared || {})) prepared[n] = Math.max(at, prepared[n] ?? at);
  return { ...((a.practice || b.practice) && { practice: mergePractice(a.practice, b.practice) }), ...((a.lookalike || b.lookalike) && { lookalike: mergeLookalike(a.lookalike, b.lookalike) }), ...((a.prepared || b.prepared) && { prepared }), boxes, ...mergeMistakes(a, b), history, scores,
    ...((a.discussion || b.discussion) && { discussion: mergeDiscussion(a.discussion, b.discussion) }) };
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