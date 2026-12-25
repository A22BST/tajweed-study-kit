// Look-alike sounds (step 28): hear one recited word and pick which of two similar letters it has.
// The words and their cut times are in courses/<id>/lookalike.json. Nothing here is a ruling: the explanations are the
// chapter's own rule explainers. A running round lives in memory; only the count per letter is saved.
import { buildLookalike, lookalikeItems, lookalikePairs, pairKey, recordLookalike, splitLetter, displayArabic } from './logic.js';
import { parseRef, verseUrl, cutClip, usage, cachedSet, downloadUrls, removeUrls } from './audio.js';
import { tr, locale } from './i18n.js';

const note = () => tr('This is a small set of words. Your teacher is the judge of your own pronunciation.');
/** "ض 3/4 · ظ 1/2" for the letters that have answers, in the order of the pairs. */
export function lookalikeLine(progress, data) {
  const saved = progress.lookalike || {};
  const letters = [...new Set([...(data?.pairs || []).flatMap(p => p.letters), ...Object.keys(saved)])].filter(l => saved[l]);
  if (!letters.length) return tr('not tried yet');
  const day = new Date(Math.max(...letters.map(l => saved[l].at))).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  return tr('{line} · last {day}', { line: letters.map(l => `${l} ${saved[l].right}/${saved[l].total}`).join(' · '), day });
}
/** Only well-formed pairs and words; null when there is nothing to play. */
export function cleanLookalike(raw) {
  if (!Array.isArray(raw?.pairs) || !Array.isArray(raw?.items)) return null;
  const pairs = raw.pairs.filter(p => Array.isArray(p?.letters) && p.letters.length === 2);
  const keys = new Set(pairs.map(pairKey));
  const items = raw.items.filter(x => x && typeof x.id === 'string' && typeof x.word === 'string' && parseRef(x.quran)?.length === 1
    && Number.isInteger(x.start) && Number.isInteger(x.end) && x.start >= 0 && x.end > x.start
    && Array.isArray(x.pairs) && x.pairs.length && x.pairs.every(k => keys.has(k) && k.split('/').includes(x.letter)));
  return items.length ? { pairs, items } : null;
}

