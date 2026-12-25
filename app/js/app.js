import { createReference } from './reference.js';
import { createDiscussion } from './discussion.js';
import { createChapterTest, testLine } from './chapter-test.js';
import { createPrepare, preparedDay } from './prepare.js';
import { createLookalike } from './lookalike.js';
import { createTap } from './tap.js';
import { createPractice } from './practice.js';
import { createSync } from './sync.js';
import { createSyncPanel } from './sync-panel.js';
import { createLesson } from './lesson.js';
import { tr, language, setLanguage, applyStaticTexts } from './i18n.js';
import { buildDaily, migrateProgress, emptyProgress, inScope, shuffle, record, orderCards, orderFlashcards, orderQuiz, isNew, displayArabic, signShift, validateProgress, mergeProgress, recordScores, normalizeProgress, splitWord, cardStats, chapterOf, STEP_NAMES, answerDiscussion, seedDiscussion, stampDiscussion, seedFirstTry, pruneMistakes, isRightAnswer, wordLetters, saveResponse, setDevice, stable, liveMistakes } from './logic.js';
import { parseRef, validClip, clipKey, refUrls, chapterUrls, canPlayMp3, cachedSet, allCached, usage, downloadUrls, removeUrls, createPlayer } from './audio.js';
const $ = id => document.getElementById(id);
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { const message = tr('Storage unavailable. Export progress (under Progress) before leaving.'); $('backup-status').textContent = message; $('errors').textContent = message; } };
const root = new URL(new URLSearchParams(location.search).get('root') || '../courses', location.href);
root.pathname = root.pathname.replace(/\/?$/, '/');
if (root.origin !== location.origin) throw new Error('Content root must be on this site.');
const outRoot = new URL('../out/', root);
let sync, syncPanel, loaded = false, touched = false; // touched = the learner has started on what is on screen
let sheetChapter, reference, discussion, chapterTest, prepare, lookalike, tap, practice, lesson, ruleFilter = null;
let extra = []; // step 33: practice.json, new āyāt to tap (not part of any chapter's drills)
let course, chapters = [], progress = emptyProgress(), mode = 'cards', queue = [], pos = 0, flipped = false, answered = false, score = 0, missed = [], results = [], voice;
let noTts = false; // items with a verse use the recitation button, never the device voice
let prefs = read('tsk:selection') || {}, loadGeneration = 0;
// Release A2 dissolved chapters 0 and 17 into the book chapters. Old selections move once (prefs.v 3): chapter 0 -> 1, a single chapter 17 -> 12, a range end 17 -> 16.
if (prefs.v !== 3) {
  const single = prefs.mode !== 'range';
  if (prefs.from === 0) prefs.from = 1; else if (prefs.from === 17) prefs.from = 12;
  for (const k of ['to', 'chapter']) { if (prefs[k] === 0) prefs[k] = 1; else if (prefs[k] === 17) prefs[k] = single ? 12 : 16; }
}
let idmap = {};
const key = () => `tsk:v1:${course.id}`;
// The Danish edition: lessons and a worksheet; no homework, no practice from it, no sync (docs/DANISH_SPEC.md).
const isDa = () => course?.language === 'da';
const langKey = `tsk:lang:${root.pathname}`;
const selection = () => ({ mode: $('scope').value, from: Number($('from').value), to: Number($('chapter').value) });
const scope = () => inScope(chapters, selection());
const symbolsOnly = () => $('symbols').checked;
const pool = type => scope().flatMap(c => c[type]).filter(x => !(symbolsOnly() && (type === 'cards' || type === 'quiz') && !x.tags?.includes('symbol')));
const cardPool = () => ruleFilter ? chapters.flatMap(c => c.cards).filter(c => Array.isArray(c.rules) && c.rules.includes(ruleFilter.id)) : pool('cards');
function el(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
function button(text, action, cls) { const b = el('button', text, cls); b.type = 'button'; b.onclick = action; return b; }
// Content is always inserted as text nodes. Only the documented inline markup is parsed.
export function rich(target, value = '', options = {}) {
  const linked = new Set();
  String(value).replaceAll('->', '→').split(/(\*\*.*?\*\*)/g).forEach(part => {
    const parent = part.startsWith('**') && part.endsWith('**') ? target.appendChild(el('strong')) : target;
    const text = parent === target ? part : part.slice(2,-2);
    if (options.terms && reference) { reference.linkText(parent, text, (node, part) => rich(node, part), linked); return; }
    text.split(/([\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]+(?:[ \t]+[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]+)*)/g).forEach(run => {
      if (/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/.test(run)) {
        const span = el('span', displayArabic(run)); span.lang = 'ar'; span.dir = 'rtl';
        const shift = signShift(span.textContent); if (shift) { span.className = 'sign'; span.style.top = `${shift}em`; }
        parent.append(span);
      } else parent.append(document.createTextNode(run));
    });
  });
}
function speaker(text) {
  const runs=String(text).match(/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]+/g);
  if (!voice || !runs) return null;
  return button(tr('Listen'), () => {
    speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(runs.join(' ')); u.voice = voice; u.lang = voice.lang; speechSynthesis.speak(u);
  },'speak');
}
// Verse recitation (EveryAyah, Al-Ḥuṣarī Muʿallim). The button is only shown when it can play.
// Items that show part of a verse play just that part (audio.json: "clip" = exactly the words shown, "phrase" =
// the phrase(s) the reciter reads them in, pause to pause); a second button plays the whole āyah. "partial": no
// cut passed the checks, so the whole āyah plays and the button says so. Whenever a button plays more than the item
// shows ("phrase", "partial"), the words that play ("says") are written under it.
const audioOk = canPlayMp3();
let clips = {};
const player = createPlayer((state, key) => {
  document.querySelectorAll('.recite').forEach(b => { if (b.dataset.key === key) paintRecite(b, state === 'playing'); });
  document.querySelectorAll('.seq').forEach(b => { if (b.dataset.key === key) { b.textContent = state === 'playing' ? tr('Stop') : b.dataset.label; b.setAttribute('aria-pressed', String(state === 'playing')); } });
  if (state === 'error') {
    document.querySelectorAll('.recite').forEach(b => { if (b.dataset.key === key) b.hidden = true; });
    $('audio-status').textContent = navigator.onLine ? tr('Recitation could not be loaded.') : tr('Recitation is not saved for offline use. Download the chapter audio when online.');
  } else if (state === 'playing') $('audio-status').textContent = '';
});
function paintRecite(b, playing) {
  const many = parseRef(b.dataset.ref)?.length > 1, secondary = b.classList.contains('secondary');
  const mode = b.dataset.mode, part = mode === 'clip' ? 'part' : mode === 'phrase' ? 'phrase' : null;
  const partial = mode === 'partial' ? (many ? tr('Plays the whole verses') : tr('Plays the whole āyah')) : null;
  b.textContent = playing ? tr('Stop')
    : part === 'part' ? tr('Recite this part') : part ? tr('Recite this phrase') : partial ? partial
    : many ? (secondary ? tr('Whole verses') : tr('Recite verses')) : (secondary ? tr('Whole āyah') : tr('Recite verse'));
  b.setAttribute('aria-pressed', String(playing));
  const ref = { ref: b.dataset.ref };
  b.setAttribute('aria-label', playing ? tr('Stop Qurʾān {ref}', ref) : part === 'part' ? tr('Recite the part shown from Qurʾān {ref}', ref)
    : part ? tr('Recite the phrase with the words shown from Qurʾān {ref}', ref) : tr('Recite the whole of Qurʾān {ref}', ref));
}
async function reciteVisible(b) {
  b.hidden = navigator.onLine === false && !(await allCached(refUrls(b.dataset.ref)));
}
// The cut for what an item shows: by item id, or by "S:A|shown Arabic" for rule examples and recite passages.
function partOf(item) {
  const entry = clips[item.id] ?? clips[`${item.quran}|${item.ar}`];
  const says = typeof entry?.says === 'string' ? entry.says.trim().normalize('NFC') : '';
  for (const mode of ['clip', 'phrase']) { const pieces = validClip(item.quran, entry?.[mode]); if (pieces) return { mode, pieces, says: mode === 'phrase' ? says : '' }; }
  return entry?.partial ? { mode: 'partial', pieces: null, says } : null;
}
// What the item shows: a card's Arabic side, a quiz or exercise prompt, or the Arabic itself (spot, rule example, passage).
const shownArabic = item => [item.front?.ar, item.back?.ar, item.ar, item.prompt?.ar].find(t => t?.trim()) || '';
// The text without pause marks and doubled spaces, with each kept character's place in the original.
function folded(text) {
  let out = ''; const at = [];
  for (let i = 0; i < text.length; i++) {
    let c = text[i];
    if (/[\u06d6-\u06dc\u06de\u06e9]/.test(c)) continue;
    if (/\s/.test(c)) { if (!out || out.endsWith(' ')) continue; c = ' '; }
    out += c; at.push(i);
  }
  return { out, at };
}
/** [from, to] of the shown words inside `says`, whole words first; null when they are not there. */
function shownIn(says, shown) {
  const { out, at } = folded(says), want = folded(shown.replaceAll('**', '').normalize('NFC')).out.trim();
  if (!want) return null;
  let i = ` ${out} `.indexOf(` ${want} `);
  if (i < 0) i = out.indexOf(want);
  return i < 0 ? null : [at[i], at[i + want.length - 1] + 1];
}
// A question and what may be read before it is answered: `hidden` is what the learner has to pick or find.
const asked = item => ({
  hidden: [...(item.options || []), item.kind === 'self' ? item.answer : null].flatMap(o => [o?.en, o?.ar]),
  visible: [item.prompt, item.prompt?.en, item.prompt?.ar, item.ar, ...(item.passages || []).map(p => p.ar)]
});
function spoils(says, { hidden, visible }) {
  const plain = t => folded(String(t).replaceAll('**', '').replaceAll('\u0640', '').normalize('NFC')).out.trim();
  const text = plain(says), seen = visible.filter(t => typeof t === 'string').map(plain).join('\n');
  return hidden.filter(t => typeof t === 'string').some(t => (t.match(/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff \t]+/g) || [])
    .flatMap(run => run.split(/[\u060c\u061b\u061f]/)).map(plain).some(run => run && text.includes(run) && !seen.includes(run)));
}
// "Plays: ..." under a button: one line per passage, the words the item shows underlined. Long texts stay folded.
function saysLine(parts) {
  const count = parts.reduce((n, p) => n + p.says.split(/\s+/).filter(t => /\p{L}/u.test(t)).length, 0);
  const long = count > 40, line = el(long ? 'details' : 'div', undefined, 'says');
  line.append(el(long ? 'summary' : 'span', long ? tr('Plays: ({n} words)', { n: count }) : tr('Plays:'), 'says-label'));
  for (const { says, shown } of parts) {
    const text = el('span', undefined, 'says-text'); text.lang = 'ar'; text.dir = 'rtl';
    const display = displayArabic(says), hit = shownIn(says, shown); // the display mapping keeps every character's place
    if (!hit) text.textContent = display;
    else text.append(document.createTextNode(display.slice(0, hit[0])), el('span', display.slice(...hit), 'says-shown'), document.createTextNode(display.slice(hit[1])));
    line.append(text);
  }
  return line;
}
// The button(s) with that line under them. In a question that the line would answer, it waits for reveal().
function withSays(node, parts, question) {
  if (!parts.some(p => p.says)) return node;
  const block = el('div', undefined, 'recite-block'), line = saysLine(parts.map(p => ({ says: p.says || p.shown, shown: p.shown })));
  line.hidden = Boolean(question) && spoils(parts.map(p => p.says || p.shown).join(' '), question);
  block.reveal = () => { line.hidden = false; };
  block.append(node, line);
  return block;
}
function reciteButton(item, part, secondary) {
  const clip = part?.pieces ?? null;
  const b = button('', () => { $('audio-status').textContent = ''; player.toggle(item.quran, clip); }, secondary ? 'recite secondary' : 'recite');
  b.dataset.ref = item.quran; b.dataset.mode = part?.mode ?? 'whole'; b.dataset.key = clipKey(item.quran, clip);
  paintRecite(b, player.current === b.dataset.key);
  if (navigator.onLine === false) { b.hidden = true; reciteVisible(b); }
  return b;
}
function recite(item, question) {
  if (!audioOk || !item?.quran || !parseRef(item.quran)) return null;
  const part = partOf(item);
  const row = el('div', undefined, 'recite-row');
  row.append(reciteButton(item, part, false));
  if (part?.pieces) row.append(reciteButton(item, null, true));
  return withSays(row, [{ says: part?.says, shown: shownArabic(item) }], question);
}
function refreshRecite() { document.querySelectorAll('.recite').forEach(reciteVisible); }
for (const event of ['online', 'offline']) window.addEventListener(event, () => { refreshRecite(); if (course) renderAudioPanel(); });
function textBlock(parent, text, cls, options) { if (!text) return; const p = el('p', undefined, cls); rich(p, text, options); const audio = noTts ? null : speaker(text); if (audio) p.append(audio); parent.append(p); }
function bilingual(parent, value, options) {
  if (value.en) textBlock(parent, value.en, undefined, options);
  if (value.ar) {
    textBlock(parent, value.ar, undefined, options);
  }
}
function updateVoices() { const previous = voice; voice = window.speechSynthesis?.getVoices().find(v => /^ar(?:-|$)/i.test(v.lang)); if (!!previous !== !!voice && course && !answered) render(); }
if (window.speechSynthesis) { speechSynthesis.addEventListener('voiceschanged', updateVoices); updateVoices(); }
function save() { write(key(), progress); stats(); if (!isDa()) sync.changed(); }
/** Progress from a backup or another device, brought up to date the same way as this device's own. */
function prepareIncoming(raw) {
  const incoming = seedDiscussion(migrateProgress(normalizeProgress(JSON.parse(JSON.stringify(raw))), idmap).progress, chapters).progress;
  seedFirstTry(incoming); return incoming;
}
/** Merges another copy of the progress into this one (step 34). What is on screen stays as it is once the learner has started on it. */
function takeProgress(raw) {
  const merged = stampDiscussion(mergeProgress(progress, prepareIncoming(raw)), chapters);
  if (stable(merged) === stable(progress)) return;
  progress = merged; write(key(), progress);
  try { refresh(); } catch (e) { console.error(e); } // the answers are saved and are sent on, whatever happens on screen
}
function refresh() {
  stats();
  const typing = $('study').contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
  if (!touched && !typing) { if (queue.length || ['cards', 'daily', 'mistakes'].includes(mode)) start(); else render(); }
  else if (!typing && (mode === 'progress' || (mode === 'exercises' && discussion.atList()))) render();
}
function stats() {
  $('mistake-count').textContent = liveMistakes(progress, chapters).length;
  if (course && practice) $('missed-count').textContent = practice.open().length;
  $('history').textContent = progress.history.length ? tr('Recent quiz scores: {scores}', { scores: progress.history.slice(-5).map(h => `${h.score}/${h.total}`).join(' · ') }) : tr('Your study progress is saved on this device.');
}
function remember() { prefs = { v: 3, course: course.id, ...selection(), symbols: symbolsOnly() }; write('tsk:selection', prefs); }
function updateScope(changed) {
  if (Number($('from').value) > Number($('chapter').value)) {
    if (changed === 'from') $('chapter').value = $('from').value;
    else $('from').value = $('chapter').value;
  }
  const range = $('scope').value === 'range';
  $('from-label').hidden = !range;
  $('chapter-label').textContent = range ? tr('To') : tr('Chapter');
}
function start() {
  if (!course) return;
  discussion.reset(); practice.reset(); touched = false;
  sheetChapter = Number($('scope').value === 'range' ? $('from').value : $('chapter').value);
  queue = mode === 'cards' ? orderFlashcards(cardPool(), progress) : [];
  if (mode === 'daily') queue = buildDaily({ cards: cardPool(), spots: pool('spot'), quiz: pool('quiz') }, progress);
  if (mode === 'mistakes') queue = orderCards(['cards', 'quiz', 'spot', 'exercises'].flatMap(pool).filter(x => x.id in progress.mistakes), progress);
  pos = 0; flipped = false; answered = false; score = 0; missed = []; results = []; render(); renderAudioPanel();
}
function advance() { pos++; flipped = false; answered = false; render(); }
function render() { discussion.begin(); draw(); discussion.end(); }
// Five entries; Learn and Practise have a second row and reopen the screen used last there.
const GROUPS = { daily: 'today', lesson: 'learn', rules: 'learn', sheet: 'learn', cards: 'practise', quiz: 'practise', spot: 'practise', test: 'practise', practice: 'practise', mistakes: 'practise', exercises: 'homework', progress: 'progress' };
const lastIn = { learn: 'rules', practise: 'cards' };
function showMenu() {
  const group = GROUPS[mode];
  if (lastIn[group]) lastIn[group] = mode;
  document.querySelectorAll('[data-mode], [data-group]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group ? b.dataset.group === group : b.dataset.mode === mode)));
  document.querySelectorAll('.submenu').forEach(n => { n.hidden = n.dataset.for !== group; });
  $('progress-extras').hidden = group !== 'progress';
}
function draw() {
  const area = $('study'); area.replaceChildren(); stats(); noTts = false;
  showMenu();
  if (mode === 'lesson') { chapterChooser(area, tr('Lesson chapter')); lesson.render(area, sheetChapter); return; }
  if (mode === 'rules') { reference.render(area); return; }
  if (mode === 'cards' && ruleFilter) { const banner = el('div', undefined, 'rule-banner'); textBlock(banner, tr('Rule: {name} · {n} cards from all chapters', { name: ruleFilter.name, n: cardPool().length })); banner.append(button(tr('Back to my chapters'), () => { ruleFilter = null; start(); })); area.append(banner); }
  if (mode === 'sheet') { renderSheet(area); return; }
  if (mode === 'progress') { renderProgress(area); return; }
  if (mode === 'exercises') { discussion.render(area); return; }
  if (mode === 'test') { chapterTest.render(area); return; }
  if (mode === 'practice') { practice.render(area); return; }
  if (mode === 'daily' && prepare.active) { prepare.render(area); return; }
  if (mode === 'spot' && lookalike.active) { lookalike.render(area); return; }
  // The way into Prepare for class: above the start and the end of today's practice.
  if (mode === 'daily' && (pos === 0 || pos >= queue.length)) prepare.entry(area);
  if (DRILLS[mode] && !queue.length) { startScreen(area); if (mode === 'spot') lookalike.entry(area); return; }
  if (!queue.length && mode === 'daily') { area.append(el('h2', tr('Nothing to practise today'))); textBlock(area, tr('No cards are due, there are no new cards, no spot items and no mistakes in this selection. Choose another chapter range.')); return; }
  if (!queue.length) { area.append(el('h2', mode === 'mistakes' ? tr('No mistakes to review') : tr('No cards available'))); textBlock(area, mode === 'mistakes' ? tr('Items you miss will appear here. Two consecutive correct answers clear an item.') : tr('Choose another chapter or check the file messages above.')); return; }
  if (pos >= queue.length) {
    area.append(el('h2', DRILLS[mode] ? tr('Score: {score} / {total}', { score, total: queue.length }) : tr('Session complete')));
    if (mode === 'daily') { const nc = queue.filter(x => typeOf(x) === 'c').length, nq = queue.length - nc; textBlock(area, tr('Today: {cards} cards reviewed or learned, {questions} questions ({right} right, {missed} missed).', { cards: nc, questions: nq, right: score, missed: missed.filter(x => typeOf(x) !== 'c').length }), 'subtle'); }
    if (missed.length) { textBlock(area, tr('Missed items')); const list = el('ul'); for (const item of missed) { const li = el('li'); noTts = Boolean(item.quran); missedEntry(li, item); const r = recite(item); if (r) li.append(r); list.append(li); } noTts = false; area.append(list); }
    area.append(button(mode === 'mistakes' ? tr('Review remaining mistakes') : mode === 'daily' ? tr('Build another practice') : tr('Start another session'), start, 'primary')); return;
  }
  const item = queue[pos]; noTts = Boolean(item.quran);
  textBlock(area, `${pos+1} / ${queue.length}${mode === 'mistakes' ? tr(' · Mistakes review') : mode === 'daily' ? tr(" · Today's practice") : ''}`, 'meta');
  const meter = el('progress'); meter.max = queue.length; meter.value = pos; meter.setAttribute('aria-label',tr('Session progress')); area.append(meter);
  const type = typeOf(item);
  if (type === 'q' || type === 's') { renderQuiz(area, item.optionsShuffled ? item : prepareQuizInPlace(item)); return; }
  if (type === 'e') { renderItem(area, item); return; }
  const counts = [tr('New: {n}', { n: cardPool().filter(c => isNew(c, progress)).length }), ...[1,2,3,4,5].map(n => tr('Box {n}: {count}', { n, count: cardPool().filter(c => (progress.boxes[c.id]?.box || 1) === n).length }))].join(' · ');
  textBlock(area, counts, 'boxes');
  renderCard(area, item, advance);
}
// One flashcard: tap to turn it, then Again or Good; done() is what comes after.
function renderCard(area, item, done) {
  const face = el('div', undefined, 'card-face'); face.id = 'card'; face.tabIndex = 0; face.setAttribute('role', 'button'); face.setAttribute('aria-label', flipped ? tr('Card back. Tap to show front') : tr('Card front. Tap to reveal answer'));
  face.onclick = e => { if (!e.target.closest('button')) { flipped = !flipped; render(); } };
  face.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && e.target === face) { e.preventDefault(); flipped = !flipped; render(); $('card')?.focus(); } };
  bilingual(face, flipped ? item.back : item.front, { terms: flipped });
  if (flipped) reference.ruleLinks(face, item);
  if (flipped) textBlock(face, item.translit, 'translit');
  area.append(face); const r = recite(item, flipped ? null : { hidden: [item.back?.ar, item.back?.en], visible: [item.front?.ar, item.front?.en] }); if (r) area.append(r);
  if (flipped) sourceNote(area, item.source, { item }); else textBlock(area, tr('Tap the card or press Space to reveal.'), 'meta');
  if (flipped) { const actions = el('div', undefined, 'actions'); for (const [name,correct] of [[tr('Again'),false],[tr('Good'),true]]) actions.append(button(name, () => { record(progress,item.id,correct,true); save(); done(); }, correct ? 'good' : 'again')); area.append(actions); }
}
// Per-chapter offline audio: download or remove the verse files of each chapter in scope.
const mb = bytes => `${(bytes / 1048576).toFixed(1).replace('.', isDa() ? ',' : '.')} MB`;
let panelBusy = false;
// The verses of every set in `sets` that is fully saved: removing something else must leave them.
async function keptAudio(sets) {
  const now = await cachedSet();
  return new Set(sets.filter(u => u.length && u.every(x => now.has(x))).flat());
}
async function renderAudioPanel() {
  const box = $('audio-list'), section = $('audio-panel');
  if (!audioOk || typeof caches === 'undefined' || !course || panelBusy) { if (!panelBusy) section.hidden = true; return; }
  const generation = loadGeneration, rows = scope().map(c => ({ c, urls: chapterUrls(c) })).filter(r => r.urls.length);
  section.hidden = !rows.length; if (!rows.length) return;
  const have = await cachedSet(); if (generation !== loadGeneration || panelBusy) return;
  box.replaceChildren();
  for (const { c, urls } of rows) {
    const meta = course.chapters.find(x => x.n === c.chapter);
    const saved = urls.filter(u => have.has(u)).length;
    const row = el('div', undefined, 'audio-row'), text = el('div'), status = el('p', undefined, 'subtle'); status.setAttribute('role', 'status');
    text.append(el('strong', meta ? tr('Chapter {n} · {title}', { n: c.chapter, title: meta.title }) : tr('Chapter {n}', { n: c.chapter }))); status.textContent = tr('{saved} of {total} verses saved', { saved, total: urls.length });
    usage(urls).then(u => { if (u.saved && status.isConnected && !panelBusy) status.textContent = u.bytes ? tr('{saved} of {total} verses saved ({size})', { saved: u.saved, total: urls.length, size: mb(u.bytes) }) : tr('{saved} of {total} verses saved', { saved: u.saved, total: urls.length }); });
    text.append(status);
    const actions = el('div', undefined, 'actions');
    const dl = button(saved === urls.length ? tr('Saved offline') : saved ? tr('Finish download') : tr('Download audio'), async () => {
      panelBusy = true; dl.disabled = rm.disabled = true;
      const r = await downloadUrls(urls, (d, f, n) => { status.textContent = tr('Downloading {n} of {total}…', { n: d + f, total: n }); });
      panelBusy = false; await renderAudioPanel();
      $('audio-status').textContent = r.failed ? tr('Chapter {chapter}: {done} of {total} saved, {failed} failed. Check your connection and try again.', { chapter: c.chapter, done: r.done, total: urls.length, failed: r.failed }) : tr('Chapter {chapter} audio saved for offline use.', { chapter: c.chapter });
    }, 'good');
    dl.disabled = saved === urls.length; dl.setAttribute('aria-label', tr('{label} for chapter {chapter}', { label: dl.textContent, chapter: c.chapter }));
    const rm = button(tr('Remove'), async () => {
      panelBusy = true; dl.disabled = rm.disabled = true;
      // Keep verses that another chapter, or the sound drill, still has fully saved.
      const r = await removeUrls(urls, await keptAudio([...chapters.filter(other => other !== c).map(chapterUrls), lookalike.urls()])); panelBusy = false; await renderAudioPanel();
      $('audio-status').textContent = r.kept ? tr('Removed {removed} verses; kept {kept} that other saved chapters use.', { removed: r.removed, kept: r.kept }) : tr('Removed {removed} verses.', { removed: r.removed });
    }, 'again');
    rm.disabled = !saved; rm.setAttribute('aria-label', tr('Remove saved audio for chapter {chapter}', { chapter: c.chapter }));
    actions.append(dl, rm); row.append(text, actions); box.append(row);
  }
  refreshRecite();
}
function openSheet(image) {
  const dialog = el('dialog', undefined, 'sheet-overlay');
  dialog.setAttribute('aria-label', image.alt);
  const close = button(tr('Close'), () => dialog.close(), 'sheet-close');
  const scroller = el('div', undefined, 'sheet-scroll'); scroller.tabIndex = 0;
  scroller.setAttribute('aria-label', tr('Scroll or pinch to zoom the cheat sheet'));
  const full = el('img'); full.src = image.src; full.alt = image.alt;
  scroller.append(full); dialog.append(close, scroller); document.body.append(dialog);
  dialog.addEventListener('close', () => { dialog.remove(); image.closest('button')?.focus(); }, { once: true });
  dialog.showModal(); close.focus();
}
/** In a chapter range: one button per chapter for the screens that show one chapter at a time (Lesson, Sheet). */
function chapterChooser(area, label) {
  if ($('scope').value !== 'range') return;
  const row = el('div', undefined, 'sheet-chapters'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
  for (const ch of course.chapters.filter(c => c.n >= Number($('from').value) && c.n <= Number($('chapter').value))) {
    const b = button(String(ch.n), () => { sheetChapter = ch.n; render(); });
    b.setAttribute('aria-label', tr('Chapter {n}', { n: ch.n })); b.setAttribute('aria-pressed', String(ch.n === sheetChapter)); row.append(b);
  }
  area.append(row);
}
function renderSheet(area) {
  chapterChooser(area, tr('Sheet chapter'));
  // The Danish edition: the worksheet as a PDF with its answers underneath, no page images.
  if (isDa()) { lesson.sheet(area, sheetChapter, new URL(`${course.id}/ch${String(sheetChapter).padStart(2,'0')}.pdf`, outRoot)); return; }
  area.append(el('h2', tr('Chapter {n} cheat sheet', { n: sheetChapter })));
  const prefix = new URL(`${course.id}/ch${String(sheetChapter).padStart(2,'0')}`, outRoot);
  const pages = el('div', undefined, 'sheet-pages');
  const unavailable = () => {
    const message = el('p', navigator.onLine ? tr('Cheat sheet not available for this chapter') : tr('Cheat sheet not available offline'));
    message.setAttribute('role', 'status'); pages.replaceChildren(message);
  };
  for (const n of [1, 2]) {
    const image = el('img'); image.alt = tr('Chapter {n} cheat sheet, page {page}', { n: sheetChapter, page: n });
    if (n === 2) image.loading = 'lazy';
    image.onerror = unavailable;
    image.src = new URL(`${course.id}/web/ch${String(sheetChapter).padStart(2,'0')}-p${n}.webp`, outRoot);
    const zoom = button('', () => openSheet(image), 'sheet-page');
    zoom.setAttribute('aria-label', tr('Enlarge {name}', { name: image.alt })); zoom.append(image); pages.append(zoom);
  }
  const pdf = el('a', tr('Open PDF')); pdf.href = `${prefix}.pdf`; pdf.target = '_blank'; pdf.rel = 'noopener'; pdf.hidden = !navigator.onLine;
  area.append(pages, pdf);
}
for (const event of ['online', 'offline']) window.addEventListener(event, () => { if (course && mode === 'sheet') render(); });
function prepareQuiz(item) { return { ...item, optionsShuffled: shuffle(item.options.map((value,index) => ({ value, correct: index === item.correct }))) }; }
function prepareQuizInPlace(item) { item.optionsShuffled = prepareQuiz(item).optionsShuffled; return item; }
function renderQuiz(area, item, hooks = { answer: ok => tally(item, ok), next: advance }) {
  const prompt = el('div', undefined, 'quiz-prompt'); const spot = typeOf(item) === 's';
  if (spot) { textBlock(prompt, item.prompt); ayah(prompt, item.ar, item.word, item.occurrence); } else bilingual(prompt,item.prompt);
  const r = recite(item, asked(item)); if (r) prompt.append(r); area.append(prompt);
  const options = el('div', undefined, 'options');
  item.optionsShuffled.forEach((option,index) => {
    const b = button('', () => {
      if (answered) return; hooks.answer(option.correct); r?.reveal?.();
      [...options.querySelectorAll('.option')].forEach((node,i) => { node.disabled = true; if (item.optionsShuffled[i].correct) node.classList.add('correct'); else if (i === index) node.classList.add('incorrect'); });
      const feedback = el('div',undefined,option.correct ? 'feedback ok' : 'feedback wrong'); feedback.setAttribute('role','status'); textBlock(feedback,option.correct ? tr('Correct') : tr('Incorrect')); textBlock(feedback,item.explanation, undefined, { terms: true }); reference.ruleLinks(feedback, item); sourceNote(feedback, item.source, { item, book: spot }); area.append(feedback,button(tr('Next'),hooks.next,'primary'));
    },'option');
    // Options contain text spans only, avoiding nested interactive controls.
    if (option.value.en) rich(b,option.value.en);
    if (option.value.ar) { b.append(el('br')); rich(b,option.value.ar); }
    const row=el('div'); row.append(b); const audio=noTts ? null : speaker([option.value.en,option.value.ar].filter(Boolean).join(' ')); if(audio) row.append(audio); options.append(row);
  }); area.append(options);
}
const DRILLS = { quiz: 'quiz', spot: 'spot' };
const typeOf = item => /-([cqsep])\d{3}$/.exec(item?.id)?.[1];
// One answered item: record it, count it, and when the last item of a quiz/spot session is answered, store its scores.
function tally(item, correct) {
  answered = true; record(progress, item.id, correct); if (correct) score++; else missed.push(item);
  if (DRILLS[mode]) {
    results.push({ id: item.id, correct });
    if (pos === queue.length - 1) {
      recordScores(progress, DRILLS[mode], results);
      if (mode === 'quiz') progress.history = [...progress.history, { score, total: queue.length, at: Date.now() }].slice(-20);
    }
  }
  save();
}
// Arabic text with the occ-th whole-word match of word marked.
function ayah(parent, text, word, occ = 1) {
  const p = el('p', undefined, 'ayah'); p.lang = 'ar'; p.dir = 'rtl';
  const parts = word ? splitWord(text, word, occ) : null;
  if (!parts) p.append(document.createTextNode(displayArabic(text)));
  else {
    const [before, hit, after] = parts;
    if (before) p.append(document.createTextNode(displayArabic(before) + ' '));
    p.append(el('mark', displayArabic(hit)));
    if (after) p.append(document.createTextNode(' ' + displayArabic(after)));
  }
  parent.append(p);
}
function answerKey(parent, item) {
  if (item.answer) {
    textBlock(parent, item.notInKey ? `Not in the answer key: worked out from the chapter's rule (${item.notInKey}).` : 'Answer key:', item.notInKey ? 'not-in-key' : undefined);
    bilingual(parent, item.answer, { terms: true });
  } else textBlock(parent, typeOf(item) === 'p' ? 'Extra practice: not from the book\'s answer key.' : 'The answer key gives no answer for this: mark yourself.');
  textBlock(parent, item.source, 'meta'); reference.ruleLinks(parent, item);
}
function missedEntry(li, item) {
  const type = typeOf(item);
  if (type !== 'e') reference.ruleLinks(li, item);
  if (type === 'c') { bilingual(li, item.front); bilingual(li, item.back, { terms: true }); sourceNote(li, item.source, { item }); return; }
  if (type === 's') {
    textBlock(li, item.prompt); ayah(li, item.ar, item.word, item.occurrence);
    textBlock(li, tr('Correct answer:')); textBlock(li, item.options[item.correct].en); textBlock(li, item.explanation, undefined, { terms: true }); sourceNote(li, item.source, { item, book: true });
  } else if (type === 'e') {
    textBlock(li, `Chapter ${chapterOf(item)} · ${item.task}`, 'meta'); bilingual(li, { en: item.prompt.en });
    if (item.prompt.ar) ayah(li, item.prompt.ar, item.highlight, item.occurrence);
    if (item.passages) textBlock(li, `Qurʾān ${[...new Set(item.passages.map(p => p.quran))].join(', ')}`, 'meta');
    answerKey(li, item);
  } else {
    bilingual(li, item.prompt); textBlock(li, tr('Correct answer:')); bilingual(li, item.options[item.correct], { terms: true }); textBlock(li, item.explanation, undefined, { terms: true }); sourceNote(li, item.source, { item });
  }
}
/** An item's source: a book page, or in the Danish edition a link to the lesson section that teaches it. */
function sourceNote(parent, source, { item, book = false, terms = false } = {}) {
  if (lesson.sourceNote(parent, source, item ? chapterOf(item) : null)) return;
  textBlock(parent, book ? tr('Book {source}', { source }) : source, 'meta', terms ? { terms: true } : undefined);
}
const drillText = drill => drill === 'quiz'
  ? { title: tr('Test your recall'), count: n => tr('{n} questions in this scope.', { n }), empty: tr('No quiz questions available in this scope.'), start: tr('Start quiz') }
  : { title: tr('Spot the rule'), count: n => tr('{n} items in this scope.', { n }), empty: tr('No spot-the-rule items in this scope'), start: tr('Start') };
function startScreen(area) {
  const t = drillText(mode), items = pool(mode);
  area.append(el('h2', t.title));
  if (!items.length && mode !== 'quiz') { textBlock(area, t.empty); return; }
  textBlock(area, t.count(items.length), 'subtle');
  const label = el('label', tr('Questions')), select = el('select'); select.id = `${mode}-size`;
  for (const [v,x] of [['10','10'],['20','20'],['all',tr('All')]]) { const o = el('option', x); o.value = v; select.append(o); }
  label.append(select); area.append(label);
  area.append(button(t.start, () => {
    queue = orderQuiz(shuffle(items).slice(0, select.value === 'all' ? undefined : Number(select.value))).map(prepareQuiz);
    if (queue.length) render(); else textBlock(area, t.empty);
  }, 'primary'));
}
const letter = i => String.fromCharCode(97 + i);
function exerciseOption(b, option, i) {
  b.append(el('span', `${letter(i)}. `, 'letter'));
  if (option.en) rich(b, option.en);
  if (option.ar) { if (option.en) b.append(el('br')); rich(b, option.ar); }
}
function exerciseFeedback(area, item, correct, next) {
  const feedback = el('div', undefined, correct ? 'feedback ok' : 'feedback wrong'); feedback.setAttribute('role', 'status');
  textBlock(feedback, correct ? 'Correct' : 'Incorrect'); answerKey(feedback, item); area.append(feedback, button('Next', next, 'primary'));
}
// One Discussion item, in the task runner or in the Mistakes queue (hooks say what answering and Next do there).
function renderItem(area, item, hooks = { answer: ok => tally(item, ok), next: advance }) {
  // Inside a task runner the heading already names the task; only a finer label (Task 2.3) is worth repeating.
  const label = item.task === hooks.heading ? null : `Chapter ${chapterOf(item)} · ${item.task}`;
  noTts = Boolean(item.quran || item.passages);
  textBlock(area, label, 'meta');
  if (item.why && item.kind !== 'self') hooks = withReason(item, hooks);
  if (item.kind === 'tap') { guide(area, item); tap.render(area, item, { ...hooks, answer: (ok, r) => { if (!answered) hooks.answer(ok, r); } }); area.append(...(hooks.reason ? [hooks.reason] : [])); return; }
  guide(area, item);
  if (item.kind !== 'recite') { renderExercise(area, item, hooks); return; }
  discussion.renderRecite(area, item, hooks);
}
// How to tackle this question: the steps, folded away until they are wanted. It is help, never part of the book's question.
function guide(area, item) {
  if (!item.how) return;
  const box = el('details', undefined, 'how'), list = el('ol'); box.append(el('summary', 'How to do this'), list);
  for (const step of item.how) { const li = el('li'); textBlock(li, step, undefined, { terms: true }); list.append(li); }
  area.append(box);
}
// The book also asks for a reason or a correction ("Why? Why not?"): a text box whose words are saved with the answer. It never
// changes right or wrong. Words added after the answer is shown are kept too, in the latest answer.
function withReason(item, hooks) {
  const label = el('label', `${item.why} (kept with your answer, to go through with your teacher)`, 'own-label'), own = el('textarea', undefined, 'own-answer');
  own.rows = 3; own.maxLength = 2000; own.value = drafts.get(item.id) || ''; own.oninput = () => drafts.set(item.id, own.value); label.append(own);
  let last = null;
  const add = response => { const text = own.value.trim(); return { ...response, ...(text && { text }) }; };
  return { ...hooks, reason: label,
    answer: (ok, response) => { last = { ok, response }; hooks.answer(ok, add(response)); },
    update: (ok, response) => { last = { ok, response }; hooks.update?.(ok, add(response)); },
    next: () => { if (last && own.value.trim()) hooks.update?.(last.ok, add(last.response)); drafts.delete(item.id); hooks.next(); } };
}
const drafts = new Map(); // written answers not yet handed in, so that a redraw does not lose them
function renderExercise(area, item, hooks) {
  const passages = item.passages ? tap.context(area, item, asked(item)) : null;
  const prompt = el('div', undefined, 'quiz-prompt'); textBlock(prompt, item.prompt.en);
  if (item.prompt.ar) { if (item.highlight) ayah(prompt, item.prompt.ar, item.highlight, item.occurrence); else textBlock(prompt, item.prompt.ar); }
  const r = recite(item, asked(item)); if (r) prompt.append(r); area.append(prompt);
  const reveal = () => { r?.reveal?.(); passages?.reveal?.(); };
  if (item.kind === 'self') {
    const draft = hooks.practice ? `practice:${item.id}` : item.id; // words typed in practice never show up in the homework
    const box = el('div'), label = el('label', hooks.practice ? 'Your answer (practice only, not kept)' : 'Your answer (kept on this device, to go through with your teacher)', 'own-label'), own = el('textarea', undefined, 'own-answer');
    own.rows = 4; own.maxLength = 2000; own.value = drafts.get(draft) || ''; own.oninput = () => drafts.set(draft, own.value); label.append(own); box.append(label);
    const show = button(item.notInKey ? 'Show the answer' : "Show the key's answer", () => {
      show.remove(); answerKey(box, item); reveal();
      const actions = el('div', undefined, 'actions');
      for (const [name, ok] of [['I had it right', true], ['I missed it', false]]) actions.append(button(name, () => { drafts.delete(draft); hooks.answer(ok, own.value.trim() ? { text: own.value.trim() } : {}); hooks.next(); }, ok ? 'good' : 'again'));
      box.append(actions);
    }, 'primary');
    box.append(show); area.append(box); return;
  }
  if (hooks.reason) area.append(hooks.reason);
  const options = el('div', undefined, 'options'), buttons = [];
  const chosen = new Set(), multi = item.kind === 'multi', right = new Set(multi ? item.correct : [item.correct]);
  const finish = () => {
    const ok = isRightAnswer(item, [...chosen]);
    if (ok && multi) { right.clear(); chosen.forEach(i => right.add(i)); } // one of the accepted sets
    hooks.answer(ok, { picks: [...chosen].sort((a, b) => a - b) }); reveal();
    buttons.forEach((b, i) => {
      b.disabled = true;
      const note = right.has(i) ? (chosen.has(i) ? 'Right, chosen' : 'Right, missed') : chosen.has(i) ? 'Wrong, chosen' : '';
      if (right.has(i)) b.classList.add(chosen.has(i) || !multi ? 'correct' : 'missed'); else if (chosen.has(i)) b.classList.add('incorrect');
      if (note && multi) b.append(el('span', note, 'note'));
    });
    exerciseFeedback(area, item, ok, hooks.next);
  };
  item.options.forEach((option, i) => {
    const b = el('button', undefined, 'option'); b.type = 'button'; exerciseOption(b, option, i); buttons.push(b);
    b.onclick = () => {
      if (answered) return;
      if (!multi) { chosen.add(i); finish(); return; }
      chosen.has(i) ? chosen.delete(i) : chosen.add(i); b.setAttribute('aria-pressed', String(chosen.has(i)));
    };
    if (multi) b.setAttribute('aria-pressed', 'false');
    const row = el('div'); row.append(b); options.append(row);
  });
  area.append(options);
  if (multi) area.append(button('Check', () => { if (!answered) { finish(); check.remove(); } }, 'primary'));
  const check = multi ? area.lastElementChild : null;
}
function renderProgress(area) {
  const now = Date.now(), rows = course.chapters.map(c => {
    const data = chapters.find(x => x.chapter === c.n), cards = data?.cards || [], stats = cardStats(cards, progress, now);
    const prefix = `ch${String(c.n).padStart(2, '0')}-`;
    return { c, data, stats, mistakes: liveMistakes(progress, chapters).filter(k => k.startsWith(prefix)).length, scores: progress.scores?.[c.n] || {} };
  });
  const sum = f => rows.reduce((a, r) => a + f(r), 0);
  area.append(el('h2', tr('Progress')));
  textBlock(area, tr('Course total: cards seen {seen} / {total} · learned {learned} · due today {due} · mistakes {mistakes}', { seen: sum(r => r.stats.seen), total: sum(r => r.stats.total), learned: sum(r => r.stats.learned), due: sum(r => r.stats.due), mistakes: sum(r => r.mistakes) }), 'subtle');
  const sounds = lookalike.line(progress); if (sounds) textBlock(area, tr('Look-alike sounds: {line}', { line: sounds }), 'subtle la-line');
  const score = v => v ? tr('last {score}/{total} · best {bestScore}/{bestTotal}', { score: v.last.score, total: v.last.total, bestScore: v.best.score, bestTotal: v.best.total }) : '--';
  for (const { c, data, stats, mistakes, scores } of rows) {
    const block = el('section', undefined, 'pchap'); block.dataset.chapter = c.n;
    block.append(el('h3', tr('Chapter {n} · {title}', { n: c.n, title: c.title })));
    for (const line of [
      tr('Cards: seen {seen} / {total} · learned {learned} · due today {due}', stats),
      tr('Highest step: {step}', { step: stats.step ? `${stats.step} ${tr(STEP_NAMES[stats.step])}` : tr('not started') }),
      tr('Quiz: {line}', { line: score(scores.quiz) }), tr('Spot the rule: {line}', { line: score(scores.spot) }), tr('Chapter test: {line}', { line: testLine(scores.test) }),
      tr('Prepared for class: {day}', { day: preparedDay(progress.prepared?.[c.n]) || tr('not yet') }), ...(isDa() ? [] : [discussion.summary(data)]), tr('Mistakes: {n}', { n: mistakes })
    ]) block.append(el('p', line));
    area.append(block);
  }
}
async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
function error(file,e) { textBlock($('errors'),tr('Could not load {file}: {message}. Other available content remains usable.', { file, message: e.message })); }
async function loadCourse(id) {
  const generation = ++loadGeneration; loaded = false;
  $('loading').textContent = tr('Loading your course…'); $('errors').replaceChildren(); $('study').replaceChildren();
  try {
    const metadata = await json(new URL(`${id}/course.json`,root));
    if (generation !== loadGeneration) return;
    course = metadata; ruleFilter = null; chapterTest.reset(); prepare.reset(); applyLanguage();
    const optionalReference = await Promise.all(['rules', 'glossary', 'trees'].map(name => json(new URL(`${id}/${name}.json`, root)).catch(() => null)));
    if (generation !== loadGeneration) return;
    // Optional: word timings for fragment playback. Without them every item plays the whole āyah.
    try { const t = await json(new URL(`${id}/audio.json`,root)); clips = t && typeof t.items === 'object' && t.items ? t.items : {}; } catch { clips = {}; }
    if (generation !== loadGeneration) return;
    const sounds = await json(new URL(`${id}/lookalike.json`, root)).catch(() => null); // optional sound drill
    const more = await json(new URL(`${id}/practice.json`, root)).catch(() => null); // optional new āyāt (step 33)
    if (generation !== loadGeneration) return;
    lookalike.set(sounds);
    if (course.id !== id || !Array.isArray(course.chapters)) throw new Error(tr('Invalid course metadata'));
    try { const m = await json(new URL(`${id}/idmap.json`,root)); idmap = m && typeof m.map === 'object' && m.map ? m.map : {}; } catch { idmap = {}; }
    if (generation !== loadGeneration) return;
    const stored = read(key()); progress = validateProgress(stored) ? normalizeProgress(stored) : emptyProgress();
    if (stored && !validateProgress(stored)) write(`tsk:unreadable:${course.id}`, stored); // never throw saved answers away
    { const moved = migrateProgress(progress, idmap); if (moved.changed) { progress = moved.progress; write(key(), progress); } }
    const results = await Promise.all(course.chapters.map(async c => {
      const file = `${id}/ch${String(c.n).padStart(2,'0')}.json`;
      try { const data = await json(new URL(file,root)); if (!validChapter(data,c.n)) throw new Error(tr('Invalid chapter data')); return data; } catch(e) { if (generation === loadGeneration) error(file,e); return null; }
    }));
    if (generation !== loadGeneration) return;
    chapters = results.filter(Boolean);
    extra = (Array.isArray(more?.items) ? more.items : []).filter(x => x?.kind === 'tap' && /^ch\d{2}-p\d{3}$/.test(x.id) && Array.isArray(x.rules) && tapShape(x));
    { const seeded = seedDiscussion(progress, chapters); progress = seeded.progress; const first = seedFirstTry(progress), pruned = pruneMistakes(progress, chapters); if (seeded.changed || first || pruned) write(key(), progress); }
    const hasReference = reference.set(optionalReference, course, [...chapters.flatMap(c => ['cards','quiz','spot','exercises'].flatMap(k => c[k] || [])), ...extra]);
    document.querySelector('[data-mode=rules]').hidden = !hasReference;
    if (!hasReference && mode === 'rules') mode = 'cards';
    applyEdition();
    for (const id of ['from', 'chapter']) {
      $(id).replaceChildren();
      for (const c of course.chapters) { const o = el('option',`${c.n}. ${c.title}`); o.value = c.n; $(id).append(o); }
      const saved = id === 'from' ? (prefs.from ?? course.chapters[0]?.n ?? 0) : (prefs.to ?? prefs.chapter);
      if ([...$(id).options].some(o => o.value === String(saved))) $(id).value = saved;
    }
    $('symbols').checked = prefs.symbols === true && !$('symbols-label').hidden;
    $('scope').value = prefs.mode === 'range' || prefs.scope === 'cumulative' ? 'range' : 'single';
    updateScope();
    $('course-title').replaceChildren(); rich($('course-title'),course.title); $('loading').textContent = ''; remember(); start(); loaded = true; if (!isDa()) sync.wake(); syncPanel.show();
  } catch(e) { if (generation === loadGeneration) { error(`${id}/course.json`,e); $('loading').textContent = tr('Choose an available course to continue.'); } }
}
// Every text of the page shell in the language of the course (course.json "language"; English when absent).
const shell = { title: document.title, heading: document.querySelector('h1').textContent, app: document.querySelector('meta[name=apple-mobile-web-app-title]').content, credit: $('credit').textContent };
function applyLanguage() {
  const da = setLanguage(course.language) === 'da';
  if (da) write(langKey, 'da'); else try { localStorage.removeItem(langKey); } catch {}
  document.documentElement.lang = language();
  applyStaticTexts(); theme(read('tsk:theme'));
  document.title = da ? course.title : shell.title;
  document.querySelector('h1').textContent = da ? course.title : shell.heading;
  document.querySelector('meta[name=apple-mobile-web-app-title]').content = da ? 'Tajweed' : shell.app;
  $('credit').textContent = da ? course.credit ?? '' : shell.credit;
  $('audio-status').textContent = ''; $('backup-status').textContent = '';
}
/** What a course offers: the Danish edition has lessons and no homework, practice from it or sync. */
function applyEdition() {
  const da = isDa(), mode_ = name => document.querySelector(`[data-mode=${name}]`);
  mode_('exercises').hidden = da; mode_('practice').hidden = da;
  // The Lesson button exists only in the Danish edition; the English menu is left as it is.
  mode_('lesson')?.remove();
  if (da) {
    const b = button(tr('Lesson'), () => { mode = 'lesson'; start(); }); b.dataset.mode = 'lesson'; b.setAttribute('aria-pressed', 'false');
    document.querySelector('[data-for=learn]').prepend(b);
  }
  $('sync').hidden = da;
  const symbols = !da || chapters.some(c => [...c.cards, ...c.quiz].some(x => x.tags?.includes('symbol')));
  $('symbols-label').hidden = !symbols;
  if (!symbols) $('symbols').checked = false;
  if (da) { lastIn.learn = 'lesson'; if (lastIn.practise === 'practice') lastIn.practise = 'cards'; mode = 'lesson'; }
  else { if (lastIn.learn === 'lesson') lastIn.learn = 'rules'; if (mode === 'lesson') mode = 'cards'; }
}
const filled = x => typeof x === 'string' && x.trim() !== '';
// A tap question the renderer can show: its passages, places and labels hold together.
function tapShape(x) {
  const passages = Array.isArray(x.passages) && x.passages.length > 0
    && x.passages.every(p => p && filled(p.quran) && parseRef(p.quran) && filled(p.ar));
  const place = k => Array.isArray(k) && k.length === (x.unit === 'word' ? 2 : 3) && k.every(Number.isInteger)
    && x.passages[k[0]]?.ar.split(' ')[k[1]] !== undefined && (x.unit === 'word' || wordLetters(x.passages[k[0]].ar.split(' ')[k[1]])[k[2]]);
  const label = v => x.labels === undefined ? v === undefined : v === undefined || [v].flat().every(i => Number.isInteger(i) && i >= 0 && i < x.labels.length);
  return Boolean(x.prompt && filled(x.prompt.en) && passages && Array.isArray(x.targets) && x.targets.every(t => t && Array.isArray(t.at) && t.at.length && t.at.every(place) && label(t.label))
    && (x.labels === undefined || (Array.isArray(x.labels) && x.labels.length > 1 && x.labels.every(filled)))
    && (x.traps === undefined || (Array.isArray(x.traps) && x.traps.every(t => t && Array.isArray(t.at) && t.at.every(place) && filled(t.note)))));
}
function validChapter(data,n) {
  const bilingual = value => value && typeof value === 'object' && ['ar','en'].every(k => value[k] === undefined || typeof value[k] === 'string') && Boolean(value.ar || value.en);
  const item = (x,kind) => x && new RegExp(`^ch${String(n).padStart(2,'0')}-${kind}\\d{3}$`).test(x.id) && typeof x.source === 'string';
  const str = x => typeof x === 'string' && x.trim() !== '', index = (x,len) => Number.isInteger(x) && x >= 0 && x < len;
  const occ = x => x.occurrence === undefined || (Number.isInteger(x.occurrence) && x.occurrence > 0);
  const spot = x => item(x,'s') && str(x.quran) && str(x.ar) && str(x.word) && occ(x) && splitWord(x.ar,x.word,x.occurrence ?? 1) && str(x.prompt) && typeof x.explanation === 'string'
    && Array.isArray(x.options) && x.options.length >= 2 && x.options.every(o => o && str(o.en)) && index(x.correct,x.options.length);
  const exercise = x => {
    if (!item(x,'e') || !str(x.task) || !bilingual(x.prompt) || !['choice','multi','self','recite','tap'].includes(x.kind) || !occ(x)) return false;
    if (x.answer !== undefined ? !bilingual(x.answer) : x.kind !== 'recite') return false;
    const passages = Array.isArray(x.passages) && x.passages.length > 0
      && x.passages.every(p => p && str(p.quran) && parseRef(p.quran) && str(p.ar) && (p.part === undefined || splitWord(p.ar, p.part, 1)));
    if (x.kind === 'recite') return passages && (x.takes === undefined || (Array.isArray(x.takes) && x.takes.every(str)));
    if (x.passages !== undefined && !passages) return false;
    if (x.kind === 'tap') return passages && tapShape(x);
    if (x.highlight !== undefined && !(str(x.highlight) && str(x.prompt.ar) && splitWord(x.prompt.ar,x.highlight,x.occurrence ?? 1))) return false;
    if (x.kind === 'self') return true;
    if (!Array.isArray(x.options) || x.options.length < 2 || !x.options.every(bilingual)) return false;
    return x.kind === 'choice' ? index(x.correct,x.options.length) : Array.isArray(x.correct) && x.correct.length > 0 && x.correct.every(i => index(i,x.options.length));
  };
  const ok = data && data.chapter === n && Array.isArray(data.cards) && Array.isArray(data.quiz)
    && data.cards.every(x => item(x,'c') && bilingual(x.front) && bilingual(x.back))
    && data.quiz.every(x => item(x,'q') && bilingual(x.prompt) && Array.isArray(x.options) && x.options.length >= 3 && x.options.every(bilingual) && Number.isInteger(x.correct) && x.correct >= 0 && x.correct < x.options.length && typeof x.explanation === 'string');
  // Optional drills: missing arrays are fine, malformed items are dropped, never the whole chapter.
  if (ok) { data.spot = (Array.isArray(data.spot) ? data.spot : []).filter(spot); data.exercises = (Array.isArray(data.exercises) ? data.exercises : []).filter(exercise); }
  if (ok && data.discussion !== undefined) {
    const d = data.discussion, ids = new Set(data.exercises.map(x => x.id));
    data.discussion = d && str(d.pages) && Array.isArray(d.tasks) ? { pages: d.pages, tasks: d.tasks.filter(t => t && str(t.task) && Array.isArray(t.items))
      .map(t => ({ ...t, items: t.items.filter(id => ids.has(id)) })).filter(t => t.items.length) } : undefined;
  }
  return ok;
}
reference = createReference({ el, button, textBlock, rich, ayah, recite, render, sourceNote,
  allCards: () => chapters.flatMap(c => c.cards), scopedSpots: () => pool('spot'),
  showRules: () => { mode = 'rules'; render(); },
  practiseCards: r => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); ruleFilter = r; mode = 'cards'; start(); }
});
lesson = createLesson({ el, button, rich, recite, ayah,
  chapters: () => chapters, title: n => course.chapters.find(c => c.n === n)?.title, note: () => course.rulingsNote,
  ruleLinks: (parent, item) => reference.ruleLinks(parent, item), quiet: () => { noTts = true; },
  open: n => { mode = 'lesson'; start(); sheetChapter = n; render(); },
  cards: n => { $('scope').value = 'single'; $('chapter').value = String(n); updateScope(); remember(); mode = 'cards'; start(); $('study').scrollIntoView(); }
});
tap = createTap({ el, button, textBlock, rich, player, audioOk, recite, partOf, withSays, answerKey });
discussion = createDiscussion({ el, button, textBlock, ayah, player, audioOk, recite, partOf, renderItem, answerKey,
  ruleLinks: (parent, item) => reference.ruleLinks(parent, item),
  scope, progress: () => progress, save, title: n => course.chapters.find(c => c.n === n)?.title, fresh: () => { answered = false; render(); },
  tap: () => tap,
  answer: (n, meta, item, correct, response) => { answered = true; record(progress, item.id, correct); answerDiscussion(progress, n, meta, item.id, correct); saveResponse(progress, n, item.id, correct, response); save(); },
  update: (n, item, correct, response) => { saveResponse(progress, n, item.id, correct, response); save(); },
  practise: n => { mode = 'practice'; start(); practice.focus(n); render(); $('study').scrollIntoView(); },
  missedIn: (n, ids) => practice.open(chapters.filter(c => c.chapter === n)).filter(r => !ids || r.items.some(id => ids.includes(id))).length
});
practice = createPractice({ el, button, textBlock,
  scope, progress: () => progress, save, fresh: () => { answered = false; flipped = false; render(); },
  all: () => ({ cards: chapters.flatMap(c => c.cards), spots: chapters.flatMap(c => c.spot || []), quiz: chapters.flatMap(c => c.quiz), practice: extra, exercises: chapters.flatMap(c => c.exercises || []) }),
  ruleName: id => reference.ruleName(id), howTo: (parent, id) => reference.showHow(parent, id),
  card: (parent, item, done) => { noTts = Boolean(item.quran); renderCard(parent, item, () => done()); },
  quiz: (parent, item, hooks) => {
    noTts = Boolean(item.quran);
    renderQuiz(parent, item.optionsShuffled ? item : prepareQuizInPlace(item), { next: hooks.next, answer: ok => { answered = true; record(progress, item.id, ok); hooks.answer(ok); save(); } });
  },
  // A missed question comes back without its "why" box: nothing written here is kept with the homework.
  item: (parent, item, hooks) => { renderItem(parent, { ...item, why: undefined }, { ...hooks, answer: (ok, r) => { answered = true; hooks.answer(ok, r); } }); },
  openDiscussion: () => { mode = 'exercises'; start(); }
});
chapterTest = createChapterTest({ el, button, textBlock, rich, ayah, recite, answerKey, shuffle, sourceNote,
  ruleLinks: (parent, item) => reference.ruleLinks(parent, item),
  scope, chapter: n => chapters.find(c => c.chapter === n), title: n => course.chapters.find(c => c.n === n)?.title,
  progress: () => progress, save, fresh: () => { answered = false; render(); }, quiet: (value = true) => { noTts = value; }
});
prepare = createPrepare({ el, button, textBlock, rich, bilingual, ayah, recite, asked, shuffle,
  rules: n => reference.chapterRules(n), openRule: id => reference.openRule(id), showExample: (parent, e) => reference.showExample(parent, e, true),
  ruleLinks: (parent, item) => reference.ruleLinks(parent, item),
  scope, title: n => course.chapters.find(c => c.n === n)?.title, progress: () => progress, save,
  answer: (item, correct) => { record(progress, item.id, correct); save(); },
  fresh: () => { answered = false; render(); }, quiet: value => { noTts = value; }, close: () => { start(); $('study').scrollIntoView(); },
  openSheet: n => { mode = 'sheet'; start(); sheetChapter = n; render(); $('study').scrollIntoView(); }, sourceNote, homework: () => !isDa(),
  openDiscussion: n => { mode = 'exercises'; start(); document.querySelector(`.disc[data-chapter="${n}"]`)?.scrollIntoView(); }
});
lookalike = createLookalike({ el, button, textBlock, rich, player, audioOk,
  ruleLinks: (parent, item) => reference.ruleLinks(parent, item),
  progress: () => progress, save, fresh: () => { answered = false; render(); }, quiet: () => { noTts = true; },
  keptByChapters: () => keptAudio(chapters.map(chapterUrls)), audioChanged: () => renderAudioPanel()
});
for (const id of ['scope', 'from', 'chapter', 'symbols']) $(id).onchange = () => { if (id !== 'symbols') prepare.reset(); ruleFilter = null; updateScope(id); remember(); start(); };
$('course').onchange = () => loadCourse($('course').value);
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; start(); });
for (const b of document.querySelectorAll('[data-group]:not([data-mode])')) b.onclick = () => {
  const group = b.dataset.group;
  mode = lastIn[group]; if (mode === 'rules' && document.querySelector('[data-mode=rules]').hidden) mode = 'sheet';
  showMenu(); start();
};
function theme(value) { if (value) document.documentElement.dataset.theme = value; const dark = value ? value === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; $('theme').textContent = dark ? tr('Light mode') : tr('Dark mode'); $('theme').setAttribute('aria-pressed',String(dark)); }
theme(read('tsk:theme'));
$('theme').onclick = () => { const next = $('theme').getAttribute('aria-pressed') === 'true' ? 'light' : 'dark'; theme(next); write('tsk:theme',next); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => theme(read('tsk:theme')));
$('export').onclick = () => {
  if (!course) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify({version:5,courseId:course.id,progress},null,2)],{type:'application/json'}));
  const a = el('a'); a.href = url; a.download = `tajweed-study-${course.id}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
};
$('import').onchange = async () => {
  try {
    if (!course) throw new Error(tr('Load a course first.'));
    const file = $('import').files[0]; if (!file) return; if (file.size > 5000000) throw new Error(tr('Backup is too large.'));
    const data = JSON.parse(await file.text());
    if (![1, 2, 3, 4, 5].includes(data.version) || data.courseId !== course.id || !validateProgress(data.progress)) throw new Error(tr('Invalid backup or different course.'));
    const replace = $('import-method').value === 'replace';
    if (!confirm(replace ? tr('Replace progress for {title}?', { title: course.title }) : tr('Merge progress for {title}?', { title: course.title }))) return;
    const incoming = prepareIncoming(data.progress);
    progress = stampDiscussion(replace ? incoming : mergeProgress(progress,incoming), chapters); pruneMistakes(progress, chapters); save(); start(); $('backup-status').textContent = tr('Progress imported.');
  } catch(e) { $('backup-status').textContent = tr('Import failed: {message}', { message: e.message }); }
  finally { $('import').value = ''; }
};
// Step 34: the same progress on phone and computer. Off until it is set up on this device.
{
  const id = read('tsk:device') || [...crypto.getRandomValues(new Uint8Array(10))].map(n => (n % 36).toString(36)).join('');
  write('tsk:device', id); setDevice(id);
  sync = createSync({ course: () => loaded && !isDa() ? course.id : null, progress: () => progress, take: takeProgress, show: () => syncPanel?.show(),
    store: { get: read, set: write, remove: key => { try { localStorage.removeItem(key); } catch {} } } });
  const panel = createSyncPanel({ el, button, sync }, { panel: $('sync'), note: $('sync-note'), replace: $('import-method') });
  syncPanel = { show() { panel.show(); if (isDa()) $('sync-note').hidden = true; } };
  syncPanel.show();
  for (const type of ['pointerdown', 'keydown', 'input']) $('study').addEventListener(type, () => { touched = true; });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync.wake(); else sync.leave(); });
  for (const type of ['online', 'focus']) window.addEventListener(type, () => sync.wake());
  setInterval(() => { if (document.visibilityState === 'visible') sync.poll(); }, 30000);
  // The same app in a second tab: take over what was answered there, instead of overwriting it with the next answer here.
  const otherTab = () => { const other = loaded && read(key()); if (other && validateProgress(other)) takeProgress(other); };
  window.addEventListener('storage', e => { if (loaded && e.key === key() && e.newValue) otherTab(); });
  window.addEventListener('pageshow', e => { if (e.persisted) { otherTab(); sync.wake(); } });
}
async function offline() {
  if (!('serviceWorker' in navigator)) { $('offline-status').textContent = tr('Offline installation is unavailable in this browser.'); return; }
  try {
    // Refresh an already controlled page once when a new cache-first shell takes over.
    const controlled = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled && !reloading) { reloading = true; location.reload(); }
    });
    await navigator.serviceWorker.register('sw.js');
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({data}) => { $('offline-status').textContent = data.errors?.length ? tr('Offline copy incomplete: {files}. Reload when online to retry.', { files: data.errors.join(', ') }) : tr('Ready offline. App and course content are saved.'); };
    $('offline-status').textContent = tr('Saving app and course content for offline use…');
    worker.postMessage({type:'CACHE_CONTENT',root:root.href},[channel.port2]);
  } catch(e) { $('offline-status').textContent = tr('Offline setup failed: {message}', { message: e.message }); }
}
// The language of the last visit, so that a Danish course does not start (or fail to start) in English.
if (read(langKey) === 'da') { setLanguage('da'); applyStaticTexts(); theme(read('tsk:theme')); $('loading').textContent = tr('Loading your course…'); }
try {
  const index = await json(new URL('index.json',root));
  if (!Array.isArray(index.courses) || !index.courses.length || index.courses.some(id => !/^[a-z0-9-]+$/.test(id))) throw new Error(tr('Invalid course index'));
  for (const id of index.courses) { const o = el('option',id.replaceAll('-',' ')); o.value = id; $('course').append(o); }
  $('course-label').hidden = index.courses.length === 1;
  $('course').value = index.courses.includes(prefs.course) ? prefs.course : index.courses[0];
  await loadCourse($('course').value);
  // Populate friendly course titles without making one broken course block another.
  await Promise.all([...$('course').options].map(async o => { try { const c = await json(new URL(`${o.value}/course.json`,root)); o.textContent = c.title; } catch {} }));
} catch(e) { error(new URL('index.json',root).pathname,e); $('loading').textContent = tr('Content unavailable. Reload when online to try again.'); }
offline();
