// Prepare for class (step 27): a short run through one chapter before the lesson, one screen at a time.
// It only shows reviewed content as it is. Started from the Today screen; a running one lives in memory.
import { buildPrepare, markPrepared } from './logic.js';

export const preparedDay = t => t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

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
    box.append(el('h2', 'Prepare for class'));
    if (chapters.length > 1) {
      const label = el('label', 'Chapter to prepare'), select = el('select'); select.id = 'prep-chapter';
      for (const c of chapters) { const o = el('option', `${c.chapter}. ${ctx.title(c.chapter)}`); o.value = c.chapter; select.append(o); }
      select.value = data.chapter; select.onchange = () => { chosen = Number(select.value); ctx.fresh(); document.getElementById('prep-chapter').focus(); };
      label.append(select); box.append(label);
    }
    textBlock(box, `About 5 minutes on chapter ${data.chapter} before the lesson.${last(data.chapter) ? ` Last prepared ${last(data.chapter)}.` : ''}`, 'subtle');
    box.append(button(`Prepare chapter ${data.chapter}`, () => begin(data), 'primary prep-start'));
  }

  function question(area, screen) {
    const item = screen.item, i = run.pos, picked = run.picks[i];
    ctx.quiet(Boolean(item.quran));
    area.append(el('h3', `Question ${screen.n} of ${screen.of}`));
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
    textBlock(feedback, ok ? 'Correct' : 'Incorrect'); textBlock(feedback, item.explanation, undefined, { terms: true }); ctx.ruleLinks(feedback, item); textBlock(feedback, item.source, 'meta');
    area.append(feedback);
  }
  function rule(area, screen) {
    const r = screen.rule;
    ctx.quiet(false);
    textBlock(area, `Main rule ${screen.n} of ${screen.of}${run.more ? ` · ${run.more} more ${run.more === 1 ? 'rule' : 'rules'} of this chapter in Rules` : ''}`, 'meta');
    area.append(el('h3', r.name));
    for (const [label, value] of [['What it is', r.what], ['When it applies', r.when]]) { area.append(el('h4', label)); textBlock(area, value, undefined, { terms: true }); }
    area.append(button('Full explanation', () => ctx.openRule(r.id), 'prep-explain'));
  }
  function example(area, screen) {
    const e = screen.example;
    ctx.quiet(true);
    area.append(el('h3', `Example ${screen.n} of ${screen.of}`));
    if (e.rule) { textBlock(area, `${e.rule.name} · Qurʾān ${e.quran}`, 'meta'); ctx.showExample(area, e.rule.example); ctx.ruleLinks(area, { rules: [e.rule.id] }); return; }
    textBlock(area, `Qurʾān ${e.quran}`, 'meta'); ayah(area, e.ar); textBlock(area, e.translit, 'translit');
    const r = recite(e.card); if (r) area.append(r);
    textBlock(area, e.card.front.en); textBlock(area, e.card.back.en, undefined, { terms: true }); textBlock(area, e.card.source, 'meta');
  }
  function end(area) {
    const { chapter, screens, picks, main } = run;
    ctx.quiet(false);
    area.append(el('h3', 'Ready for class'));
    const wrong = screens.filter((s, i) => s.kind === 'question' && picks[i] !== s.item.correct).length;
    if (screens.some(s => s.kind === 'question')) textBlock(area, wrong ? `${wrong} ${wrong === 1 ? 'question is' : 'questions are'} in Mistakes to practise.` : 'All questions right.', 'subtle');
    if (main.length) {
      area.append(el('h4', 'What to listen for in the lesson'));
      const list = el('ul', undefined, 'prep-listen');
      for (const r of main) { const li = el('li'); li.append(el('strong', r.name)); textBlock(li, r.sound, undefined, { terms: true }); list.append(li); }
      area.append(list);
    }
    const links = el('div', undefined, 'actions');
    links.append(button(`Chapter ${chapter} Sheet`, () => { run = null; ctx.openSheet(chapter); }),
      button(`Chapter ${chapter} Discussion`, () => { run = null; ctx.openDiscussion(chapter); }));
    area.append(links);
  }
  const SCREENS = {
    core: (area, screen) => { ctx.quiet(false); area.append(el('h3', 'The core idea')); textBlock(area, screen.text, 'prep-core', { terms: true }); },
    rule, example, question, end
  };
  function render(area) {
    const { pos, screens, chapter } = run, screen = screens[pos], total = screens.length;
    area.append(el('h2', `Prepare for class · Chapter ${chapter}`));
    textBlock(area, `${ctx.title(chapter)} · ${pos + 1} of ${total}`, 'meta prep-count');
    const meter = el('progress'); meter.max = total; meter.value = pos + 1; meter.setAttribute('aria-label', 'Preparation progress'); area.append(meter);
    const body = el('div', undefined, 'prep-screen'); body.dataset.kind = screen.kind; area.append(body);
    SCREENS[screen.kind](body, screen);
    const nav = el('div', undefined, 'actions prep-nav');
    const back = button('Back', () => go(pos - 1), 'prep-back'); back.disabled = pos === 0;
    const next = pos === total - 1 ? button('Done', () => { run = null; ctx.close(); }, 'primary prep-next') : button('Next', () => go(pos + 1), 'primary prep-next');
    next.disabled = screen.kind === 'question' && run.picks[pos] === undefined;
    nav.append(back, next); area.append(nav);
    if (pos < total - 1) area.append(button('Close', () => { run = null; ctx.close(); }, 'prep-close'));
  }
  return { entry, render, get active() { return run !== null; }, reset() { run = null; } };
}
