// Prepare for class (step 27): a short run through one chapter before the lesson, one screen at a time.
// It only shows reviewed content as it is. Started from the Today screen; a running one lives in memory.
import { buildPrepare, markPrepared } from './logic.js';
import { tr, locale } from './i18n.js';

export const preparedDay = t => t ? new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : null;

export function createPrepare(ctx) {
  const { el, button, textBlock, rich, bilingual, ayah, recite, asked } = ctx;
  let run = null; // { chapter, more, screens, orders, picks, pos }
  let chosen = null; // chapter picked in a range
  const show = () => { ctx.fresh(); document.getElementById('study').scrollIntoView(); };
  const last = n => preparedDay(ctx.progress().prepared?.[n]);

  function begin(data) {
    const plan = buildPrepare(data, ctx.rules(data.chapter));
    const orders = plan.screens.map(s => s.kind === 'question' ? ctx.shuffle(s.item.options.map((_, i) => i)) : null);
    run = { chapter: data.chapter, main: plan.main, more: plan.more, screens: plan.screens, orders, picks: [], pos: 0 };
    show();
  }
  function go(pos) {
    run.pos = pos;
    if (run.screens[pos].kind === 'end') { markPrepared(ctx.progress(), run.chapter); ctx.save(); }
    show();
  }
  /** The box at the top of the Today screen. */
  function entry(area) {
    const chapters = ctx.scope(); if (!chapters.length) return;
    const data = chapters.find(c => c.chapter === chosen) || chapters[0];
    const box = el('section', undefined, 'prep-entry'); area.append(box);
    box.append(el('h2', tr('Prepare for class')));
    if (chapters.length > 1) {
      const label = el('label', tr('Chapter to prepare')), select = el('select'); select.id = 'prep-chapter';
      for (const c of chapters) { const o = el('option', `${c.chapter}. ${ctx.title(c.chapter)}`); o.value = c.chapter; select.append(o); }
      select.value = data.chapter; select.onchange = () => { chosen = Number(select.value); ctx.fresh(); document.getElementById('prep-chapter').focus(); };
      label.append(select); box.append(label);
    }
    textBlock(box, tr('About 5 minutes on chapter {n} before the lesson.', { n: data.chapter }) + (last(data.chapter) ? tr(' Last prepared {day}.', { day: last(data.chapter) }) : ''), 'subtle');
    box.append(button(tr('Prepare chapter {n}', { n: data.chapter }), () => begin(data), 'primary prep-start'));
  }

  function question(area, screen) {
    const item = screen.item, i = run.pos, picked = run.picks[i];
    ctx.quiet(Boolean(item.quran));
    area.append(el('h3', tr('Question {n} of {total}', { n: screen.n, total: screen.of })));
    const head = el('div', undefined, 'quiz-prompt'); head.dataset.item = item.id; bilingual(head, item.prompt);
    const r = recite(item, picked === undefined ? asked(item) : null); if (r) head.append(r); area.append(head);
    const options = el('div', undefined, 'options');
    for (const k of run.orders[i]) {
      const b = button('', () => {
        if (run.picks[i] !== undefined) return;
        run.picks[i] = k; ctx.answer(item, k === item.correct); ctx.fresh();
      }, 'option');
      const value = item.options[k];
      if (value.en) rich(b, value.en);
      if (value.ar) { if (value.en) b.append(el('br')); rich(b, value.ar); }
      if (picked !== undefined) { b.disabled = true; if (k === item.correct) b.classList.add('correct'); else if (k === picked) b.classList.add('incorrect'); }
      const row = el('div'); row.append(b); options.append(row);
    }
    area.append(options);
    if (picked === undefined) return;
    const ok = picked === item.correct, feedback = el('div', undefined, ok ? 'feedback ok' : 'feedback wrong'); feedback.setAttribute('role', 'status');
    textBlock(feedback, ok ? tr('Correct') : tr('Incorrect')); textBlock(feedback, item.explanation, undefined, { terms: true }); ctx.ruleLinks(feedback, item); ctx.sourceNote(feedback, item.source, { item });
    area.append(feedback);
  }
  function rule(area, screen) {
    const r = screen.rule;
    ctx.quiet(false);
    const more = !run.more ? '' : run.more === 1 ? tr(' · {n} more rule of this chapter in Rules', { n: run.more }) : tr(' · {n} more rules of this chapter in Rules', { n: run.more });
    textBlock(area, tr('Main rule {n} of {total}', { n: screen.n, total: screen.of }) + more, 'meta');
    area.append(el('h3', r.name));
    for (const [label, value] of [[tr('What it is'), r.what], [tr('When it applies'), r.when]]) { area.append(el('h4', label)); textBlock(area, value, undefined, { terms: true }); }
    area.append(button(tr('Full explanation'), () => ctx.openRule(r.id), 'prep-explain'));
  }
  function example(area, screen) {
    const e = screen.example;
    ctx.quiet(true);
    area.append(el('h3', tr('Example {n} of {total}', { n: screen.n, total: screen.of })));
    if (e.rule) { textBlock(area, tr('{name} · Qurʾān {ref}', { name: e.rule.name, ref: e.quran }), 'meta'); ctx.showExample(area, e.rule.example); ctx.ruleLinks(area, { rules: [e.rule.id] }); return; }
    textBlock(area, tr('Qurʾān {ref}', { ref: e.quran }), 'meta'); ayah(area, e.ar); textBlock(area, e.translit, 'translit');
    const r = recite(e.card); if (r) area.append(r);
    textBlock(area, e.card.front.en); textBlock(area, e.card.back.en, undefined, { terms: true }); ctx.sourceNote(area, e.card.source, { item: e.card });
  }
  function end(area) {
    const { chapter, screens, picks, main } = run;
    ctx.quiet(false);
    area.append(el('h3', tr('Ready for class')));
    const wrong = screens.filter((s, i) => s.kind === 'question' && picks[i] !== s.item.correct).length;
    if (screens.some(s => s.kind === 'question')) textBlock(area, !wrong ? tr('All questions right.') : wrong === 1 ? tr('{n} question is in Mistakes to practise.', { n: wrong }) : tr('{n} questions are in Mistakes to practise.', { n: wrong }), 'subtle');
    if (main.length) {
      area.append(el('h4', tr('What to listen for in the lesson')));
      const list = el('ul', undefined, 'prep-listen');
      for (const r of main) { const li = el('li'); li.append(el('strong', r.name)); textBlock(li, r.sound, undefined, { terms: true }); list.append(li); }
      area.append(list);
    }
    const links = el('div', undefined, 'actions');
    links.append(button(tr('Chapter {n} Sheet', { n: chapter }), () => { run = null; ctx.openSheet(chapter); }));
    if (ctx.homework()) links.append(button(tr('Chapter {n} Discussion', { n: chapter }), () => { run = null; ctx.openDiscussion(chapter); }));
    area.append(links);
  }
  const SCREENS = {
    core: (area, screen) => { ctx.quiet(false); area.append(el('h3', tr('The core idea'))); textBlock(area, screen.text, 'prep-core', { terms: true }); },
    rule, example, question, end
  };
  function render(area) {
    const { pos, screens, chapter } = run, screen = screens[pos], total = screens.length;
    area.append(el('h2', tr('Prepare for class · Chapter {n}', { n: chapter })));
    textBlock(area, tr('{title} · {n} of {total}', { title: ctx.title(chapter), n: pos + 1, total }), 'meta prep-count');
    const meter = el('progress'); meter.max = total; meter.value = pos + 1; meter.setAttribute('aria-label', tr('Preparation progress')); area.append(meter);
    const body = el('div', undefined, 'prep-screen'); body.dataset.kind = screen.kind; area.append(body);
    SCREENS[screen.kind](body, screen);
    const nav = el('div', undefined, 'actions prep-nav');
    const back = button(tr('Back'), () => go(pos - 1), 'prep-back'); back.disabled = pos === 0;
    const next = pos === total - 1 ? button(tr('Done'), () => { run = null; ctx.close(); }, 'primary prep-next') : button(tr('Next'), () => go(pos + 1), 'primary prep-next');
    next.disabled = screen.kind === 'question' && run.picks[pos] === undefined;
    nav.append(back, next); area.append(nav);
    if (pos < total - 1) area.append(button(tr('Close'), () => { run = null; ctx.close(); }, 'prep-close'));
  }
  return { entry, render, get active() { return run !== null; }, reset() { run = null; } };
}
