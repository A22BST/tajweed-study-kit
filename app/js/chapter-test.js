// Chapter test (step 26): up to 15 of the chapter's checkable questions, no hints or feedback until the end.
// A test of knowing the rules; it says nothing about recitation. A running test lives in memory: it survives
// switching modes, not closing the app, and nothing is recorded until it is finished.
import { buildTest, finishTest } from './logic.js';
import { tr, locale } from './i18n.js';

const day = t => new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
export const testLine = v => v ? tr('last {score}/{total} ({day}) · best {bestScore}/{bestTotal} ({bestDay})', { score: v.last.score, total: v.last.total, day: day(v.last.at), bestScore: v.best.score, bestTotal: v.best.total, bestDay: day(v.best.at) }) : '--';

export function createChapterTest(ctx) {
  const { el, button, textBlock, rich, ayah } = ctx;
  let run = null; // { chapter, title, items, orders, picks, pos, result? }
  const top = () => document.getElementById('study').scrollIntoView();
  const show = () => { ctx.fresh(); top(); };
  const letter = i => String.fromCharCode(97 + i);
  const exercise = item => /-e\d{3}$/.test(item.id);

  function begin(data) {
    const items = buildTest(data);
    // Quiz and spot options are shuffled once; the book's exercises keep their a, b, c order.
    const orders = items.map(x => exercise(x) ? x.options.map((_, i) => i) : ctx.shuffle(x.options.map((_, i) => i)));
    run = { chapter: data.chapter, title: ctx.title(data.chapter), items, orders, picks: items.map(() => []), pos: 0 };
    show();
  }
  function renderStart(area) {
    area.append(el('h2', tr('Chapter test')));
    textBlock(area, tr('A test of knowing the rules. It does not check your recitation. No hints and no feedback until the end.'), 'subtle');
    for (const data of ctx.scope()) {
      const box = el('section', undefined, 'pchap'); box.dataset.chapter = data.chapter; area.append(box);
      box.append(el('h3', tr('Chapter {n} · {title}', { n: data.chapter, title: ctx.title(data.chapter) })));
      const n = buildTest(data).length;
      if (!n) { textBlock(box, tr('This chapter has no questions that can be checked.')); continue; }
      textBlock(box, n < 15 ? tr('This chapter has only {n} questions that can be checked, so the test has {n}.', { n }) : tr('{n} questions.', { n }));
      textBlock(box, tr('Test: {line}', { line: testLine(ctx.progress().scores?.[data.chapter]?.test) }), 'meta');
      box.append(button(tr('Start chapter {n} test', { n: data.chapter }), () => begin(data), 'primary'));
    }
  }
  function prompt(parent, item) {
    if (typeof item.prompt === 'string') { textBlock(parent, item.prompt); ayah(parent, item.ar, item.word, item.occurrence); return; }
    textBlock(parent, item.prompt.en);
    if (item.prompt.ar) { if (item.highlight) ayah(parent, item.prompt.ar, item.highlight, item.occurrence); else textBlock(parent, item.prompt.ar); }
  }
  function option(target, item, i) {
    const value = item.options[i];
    if (exercise(item)) target.append(el('span', `${letter(i)}. `, 'letter'));
    if (value.en) rich(target, value.en);
    if (value.ar) { if (value.en) target.append(el('br')); rich(target, value.ar); }
  }
  function renderQuestion(area) {
    const i = run.pos, item = run.items[i], picks = run.picks[i], multi = item.kind === 'multi', last = i === run.items.length - 1;
    ctx.quiet();
    area.append(el('h2', tr('Chapter {n} test', { n: run.chapter })));
    textBlock(area, tr('Question {n} of {total}', { n: i + 1, total: run.items.length }), 'meta');
    const meter = el('progress'); meter.max = run.items.length; meter.value = i; meter.setAttribute('aria-label', tr('Test progress')); area.append(meter);
    const head = el('div', undefined, 'quiz-prompt'); head.dataset.item = item.id; prompt(head, item); area.append(head);
    if (multi) textBlock(area, tr('Select every answer that applies.'), 'subtle');
    const options = el('div', undefined, 'options'), buttons = [];
    const next = button(last ? tr('Finish test') : tr('Next question'), () => {
      if (!run.picks[i].length || run.pos !== i) return;
      if (!last) { run.pos++; show(); return; }
      run.result = finishTest(ctx.progress(), run.items, run.picks); ctx.save(); show();
    }, 'primary test-next');
    const paint = () => { buttons.forEach(([b, k]) => b.setAttribute('aria-pressed', String(picks.includes(k)))); next.disabled = !picks.length; };
    for (const k of run.orders[i]) {
      const b = button('', () => {
        const at = picks.indexOf(k);
        if (!multi) picks.splice(0, picks.length, k); else if (at < 0) picks.push(k); else picks.splice(at, 1);
        paint();
      }, 'option');
      option(b, item, k); buttons.push([b, k]); const row = el('div'); row.append(b); options.append(row);
    }
    paint(); area.append(options, next);
    area.append(button(tr('Stop this test'), () => { if (confirm(tr('Stop this test? Nothing from it will be saved.'))) { run = null; show(); } }, 'test-stop'));
  }
  function answers(parent, label, item, list) {
    parent.append(el('p', label, 'take-name'));
    for (const k of list) { const p = el('p'); option(p, item, k); parent.append(p); }
  }
  function renderResult(area) {
    const { score, total, wrong, rules } = run.result;
    area.append(el('h2', tr('Chapter {n} test: {score} / {total}', { n: run.chapter, score, total })));
    textBlock(area, tr('This shows which rules you know, not how you recite.'), 'subtle');
    if (!wrong.length) textBlock(area, tr('No wrong answers.'));
    else {
      textBlock(area, tr('The wrong answers are now in Mistakes.'), 'subtle');
      if (rules.length) {
        const box = el('div', undefined, 'missed-rules'); box.append(el('h3', tr('Rules you missed')));
        for (const id of rules) ctx.ruleLinks(box, { rules: [id] });
        area.append(box);
      }
      area.append(el('h3', tr('Wrong answers')));
      for (const item of wrong) {
        const i = run.items.indexOf(item), box = el('section', undefined, 'pchap test-review'); area.append(box);
        ctx.quiet(Boolean(item.quran));
        textBlock(box, tr('Question {n}', { n: i + 1 }), 'meta'); prompt(box, item);
        const recite = ctx.recite(item); if (recite) box.append(recite);
        answers(box, tr('Your answer'), item, run.picks[i]);
        answers(box, tr('Correct answer'), item, item.kind === 'multi' ? item.correct : [item.correct]);
        if (exercise(item)) ctx.answerKey(box, item);
        else { textBlock(box, item.explanation, undefined, { terms: true }); ctx.ruleLinks(box, item); ctx.sourceNote(box, item.source, { item }); }
      }
    }
    area.append(button(tr('Take another chapter {n} test', { n: run.chapter }), () => { const data = ctx.chapter(run.chapter); if (data) begin(data); }, 'primary'),
      button(tr('Back to chapter tests'), () => { run = null; show(); }));
  }
  return {
    render(area) { if (!run) renderStart(area); else if (run.result) renderResult(area); else renderQuestion(area); },
    reset() { run = null; }
  };
}
