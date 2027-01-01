/**
 * Usage statistics (docs/analytics.md): the events the app may send to POST /v1/events and the
 * values each property may take. The server drops anything not listed here, so app and server
 * share this one list. Nothing here can carry an ID, a place or free text.
 */

export const ANALYTICS_SCREENS = [
  'map', 'drawer', 'menu', 'nearby_list', 'planner', 'pick_on_map', 'walk', 'my_visits', 'map_key',
] as const;
export type AnalyticsScreen = (typeof ANALYTICS_SCREENS)[number];

/** Walk sizes are sent in buckets. */
export const STOP_BUCKETS = ['1-3', '4-6', '7+'] as const;
/** Days since install / since the previous open, in buckets. */
export const DAY_BUCKETS = ['0', '1', '2-7', '8-30', '30+'] as const;
export const HINT_NAMES = ['location_explained', 'tap_library', 'doors', 'menu', 'sharing', 'analytics', 'walk'] as const;

/**
 * Website (novelroute.app) events, sent by apps/site/web/stats.ts. They reuse the app's text
 * columns (Analytics Engine allows 20 blobs and 19 are taken): `screen` is the page, `source` where
 * the visitor came from, `result` the outcome. Never a URL, query, referrer address or position.
 */
export const WEB_PAGES = ['home', 'map', 'app', 'testing', 'privacy', 'other'] as const;
export const WEB_REFERRERS = ['none', 'internal', 'search', 'social', 'other'] as const;

/** Each event's text properties and their allowed values. */
const TEXT = {
  screen: { screen: ANALYTICS_SCREENS, from: ANALYTICS_SCREENS },
  app_open: { start: ['cold', 'warm'] },
  location_permission: { result: ['granted', 'denied'] },
  visit_logged: { source: ['drawer', 'nearby_card', 'here_card'], far: ['yes', 'no'] },
  past_visit_logged: { age: ['today', '<7d', '<30d', 'older'] },
  visit_deleted: {},
  visit_undone: {},
  history_cleared: {},
  not_there: {},
  directions: {},
  street_library_page: {},
  share: {},
  /** "Share Novel Route" in the menu (a link to the website). */
  share_app: {},
  /** Google Play's in-app review was asked for (once ever, after the third visit). Whether it showed isn't known. */
  review_requested: {},
  walk_planned: { stops: STOP_BUCKETS, finish: ['start', 'last'], from: ['list', 'map'] },
  walk_started: { stops: STOP_BUCKETS },
  walk_finished: { stops: STOP_BUCKETS },
  walk_abandoned: { stops: STOP_BUCKETS },
  route_fallback: {},
  nearby_card_tapped: {},
  suggestion_dismissed: {},
  hint_dismissed: { hint: HINT_NAMES },
  sharing_switched: { on: ['on', 'off'] },
  feedback_opened: {},
  web_page: { screen: WEB_PAGES, source: WEB_REFERRERS },
  web_map_ready: {},
  web_locate: { result: ['granted', 'denied', 'error'] },
  web_library_opened: { from: ['map', 'list'] },
  web_directions: {},
  web_street_library_page: {},
  /** A link to the app page or the testing page, and the page it was on. */
  web_get_app: { screen: WEB_PAGES },
  /** The testing page's sign-up steps. */
  web_testing: { result: ['join_tapped', 'joined', 'not_yet', 'play_opened'] },
  /** Once a day, on the first open: return stats worked out on the phone (docs/analytics.md A3b). */
  day_start: { sinceInstall: DAY_BUCKETS, sinceLast: ['first', ...DAY_BUCKETS] },
} as const satisfies Record<string, Record<string, readonly string[]>>;

/** Each event's number properties and their allowed range (whole numbers). */
const NUMBERS: Partial<Record<keyof typeof TEXT, Record<string, [number, number]>>> = {
  day_start: { streak: [1, 30], days7: [1, 7], days30: [1, 30], newWeek: [0, 1], newMonth: [0, 1] },
};

export type AnalyticsEventName = keyof typeof TEXT;
export type AnalyticsProps<N extends AnalyticsEventName> = {
  [K in keyof (typeof TEXT)[N]]?: (typeof TEXT)[N][K] extends readonly (infer V)[] ? V : never;
};

