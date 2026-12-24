// "Practise what I missed" (step 33): a short session built from what was missed in the Discussion. For each rule:
// what was missed, how to do it, a few cards, new āyāt to tap, then the missed question again. It only reads the
// saved Discussion answers; what happens here is kept in progress.practice and nowhere else.
import { missedRules, openMissed, ruleDone, buildMissed, recordPractice, describeResponse, gradeTap, tapKey, displayArabic, wordLetters, chapterOf, MISSED } from './logic.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listed = list => list.length < 2 ? String(list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;

export function createPractice(ctx) {
  const { el, button, textBlock, ruleName } = ctx;
  let run = null; // { steps, rules, pos, results: { rule: { right, total, clean, ids } }, recorded: Set, answered }
  let only = null; // one chapter, when opened from that chapter's Discussion
  const top = () => document.getElementById('study').scrollIntoView();
  const show = () => { ctx.fresh(); top(); };

  const chapters = () => ctx.scope().filter(c => only === null || c.chapter === only);
  const missed = () => missedRules(ctx.progress(), chapters());
  /** Open rules of the chosen chapters: the number on the mode button. */
  const open = (list = ctx.scope()) => openMissed(missedRules(ctx.progress(), list), ctx.progress());

  function reason(entry) {
    const places = [...new Set(entry.places.map(p => p.chapter))].sort((a, b) => a - b);
    const bits = [entry.misses ? `missed ${times(entry.misses)}` : '', entry.weak ? `needed a hint ${times(entry.weak)}` : ''].filter(Boolean);
    const mixed = entry.mixedWith.map(ruleName);
    return `${listed(bits)} in ${places.length === 1 ? 'chapter' : 'chapters'} ${listed(places)}${mixed.length ? `, mixed up with ${listed(mixed)}` : ''}`;
  }

  function begin(entries, other) {
    const all = ctx.all(), session = buildMissed(entries, all, ctx.progress(), { other });
    if (!session.steps.length) return;
    run = { ...session, pos: 0, results: {}, recorded: new Set(), answered: new Set() };
    show();
  }

  function renderStart(area) {
    area.append(el('h2', 'Practise what I missed'));
    if (only !== null) {
      textBlock(area, `Chapter ${only} only.`, 'subtle');
      area.append(button('Use all my chosen chapters', () => { only = null; show(); }));
    }
    const found = missed(), list = openMissed(found, ctx.progress()), done = found.rules.filter(r => !list.includes(r));
    if (!list.length && !found.other.length) {
      textBlock(area, done.length ? 'Nothing left to practise from the Discussion here.' : 'Nothing missed in the Discussion of these chapters yet. Answer the questions there first: what you miss shows up here.');
      area.append(button('Open the Discussion', ctx.openDiscussion, 'primary'));
    } else {
      textBlock(area, 'Made from what you missed in the Discussion: what went wrong, how to do it, a few cards, new āyāt to tap, then the question again. About ten minutes. Your Discussion answers are not changed.', 'subtle');
      const first = list.slice(0, MISSED.rules);
      area.append(button(first.length ? `Start: ${listed(first.map(e => ruleName(e.rule)))}` : 'Start', () => begin(list, found.other), 'primary practice-start'));
      if (list.length > first.length) textBlock(area, `${plural(list.length - first.length, 'more rule')} after ${first.length === 1 ? 'this one' : 'these'}.`, 'subtle');
    }
    for (const entry of list) {
      const box = el('section', undefined, 'pchap practice-rule'); box.dataset.rule = entry.rule; area.append(box);
      box.append(el('h3', ruleName(entry.rule)));
      textBlock(box, `${ruleName(entry.rule)}: ${reason(entry)}.`);
      const tried = ctx.progress().practice?.[entry.rule];
      if (tried) textBlock(box, `Practised: ${tried.right} of ${tried.total} right so far.`, 'meta');
      const b = button('Practise only this', () => begin([entry], [])); b.setAttribute('aria-label', `Practise only ${ruleName(entry.rule)}`); box.append(b);
    }
    if (found.other.length) textBlock(area, `${plural(found.other.length, 'missed question')} about no single rule: up to ${MISSED.other} are asked again at the end.`, 'subtle');
    if (done.length) textBlock(area, `Learned: ${listed(done.map(e => ruleName(e.rule)))}. A rule comes back if you miss it again in the Discussion.`, 'subtle practice-done');
  }

  // ---- one session ----
  const tally = step => run.results[step.rule] ??= { right: 0, total: 0, clean: true, ids: [] };
  /** The first answer to a step counts. When a rule's last checked item is answered, the rule's result is saved. */
  function answered(step, correct, response) {
    if (run.answered.has(step)) return;
    run.answered.add(step);
    if (!step.rule) return;
    const r = tally(step);
    r.ids.push(step.item.id);
    if (step.check) { r.total++; if (correct) r.right++; if (!correct || response?.hints) r.clean = false; }
    save(step.rule);
  }
  function save(rule) {
    const r = run.results[rule];
    if (run.recorded.has(rule) || !r?.total || run.steps.some(s => s.rule === rule && s.check && !run.answered.has(s))) return;
    run.recorded.add(rule);
    recordPractice(ctx.progress(), rule, r);
    ctx.save();
  }
  const next = () => { run.pos++; show(); };

  /** What went wrong in one Discussion question, for one rule. */
  function missedCard(parent, entry, id, places) {
    const item = ctx.all().exercises.find(x => x.id === id); if (!item) return;
    const chapter = chapterOf(item), response = ctx.progress().discussion?.[chapter]?.responses?.[id]?.last;
    const card = el('article', undefined, 'review-item'); card.dataset.id = id; parent.append(card);
    textBlock(card, `Chapter ${chapter} · ${item.task}`, 'meta');
    textBlock(card, item.prompt.en, 'review-question');
    if (!response) { textBlock(card, 'You got this wrong before the app kept answers, so only the result is known.', 'subtle'); return; }
    if (response.ok) textBlock(card, `Right, with ${plural(response.hints, 'hint')}.`, 'subtle');
    if (item.kind === 'tap' && response.marks) {
      const marks = new Map(response.marks), states = gradeTap(item, marks).states;
      const shown = places.filter(p => p.key);
      for (const place of shown) {
        const [p, w, l] = place.key.split('.').map(Number), word = item.passages[p]?.ar.split(' ')[w]; if (!word) continue;
        const line = el('p', undefined, 'ayah'); line.lang = 'ar'; line.dir = 'rtl'; line.append(el('mark', displayArabic(word))); card.append(line);
        if (l !== undefined) { const s = el('p', 'Letter: ', 'subtle'), g = el('span', displayArabic(wordLetters(word)[l].text)); g.lang = 'ar'; s.append(g); card.append(s); }
        const target = item.targets.find(t => t.at.some(k => tapKey(k) === place.key)), v = marks.get(place.key);
        const label = i => item.labels?.[i];
        if (!target) textBlock(card, 'You marked this: it is not one of them.');
        else {
          const right = item.labels ? [target.label].flat().map(label).join(' / ') : '';
          if (states.get(place.key) === 'missed') textBlock(card, right ? `You did not mark it. It is: ${right}.` : 'You did not mark it.');
          else textBlock(card, `You chose: ${label(v)}. It is: ${right}.`);
        }
        textBlock(card, place.note, 'subtle');
      }
      if (shown.length) return;
    }
    if (response.ok) return;
    const d = describeResponse(item, { ...response, ...(item.kind !== 'self' && { text: undefined }) });
    if (d.mine.length) { textBlock(card, 'Your answer:', 'review-label'); d.mine.forEach(x => textBlock(card, x)); }
    if (item.kind !== 'tap' && d.right.length) { textBlock(card, 'Right answer:', 'review-label'); d.right.forEach(x => textBlock(card, x)); }
    else d.right.forEach(x => textBlock(card, x));
  }
  function renderMissed(area, entry) {
    textBlock(area, `${ruleName(entry.rule)}: ${reason(entry)}.`);
    area.append(el('h3', 'What you missed'));
    const ids = [...new Set([...entry.places].sort((a, b) => b.at - a.at).map(p => p.item))].slice(0, 3);
    for (const id of ids) missedCard(area, entry, id, entry.places.filter(p => p.item === id));
    area.append(button('How to do it', next, 'primary practice-next'));
  }

  function renderStep(area) {
    const step = run.steps[run.pos];
    const heading = el('h2', step.rule ? ruleName(step.rule) : 'Missed question'); heading.dataset.step = step.kind;
    if (step.item) heading.dataset.item = step.item.id;
    area.append(heading);
    textBlock(area, `Step ${run.pos + 1} of ${run.steps.length}`, 'meta practice-count');
    const meter = el('progress'); meter.max = run.steps.length; meter.value = run.pos; meter.setAttribute('aria-label', 'Session progress'); area.append(meter);
    if (step.kind === 'missed') renderMissed(area, step.entry);
    else if (step.kind === 'howto') { ctx.howTo(area, step.rule); area.append(button('Continue', next, 'primary practice-next')); }
    else if (step.kind === 'card') ctx.card(area, step.item, next);
    else if (step.kind === 'spot' || step.kind === 'quiz') ctx.quiz(area, step.item, { answer: ok => answered(step, ok), next });
    else {
      if (step.kind === 'tap') textBlock(area, 'A new āyah, not from the book\'s Discussion.', 'subtle');
      else textBlock(area, 'The question you missed, once more. This try is not saved with your homework.', 'subtle');
      ctx.item(area, step.item, { answer: (ok, response) => answered(step, ok, response), next, practice: true });
    }
    area.append(button('Stop here', () => { run = null; show(); }, 'back practice-stop'));
  }

  function renderDone(area) {
    area.append(el('h2', 'Practice done'));
    const found = missed();
    for (const rule of run.rules) {
      const r = run.results[rule], entry = found.rules.find(e => e.rule === rule);
      const learned = entry && ruleDone(ctx.progress().practice?.[rule], entry.at);
      const line = !r?.total ? 'gone through.' : `${r.right} of ${r.total} right.${learned ? ' Learned: it leaves the list.' : r.clean ? ' Do it once more on another day and it leaves the list.' : ' It stays on the list.'}`;
      textBlock(area, `${ruleName(rule)}: ${line}`, 'practice-result');
    }
    area.append(button('Back to the list', () => { run = null; show(); }, 'primary'));
  }

  return {
    render(area) {
      if (!run) renderStart(area);
      else if (run.pos >= run.steps.length) renderDone(area);
      else renderStep(area);
    },
    open,
    /** Show the list for one chapter only (from that chapter's Discussion). */
    focus(chapter) { run = null; only = chapter; },
    reset() { run = null; only = null; }
  };
}
