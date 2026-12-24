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
    const entry = { score: v.score, total: v.total, at }, slot = (progress.scores[n] ??= {})[kind];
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
/** progress.lookalike[letter] = { right, total, at }: counted by the letter that was played. */
export function recordLookalike(progress, letter, right, at = Date.now()) {
  const slot = (progress.lookalike ??= {})[letter] ??= { right: 0, total: 0, at };
  slot.total++; if (right) slot.right++; slot.at = at;
  return progress;
}
/** Two copies of the counts: the one with more answers wins, so importing your own backup never counts twice. */
function mergeLookalike(a = {}, b = {}) {
  const out = { ...a };
  for (const [letter, v] of Object.entries(b)) { const have = out[letter]; if (!have || v.total > have.total || (v.total === have.total && v.at > have.at)) out[letter] = v; }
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
  const state = (progress.discussion ??= {})[n] ??= { answers: {}, attempt: 1, firstTry: {} }, entry = { at: now, ok, ...response };
  const have = (state.responses ??= {})[id];
  state.responses[id] = { first: have?.first || entry, last: entry };
  return progress;
}
/** The learner's own question for the teacher at one item; an empty one is removed. */
export function saveQuestion(progress, n, id, text) {
  const state = (progress.discussion ??= {})[n] ??= { answers: {}, attempt: 1, firstTry: {} }, value = text.trim().slice(0, 500);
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
/** Discussion items that no longer exist (the book's questions are now one item each): their old mistakes can never be reviewed. */
export function pruneMistakes(progress, chapters) {
  let changed = false;
  for (const c of chapters) {
    const live = new Set((c.exercises || []).map(x => x.id)), prefix = `ch${String(c.chapter).padStart(2, '0')}-e`;
    for (const id of Object.keys(progress.mistakes)) if (id.startsWith(prefix) && !live.has(id)) { delete progress.mistakes[id]; changed = true; }
  }
  return changed;
}
/** progress.prepared[chapter] = when its preparation was last finished. */
export function markPrepared(progress, n, at = Date.now()) {
  (progress.prepared ??= {})[n] = at;
  return progress;
}
/** Exercise items per chapter before step 24 (ids e001..eNNN): only these can be credited from old sessions. */
export const LEGACY_EXERCISES = { 2: 12, 3: 4, 4: 20, 5: 21, 6: 25, 7: 21, 8: 23, 9: 14, 10: 11, 11: 17, 12: 12, 13: 8 };
/** progress.discussion[chapter] = { answers: { id: true | false | null }, attempt, first?, last? }; null = answered, result not saved. */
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
  state.answers[id] = correct;
  if (!was && discussionStatus(discussion, state).complete) { state.first ??= now; state.last = now; }
  return progress;
}
export function clearTask(progress, n, ids) {
  const state = progress.discussion?.[n];
  if (state) for (const id of ids) delete state.answers[id];
  return progress;
}
/** "Do it again": a new attempt; the completion dates stay. */
export function restartDiscussion(progress, n) {
  const state = progress.discussion?.[n];
  if (state) { state.answers = {}; state.attempt = (state.attempt || 1) + 1; }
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
/** After a merge two half-done copies can add up to a finished chapter: give it a date. */
export function stampDiscussion(progress, chapters, now = Date.now()) {
  for (const c of chapters) {
    const state = progress.discussion?.[c.chapter];
    if (state && c.discussion && !state.first && discussionStatus(c.discussion, state).complete) state.first = state.last = now;
  }
  return progress;
}
function mergeDiscussion(a = {}, b = {}) {
  const out = {};
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[n], y = b[n];
    if (!x || !y) { const only = x || y; out[n] = { ...only, answers: { ...only.answers }, ...(only.firstTry && { firstTry: { ...only.firstTry } }) }; continue; }
    // A newer attempt replaces an older one; the same attempt on two devices adds up.
    const answers = { ...(y.attempt > x.attempt ? y : x).answers };
    if (x.attempt === y.attempt) for (const [id, v] of Object.entries(y.answers)) if (v !== null || !(id in answers)) answers[id] = v;
    const first = [x.first, y.first].filter(Number.isFinite), last = [x.last, y.last].filter(Number.isFinite);
    // First results from two copies: never claim more than either one does (wrong beats unknown beats right).
    let firstTry;
    if (x.firstTry || y.firstTry) {
      firstTry = { ...x.firstTry };
      for (const [id, v] of Object.entries(y.firstTry || {})) firstTry[id] = !(id in firstTry) ? v : firstTry[id] === false || v === false ? false : firstTry[id] === null || v === null ? null : true;
    }
    const responses = { ...x.responses };
    for (const [id, r] of Object.entries(y.responses || {})) { const h = responses[id]; responses[id] = !h ? r : { first: r.first.at < h.first.at ? r.first : h.first, last: r.last.at > h.last.at ? r.last : h.last }; }
    const questions = { ...x.questions };
    for (const [id, q] of Object.entries(y.questions || {})) questions[id] = !questions[id] || questions[id].includes(q) ? questions[id] || q : q.includes(questions[id]) ? q : `${questions[id]} / ${q}`.slice(0, 500);
    out[n] = { ...(Object.keys(responses).length && { responses }), ...(Object.keys(questions).length && { questions }), answers, attempt: Math.max(x.attempt, y.attempt), ...(first.length && { first: Math.min(...first) }), ...(last.length && { last: Math.max(...last) }),
      ...(firstTry && { firstTry }), ...((x.noFirst || y.noFirst) && { noFirst: true }) };
  }
  return out;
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
      && Object.entries(kinds).every(([k, v]) => SCORE_KINDS.includes(k) && object(v) && entry(v.last) && entry(v.best)))))
    && (p.lookalike === undefined || (object(p.lookalike) && Object.entries(p.lookalike).every(([letter, v]) => /^[\u0621-\u064A]$/.test(letter) && object(v)
      && Number.isInteger(v.right) && Number.isInteger(v.total) && v.total > 0 && v.right >= 0 && v.right <= v.total && Number.isFinite(v.at))))
    && (p.prepared === undefined || (object(p.prepared) && Object.entries(p.prepared).every(([n, at]) => /^\d+$/.test(n) && Number.isFinite(at))))
    && (p.discussion === undefined || (object(p.discussion) && Object.entries(p.discussion).every(([n, s]) => /^\d+$/.test(n) && object(s)
      && Number.isInteger(s.attempt) && s.attempt >= 1 && object(s.answers)
      && Object.entries(s.answers).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && (v === true || v === false || v === null))
      && ['first', 'last'].every(k => s[k] === undefined || Number.isFinite(s[k]))
      && (s.noFirst === undefined || typeof s.noFirst === 'boolean')
      && (s.questions === undefined || (object(s.questions) && Object.entries(s.questions).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && typeof v === 'string')))
      && (s.responses === undefined || (object(s.responses) && Object.entries(s.responses).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && object(v) && [v.first, v.last].every(r => object(r)
        && Number.isFinite(r.at) && typeof r.ok === 'boolean' && (r.text === undefined || typeof r.text === 'string') && (r.picks === undefined || (Array.isArray(r.picks) && r.picks.every(Number.isInteger)))
        && (r.marks === undefined || (Array.isArray(r.marks) && r.marks.every(m => Array.isArray(m) && /^\d+\.\d+(\.\d+)?$/.test(m[0]) && (m[1] === true || Number.isInteger(m[1])))))))))
      && (s.firstTry === undefined || (object(s.firstTry) && Object.entries(s.firstTry).every(([k, v]) => /^ch\d{2}-e\d{3}$/.test(k) && (v === true || v === false || v === null)))))));
}
export function mergeProgress(a, b) {
  const scores = {};
  for (const src of [a.scores || {}, b.scores || {}]) for (const [n, kinds] of Object.entries(src)) for (const [k, v] of Object.entries(kinds)) {
    const have = (scores[n] ??= {})[k];
    scores[n][k] = have ? { last: v.last.at >= have.last.at ? v.last : have.last, best: pickBest(have.best, v.best) } : { last: v.last, best: v.best };
  }
  const prepared = { ...a.prepared };
  for (const [n, at] of Object.entries(b.prepared || {})) prepared[n] = Math.max(at, prepared[n] ?? at);
  return { ...((a.lookalike || b.lookalike) && { lookalike: mergeLookalike(a.lookalike, b.lookalike) }), ...((a.prepared || b.prepared) && { prepared }), boxes: { ...a.boxes, ...b.boxes }, mistakes: { ...a.mistakes, ...b.mistakes }, history: [...a.history, ...b.history].sort((x,y) => x.at-y.at).slice(-20), scores,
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