export function createLookalike(ctx) {
  const { el, button, textBlock, rich, player } = ctx;
  let data = null, run = null; // run = null | { key, questions, pos, picks, done }
  const blobs = new Map(); // item id -> Promise of its blob URL
  const urlOf = item => verseUrl(parseRef(item.quran)[0]);
  const urls = () => data ? [...new Set(data.items.map(urlOf))] : [];
  const name = letters => tr('{a} or {b}', { a: letters[0], b: letters[1] });
  const show = () => { player.stop(); ctx.fresh(); document.getElementById('study').scrollIntoView(); };
  function load(item) {
    if (!blobs.has(item.id)) { const p = cutClip(urlOf(item), item.start, item.end); blobs.set(item.id, p); p.catch(() => blobs.delete(item.id)); }
    return blobs.get(item.id);
  }
  /** Play / Stop for one word. Disabled until the cut is ready, so the tap itself starts the sound (iOS needs that). */
  function playButton(item, label, cls, ready, failed) {
    const key = `lookalike:${item.id}`;
    let src;
    const b = button(tr('Loading…'), () => { if (player.current === key) player.stop(); else player.playList(key, [{ url: src, from: 0, to: null }]); }, `seq la-play ${cls}`);
    b.disabled = true; b.dataset.key = key; b.dataset.label = label; b.dataset.item = item.id;
    load(item).then(u => { src = u; b.disabled = false; b.textContent = player.current === key ? tr('Stop') : label; ready?.(); },
      () => { b.textContent = tr('Not available'); failed?.(); });
    return b;
  }
  function word(parent, item) {
    const p = el('p', undefined, 'ayah la-word'); p.lang = 'ar'; p.dir = 'rtl';
    const [before, letter, after] = splitLetter(displayArabic(item.word), item.letter) || [displayArabic(item.word), '', ''];
    p.append(document.createTextNode(before), el('span', letter, 'la-letter'), document.createTextNode(after));
    parent.append(p); textBlock(parent, tr('Qurʾān {ref}', { ref: item.quran }), 'meta');
  }
  const tally = letters => { const saved = ctx.progress().lookalike || {}; return letters.filter(l => saved[l]).map(l => `${l} ${saved[l].right}/${saved[l].total}`).join(' · '); };
  const explain = (parent, rules) => { textBlock(parent, tr('How these letters differ:'), 'subtle'); ctx.ruleLinks(parent, { rules: [...new Set(rules)] }); };
  const close = area => area.append(button(tr('Close'), () => { run = null; player.stop(); ctx.fresh(); }, 'prep-close'));

  function start(key) { run = { key, questions: buildLookalike(data, key), pos: 0, picks: [], done: false }; show(); }

  /** The box under "Spot the rule". */
  function entry(area) {
    if (!data || !ctx.audioOk) return;
    const box = el('section', undefined, 'prep-entry la-entry'); area.append(box);
    box.append(el('h2', tr('Look-alike sounds')));
    textBlock(box, tr('Hear one recited word and pick which of two similar letters it has.'), 'subtle');
    box.append(button(tr('Open Look-alike sounds'), () => { run = { key: null }; show(); }, 'primary prep-start'));
  }
  function offlinePanel(area) {
    if (typeof caches === 'undefined') return;
    const list = urls(), box = el('div', undefined, 'la-offline'); area.append(box);
    box.append(el('h3', tr('Offline')));
    const status = el('p', tr('Checking saved audio…'), 'subtle'); status.setAttribute('role', 'status');
    const actions = el('div', undefined, 'actions');
    const dl = button(tr('Download drill audio'), async () => {
      dl.disabled = rm.disabled = true;
      const r = await downloadUrls(list, (d, f, n) => { status.textContent = tr('Downloading {n} of {total}…', { n: d + f, total: n }); });
      await paint(); if (r.failed) status.textContent += tr('. {n} failed: check your connection and try again.', { n: r.failed });
      ctx.audioChanged();
    }, 'good');
    const rm = button(tr('Remove'), async () => {
      dl.disabled = rm.disabled = true;
      await removeUrls(list, await ctx.keptByChapters()); await paint(); ctx.audioChanged();
    }, 'again');
    dl.disabled = rm.disabled = true;
    async function paint() {
      const { saved } = await usage(list);
      status.textContent = tr('{saved} of {total} verses saved for offline use', { saved, total: list.length });
      dl.disabled = saved === list.length; rm.disabled = !saved;
    }
    actions.append(dl, rm); box.append(status, actions); paint();
  }
  function setup(area) {
    area.append(el('h2', tr('Look-alike sounds')));
    textBlock(area, tr("Play a word, then pick the letter you heard. Words are from al-Ḥuṣarī's teaching recitation."), 'subtle');
    textBlock(area, note(), 'subtle');
    const list = el('div', undefined, 'options la-pairs');
    for (const pair of lookalikePairs(data)) {
      const key = pairKey(pair), b = button('', () => start(key), 'option'); b.dataset.pair = key;
      rich(b, `**${name(pair.letters)}** · ${tr('{n} words', { n: lookalikeItems(data, key).length })}`);
      const done = tally(pair.letters); if (done) { const s = el('span', undefined, 'note'); rich(s, done); b.append(s); }
      list.append(b);
    }
    const all = button('', () => start('all'), 'option'); all.dataset.pair = 'all';
    rich(all, `**${tr('All pairs')}**${tr(', shuffled')} · ${tr('{n} words', { n: data.items.length })}`); list.append(all); area.append(list);
    explain(area, data.pairs.flatMap(p => p.rules || []));
    offlinePanel(area); close(area);
  }
  function question(area) {
    const q = run.questions[run.pos], picked = run.picks[run.pos], { item, letters } = q;
    area.append(el('h2', tr('Look-alike sounds')));
    textBlock(area, tr('{n} of {total}', { n: run.pos + 1, total: run.questions.length }), 'meta la-count');
    const meter = el('progress'); meter.max = run.questions.length; meter.value = run.pos + (picked === undefined ? 0 : 1); meter.setAttribute('aria-label', tr('Round progress')); area.append(meter);
    const choices = el('div', undefined, 'la-letters'), failure = el('div');
    const next = () => { if (++run.pos >= run.questions.length) run.done = true; show(); };
    const play = playButton(item, picked === undefined ? tr('Play') : tr('Play again'), 'primary', () => {
      if (picked === undefined) choices.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }, () => {
      textBlock(failure, navigator.onLine === false ? tr('This word is not saved for offline use. Download the drill audio when online.') : tr('This word could not be loaded. Check your connection.'), 'subtle');
      const actions = el('div', undefined, 'actions'); actions.append(button(tr('Try again'), show), button(tr('Skip'), () => { run.questions.splice(run.pos, 1); if (run.pos >= run.questions.length) run.done = true; show(); }));
      if (picked === undefined) failure.append(actions);
    });
    play.classList.add('la-main');
    for (const l of letters) {
      const b = button('', () => {
        if (run.picks[run.pos] !== undefined) return;
        run.picks[run.pos] = l; recordLookalike(ctx.progress(), item.letter, l === item.letter); ctx.save(); player.stop(); ctx.fresh();
      }, 'la-choice');
      const span = el('span', l); span.lang = 'ar'; span.dir = 'rtl'; b.append(span); b.dataset.letter = l; b.disabled = true;
      if (picked !== undefined) { if (l === item.letter) b.classList.add('correct'); else if (l === picked) b.classList.add('incorrect'); }
      choices.append(b);
    }
    area.append(play, failure, choices);
    if (picked !== undefined) {
      const ok = picked === item.letter, feedback = el('div', undefined, ok ? 'feedback ok' : 'feedback wrong'); feedback.setAttribute('role', 'status');
      textBlock(feedback, ok ? tr('Right: it is {letter}', { letter: item.letter }) : tr('Not this one: the word has {letter}', { letter: item.letter }));
      word(feedback, item); area.append(feedback);
      if (q.compare) {
        const box = el('section', undefined, 'la-compare');
        textBlock(box, tr('Compare with {letter}', { letter: q.compare.letter }), 'subtle'); word(box, q.compare);
        box.append(playButton(q.compare, tr('Compare: play the {letter} word', { letter: q.compare.letter }), 'secondary-play'));
        area.append(box);
      }
      area.append(button(run.pos + 1 < run.questions.length ? tr('Next') : tr('See score'), next, 'primary prep-start la-next'));
    }
    close(area);
  }
  function end(area) {
    const { questions, picks, key } = run, right = questions.filter((q, i) => picks[i] === q.item.letter).length;
    area.append(el('h2', tr('Score: {score} / {total}', { score: right, total: questions.length })));
    const list = el('ul', undefined, 'la-score');
    for (const letter of [...new Set(data.pairs.flatMap(p => p.letters))]) {
      const asked = questions.map((q, i) => [q, picks[i]]).filter(([q]) => q.item.letter === letter);
      if (asked.length) { const li = el('li'); rich(li, tr('{letter}: {n} of {total}', { letter, n: asked.filter(([, p]) => p === letter).length, total: asked.length })); list.append(li); }
    }
    area.append(list); textBlock(area, note(), 'subtle');
    explain(area, data.pairs.filter(p => key === 'all' || pairKey(p) === key).flatMap(p => p.rules || []));
    const actions = el('div', undefined, 'actions');
    actions.append(button(tr('Again'), () => start(key), 'primary'), button(tr('Choose a pair'), () => { run = { key: null }; show(); }));
    area.append(actions); close(area);
  }
  return {
    entry,
    render(area) { ctx.quiet(); if (run.key === null) setup(area); else if (run.done) end(area); else question(area); },
    set(raw) { data = cleanLookalike(raw); run = null; for (const p of blobs.values()) p.then(u => URL.revokeObjectURL(u), () => {}); blobs.clear(); },
    urls, line: progress => data ? lookalikeLine(progress, data) : null,
    get active() { return run !== null; }
  };
}
