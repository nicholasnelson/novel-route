// Website usage statistics (docs/analytics.md "Website"): which pages are visited, whether the map
// gets used, and how many people go on to get the app. Sent to our own API (POST /v1/events),
// which keeps only events on the shared allowlist (packages/shared/src/analytics.ts).
// The event names and values here are typed from that list, so CI fails if they fall out of step.
// No cookies, no IP address kept, never a URL, referrer address or position. A random visit ID
// lives in this tab's sessionStorage only, so steps of one visit can be counted together; it's
// gone when the tab closes.
// Nothing is sent when the browser asks sites not to track (Global Privacy Control or Do Not Track),
// or off novelroute.app (local development logs to the console instead).
import {
  ANALYTICS_MAX_BATCH,
  type AnalyticsBatch,
  type AnalyticsContext,
  type AnalyticsEvent,
  type AnalyticsEventName,
  type AnalyticsProps,
  type WEB_PAGES,
  type WEB_REFERRERS,
} from '@novel-route/shared';

type WebPage = (typeof WEB_PAGES)[number];
type WebReferrer = (typeof WEB_REFERRERS)[number];

export type Stats = {
  track: <N extends AnalyticsEventName>(name: N, props?: AnalyticsProps<N>) => void;
  setLocation: (state: AnalyticsContext['location']) => void;
  page: WebPage;
};

const ENDPOINT = 'https://api.novelroute.app/v1/events';
const SITE_VERSION = '1.0.0';
const live = location.hostname === 'novelroute.app';
const optedOut = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';

const PAGES: Record<string, WebPage> = {
  '/': 'home',
  '/index.html': 'home',
  '/map': 'map',
  '/app': 'app',
  '/privacy': 'privacy',
};
const page: WebPage = PAGES[location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/'] || 'other';

function session(): string {
  const key = 'novelroute-visit';
  try {
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 14) || 'nostorage00';
  }
}

/** Where the visitor came from, as a category only. */
function referrerKind(): WebReferrer {
  const ref = document.referrer;
  if (!ref) return 'none';
  let host: string;
  try {
    host = new URL(ref).hostname;
  } catch {
    return 'other';
  }
  if (host === location.hostname) return 'internal';
  if (/(^|\.)(google|bing|duckduckgo|ecosia|yahoo|startpage|qwant|kagi)\./.test(host)) return 'search';
  if (
    /(^|\.)(facebook|fb|instagram|messenger|whatsapp|t|twitter|x|reddit|linkedin|threads|bsky|mastodon)\.(com|co|app|social)$/.test(host) ||
    /(^|\.)(lm\.facebook|l\.facebook|m\.facebook)\.com$/.test(host)
  ) {
    return 'social';
  }
  return 'other';
}

const queue: AnalyticsEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const context: AnalyticsContext = {
  appVersion: SITE_VERSION,
  os: 'web',
  theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  location: 'undetermined',
};

function body(): string {
  const batch: AnalyticsBatch = { context, events: queue.splice(0, ANALYTICS_MAX_BATCH) };
  return JSON.stringify(batch);
}

// text/plain keeps it a "simple" request: no preflight, and sendBeacon accepts it.
function flush(leaving: boolean): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  while (queue.length) {
    const payload = body();
    if (!live) {
      console.info('[stats]', payload);
      continue;
    }
    const blob = new Blob([payload], { type: 'text/plain' });
    if (leaving && navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) continue;
    try {
      fetch(ENDPOINT, { method: 'POST', body: payload, keepalive: true, mode: 'cors', credentials: 'omit' }).catch(() => {});
    } catch {
      /* stats never get in the way */
    }
  }
}

function track<N extends AnalyticsEventName>(name: N, props?: AnalyticsProps<N>): void {
  if (optedOut) return;
  const event: AnalyticsEvent = { name, at: Math.round(Date.now() / 60000) * 60000, session: session() };
  if (props) event.props = props as Record<string, string>;
  queue.push(event);
  if (!timer) timer = setTimeout(() => flush(false), 2000);
}

/** The map page tells us when the visitor's location was shared or refused. */
function setLocation(state: AnalyticsContext['location']): void {
  context.location = state;
}

window.addEventListener('pagehide', () => flush(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush(true);
});

// Links to the app page, from any other page, and to the app on Google Play.
document.addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target : null;
  const link = target?.closest<HTMLAnchorElement>('a[href]');
  if (!link) return;
  const toAppPage = link.hostname === location.hostname && link.pathname === '/app' && location.pathname !== '/app';
  if (toAppPage || link.hostname === 'play.google.com') {
    track('web_get_app', { screen: page });
  }
});

window.nrStats = { track, setLocation, page };
track('web_page', { screen: page, source: referrerKind() });
