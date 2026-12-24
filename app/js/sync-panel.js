// Step 34: the "Sync between your devices" section and the line at the top when sync needs attention.
import { needsYou, validRepo } from './sync.js';
const MESSAGES = {
  offline: 'No connection to GitHub. Your answers are saved on this device and are sent as soon as you are online.',
  down: 'GitHub does not answer at the moment. Your answers are saved on this device; the app tries again by itself.',
  busy: 'GitHub asks to wait a little. Your answers are saved on this device; the app tries again by itself.',
  conflict: 'Another device was writing at the same time. The app tries again by itself.',
  refused: 'GitHub refuses to save the file. Your answers are saved on this device; the app tries again now and then.',
  token: 'The token is wrong or has expired. Your answers are saved on this device. Make a new token and enter it here.',
  denied: 'The token may not write to this repository. It needs "Contents: Read and write" for it.',
  missing: 'The repository was not found, or the token is not allowed to open it. Check the name and the token\'s "Repository access".',
  public: 'This repository is public, so anyone could read your answers. Nothing was sent. Make it private or choose another one.',
  newer: 'Your other device has a newer version of the app. Close this app and open it again while online.',
  damaged: 'The online copy cannot be read, so it was left as it is. Your answers are saved on this device.',
  wide: 'This token can also open other private repositories of yours. Better: make one with "Only select repositories" and only this repository. Press Connect again to use it anyway.',
  storage: 'This browser does not let the app save the token.'
};
const pad = n => String(n).padStart(2, '0');
export function syncTime(at, now = Date.now()) {
  const d = new Date(at), clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === new Date(now).toDateString() ? `today at ${clock}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} at ${clock}`;
}
/** On <name>.github.io the repository is proposed under the same name. */
export const proposedRepo = host => { const m = /^([a-z0-9-]+)\.github\.io$/i.exec(host); return `${m ? m[1] : 'your-name'}/tajweed-progress`; };
export function createSyncPanel({ el, button, sync }, { panel, note, replace }) {
  let form = false, wide = '';
  const link = (text, href) => { const a = el('a', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  const status = el('p'); status.id = 'sync-status'; status.setAttribute('role', 'status');
  const body = el('div'); panel.append(el('h2', 'Sync between your devices'), status, body);
  const problem = el('p'), open = button('Open sync settings', () => { document.querySelector('[data-mode=progress]').click(); panel.scrollIntoView(); }); note.append(problem, open);
  function line(s) {
    const last = s.last ? `Last synced: ${syncTime(s.last)}.` : 'Not synced yet.';
    if (!s.on) return 'Off on this device. Your answers are saved here only.';
    if (s.running) return `Syncing… ${last}`;
    if (s.error) return `${MESSAGES[s.error] || MESSAGES.down} ${last}`;
    return `On. ${last}${s.waiting ? ' New answers are sent in a moment.' : ''}`;
  }
  function setup(s) {
    const steps = el('ol'), step = (...parts) => { const li = el('li'); li.append(...parts); steps.append(li); };
    const owner = proposedRepo(location.hostname).split('/')[0], known = owner !== 'your-name';
    // Two tokens cannot have the same name, so it says which device and when.
    const device = /iPhone|iPad|Android|Mobile/.test(navigator.userAgent) ? 'phone' : 'computer';
    const token = new URLSearchParams({ name: `Tajweed sync ${device} ${new Date().toISOString().slice(0, 10)}`, description: 'Study progress. One token per device.', ...(known && { target_name: owner }), expires_in: '366', contents: 'write' });
    step('First device only: ', link('create the private repository', 'https://github.com/new?name=tajweed-progress&visibility=private&description=Study+progress'), '. Check that it says Private, switch on Add README, then press Create repository.');
    step(link('Create a token for this device', `https://github.com/settings/personal-access-tokens/new?${token}`), '. Under Repository access choose "Only select repositories" and then tajweed-progress. Press Generate token and copy it.');
    step('Paste it here. It is kept on this device only and works for 366 days. Each device gets its own token, so never send it to anyone.');
    const input = (label, props) => { const l = el('label', label), i = el('input'); Object.assign(i, { autocomplete: 'off', spellcheck: false, autocapitalize: 'none', ...props }); l.append(i); return [l, i]; };
    const [repoLabel, repo] = input('Repository', { id: 'sync-repo', type: 'text', value: s.repo || proposedRepo(location.hostname) });
    const [tokenLabel, secret] = input('Token', { id: 'sync-token', type: 'password' });
    const message = el('p'); message.id = 'sync-message'; message.setAttribute('role', 'status');
    const connect = button('Connect', async () => {
      const name = repo.value.trim(), value = secret.value.trim();
      if (!validRepo(name)) { message.textContent = 'Write the repository as name/repository.'; return; }
      if (/^gh[pousr]_/.test(value)) { message.textContent = 'This kind of token opens all your repositories. Make a fine-grained one with the link above.'; return; }
      if (!/^[A-Za-z0-9_]{20,255}$/.test(value)) { message.textContent = 'Paste the whole token.'; return; }
      connect.disabled = true; message.textContent = 'Checking…';
      try {
        await sync.connect(name, value, { anyway: wide === value }); secret.value = ''; wide = ''; form = false; show(true);
        navigator.storage?.persist?.().catch(() => {});
      } catch (e) { wide = e.code === 'wide' ? value : ''; message.textContent = MESSAGES[e.code] || MESSAGES.down; }
      finally { connect.disabled = false; }
    }, 'primary');
    const actions = el('div', undefined, 'actions'); actions.append(connect, button('Cancel', () => { wide = ''; form = false; show(true); }));
    return [steps, repoLabel, tokenLabel, actions, message];
  }
  let drawn = '';
  function show(force = false) {
    const s = sync.status(), needs = s.on && needsYou(s.error);
    status.textContent = line(s); status.classList.toggle('sync-problem', Boolean(needs));
    note.hidden = !needs; if (needs) problem.textContent = `Sync is not working. ${MESSAGES[s.error]}`;
    // Everything online is merged in again, so replacing would not last while sync is on.
    const option = replace.querySelector('option[value=replace]'); option.disabled = s.on; option.textContent = s.on ? 'Replace saved progress (turn off sync first)' : 'Replace saved progress'; if (s.on) replace.value = 'merge';
    const state = `${s.on} ${needs} ${form}`; if (!force && (drawn === state || (form && drawn.endsWith('true')))) return; drawn = state; // never empties a form that is being filled in
    if (form) { body.replaceChildren(...setup(s)); return; }
    const actions = el('div', undefined, 'actions');
    if (!s.on) {
      actions.append(button('Set up sync', () => { form = true; show(); }));
      body.replaceChildren(el('p', 'Your phone and computer can keep the same answers through a private place of your own on GitHub. Only your progress is sent.', 'subtle'), actions); return;
    }
    if (needs) actions.append(button('Enter a new token', () => { form = true; show(); }, 'primary'));
    actions.append(button('Sync now', () => sync.now()), button('Turn off sync on this device', () => {
      if (!confirm('Turn off sync on this device? Your progress stays here, and the online copy stays for your other devices.')) return;
      sync.turnOff(); show(true); const p = el('p', 'Sync is off and the token is removed from this device. You can also ', 'subtle'); p.append(link('delete the token on GitHub', 'https://github.com/settings/personal-access-tokens'), '.'); body.append(p);
    }));
    body.replaceChildren(actions);
  }
  return { show };
}
