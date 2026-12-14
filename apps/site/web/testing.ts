// Testers page: the two-step join checklist and the in-app browser banner.
// Everything works without this script (the steps are plain links); it only adds guidance.
// Progress is kept in this browser (localStorage), never sent anywhere.
export {};

type Progress = '' | 'tapped' | 'joined';

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

// --- Opened inside another app's browser (Facebook, Messenger, Instagram and other Android apps'
// built-in browsers, which show up as "wv"): it isn't signed in to Google, so joining shows
// "You don't have permission". Gmail and Chrome custom tabs share Chrome's sign-in and aren't caught.
const ua = navigator.userAgent || '';
const named = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|Orca-Android/i.test(ua);
const inApp = named || (/Android/i.test(ua) && /; wv\)/.test(ua));
if (inApp) {
  const name = /Instagram/i.test(ua)
    ? "Instagram's"
    : /Messenger|Orca/i.test(ua)
      ? "Messenger's"
      : named
        ? "Facebook's"
        : "another app's";
  $('inapp-text').textContent =
    "You're in " + name + " built-in browser, which isn't signed in to your Google account, so joining won't work here.";
  if (/Android/i.test(ua)) {
    // Hands the page to Chrome; the menu instruction stays as a fallback.
    $('inapp-open').hidden = false;
    const alt = $('inapp-alt');
    const menu = document.createElement('em');
    menu.textContent = 'Open in browser';
    alt.replaceChildren('Or tap ⋮ at the top right, then ', menu, '.');
  }
  $('inapp').hidden = false;
}

// --- Checklist progress: '' (start), 'tapped' (opened the group page) or 'joined' (confirmed).
const KEY = 'novelroute-join';
function read(): Progress {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'tapped' || value === 'joined' ? value : '';
  } catch {
    return '';
  }
}
function write(value: Progress): void {
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

function render(state: Progress): void {
  const joined = state === 'joined';
  $('step-1').className = joined ? 'done' : 'current';
  $('step-2').className = joined ? 'current' : '';
  $('confirm').hidden = state !== 'tapped';
  $('joined-note').hidden = !joined;
  $('restart').hidden = !joined;
}

// Opening the group page doesn't mean joining it, so ask when they're back.
// Usage statistics (stats.ts): how far people get through signing up.
function step(result: 'join_tapped' | 'joined' | 'not_yet' | 'play_opened'): void {
  window.nrStats?.track('web_testing', { result });
}
$('join').addEventListener('click', () => {
  step('join_tapped');
  if (read() !== 'joined') {
    write('tapped');
    render('tapped');
  }
});
$('joined').addEventListener('click', () => {
  step('joined');
  write('joined');
  render('joined');
});
$('not-yet').addEventListener('click', () => {
  step('not_yet');
  write('');
  render('');
});
const play = document.querySelector('a[href^="https://play.google.com/apps/testing/"]');
play?.addEventListener('click', () => step('play_opened'));
$('start-again').addEventListener('click', () => {
  write('');
  render('');
  $('step-1').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// The "Seeing …?" help: a link to one (from the notice at the top) opens it.
function openHelp(): void {
  const help = location.hash ? document.getElementById(location.hash.slice(1)) : null;
  if (help instanceof HTMLDetailsElement) help.open = true;
}
window.addEventListener('hashchange', openHelp);
// Tapping the same link twice doesn't change the hash, so open it on the tap too.
document.querySelectorAll<HTMLAnchorElement>('a[href^="#help-"]').forEach((link) => {
  link.addEventListener('click', () => {
    const help = document.getElementById(link.hash.slice(1));
    if (help instanceof HTMLDetailsElement) help.open = true;
  });
});
openHelp();

const state = read();
render(state);
// Coming back part-way: start at the step they're up to.
if (state === 'joined') $('step-2').scrollIntoView({ block: 'center' });
if (state === 'tapped') $('confirm').scrollIntoView({ block: 'center' });
