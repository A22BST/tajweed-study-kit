// Discussion (homework): the book's DISCUSSION tasks chapter by chapter, and the recite task type.
// Recordings live only in this module's memory and are dropped as soon as the task is left.
import { discussionState, discussionStatus, clearTask, restartDiscussion, homeworkSummary, answersText, describeResponse, saveQuestion } from './logic.js';
import { playlist } from './audio.js';

export const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** One line that says whether the chapter's discussion is done. */
export function chapterLine(s) {
  const count = `${s.requiredDone} of ${s.required} tasks done`;
  if (s.complete) {
    if (!s.first) return 'Discussion complete';
    return `Discussion complete · ${day(s.first)}${s.last && day(s.last) !== day(s.first) ? ` · done again ${day(s.last)}` : ''}`;
  }
  if (s.first) return `Discussion complete · ${day(s.first)} · doing it again: ${count}`;
  return s.started ? count : 'Not started';
}
export const challengeLine = s => s.optional ? `Challenges (optional): ${s.optionalDone} of ${s.optional} done` : '';
const resultLine = t => `${t.answered} of ${t.total} answered, ${t.unknown ? 'earlier results not saved' : `${t.right} right first time`}`;

export function createDiscussion(ctx) {
  const { el, button, textBlock, ayah, player } = ctx;
  let view = null; // { chapter, task: index, current: id of the item just answered }
  let rec = { id: null, takes: {}, seen: false }, generation = 0;
  const shares = new Map(); // chapter -> { open, note }; the note is not saved

  // ---- recordings ----
  function release(take) {
    if (take.recorder) { take.recorder.onstop = null; if (take.recorder.state !== 'inactive') take.recorder.stop(); }
    take.stream?.getTracks().forEach(t => t.stop());
    if (take.url) URL.revokeObjectURL(take.url);
  }
  function discard() {
    generation++;
    if (!rec.id) return;
    player.stop();
    Object.values(rec.takes).forEach(release);
    rec = { id: null, takes: {}, seen: false };
  }
  const UNSUPPORTED = 'Recording is not available in this browser. You can still recite and mark yourself.';
  async function startRecording(take) {
    if (take.pending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { take.message = UNSUPPORTED; take.paint(); return; }
    player.stop();
    for (const other of Object.values(rec.takes)) if (other.recording) other.recorder.stop();
    const token = generation;
    let stream;
    take.pending = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) {
      take.pending = false;
      if (token !== generation) return;
      take.message = ['NotAllowedError', 'SecurityError'].includes(e?.name) ? 'Microphone not allowed. You can still recite and mark yourself.' : 'Recording could not start. You can still recite and mark yourself.';
      take.paint(); return;
    }
    take.pending = false;
    if (token !== generation) { stream.getTracks().forEach(t => t.stop()); return; }
    try {
      const recorder = new MediaRecorder(stream), chunks = [];
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); take.stream = take.recorder = null; take.recording = false;
        if (take.url) URL.revokeObjectURL(take.url);
        take.url = chunks.length ? URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType || chunks[0].type })) : null;
        take.paint();
      };
      recorder.start();
      Object.assign(take, { recorder, stream, recording: true, message: '' });
    } catch { stream.getTracks().forEach(t => t.stop()); take.message = UNSUPPORTED; }
    take.paint();
  }
  function playButton(label, key, list) {
    const b = button(label, () => { player.current === key ? player.stop() : player.playList(key, list()); }, 'seq');
    b.dataset.key = key; b.dataset.label = label; b.setAttribute('aria-pressed', String(player.current === key));
    if (player.current === key) b.textContent = 'Stop';
    return b;
  }
  function recorderPanel(item) {
    const panel = el('div', undefined, item.passages.length > 1 || item.passages[0].ar.length > 250 ? 'recorder sticky' : 'recorder');
    textBlock(panel, 'Recordings stay on this device, are never uploaded, and are deleted when you leave.', 'subtle');
    const reciter = () => passageList(item);
    (item.takes || ['Your recitation']).forEach((name, i) => {
      const take = rec.takes[name] ??= {};
      const box = el('div', undefined, 'take'), row = el('div', undefined, 'actions'), status = el('p', undefined, 'subtle take-status');
      status.setAttribute('role', 'status');
      take.paint = () => {
        const toggle = button(take.recording ? 'Stop recording' : take.url ? 'Record again' : 'Record', () => { take.recording ? take.recorder.stop() : startRecording(take); }, take.recording ? 'record recording' : 'record');
        row.replaceChildren(toggle);
        if (take.url && !take.recording) {
          const mine = () => [{ url: take.url, from: 0, to: null }];
          row.append(playButton('Play mine', `mine:${item.id}:${i}`, mine));
          if (ctx.audioOk) row.append(playButton('Play mine, then the reciter', `both:${item.id}:${i}`, () => [...mine(), ...reciter()]));
        }
        status.textContent = take.message || '';
      };
      take.paint();
      box.append(el('p', name, 'take-name'), row, status); panel.append(box);
    });
    return panel;
  }
  // What the reciter plays for a recite task: the part each passage shows where there is a cut, else the whole āyāt.
  const passageList = item => item.passages.flatMap(p => playlist(p.quran, ctx.partOf(p)?.pieces));
  /** The recite task: the āyāt, the reciter, an optional recording and a self mark. */
  function renderRecite(area, item, hooks) {
    if (rec.id !== item.id) { discard(); rec.id = item.id; }
    rec.seen = true;
    const prompt = el('div', undefined, 'quiz-prompt'); textBlock(prompt, item.prompt.en); textBlock(prompt, item.note, 'subtle'); area.append(prompt);
    if (ctx.audioOk && item.passages.length > 1) area.append(playButton('Play all', `all:${item.id}`, () => passageList(item)));
    const list = el('div', undefined, 'passages'); let shown = list;
    for (const p of item.passages) {
      const box = el('div', undefined, 'passage'); box.append(el('p', `Qurʾān ${p.quran}`, 'meta')); ayah(box, p.ar, p.part);
      const r = ctx.recite(p); if (r) box.append(r);
      list.append(box);
    }
    // "Which āyah is it?": the learner finds it first, then opens it.
    if (item.reveal) { shown = el('details', undefined, 'how'); shown.append(el('summary', item.reveal), list); }
    area.append(shown, recorderPanel(item));
    if (item.answer) {
      const box = el('div'), show = button(item.notInKey ? 'Show the answer' : "Show the key's answer", () => { show.remove(); ctx.answerKey(box, item); });
      box.append(show); area.append(box);
    } else textBlock(area, 'The answer key gives no answer for this: mark yourself.', 'subtle');
    if (hooks.reason) area.append(hooks.reason);
    const marks = el('div', undefined, 'actions marks');
    for (const [name, ok] of [['Good', true], ['Practise again', false]]) marks.append(button(name, () => { hooks.answer(ok); hooks.next(); }, ok ? 'good' : 'again'));
    area.append(marks); textBlock(area, item.source, 'meta'); ctx.ruleLinks(area, item);
  }

  // ---- homework summary (step 25) ----
  async function copy(text, target, status) {
    try { await navigator.clipboard.writeText(text); status.textContent = 'Copied. Paste it into a message to your teacher.'; }
    catch {
      target.hidden = false; const range = document.createRange(); range.selectNodeContents(target);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      status.textContent = 'Copying is not available here. The text is selected: copy it by hand.';
    }
  }
  function summaryPanel(data) {
    const n = data.chapter, share = shares.get(n) || shares.set(n, { open: false, note: '' }).get(n);
    const wrap = el('div', undefined, 'share'), panel = el('div', undefined, 'share-panel');
    const text = () => homeworkSummary({ chapter: n, title: ctx.title(n), discussion: data.discussion, exercises: data.exercises, state: discussionState(ctx.progress(), n), note: share.note });
    const toggle = button('Share summary', () => { share.open = !share.open; paint(); });
    const paint = () => {
      toggle.setAttribute('aria-expanded', String(share.open)); panel.replaceChildren();
      if (!share.open) return;
      const label = el('label', 'Note for your teacher (optional)'), input = el('input');
      input.type = 'text'; input.maxLength = 200; input.value = share.note; label.append(input);
      const out = el('pre', text(), 'summary-text'), status = el('p', undefined, 'subtle'); status.setAttribute('role', 'status');
      input.oninput = () => { share.note = input.value; out.textContent = text(); status.textContent = ''; };
      const actions = el('div', undefined, 'actions');
      if (navigator.share) actions.append(button('Share', async () => {
        try { await navigator.share({ text: out.textContent }); status.textContent = ''; }
        catch (e) { if (e?.name !== 'AbortError') await copy(out.textContent, out, status); }
      }, 'primary'));
      actions.append(button('Copy text', () => copy(out.textContent, out, status), navigator.share ? undefined : 'primary'));
      panel.append(label, out, actions, status);
      textBlock(panel, 'Nothing is sent until you send it. The text has no name in it.', 'subtle');
    };
    paint(); wrap.append(toggle, panel); return wrap;
  }

  // ---- my answers: everything answered in one chapter, to go through with a teacher ----
  const filters = [['all', 'All answers'], ['wrong', 'Wrong or missed'], ['asked', 'With my question']];
  function renderReview(area, data) {
    const n = data.chapter, state = discussionState(ctx.progress(), n), byId = new Map(data.exercises.map(x => [x.id, x]));
    area.append(button('Back to the list', close, 'back'), el('h2', `Chapter ${n} · My answers`));
    textBlock(area, 'Your latest answer to every question, for you and your teacher. Write a question under any of them.', 'subtle');
    const row = el('div', undefined, 'actions review-filters');
    for (const [id, name] of filters) { const b = button(name, () => { view.filter = id; ctx.fresh(); }); b.setAttribute('aria-pressed', String((view.filter || 'all') === id)); row.append(b); }
    const status = el('p', undefined, 'subtle'), out = el('pre', undefined, 'summary-text'); status.setAttribute('role', 'status'); out.hidden = true;
    const text = () => answersText({ chapter: n, title: ctx.title(n), discussion: data.discussion, exercises: data.exercises, state: discussionState(ctx.progress(), n), onlyWrong: view.filter === 'wrong' });
    const send = el('div', undefined, 'actions');
    if (navigator.share) send.append(button('Share as text', async () => { try { await navigator.share({ text: text() }); } catch (e) { if (e?.name !== 'AbortError') { out.textContent = text(); await copy(out.textContent, out, status); } } }));
    send.append(button('Copy as text', () => { out.textContent = text(); copy(out.textContent, out, status); }));
    area.append(row, send, status, out);
    if (ctx.missedIn(n)) area.append(button('Practise what I missed', () => ctx.practise(n), 'primary practise-missed'));
    let count = 0;
    for (const task of data.discussion.tasks) {
      const box = el('section', undefined, 'review-task');
      task.items.forEach((id, i) => {
        const item = byId.get(id), saved = state.responses?.[id], old = !saved && id in state.answers, r = saved?.last, asked = state.questions?.[id];
        const wrong = r ? !r.ok : state.answers[id] === false;
        if (!item || (!saved && !old && !asked) || (view.filter === 'wrong' && !wrong) || (view.filter === 'asked' && !asked)) return;
        count++;
        const card = el('article', undefined, 'review-item'); card.dataset.id = id;
        card.append(el('p', `No. ${i + 1} · ${item.kind === 'self' || item.kind === 'recite' ? 'marked by me: ' : ''}${old && state.answers[id] === null ? 'answered' : wrong ? 'not right' : 'right'}${r ? ` · ${day(r.at)}` : ''}${r?.hints ? ` · ${r.hints} ${r.hints === 1 ? 'hint' : 'hints'} used` : ''}`, wrong ? 'review-state wrong' : 'review-state'));
        textBlock(card, item.prompt.en, 'review-question');
        if (item.prompt.ar) { if (item.highlight) ayah(card, item.prompt.ar, item.highlight, item.occurrence); else textBlock(card, item.prompt.ar); }
        if (item.passages && item.kind !== 'tap') textBlock(card, `Qurʾān ${[...new Set(item.passages.map(p => p.quran))].join(', ')}`, 'meta');
        if (!saved) textBlock(card, 'You answered this before the app kept answers, so only the result is known.', 'subtle');
        else {
          answered(card, item, r);
          if (saved.first.at !== r.at && JSON.stringify([saved.first.marks, saved.first.picks, saved.first.text]) !== JSON.stringify([r.marks, r.picks, r.text])) {
            const first = el('details'); first.append(el('summary', `My first answer (${saved.first.ok ? 'right' : 'not right'}, ${day(saved.first.at)})`));
            first.addEventListener('toggle', () => { if (first.open && first.children.length === 1) answered(first, item, saved.first); }); card.append(first);
          }
        }
        const key = el('details'); key.append(el('summary', item.notInKey ? 'The answer' : 'The answer key')); ctx.answerKey(key, item); card.append(key);
        const label = el('label', 'My question for my teacher'), input = el('textarea'); input.rows = 1; input.maxLength = 500; input.value = asked || '';
        input.oninput = () => { saveQuestion(ctx.progress(), n, id, input.value); ctx.save(); }; label.append(input); card.append(label);
        box.append(card);
      });
      if (box.children.length) { box.prepend(el('h3', `${task.task}, p. ${task.page}`)); area.append(box); }
    }
    if (!count) textBlock(area, view.filter === 'asked' ? 'You have not written any question yet.' : view.filter === 'wrong' ? 'Nothing wrong or missed.' : 'Nothing answered yet.');
  }
  function answered(card, item, r) {
    if (item.kind === 'tap') { ctx.tap().review(card, item, new Map(r.marks || [])); wrote(card, r); return; }
    const d = describeResponse(item, { ...r, ...(item.kind !== 'self' && { text: undefined }) });
    textBlock(card, 'My answer:', 'review-label');
    if (item.options) for (const i of r.picks || []) optionLine(card, item.options[i], [item.correct].flat().includes(i) || r.ok);
    else d.mine.forEach(x => textBlock(card, x));
    if (item.options && !r.ok) { textBlock(card, 'Right answer:', 'review-label'); [item.correct].flat().forEach(i => optionLine(card, item.options[i], true)); }
    if (item.kind !== 'self') wrote(card, r);
  }
  function wrote(card, r) { if (r.text) { textBlock(card, 'I wrote:', 'review-label'); card.append(el('p', r.text)); } }
  function optionLine(card, option, right) {
    if (!option) return;
    const box = el('div', undefined, right ? 'review-option right' : 'review-option wrong'); textBlock(box, option.en); textBlock(box, option.ar); card.append(box);
  }

  // ---- task list and runner ----
  const open = (chapter, task) => { view = { chapter, task }; ctx.fresh(); document.getElementById('study').scrollIntoView(); };
  const close = () => { view = null; ctx.fresh(); document.getElementById('study').scrollIntoView(); };
  function renderList(area, data) {
    const n = data.chapter, box = el('section', undefined, 'disc'); box.dataset.chapter = n; area.append(box);
    if (!data.discussion?.tasks.length) { box.append(el('h2', `Chapter ${n} Discussion`)); textBlock(box, `Chapter ${n} has no DISCUSSION section in the book.`); return; }
    const s = discussionStatus(data.discussion, discussionState(ctx.progress(), n));
    box.append(el('h2', `Chapter ${n} Discussion, ${data.discussion.pages}`));
    box.append(el('p', chapterLine(s), s.complete ? 'chapter-state complete' : 'chapter-state'));
    if (s.optional) box.append(el('p', challengeLine(s), 'subtle'));
    if (s.started || s.first) {
      box.append(button('My answers', () => { view = { chapter: n, review: true }; ctx.fresh(); document.getElementById('study').scrollIntoView(); }, 'my-answers'), summaryPanel(data));
    }
    s.tasks.forEach((t, i) => {
      const row = button('', () => open(n, i), t.done ? 'task-row done' : 'task-row');
      row.append(el('strong', t.task), el('span', `p. ${t.page}${t.optional ? ' · optional' : ''}`, 'meta'), el('span', t.instruction),
        el('span', t.done ? 'done' : t.answered ? `${t.answered} of ${t.total}` : 'not started', 'state'));
      if (t.done) row.append(el('span', resultLine(t), 'meta'));
      box.append(row);
    });
    if (s.complete) box.append(button('Do it again', () => {
      if (!confirm(`Start Chapter ${n}'s discussion again? The completion date is kept.`)) return;
      restartDiscussion(ctx.progress(), n); ctx.save(); ctx.fresh();
    }));
  }
  function renderTask(area, data) {
    const n = data.chapter, task = data.discussion.tasks[view.task];
    const items = task.items.map(id => data.exercises.find(x => x.id === id));
    const answers = discussionState(ctx.progress(), n).answers;
    const item = view.current ? items.find(x => x.id === view.current) : items.find(x => !(x.id in answers));
    area.append(button('Back to the list', close, 'back'), el('h2', `Chapter ${n} · ${task.task}`));
    textBlock(area, `p. ${task.page}${task.optional ? ' · optional challenge' : ''} · ${task.instruction}`, 'subtle');
    if (item) {
      const i = items.indexOf(item);
      textBlock(area, `${i + 1} / ${items.length}`, 'meta task-count');
      const meter = el('progress'); meter.max = items.length; meter.value = i; meter.setAttribute('aria-label', 'Task progress'); area.append(meter);
      const current = view;
      ctx.renderItem(area, item, {
        heading: task.task,
        answer: (ok, response) => { current.current = item.id; ctx.answer(n, data.discussion, item, ok, response); },
        update: (ok, response) => ctx.update(n, item, ok, response),
        next: () => { current.current = null; ctx.fresh(); document.getElementById('study').scrollIntoView(); }
      });
      return;
    }
    const s = discussionStatus(data.discussion, discussionState(ctx.progress(), n)), t = s.tasks[view.task];
    const summary = el('div', undefined, 'task-summary'); summary.setAttribute('role', 'status');
    summary.append(el('h3', `${task.task} done`), el('p', resultLine(t)), el('p', chapterLine(s), s.complete ? 'chapter-state complete' : 'chapter-state'));
    if (s.optional) summary.append(el('p', challengeLine(s), 'subtle'));
    area.append(summary);
    if (ctx.missedIn(n, task.items)) area.append(button('Practise what I missed', () => ctx.practise(n), 'practise-missed'));
    let next = s.tasks.findIndex(x => !x.done && !x.optional);
    if (next < 0) next = s.tasks.findIndex(x => !x.done);
    if (next >= 0) area.append(button(`Next: ${s.tasks[next].task}${s.tasks[next].optional ? ' (optional)' : ''}`, () => open(n, next), 'primary'));
    area.append(button('Do this task again', () => { clearTask(ctx.progress(), n, task.items); ctx.save(); ctx.fresh(); }));
  }
  return {
    renderRecite,
    render(area) {
      if (view) {
        const data = ctx.scope().find(c => c.chapter === view.chapter);
        if (view.review && data?.discussion) { renderReview(area, data); return; }
        if (data?.discussion?.tasks[view.task]) { renderTask(area, data); return; }
        view = null;
      }
      for (const data of ctx.scope()) renderList(area, data);
    },
    /** Progress screen line for one chapter. */
    summary(data) {
      if (!data?.discussion?.tasks.length) return 'Discussion: no DISCUSSION in this chapter';
      const s = discussionStatus(data.discussion, discussionState(ctx.progress(), data.chapter));
      const extra = s.optional ? ` · challenges ${s.optionalDone} of ${s.optional}` : '';
      return `Discussion: ${s.complete || s.first || s.started ? chapterLine(s).replace(/^Discussion complete/, 'complete') : 'not started'}${extra}`;
    },
    /** The list of tasks is on screen, nothing opened or being written. */
    atList: () => !view && !document.querySelector('#study .share-panel:not(:empty)'),
    reset() { view = null; },
    // Around every app render: a recite task that is no longer on screen loses its recordings.
    begin() { rec.seen = false; },
    end() { if (rec.id && !rec.seen) discard(); }
  };
}
