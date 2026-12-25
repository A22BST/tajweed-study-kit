// Optional reference content and course-wide study tools. No progress is recorded here.
import { splitWord, shuffle } from './logic.js';
import { tr } from './i18n.js';
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const str = v => typeof v === 'string' && v.trim().length > 0;
const id = v => typeof v === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);
const list = (v, key) => Array.isArray(v?.[key]) ? v[key] : [];
const unique = values => { const seen = new Set(); return values.filter(v => !seen.has(v.id) && seen.add(v.id)); };
export const foldArabic = v => String(v).replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u08f0-\u08f2\u0640]/gu, '').replace(/[أإآٱ]/gu, 'ا');
export const foldTerm = v => String(v).normalize('NFD').replace(/\p{M}/gu, '').replace(/[ʾʿ'\-]/g, '').toLowerCase();
export function matchesTerm(term, query) {
  const q = query.trim();
  return !q || [term.term, term.meaning, ...(term.match || []), term.translit ?? ''].some(s => foldTerm(s).includes(foldTerm(q))) || foldArabic(term.ar).includes(foldArabic(q));
}
/** The how-to deep dive of a rule (rules.json `deep`), or null when it is absent or damaged. */
export function cleanDeep(v) {
  const texts = a => Array.isArray(a) && a.length > 0 && a.every(str);
  if (!object(v) || !texts(v.steps) || !str(v.check) || !texts(v.practice) || !Array.isArray(v.mistakes) || !v.mistakes.every(m => object(m) && str(m.wrong) && str(m.fix))) return null;
  return { steps: v.steps, check: v.check, practice: v.practice, mistakes: v.mistakes, differs: str(v.differs) ? v.differs : '',
    sources: (Array.isArray(v.sources) ? v.sources : []).filter(s => object(s) && str(s.name) && str(s.url) && /^https?:\/\//.test(s.url)) };
}
export function cleanReference(raw, course, items) {
  const chapter = n => Number.isInteger(n) && course.chapters.some(c => c.n === n);
  const example = e => object(e) && str(e.ar) && ['translit', 'note'].every(k => e[k] === undefined || typeof e[k] === 'string')
    && (e.quran === undefined || (typeof e.quran === 'string' && /^[1-9]\d{0,2}:[1-9]\d{0,2}(?:-[1-9]\d{0,2})?$/.test(e.quran)))
    && (e.occurrence === undefined || (Number.isInteger(e.occurrence) && e.occurrence > 0));
  const families = unique(list(raw[0], 'families').filter(f => object(f) && id(f.id) && str(f.title) && Array.isArray(f.chapters) && f.chapters.every(chapter)));
  const rules = unique(list(raw[0], 'rules').filter(r => object(r) && id(r.id) && families.some(f => f.id === r.family) && chapter(r.chapter)
    && ['name', 'what', 'when', 'sound', 'mistake', 'source'].every(k => str(r[k])) && ['ar', 'translit'].every(k => r[k] === undefined || typeof r[k] === 'string')
    && example(r.example) && str(r.example.quran) && items.has(r.example.item) && items.get(r.example.item).quran === r.example.quran
    && Array.isArray(items.get(r.example.item).rules) && items.get(r.example.item).rules.includes(r.id) && (r.example.word === undefined || (str(r.example.word) && splitWord(r.example.ar, r.example.word, r.example.occurrence ?? 1)))));
  const ruleIds = new Set(rules.map(r => r.id));
  const terms = unique(list(raw[1], 'terms').filter(t => object(t) && id(t.id) && chapter(t.chapter) && ['term', 'ar', 'meaning', 'source'].every(k => str(t[k])) && (t.translit === undefined || str(t.translit))
    && example(t.example) && (t.rule === undefined || ruleIds.has(t.rule)) && (t.match === undefined || (Array.isArray(t.match) && t.match.every(str)))));
  const trees = unique(list(raw[2], 'trees').filter(t => {
    if (!object(t) || !id(t.id) || !['title', 'intro', 'source', 'start'].every(k => str(t[k])) || !families.some(f => f.id === t.family) || !object(t.nodes) || !Object.hasOwn(t.nodes, t.start)) return false;
    const active = new Set(), seen = new Set(), leaves = new Set();
    function visit(n) {
      if (active.has(n) || !Object.hasOwn(t.nodes, n)) return false;
      if (seen.has(n)) return true;
      const node = t.nodes[n];
      if (!id(n) || !object(node) || !str(node.question) || !Array.isArray(node.answers) || node.answers.length < 2 || node.answers.length > 8) return false;
      active.add(n); seen.add(n);
      for (const a of node.answers) {
        if (!object(a) || !str(a.label) || (a.next !== undefined) === (a.rule !== undefined) || (a.note !== undefined && !str(a.note))) return false;
        if (a.next !== undefined) { if (!id(a.next) || !visit(a.next)) return false; }
        else { if (!ruleIds.has(a.rule)) return false; leaves.add(a.rule); }
      }
      active.delete(n); return true;
    }
    if (!visit(t.start) || seen.size !== Object.keys(t.nodes).length || !Array.isArray(t.practice) || t.practice.length < 6) return false;
    return t.practice.every(p => object(p) && leaves.has(p.rule) && typeof p.item === 'string' && /-s\d{3}$/.test(p.item) && Array.isArray(items.get(p.item)?.rules) && items.get(p.item).rules.includes(p.rule));
  }));
  return { families, rules, terms, trees };
}
export function createReference(api) {
  const { el, button, textBlock, rich, ayah, recite } = api;
  let data = { families: [], rules: [], terms: [], trees: [] }, items = new Map(), tab = 'Rules', treeState = null;
  const rule = id => data.rules.find(r => r.id === id);
  const family = id => data.families.find(f => f.id === id)?.title || '';
  const text = (p, t, cls) => textBlock(p, t, cls, { terms: true });
  const leaves = t => Object.values(t.nodes).flatMap(n => n.answers.filter(a => a.rule).map(a => a.rule));
  function dialog(title, fill) {
    const previous = document.activeElement, d = el('dialog', undefined, 'reference-dialog'); d.setAttribute('aria-label', title);
    d.append(button(tr('Close'), () => d.close(), 'reference-close'), el('h2', title)); document.body.append(d);
    fill(d); d.addEventListener('close', () => { d.remove(); if (previous?.isConnected) previous.focus(); }, { once: true });
    d.showModal(); d.querySelector('button').focus(); return d;
  }
  function showExample(parent, e, useItem = false) {
    ayah(parent, e.ar, e.word, e.occurrence); text(parent, e.translit, 'translit'); text(parent, e.note);
    const item = items.get(e.item), ownAr = item?.front?.ar ?? item?.prompt?.ar ?? item?.ar;
    const r = recite({ id: useItem && e.ar === ownAr ? e.item : undefined, quran: e.quran, ar: e.ar }); if (r) parent.append(r);
  }
  function fold(parent, title, fill) { const box = el('details', undefined, 'how'); box.append(el('summary', title)); fill(box); parent.append(box); }
  function howTo(d, deep) {
    const numbered = (parent, items) => { const ol = el('ol'); for (const t of items) { const li = el('li'); rich(li, t); ol.append(li); } parent.append(ol); };
    const box = el('section', undefined, 'howto'); box.append(el('h3', tr('How to do it'))); numbered(box, deep.steps);
    box.append(el('h4', tr('Check yourself'))); textBlock(box, deep.check); d.append(box);
    fold(d, tr('Practise it, from sound to verse'), b => numbered(b, deep.practice));
  }
  function openRule(id) {
    const r = rule(id); if (!r) return;
    dialog(r.name, d => {
      text(d, r.ar); text(d, r.translit, 'translit'); text(d, tr('{family} · Chapter {n}', { family: family(r.family), n: r.chapter }), 'meta');
      for (const [label, value] of [[tr('What it is'), r.what], [tr('When it applies'), r.when], [tr('How it sounds'), r.sound]]) { d.append(el('h3', label)); text(d, value); }
      d.append(el('h3', tr('Example'))); showExample(d, r.example, true);
      const deep = cleanDeep(r.deep);
      if (deep) howTo(d, deep);
      d.append(el('h3', tr('Common mistake'))); text(d, r.mistake);
      if (deep?.mistakes.length) fold(d, tr('More mistakes and how to fix them'), box => { const ul = el('ul'); for (const m of deep.mistakes) { const li = el('li'); textBlock(li, m.wrong, 'mistake-wrong'); textBlock(li, tr('Fix: {fix}', { fix: m.fix })); ul.append(li); } box.append(ul); });
      if (deep?.differs) fold(d, tr('Where other teachers differ'), box => { textBlock(box, deep.differs); textBlock(box, tr('The cards and questions follow your book. Ask your teacher if you want to read it another way.'), 'meta'); });
      api.sourceNote(d, r.source, { book: true, terms: true });
      if (deep?.sources.length) fold(d, tr('Sources for the how-to ({n})', { n: deep.sources.length }), box => { const ul = el('ul'); for (const s of deep.sources) { const li = el('li'), a = el('a', s.name); a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); ul.append(li); } box.append(ul); });
      const cards = api.allCards().filter(c => c.rules?.includes(r.id));
      if (cards.length) d.append(button(tr("Practise this rule's flashcards ({n})", { n: cards.length }), () => { d.close(); api.practiseCards(r); }, 'primary'));
      for (const t of data.trees.filter(t => leaves(t).includes(r.id))) d.append(button(tr('Open decision tree: {title}', { title: t.title }), () => { d.close(); openTree(t); }));
    });
  }
  function openTerm(id) {
    const t = data.terms.find(t => t.id === id); if (!t) return;
    dialog(t.term, d => {
      text(d, t.ar); text(d, t.translit, 'translit'); text(d, tr('Chapter {n}', { n: t.chapter }), 'meta'); text(d, t.meaning);
      showExample(d, t.example); api.sourceNote(d, t.source, { book: true, terms: true });
      if (rule(t.rule)) d.append(button(tr('Open rule explainer'), () => openRule(t.rule)));
    });
  }
  function ruleLinks(parent, item) {
    const rs = (Array.isArray(item.rules) ? item.rules : []).map(rule).filter(Boolean); if (!rs.length) return;
    const row = el('p', tr('Rule: '), 'rule-links'); for (const r of rs) row.append(button(r.name, () => openRule(r.id), 'term')); parent.append(row);
  }
  // Link matches in the original text, keeping bold and Arabic rendering in rich().
  function linkText(target, value, renderPlain, seen = new Set()) {
    const forms = data.terms.flatMap(t => [t.term, ...(t.match || [])].map(form => ({ t, form }))).sort((a, b) => b.form.length - a.form.length);
    let at = 0;
    const boundary = c => !c || !/[\p{L}\p{M}\p{N}ʾʿ]/u.test(c);
    for (let i = 0; i < value.length;) {
      const hit = forms.find(f => !seen.has(f.t.id) && value.slice(i, i + f.form.length).toLowerCase() === f.form.toLowerCase() && boundary(value[i - 1]) && boundary(value[i + f.form.length]));
      if (!hit) { i++; continue; }
      renderPlain(target, value.slice(at, i));
      const b = button('', () => openTerm(hit.t.id), 'term'); rich(b, value.slice(i, i + hit.form.length)); target.append(b);
      seen.add(hit.t.id); i += hit.form.length; at = i;
    }
    renderPlain(target, value.slice(at));
  }
  function openTree(t) { treeState = { tree: t, trail: [], entries: null, index: 0, score: 0 }; tab = 'Decision trees'; api.showRules(); }
  function renderTree(area) {
    const s = treeState, t = s.tree;
    area.append(button(tr('All decision trees'), () => { treeState = null; api.render(); }), el('h3', t.title)); text(area, t.intro); api.sourceNote(area, t.source, { book: true, terms: true });
    if (!s.entries) area.append(button(tr('Practise with real words'), () => {
      const scoped = new Set(api.scopedSpots().map(x => x.id)), selected = t.practice.filter(p => scoped.has(p.item));
      s.entries = shuffle(selected.length ? selected : t.practice); s.fallback = !selected.length; s.index = 0; s.score = 0; s.trail = []; api.render();
    }, 'primary'));
    if (s.entries && s.index >= s.entries.length) { area.append(el('h3', tr('Score: {score} / {total}', { score: s.score, total: s.entries.length }))); area.append(button(tr('Start again'), () => { s.entries = null; s.trail = []; api.render(); })); return; }
    const practice = s.entries?.[s.index], item = practice && items.get(practice.item);
    if (item) {
      text(area, `${s.index + 1} / ${s.entries.length}${s.fallback ? tr(' · from all chapters') : ''}`, 'meta');
      textBlock(area, item.prompt); ayah(area, item.ar, item.word, item.occurrence); const r = recite(item); if (r) area.append(r);
    }
    const trail = el('ol', undefined, 'tree-trail'); for (const a of s.trail) { const li = el('li'); rich(li, a.label); trail.append(li); } area.append(trail);
    const last = s.trail.at(-1), node = t.nodes[last?.next || t.start];
    if (last?.rule) {
      const r = rule(last.rule); area.append(el('h3', tr('Rule: {name}', { name: r.name }))); text(area, last.note);
      area.append(button(tr('Open explainer'), () => openRule(r.id)));
      if (practice) {
        const ok = last.rule === practice.rule, feedback = el('div', undefined, ok ? 'feedback ok' : 'feedback wrong'); feedback.setAttribute('role', 'status');
        text(feedback, ok ? tr('Correct') : tr('Incorrect')); text(feedback, tr('Expected rule: {name}', { name: rule(practice.rule).name })); text(feedback, item.explanation); api.sourceNote(feedback, item.source, { item, book: true, terms: true }); ruleLinks(feedback, { rules: [practice.rule] }); area.append(feedback);
        area.append(button(tr('Next'), () => { if (ok) s.score++; s.index++; s.trail = []; api.render(); }, 'primary'));
      }
    } else {
      textBlock(area, node.question); const answers = el('div', undefined, 'tree-answers');
      for (const a of node.answers) { const b = button('', () => { s.trail.push(a); api.render(); }); rich(b, a.label); answers.append(b); } area.append(answers);
    }
    const back = button(tr('Back'), () => { s.trail.pop(); api.render(); }); back.disabled = !s.trail.length; area.append(back, button(tr('Start again'), () => { s.trail = []; api.render(); }));
  }
  function render(area) {
    const tabs = el('div', undefined, 'reference-tabs');
    for (const name of ['Rules', 'Glossary', 'Decision trees']) { const b = button(name === 'Rules' ? tr('Rules') : name === 'Glossary' ? tr('Glossary') : tr('Decision trees'), () => { tab = name; treeState = null; api.render(); }); b.setAttribute('aria-pressed', String(name === tab)); tabs.append(b); } area.append(tabs);
    if (tab === 'Rules') for (const f of data.families) {
      const rs = data.rules.filter(r => r.family === f.id); if (!rs.length) continue;
      const section = el('section', undefined, 'reference-list'); section.append(el('h3', f.title));
      for (const r of rs) section.append(button(tr('{name} · Ch {n}', { name: r.name, n: r.chapter }), () => openRule(r.id))); area.append(section);
    }
    if (tab === 'Glossary') {
      const label = el('label', tr('Search terms')), search = el('input'); search.type = 'search'; label.append(search); const results = el('div', undefined, 'reference-list');
      const update = () => { results.replaceChildren(); for (const t of data.terms.filter(t => matchesTerm(t, search.value))) {
        const entry = el('section'); entry.append(button(t.term, () => openTerm(t.id), 'term')); textBlock(entry, t.ar); textBlock(entry, t.translit, 'translit'); text(entry, t.meaning); text(entry, tr('Ch {n}', { n: t.chapter }), 'meta'); results.append(entry);
      } if (!results.children.length) results.append(el('p', tr('No matching terms.'))); };
      search.oninput = update; area.append(label, results); update();
    }
    if (tab === 'Decision trees') {
      if (treeState) renderTree(area);
      else for (const t of data.trees) { const section = el('section', undefined, 'reference-list'); section.append(button(t.title, () => openTree(t))); text(section, family(t.family)); const chapters = data.families.find(f => f.id === t.family)?.chapters || []; text(section, tr('Ch {n}', { n: chapters.join(', ') }), 'meta'); area.append(section); }
    }
  }
  /** A rule's how-to on the page itself (step 33): the steps, the check, the first practice line and the recitation. */
  function showHow(parent, id) {
    const r = rule(id); if (!r) return;
    const deep = cleanDeep(r.deep), box = el('section', undefined, 'howto practice-how');
    if (deep) {
      box.append(el('h3', tr('How to do it'))); const ol = el('ol'); for (const t of deep.steps) { const li = el('li'); rich(li, t); ol.append(li); } box.append(ol);
      box.append(el('h4', tr('Check yourself'))); textBlock(box, deep.check);
      if (deep.practice[0]) { box.append(el('h4', tr('Try it aloud first'))); textBlock(box, deep.practice[0]); }
    } else { box.append(el('h3', tr('When it applies'))); text(box, r.when); text(box, r.sound); }
    box.append(el('h4', tr('Example'))); showExample(box, r.example, true);
    box.append(button(tr('The whole rule'), () => openRule(r.id)));
    parent.append(box);
  }
  return { render, openRule, ruleLinks, linkText, showExample, showHow, ruleName: id => rule(id)?.name ?? id, chapterRules: n => data.rules.filter(r => r.chapter === n), set(raw, course, allItems) {
    items = new Map(allItems.map(i => [i.id, i])); data = cleanReference(raw, course, items); treeState = null; tab = 'Rules';
    return data.rules.length + data.terms.length + data.trees.length > 0;
  } };
}
