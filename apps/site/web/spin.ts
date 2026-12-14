// Home page headline animation (kept out of index.html so the Content-Security-Policy can
// allow scripts from this site only, with no inline script).
// The headline's last word starts on "adventure", riffles through a random handful of genres
// (slow, fast, then slow) and settles on "read", like turning
// the pages of a book. The word sits on an open spread with the spine at the middle of a box as
// wide as the longest word, so the fold never moves. Each turn lifts the right-hand page over the
// spine: its front carries the right half of the old word, its back the left half of the new
// one. The page is a chain of strips, each angled a little more than the last, so it curls as
// it turns. Pages are ink only (nothing around the word is ever covered), so instead the new
// word's right half is revealed exactly where the page's edge has swept past it, and the old
// word's left half is hidden exactly where the landing page lies over it.
// Runs once; skipped for reduced motion.
export {};

(function () {
  const el = document.getElementById('spin');
  const text = el?.querySelector<HTMLElement>('.spin-text');
  if (!el || !text || !window.requestAnimationFrame || !window.matchMedia ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const GENRES = [
    'mystery', 'romance', 'thriller', 'western', 'fantasy', 'sci-fi', 'horror', 'memoir', 'poetry',
    'classic', 'cookbook', 'crime', 'fable', 'satire', 'drama', 'comedy', 'history', 'biography',
    'gothic', 'saga', 'epic', 'novella', 'whodunit', 'manga', 'comic', 'atlas', 'travel', 'legend',
    'dystopia', 'folklore', 'mythology', 'anthology', 'essay', 'almanac', 'spy story'
  ];
  const FLIPS = 14; // genres between "adventure" and "read"
  const STRIPS = 6;
  const BEND = 12; // degrees between neighbouring strips at mid-turn

  el.setAttribute('aria-hidden', 'true');
  function measure(word: string): number {
    text!.textContent = word + '.';
    return text!.getBoundingClientRect().width;
  }
  // The spread is as wide as "adventure", so the fold never moves; wider genres sit this one out.
  let width = measure('adventure');
  const pool = GENRES.filter(function (g) { return measure(g) <= width; });
  const picks: string[] = [];
  while (picks.length < FLIPS && pool.length) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  const words = ['adventure'].concat(picks, ['read']).map(function (w) { return w + '.'; });
  // Everything sits on whole device pixels: the turning page is drawn on its own 3D layer,
  // which snaps to them, so anything fractional would visibly jump as a turn starts.
  const dpr = window.devicePixelRatio || 1;
  const snap = function (px: number) { return Math.round(px * dpr) / dpr; };
  const fontSize = parseFloat(getComputedStyle(el).fontSize);
  width = Math.ceil((width + 2) * dpr / (2 * STRIPS)) * (2 * STRIPS) / dpr; // halves and strips whole too
  const spine = width / 2;
  const stripWidth = spine / STRIPS;
  const padTop = snap(0.08 * fontSize); // room above and below the line for ascenders and descenders
  const padBottom = snap(0.22 * fontSize);
  text.style.width = width + 'px';
  text.textContent = words[0];
  const at = el.getBoundingClientRect();
  el.style.left = (snap(at.left) - at.left) + 'px';
  el.style.top = (snap(at.top) - at.top) + 'px';

  function box(className: string, left: number, w: number): HTMLSpanElement {
    const b = document.createElement('span');
    b.className = className;
    b.style.left = left + 'px';
    b.style.width = w + 'px';
    return b;
  }
  function ink(word: string, left: number): HTMLSpanElement {
    const s = document.createElement('span');
    s.className = 'ink';
    s.textContent = word;
    s.style.left = left + 'px';
    s.style.top = padTop + 'px';
    return s;
  }
  function turn(from: string, to: string, duration: number, done: () => void): void {
    const book = document.createElement('span');
    book.className = 'book';
    book.style.top = -padTop + 'px';
    book.style.bottom = -padBottom + 'px';
    const leftPage = box('half', 0, spine);
    leftPage.appendChild(ink(from, 0));
    const rightPage = box('half', spine, spine);
    rightPage.appendChild(ink(to, -spine));
    book.appendChild(leftPage);
    book.appendChild(rightPage);

    const strips: HTMLSpanElement[] = [];
    const faces: [HTMLSpanElement, HTMLSpanElement][] = [];
    let parent: HTMLSpanElement = book;
    for (let k = 0; k < STRIPS; k++) {
      const strip = box('strip', k === 0 ? spine : stripWidth, stripWidth);
      const front = box('face', 0, stripWidth);
      front.appendChild(ink(from, -(spine + k * stripWidth)));
      const back = box('face back', 0, stripWidth);
      back.appendChild(ink(to, -(spine - (k + 1) * stripWidth)));
      strip.appendChild(front);
      strip.appendChild(back);
      faces.push([front, back]);
      parent.appendChild(strip);
      strips.push(strip);
      parent = strip;
    }

    // The curl makes the free edge overshoot and settle back as the page lands, so coverage only
    // ever moves forward: once part of the old word is covered (or the new one uncovered), it
    // stays that way.
    let covered = spine;
    let landed = 0;
    function render(t: number): void {
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(2 - 2 * t, 2) / 2;
      const bend = -BEND * Math.sin(Math.PI * t); // the free edge leads, then the page flattens
      let angle = 0;
      let edge = spine; // where the page's free edge falls on the line (flat projection)
      for (let k = 0; k < STRIPS; k++) {
        const a = k === 0 ? -180 * eased : bend;
        angle += a;
        const facing = Math.cos(angle * Math.PI / 180);
        edge += stripWidth * facing;
        strips[k].style.transform = 'rotateY(' + a + 'deg)';
        // Show only the side facing the viewer (backface-visibility alone isn't reliable for
        // nested 3D elements, and the front seen from behind is mirrored text).
        faces[k][0].style.visibility = facing > 0 ? '' : 'hidden';
        faces[k][1].style.visibility = facing > 0 ? 'hidden' : '';
      }
      // Right page: hidden between the spine and the edge while the page lies over it.
      covered = Math.min(covered, Math.max(0, edge - spine));
      rightPage.style.clipPath = 'inset(0 0 0 ' + covered + 'px)';
      // Left page: hidden between the edge and the spine once the page comes down over it.
      landed = Math.max(landed, Math.min(spine, spine - edge));
      leftPage.style.clipPath = 'inset(0 ' + landed + 'px 0 0)';
    }

    // Set up the first frame before anything is on screen, so no paint ever shows the
    // old and new words on top of each other.
    render(0);
    text!.textContent = to; // underneath, for layout and the final frame
    text!.style.color = 'transparent';
    el!.appendChild(book);
    let start: number | null = null;
    requestAnimationFrame(function frame(now: number) {
      if (start === null) start = now;
      const t = Math.min(1, (now - start) / duration);
      render(t);
      if (t < 1) requestAnimationFrame(frame);
      else { book.remove(); done(); }
    });
  }

  let i = 0;
  function next(): void {
    if (i === words.length - 1) {
      text!.style.width = '';
      text!.style.color = '';
      el!.removeAttribute('aria-hidden');
      return;
    }
    const from = words[i];
    const to = words[i + 1];
    // Slow, fast, then slow: from ~520 ms per page down to ~130 ms mid-riffle and back up.
    const x = i / (words.length - 2);
    const duration = 130 + 390 * Math.pow(1 - Math.sin(Math.PI * x), 1.6);
    i += 1;
    turn(from, to, duration, next);
  }
  setTimeout(next, 900); // let "adventure" be read first
})();
