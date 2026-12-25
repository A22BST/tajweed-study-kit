// The Danish edition (docs/DANISH_SPEC.md): the lesson of a chapter (Lær), one lesson section on top of what you are
// doing (from an item's "lesson:<id>" source), and the sheet screen: the worksheet PDF with its answers underneath.
// Content is only ever inserted as text nodes, through rich().
import { tr } from './i18n.js';

const arr = v => Array.isArray(v) ? v : [];
const str = v => typeof v === 'string' && v.trim() !== '';
// The level word of a ruling block (course content, shown as the spec writes it).
const LEVELS = { pligt: 'Obligatory', anbefalet: 'Recommended', fraraadet: 'Disliked', forbudt: 'Forbidden', regel: 'Rule' };
/** "lesson:<section>" (cards, quiz, spot) or "lesson:chNN/<section>" (rules, glossary, trees) -> {chapter?, id}. */
export function parseLessonSource(source) {
  const m = /^lesson:(?:ch(\d{2})\/)?([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(source || '');
  return m ? { chapter: m[1] ? Number(m[1]) : null, id: m[2] } : null;
}

export function createLesson(ctx) {
  const { el, button, rich, recite, ayah } = ctx;
  let pending = null; // section to scroll to after the next render
  let blob = null, loading = 0; // the sheet PDF held for use without a connection
  const chapter = n => ctx.chapters().find(c => c.chapter === n);
  const section = (n, id) => arr(chapter(n)?.lesson?.sections).find(s => s?.id === id);

  function add(parent, tag, text, cls) {
    if (!str(text)) return null;
    const e = el(tag, undefined, cls); rich(e, text); parent.append(e); return e;
  }
  function arabicLine(parent, item) {
    if (!str(item.ar) && !str(item.arFrom)) return;
    const line = el('div', undefined, 'card-ar');
    if (str(item.arFrom)) { const from = el('span'); rich(from, item.arFrom); line.append(from); if (str(item.ar)) line.append(el('span', '→', 'arrow')); }
    if (str(item.ar)) { const to = el('span'); rich(to, item.ar); line.append(to); }
    parent.append(line);
  }
  function cards(parent, block) {
    const items = arr(block.items).filter(x => x && typeof x === 'object');
    const grid = el('div', undefined, 'lesson-cards'); grid.dataset.columns = [2, 3, 4].includes(block.columns) ? block.columns : 3;
    if (items.some(x => x.quran || x.rows)) grid.classList.add('wide'); // verses and recitation buttons need the whole width of a phone
    for (const item of items) {
      const card = el('div', undefined, 'lesson-card');
      add(card, 'p', item.title, 'card-title');
      add(card, 'p', item.kicker, 'card-kicker');
      arabicLine(card, item);
      add(card, 'p', item.translit, 'translit');
      add(card, 'p', item.caption, 'card-caption');
      add(card, 'p', item.note, 'card-note');
      if (arr(item.rows).length) {
        const rows = el('div', undefined, 'card-rows');
        for (const r of item.rows) { const row = el('div', undefined, 'card-row'); add(row, 'p', r.label, 'row-label'); arabicLine(row, r); add(row, 'p', r.translit, 'translit'); rows.append(row); }
        card.append(rows);
      }
      if (item.quran) { const r = recite({ quran: item.quran, ar: item.ar }); if (r) card.append(r); }
      grid.append(card);
    }
    parent.append(grid);
  }
  function table(parent, block) {
    const wrap = el('div', undefined, 'table-scroll'); wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', tr('Table (scrolls sideways)'));
    const t = el('table', undefined, [block.compact ? 'compact' : '', block.bigFirst ? 'bigfirst' : ''].filter(Boolean).join(' '));
    const columns = arr(block.columns); t.style.setProperty('--cols', Math.max(columns.length, 1));
    if (columns.length) { const row = el('tr'); for (const c of columns) { const th = el('th'); th.scope = 'col'; rich(th, c); row.append(th); } const head = el('thead'); head.append(row); t.append(head); }
    const body = el('tbody');
    for (const r of arr(block.rows)) { const row = el('tr'); for (const c of arr(r)) { const td = el('td'); rich(td, c); row.append(td); } body.append(row); }
    t.append(body); wrap.append(t); parent.append(wrap);
  }
  function callout(parent, block) {
    const tone = ['info', 'tip', 'warn'].includes(block.tone) ? block.tone : 'info';
    const box = el('div', undefined, `callout callout-${tone}`); box.setAttribute('role', 'note');
    add(box, 'p', block.title, 'callout-title'); add(box, 'p', block.text); parent.append(box);
  }
  function steps(parent, block) {
    const list = el('ol', undefined, 'lesson-steps');
    for (const item of arr(block.items)) { const li = el('li'); add(li, 'p', item?.title, 'step-title'); add(li, 'p', item?.text); list.append(li); }
    parent.append(list);
  }
  /** A ruling: its level, the strength when the source qualifies it, the text and where it stands. */
  function ruling(parent, block, state) {
    const level = Object.hasOwn(LEVELS, block.level) ? block.level : 'regel';
    const box = el('div', undefined, `ruling ruling-${level}`); box.setAttribute('role', 'note');
    const label = el('p', undefined, 'ruling-label');
    label.append(el('span', tr(LEVELS[level]), 'ruling-level'));
    if (str(block.strength)) label.append(el('span', block.strength, 'ruling-strength'));
    box.append(label); add(box, 'p', block.text, 'ruling-text');
    const source = block.source;
    if (str(source?.name)) {
      const name = source.no ? tr('{name}, no. {no}', { name: source.name, no: source.no }) : source.name;
      const p = el('p', undefined, 'ruling-source');
      if (/^https:\/\//.test(source.url || '')) { const a = el('a', name); a.href = source.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); }
      else p.textContent = name;
      box.append(p);
    }
    parent.append(box);
    if (!state.noted) { state.noted = true; add(parent, 'p', ctx.note(), 'rulings-note'); }
  }
  const BLOCKS = { cards, table, callout, steps, ruling, text: (parent, block) => add(parent, 'p', block.text, 'lesson-text') };
  function blocks(parent, list, state) {
    for (const block of arr(list)) if (block && Object.hasOwn(BLOCKS, block.type)) BLOCKS[block.type](parent, block, state);
  }

  /** The whole lesson of chapter n. */
  function render(area, n) {
    ctx.quiet();
    const lesson = chapter(n)?.lesson;
    const article = el('article', undefined, 'lesson');
    add(article, 'h2', tr('Chapter {n} · {title}', { n, title: ctx.title(n) ?? '' }), 'lesson-title');
    area.append(article);
    if (!lesson) { article.append(el('p', tr('No lesson for this chapter'), 'subtle')); return; }
    const state = { noted: false };
    add(article, 'p', lesson.intro, 'lesson-intro');
    for (const s of arr(lesson.sections)) {
      const box = el('section', undefined, 'lesson-section'); box.id = `lesson-${s.id}`; box.tabIndex = -1;
      add(box, 'h3', s.heading); blocks(box, s.blocks, state); article.append(box);
    }
    if (arr(lesson.recap).length) {
      const box = el('section', undefined, 'lesson-section lesson-recap'); box.append(el('h3', tr('Recap')));
      const list = el('ul'); for (const line of lesson.recap) add(list, 'li', line); box.append(list); article.append(box);
    }
    area.append(button(tr('Next: flashcards'), () => ctx.cards(n), 'primary next-step'));
    if (pending) { const target = document.getElementById(`lesson-${pending}`); pending = null; if (target) { target.scrollIntoView(); target.focus({ preventScroll: true }); } }
  }

  /** One section in a dialog, so that a running quiz or test stays as it is. */
  function show(n, id) {
    const s = section(n, id); if (!s) return;
    const previous = document.activeElement, d = el('dialog', undefined, 'reference-dialog lesson-dialog'); d.setAttribute('aria-label', s.heading);
    d.append(button(tr('Close'), () => d.close(), 'reference-close'));
    add(d, 'h2', s.heading); d.append(el('p', tr('Chapter {n} · {title}', { n, title: ctx.title(n) ?? '' }), 'meta'));
    const body = el('div', undefined, 'lesson'); blocks(body, s.blocks, { noted: false }); d.append(body);
    d.append(button(tr('Read the whole lesson'), () => { document.querySelectorAll('dialog[open]').forEach(x => x.close()); pending = id; ctx.open(n); }, 'primary'));
    document.body.append(d);
    d.addEventListener('close', () => { d.remove(); if (previous?.isConnected) previous.focus(); }, { once: true });
    d.showModal(); d.querySelector('button').focus(); d.scrollTop = 0;
  }

  /** "Lesson: <heading>" for an item's source; false when the source is not a lesson. The raw string is never shown. */
  function sourceNote(parent, source, itemChapter) {
    if (!str(source) || !source.startsWith('lesson:')) return false;
    const ref = parseLessonSource(source), n = ref?.chapter ?? itemChapter;
    if (!ref || !n) return true;
    const found = section(n, ref.id), p = el('p', undefined, 'meta');
    if (found) { const link = button('', () => show(n, ref.id), 'lesson-link'); rich(link, tr('Lesson: {heading}', { heading: found.heading })); p.append(link); }
    else p.textContent = tr('Lesson in chapter {n}', { n });
    parent.append(p);
    return true;
  }

  function pdfLink(area, url) {
    const slot = el('div', undefined, 'pdf-slot'); area.append(slot);
    const link = el('a', tr('Open the sheet (PDF)'), 'button primary pdf-link'); link.href = url.href; link.target = '_blank'; link.rel = 'noopener';
    const offline = navigator.onLine === false, mine = ++loading;
    if (blob) { URL.revokeObjectURL(blob); blob = null; }
    // A new tab is outside the service worker's scope, so without a connection the saved copy is handed to the link.
    link.hidden = offline; slot.append(link);
    fetch(url).then(async response => {
      if (!response.ok) throw new Error(response.status);
      if (!offline) return;
      const data = await response.blob(); if (mine !== loading) return;
      blob = URL.createObjectURL(data.type === 'application/pdf' ? data : new Blob([data], { type: 'application/pdf' })); link.href = blob; link.hidden = false;
    }).catch(() => {
      if (mine !== loading) return;
      const message = el('p', tr(navigator.onLine === false ? 'Cheat sheet not available offline' : 'Cheat sheet not available for this chapter'), 'subtle');
      message.setAttribute('role', 'status'); slot.replaceChildren(message);
    });
  }
  /** The worksheet's answers, folded until they are wanted: the spot items it prints, or the tasks of chapter 1. */
  function answers(area, data) {
    const sheet = data?.worksheet; if (!sheet) return;
    const spots = arr(sheet.find).map(f => arr(data.spot).find(s => s.id === f?.spot)).filter(Boolean);
    const tasks = arr(sheet.tasks).filter(t => str(t?.task) && str(t?.answer));
    if (spots.length || tasks.length) {
      const box = el('details', undefined, 'facit'); box.append(el('summary', tr('Answers')));
      const list = el('ol', undefined, 'facit-list'); box.append(list);
      for (const s of spots) {
        const li = el('li'); ayah(li, s.ar, s.word, s.occurrence); add(li, 'p', tr('Correct answer: {answer}', { answer: s.options[s.correct].en }), 'facit-answer');
        add(li, 'p', s.explanation); ctx.ruleLinks(li, s); const r = recite(s); if (r) li.append(r); list.append(li);
      }
      for (const t of tasks) { const li = el('li'); add(li, 'p', t.task); add(li, 'p', t.answer, 'facit-answer'); list.append(li); }
      area.append(box);
    }
    const read = arr(sheet.read).filter(r => str(r?.ar) && str(r?.quran));
    if (read.length) {
      area.append(el('h3', tr('Read aloud')));
      for (const item of read) {
        const box = el('div', undefined, 'passage'); box.append(el('p', tr('Qurʾān {ref}', { ref: item.quran }), 'meta')); ayah(box, item.ar);
        add(box, 'p', item.look); const r = recite({ quran: item.quran, ar: item.ar }); if (r) box.append(r); area.append(box);
      }
    }
  }
  function sheet(area, n, url) {
    ctx.quiet();
    area.append(el('h2', tr('Chapter {n} cheat sheet', { n })));
    area.append(el('p', tr('Print it or read it on the screen. It also works without a connection.'), 'subtle'));
    pdfLink(area, url);
    answers(area, chapter(n));
  }

  return { render, show, sheet, sourceNote };
}
