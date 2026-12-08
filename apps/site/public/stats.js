// Website usage statistics (docs/analytics.md "Website"): which pages are visited, whether the map
// gets used, and how far people get through the testing sign-up. Sent to our own API
// (POST /v1/events), which keeps only events on the shared allowlist (packages/shared/src/analytics.ts:
// keep the names and values here in step with it). No cookies, no IP address kept, never a URL,
// referrer address or position. A random visit ID lives in this tab's sessionStorage only, so
// steps of one visit can be counted together; it's gone when the tab closes.
// Nothing is sent when the browser asks sites not to track (Global Privacy Control or Do Not Track),
// or off novelroute.app (local development logs to the console instead).
(function () {
  'use strict';

  var ENDPOINT = 'https://api.novelroute.app/v1/events';
  var SITE_VERSION = '1.0.0';
  var live = location.hostname === 'novelroute.app';
  var optedOut = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';

  var PAGES = { '/': 'home', '/index.html': 'home', '/map': 'map', '/app': 'app', '/testing': 'testing', '/privacy': 'privacy' };
  var page = PAGES[location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/'] || 'other';

  function session() {
    var key = 'novelroute-visit';
    try {
      var id = sessionStorage.getItem(key);
      if (!id) {
        id = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
        sessionStorage.setItem(key, id);
      }
      return id;
    } catch (e) {
      return Math.random().toString(36).slice(2, 14) || 'nostorage00';
    }
  }

  /** Where the visitor came from, as a category only. */
  function referrerKind() {
    var ref = document.referrer;
    if (!ref) return 'none';
    var host;
    try { host = new URL(ref).hostname; } catch (e) { return 'other'; }
    if (host === location.hostname) return 'internal';
    if (/(^|\.)(google|bing|duckduckgo|ecosia|yahoo|startpage|qwant|kagi)\./.test(host)) return 'search';
    if (/(^|\.)(facebook|fb|instagram|messenger|whatsapp|t|twitter|x|reddit|linkedin|threads|bsky|mastodon)\.(com|co|app|social)$/.test(host) ||
        /(^|\.)(lm\.facebook|l\.facebook|m\.facebook)\.com$/.test(host)) return 'social';
    return 'other';
  }

  var queue = [];
  var timer = null;
  var context = {
    appVersion: SITE_VERSION,
    os: 'web',
    theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    location: 'undetermined',
  };

  function body() {
    var text = JSON.stringify({ context: context, events: queue.splice(0, 50) });
    return text;
  }

  // text/plain keeps it a "simple" request: no preflight, and sendBeacon accepts it.
  function flush(leaving) {
    if (timer) { clearTimeout(timer); timer = null; }
    while (queue.length) {
      var payload = body();
      if (!live) { console.info('[stats]', payload); continue; }
      var blob = new Blob([payload], { type: 'text/plain' });
      if (leaving && navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) continue;
      try {
        fetch(ENDPOINT, { method: 'POST', body: payload, keepalive: true, mode: 'cors', credentials: 'omit' }).catch(function () {});
      } catch (e) { /* stats never get in the way */ }
    }
  }

  function track(name, props) {
    if (optedOut) return;
    var event = { name: name, at: Math.round(Date.now() / 60000) * 60000, session: session() };
    if (props) event.props = props;
    queue.push(event);
    if (!timer) timer = setTimeout(function () { flush(false); }, 2000);
  }

  /** The map page tells us when the visitor's location was shared or refused. */
  function setLocation(state) { context.location = state; }

  window.addEventListener('pagehide', function () { flush(true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(true); });

  // Links to the app or its testing page, from any page.
  document.addEventListener('click', function (e) {
    var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!link) return;
    var path = link.pathname;
    if (link.hostname === location.hostname && (path === '/app' || path === '/testing') && path !== location.pathname) {
      track('web_get_app', { screen: page });
    }
  });

  window.nrStats = { track: track, setLocation: setLocation, page: page };
  track('web_page', { screen: page, source: referrerKind() });
})();
