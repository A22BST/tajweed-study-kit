// Tap questions: the whole passage as the book prints it; the learner taps the letters (or words) that answer the question,
// and, where the book asks which rule it is, gives each one its label. Marks are boxes drawn behind the text from the
// letters' own positions: the words are never cut into pieces, so the Arabic keeps its joined shapes in every browser.
import { displayArabic, wordLetters, gradeTap, tapHint, tapKey } from './logic.js';
import { playlist } from './audio.js';

/** "107:1-7": the verses shown, without the basmalah. */
const refs = item => {
  const list = item.passages.filter(p => !p.basmalah).map(p => p.quran), [s, a] = list[0].split(':'), last = list.at(-1).split(':');
  return list.length > 1 && last[0] === s ? `${s}:${a}-${last[1]}` : [...new Set(list)].join(', ');
};
const LETTER = /\p{L}/u;
const ayahNo = ref => Number(ref.split(':')[1]).toLocaleString('ar-EG', { useGrouping: false });

export function createTap(ctx) {
  const { el, button, textBlock, rich, player } = ctx;

  /** The passages as flowing text (or a grid of words), one span per word. Returns { box, words: [{ p, w, text, node }] }. */
  function passageText(item, cls) {
    const grid = item.layout === 'words', box = el('div', undefined, `tap-text ${grid ? 'tap-grid' : ''} ${cls || ''}`), words = [];
    box.lang = 'ar'; box.dir = 'rtl';
    item.passages.forEach((passage, p) => {
      const holder = grid ? box.appendChild(el('span', undefined, 'tap-cell')) : passage.basmalah ? box.appendChild(el('div', undefined, 'tap-basmalah')) : box, tokens = passage.ar.split(' ');
      const parts = passage.part ? passage.part.split(' ') : [];
      const from = parts.length ? tokens.findIndex((_, i) => parts.every((x, k) => tokens[i + k] === x)) : -1;
      tokens.forEach((token, w) => {
        const node = el(from >= 0 && w >= from && w < from + parts.length ? 'mark' : 'span', displayArabic(token));
        // The āyah number stays on the line of the last word.
        holder.append(node, document.createTextNode(!grid && passage.end && w === tokens.length - 1 ? '\u00a0' : ' '));
        if (LETTER.test(token)) { node.classList.add('tap-word'); node.dataset.place = `${p}.${w}`; words.push({ p, w, text: token, node }); }
      });
      // As in the book: a number closes each āyah that is shown to its end, when more than one is shown.
      if (!grid && passage.end) holder.append(el('span', `﴿${ayahNo(passage.quran)}﴾`, 'tap-no'), document.createTextNode(' '));
    });
    return { box, words };
  }
  /** What the reciter plays for the passages: each one's cut where there is one, else its whole āyah. */
  function listen(item, question) {
    if (!ctx.audioOk || item.layout === 'words') return null;
    if (item.passages.length === 1) return ctx.recite(item.passages[0], question);
    const key = `all:${item.id}`, b = button('Listen to the passage', () => {
      player.current === key ? player.stop() : player.playList(key, item.passages.flatMap(x => playlist(x.quran, ctx.partOf(x)?.pieces)));
    }, 'seq recite-all');
    b.dataset.key = key; b.dataset.label = 'Listen to the passage'; b.setAttribute('aria-pressed', String(player.current === key));
    if (player.current === key) b.textContent = 'Stop';
    return ctx.withSays(b, item.passages.map(x => ({ says: ctx.partOf(x)?.says, shown: x.ar })), question);
  }
  /** Passages as reading matter above a question that is not a tap question. */
  function context(area, item, question) {
    const { box, words } = passageText(item); words.forEach(x => { x.node.classList.remove('tap-word'); if (item.passages[x.p].part?.split(' ').includes(x.text)) x.node.classList.add('tap-named'); }); area.append(box);
    const r = listen(item, question); if (r) area.append(r);
    return r;
  }

  /** passageText plus the letters' positions and a layer of boxes behind the text. boxes([[key, class]]) redraws them. */
  function stage(item) {
    const { box, words } = passageText(item), layer = el('div', undefined, 'tap-layer'); layer.setAttribute('aria-hidden', 'true');
    box.prepend(layer);
    const wordAt = new Map(words.map(x => [`${x.p}.${x.w}`, x]));
    words.forEach(x => { x.letters = wordLetters(x.text); });
    const find = key => { const [p, w, l] = key.split('.'); return { word: wordAt.get(`${p}.${w}`), l: l === undefined ? null : Number(l) }; };
    function rectOf(key) {
      const { word, l } = find(key), base = box.getBoundingClientRect(), range = document.createRange(), text = word.node.firstChild;
      if (l === null) range.selectNodeContents(word.node); else { range.setStart(text, word.letters[l].start); range.setEnd(text, word.letters[l].end); }
      const r = range.getBoundingClientRect(), w = word.node.getBoundingClientRect();
      const width = Math.max(r.width, l === null ? 0 : 9), mid = r.left + r.width / 2;
      return { left: mid - width / 2 - base.left - box.clientLeft, width, top: w.top - base.top - box.clientTop, height: w.height, client: r };
    }
    function letterNear(word, x) {
      let best = 0, distance = Infinity;
      word.letters.forEach((_, l) => {
        const r = rectOf(`${word.p}.${word.w}.${l}`).client, d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        const tie = Math.abs(x - (r.left + r.right) / 2) / 1000;
        if (d + tie < distance) { distance = d + tie; best = l; }
      });
      return best;
    }
    let shown = [];
    function boxes(list) {
      shown = list;
      if (!box.isConnected) return;
      layer.replaceChildren(...list.map(([key, cls]) => {
        const r = rectOf(key), b = el('span', undefined, `tap-box ${cls}`);
        b.style.cssText = `left:${r.left}px;top:${r.top + r.height * 0.14}px;width:${r.width}px;height:${r.height * 0.72}px`; b.dataset.key = key; return b;
      }));
    }
    document.fonts?.ready.then(() => boxes(shown));
    if (typeof ResizeObserver !== 'undefined') { const watch = new ResizeObserver(() => { box.isConnected ? boxes(shown) : watch.disconnect(); }); watch.observe(box); }
    return { box, words, find, letterNear, boxes };
  }
  const labelsOf = (item, t) => !item.labels || t?.label === undefined ? '' : [t.label].flat().map(i => item.labels[i]).join(' / ');
  /** A saved answer, read only: the same text with the learner's marks coloured, and every place in words. */
  function review(area, item, marks) {
    const { box, words, find, boxes } = stage(item), result = gradeTap(item, marks), targets = new Map();
    words.forEach(x => x.node.classList.remove('tap-word'));
    item.targets.forEach(t => t.at.forEach(k => targets.set(tapKey(k), t)));
    area.append(box); legend(area, result); boxes([...result.states]);
    const list = el('ul', undefined, 'tap-list');
    for (const [key, state] of [...result.states].sort(byPlace)) {
      const { word, l } = find(key), t = targets.get(key), v = marks.get(key), li = el('li'), line = el('p');
      const ar = el('span', displayArabic(word.text)); ar.lang = 'ar'; line.append(ar);
      if (l !== null) { const g = el('span', displayArabic(word.letters[l].text)); g.lang = 'ar'; line.append(' \u00b7 ', g); }
      li.append(line);
      const mine = !marks.has(key) ? 'Not marked' : item.labels && Number.isInteger(v) ? `You chose: ${item.labels[v]}` : 'You marked it';
      textBlock(li, `${mine}. ${{ right: 'Right', missed: 'Missed', wrong: t ? 'Not the right answer' : 'Not one of them', also: 'Also possible, not counted' }[state]}${state !== 'right' && labelsOf(item, t) ? `: ${labelsOf(item, t)}` : ''}.`);
      if (state !== 'right') textBlock(li, t?.note, 'subtle');
      list.append(li);
    }
    if (!list.children.length) { textBlock(area, 'You marked nothing, and there is none here.'); return; }
    const details = el('details'); details.append(el('summary', `Every place in words (${list.children.length})`), list); area.append(details);
  }
  const byPlace = ([a], [b]) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || (x[2] ?? 0) - (y[2] ?? 0); };
  function legend(parent, result) {
    const line = el('p', undefined, 'tap-legend'), have = [...result.states.values()];
    for (const [state, name] of [['right', 'right'], ['missed', 'missed'], ['wrong', 'wrong'], ['also', 'also possible']]) if (have.includes(state)) line.append(el('span', name, `tap-chip ${state}`));
    if (line.children.length) parent.append(line);
  }

  function render(area, item, hooks) {
    const byWord = item.unit === 'word', labels = item.labels || null, given = Boolean(item.given);
    const marks = new Map(); // "p.w.l" (or "p.w") -> label index, or true without labels
    const targets = new Map(), order = [];
    item.targets.forEach(t => t.at.forEach((k, i) => { targets.set(tapKey(k), t); if (given && i === 0) order.push(tapKey(k)); }));
    let sel = null, result = null, hintWord = null, hints = 0, tried = false, fresh = null; // sel = { word, key }; fresh = the mark the last tap on the text made

    const prompt = el('div', undefined, 'quiz-prompt tap-prompt'); textBlock(prompt, item.prompt.en); textBlock(prompt, item.note, 'subtle');
    textBlock(prompt, given ? `Tap a highlighted ${byWord ? 'word' : 'letter'}, then choose its answer.` : `${byWord ? 'Tap a word' : 'Tap a letter'} to mark it${labels ? ', then choose its answer' : ''}. Tap it again to ${labels ? 'change it' : 'unmark it'}.`, 'subtle');
    area.append(prompt);
    let hintText = '';
    const { box, words, find, letterNear, boxes } = stage(item); area.append(box);
    if (item.layout !== 'words') textBlock(area, `Qurʾān ${refs(item)}`, 'meta');
    const audio = listen(item); if (audio) area.append(audio);
    const panel = el('div', undefined, 'tap-panel'); area.append(panel);
    function drawBoxes() {
      const list = [];
      if (result) for (const [key, state] of result.states) list.push([key, state]);
      else if (given) for (const key of order) list.push([key, marks.has(key) ? 'given done' : 'given']);
      else for (const key of marks.keys()) list.push([key, 'on']);
      if (hintWord) list.push([hintWord, 'hinted']);
      if (sel?.key) list.push([sel.key, 'sel']);
      boxes(list);
    }

    // ---- choosing ----
    function pick(word, l, toggle, fromText) {
      if (!word) return;
      let key = byWord ? `${word.p}.${word.w}` : l === null ? null : `${word.p}.${word.w}.${l}`;
      if (given && !result) {
        const here = order.filter(k => { const f = find(k); return f.word === word; });
        if (!here.length) return;
        key = here.includes(key) ? key : here.sort((a, b) => Math.abs(find(a).l - (l ?? 0)) - Math.abs(find(b).l - (l ?? 0)))[0];
      }
      sel = { word, key }; hintText = ''; hintWord = null; interim?.remove();
      if (!result && toggle && key && !labels) {
        // A finger that landed one letter off: choosing its neighbour in the panel moves that mark instead of adding one.
        if (!fromText && fresh && !marks.has(key) && fresh.word === word && Math.abs(fresh.l - l) === 1) marks.delete(fresh.key);
        const add = !marks.has(key); add ? marks.set(key, true) : marks.delete(key);
        fresh = fromText && add && !byWord ? { key, word, l } : null;
      }
      paint();
      if (!result) { // never leave the word under the panel
        const under = word.node.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
        if (under > 0 && panel.getBoundingClientRect().bottom >= innerHeight - 2) scrollBy({ top: under + 12 });
      }
    }
    function choose(i) {
      if (!sel?.key) return;
      hintText = ''; hintWord = null; interim?.remove();
      if (i === null) marks.delete(sel.key); else marks.set(sel.key, i);
      if (given && i !== null) { const next = order.find(k => !marks.has(k)); if (next) sel = { word: find(next).word, key: next }; }
      paint();
    }
    box.addEventListener('click', e => {
      let node = e.target.closest?.('.tap-word');
      if (!node) { // between words or in a box: the nearest word on this line
        const near = words.map(x => { const r = x.node.getBoundingClientRect(); return { x, d: (e.clientY < r.top || e.clientY > r.bottom ? 1000 : 0) + Math.max(r.left - e.clientX, e.clientX - r.right, 0) }; }).sort((a, b) => a.d - b.d)[0];
        if (!near || near.d > 24) return; node = near.x.node;
      }
      const word = words.find(x => x.node === node);
      pick(word, byWord || (e.detail === 0 && !e.clientX) ? null : letterNear(word, e.clientX), true, true);
    });
    words.forEach(x => {
      if (given && !order.some(k => find(k).word === x)) return;
      x.node.tabIndex = 0; x.node.setAttribute('role', 'button');
      x.node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(x, null, true); panel.querySelector('.tap-letter,.tap-label')?.focus(); } });
    });

    // ---- the panel under the text: the word large, its letters as buttons, the answers ----
    function paint() {
      drawBoxes(); panel.replaceChildren();
      if (sel && !byWord) {
        const row = el('div', undefined, 'tap-letters'); row.dir = 'rtl'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Letters of the word');
        sel.word.letters.forEach((letter, l) => {
          const key = `${sel.word.p}.${sel.word.w}.${l}`, b = button('', () => pick(sel.word, l, true), 'tap-letter'), state = result?.states.get(key);
          const glyph = el('span', displayArabic(letter.show)); glyph.lang = 'ar'; b.append(glyph);
          if (state) b.classList.add(state); else if (!result && marks.has(key)) b.classList.add('on');
          if (key === sel.key) b.classList.add('sel');
          b.setAttribute('aria-pressed', String(marks.has(key))); b.disabled = given && !result && !order.includes(key); row.append(b);
        });
        panel.append(row);
      }
      if (result) { why(panel); return; }
      const target = sel?.key && given ? targets.get(sel.key) : null;
      if (target?.name) textBlock(panel, target.name, 'tap-name');
      if (labels && sel?.key) {
        const row = el('div', undefined, 'tap-labels'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Answers for this place');
        labels.forEach((name, i) => { const b = button('', () => choose(i), 'tap-label'); rich(b, name); b.setAttribute('aria-pressed', String(marks.get(sel.key) === i)); row.append(b); });
        if (!given && marks.has(sel.key)) row.append(button('Unmark', () => choose(null), 'tap-label tap-clear'));
        panel.append(row);
      }
      if (hintText) { const line = el('p', hintText, 'hint-text'); line.setAttribute('role', 'status'); panel.append(line); }
      const n = marks.size, foot = el('div', undefined, 'tap-foot'), status = el('p', given ? `${n} of ${order.length} answered` : n ? `${n} marked` : 'Nothing marked yet', 'tap-count');
      status.setAttribute('role', 'status');
      const check = button(given || n ? 'Check' : 'There is none', finish, given || n ? 'primary tap-check' : 'tap-check'); check.disabled = given && n < order.length;
      const hint = button(hints ? 'Next hint' : 'Hint', () => {
        const h = tapHint(item, marks, ++hints); hintText = h.text; hintWord = h.word ?? null; paint();
      }, 'tap-hint');
      foot.append(status, hint, check); panel.append(foot);
    }
    const labelText = t => labelsOf(item, t);
    // After checking: tapping a coloured letter says what it is.
    function why(parent) {
      const line = el('div', undefined, 'tap-why'); parent.append(line);
      if (!sel) { textBlock(line, 'Tap a coloured letter to see why.', 'subtle'); return; }
      const keys = byWord || sel.key ? [sel.key] : sel.word.letters.map((_, l) => `${sel.word.p}.${sel.word.w}.${l}`).filter(k => result.states.has(k));
      const key = keys.find(k => result.states.has(k));
      if (!key) { textBlock(line, 'Nothing to mark here.', 'subtle'); return; }
      describe(line, key);
    }
    function describe(parent, key) {
      const t = targets.get(key), chosen = marks.get(key), state = result.states.get(key), extra = result.extras.find(x => x.key === key);
      const head = { right: 'Right', missed: 'Missed', wrong: extra ? 'Not one of them' : 'Wrong answer chosen', also: 'Also possible, not counted' }[state];
      textBlock(parent, [head, t && labelText(t)].filter(Boolean).join(': '), 'tap-head');
      if (labels && Number.isInteger(chosen) && state === 'wrong' && !extra) textBlock(parent, `You chose: ${labels[chosen]}`);
      if (extra?.near) textBlock(parent, 'Close: the letter to mark is right next to it.');
      textBlock(parent, t?.note || extra?.note);
    }
    function entry(list, key) {
      const li = el('li'), { word, l } = find(key), p = el('p'); p.lang = 'ar'; p.dir = 'rtl'; p.textContent = displayArabic(word.text);
      li.append(p); if (l !== null) { const s = el('p', undefined, 'subtle'); s.append('Letter: '); const g = el('span', displayArabic(word.letters[l].text)); g.lang = 'ar'; s.append(g); li.append(s); }
      describe(li, key); list.append(li);
    }
    // The first Check is what counts. When it is not all right, the learner may look again before seeing the answers.
    let interim = null;
    const score = r => r.total ? given ? `${r.found} of ${r.total} right.` : `You found ${r.found} of ${r.total}.` : r.extras.length ? 'There is none here.' : 'Right: there is none here.';
    const extrasLine = r => r.extras.length ? ` ${r.extras.length} marked that ${r.extras.length === 1 ? 'is' : 'are'} not one of them.` : '';
    function finish() {
      if (result) return;
      player.stop(); interim?.remove();
      const graded = gradeTap(item, marks), response = { marks: [...marks], ...(hints && { hints }) };
      if (tried) hooks.update?.(graded.ok, response); else hooks.answer(graded.ok, response);
      tried = true;
      if (graded.ok) { reveal(graded); return; }
      interim = el('div', undefined, 'feedback wrong tap-interim'); interim.setAttribute('role', 'status');
      textBlock(interim, 'Not all right yet', 'tap-head'); textBlock(interim, score(graded) + extrasLine(graded));
      const row = el('div', undefined, 'actions');
      row.append(button('Look again', () => { interim.remove(); box.scrollIntoView({ block: 'nearest' }); }), button('Show the answers', () => { interim.remove(); reveal(graded); }, 'primary'));
      interim.append(row); area.append(interim); interim.scrollIntoView({ block: 'nearest' });
    }
    function reveal(graded) {
      result = graded; sel = null; hintWord = null; paint();
      words.forEach(x => { x.node.removeAttribute('role'); });
      const feedback = el('div', undefined, result.ok ? 'feedback ok tap-result' : 'feedback wrong tap-result'); feedback.setAttribute('role', 'status');
      textBlock(feedback, result.ok ? 'Correct' : 'Not all right yet', 'tap-head');
      textBlock(feedback, score(result) + extrasLine(result)); legend(feedback, result);
      const bad = [...result.states].filter(([, s]) => s === 'missed' || s === 'wrong').map(([k]) => k), seen = new Set();
      if (bad.length) {
        const details = el('details'), list = el('ul', undefined, 'tap-list'); details.open = bad.length <= 4; details.append(el('summary', `What to look at again (${bad.length})`), list);
        for (const key of bad) { const t = targets.get(key); if (t && seen.has(t) && result.states.get(key) === 'missed') continue; if (t) seen.add(t); entry(list, key); }
        feedback.append(details);
      }
      ctx.answerKey(feedback, item);
      area.append(feedback, button('Next', hooks.next, 'primary'));
    }
    paint();
  }
  return { render, context, review };
}