export type AnalyticsEvent = {
  name: AnalyticsEventName;
  props?: Record<string, string>;
  numbers?: Record<string, number>;
  /** When it happened, epoch ms rounded to the minute. */
  at: number;
  /** Random per app run, kept in memory only: links events within one use of the app, never across. */
  session: string;
};

export type AnalyticsContext = {
  appVersion: string;
  /** "android-35" (API level), "ios-18", or "web" for novelroute.app. */
  os: string;
  theme: 'light' | 'dark';
  location: 'granted' | 'denied' | 'undetermined';
};

/** POST /v1/events */
export type AnalyticsBatch = { context: AnalyticsContext; events: AnalyticsEvent[] };

export const ANALYTICS_MAX_BATCH = 50;
export const ANALYTICS_MAX_BODY_BYTES = 16 * 1024;
/** Events older than this aren't accepted (the app drops them too). */
export const ANALYTICS_MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000;

/**
 * Text properties, in the order of the Analytics Engine blob columns they're stored in after the
 * fixed ones (docs/analytics.md "Server"). Never reorder: that would mix up old and new data.
 */
export const ANALYTICS_TEXT_COLUMNS = [
  'screen', 'from', 'start', 'result', 'source', 'far', 'age', 'stops', 'finish', 'hint', 'on', 'sinceInstall', 'sinceLast',
] as const;
/** Number properties, in the order of the double columns after `at`. Never reorder. */
export const ANALYTICS_NUMBER_COLUMNS = ['streak', 'days7', 'days30', 'newWeek', 'newMonth'] as const;

const has = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);

const SESSION = /^[a-z0-9]{8,40}$/;
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const OS = /^((android|ios)-\d{1,3}|web)$/;

export function isAnalyticsContext(value: unknown): value is AnalyticsContext {
  const c = value as AnalyticsContext | null;
  return (
    !!c && typeof c === 'object' &&
    typeof c.appVersion === 'string' && VERSION.test(c.appVersion) &&
    typeof c.os === 'string' && OS.test(c.os) &&
    (c.theme === 'light' || c.theme === 'dark') &&
    (c.location === 'granted' || c.location === 'denied' || c.location === 'undetermined')
  );
}

/** True if the event is on the list, with only allowed properties and values, and recent. */
export function isAnalyticsEvent(value: unknown, now: number): value is AnalyticsEvent {
  const e = value as AnalyticsEvent | null;
  if (!e || typeof e !== 'object' || typeof e.name !== 'string' || !has(TEXT, e.name)) return false;
  if (typeof e.session !== 'string' || !SESSION.test(e.session)) return false;
  if (typeof e.at !== 'number' || !Number.isFinite(e.at) || e.at < now - ANALYTICS_MAX_AGE_MS || e.at > now + 60 * 60 * 1000) return false;
  const allowedText = TEXT[e.name] as Record<string, readonly string[]>;
  if (e.props !== undefined) {
    if (!e.props || typeof e.props !== 'object') return false;
    for (const [key, val] of Object.entries(e.props)) {
      if (!has(allowedText, key) || typeof val !== 'string' || !allowedText[key].includes(val)) return false;
    }
  }
  const allowedNumbers = NUMBERS[e.name] ?? {};
  if (e.numbers !== undefined) {
    if (!e.numbers || typeof e.numbers !== 'object') return false;
    for (const [key, val] of Object.entries(e.numbers)) {
      const range = has(allowedNumbers, key) ? allowedNumbers[key] : null;
      if (!range || !Number.isInteger(val) || val < range[0] || val > range[1]) return false;
    }
  }
  return true;
}

/** "1-3", "4-6" or "7+" stops. */
export function stopBucket(stops: number): (typeof STOP_BUCKETS)[number] {
  return stops <= 3 ? '1-3' : stops <= 6 ? '4-6' : '7+';
}

/** "0", "1", "2-7", "8-30" or "30+" days. */
export function dayBucket(days: number): (typeof DAY_BUCKETS)[number] {
  if (days <= 0) return '0';
  if (days === 1) return '1';
  if (days <= 7) return '2-7';
  if (days <= 30) return '8-30';
  return '30+';
}
