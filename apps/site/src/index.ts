/**
 * novelroute.app: static site (public/) served by Workers static assets.
 * The script sends www.novelroute.app to the bare domain and retired pages to the home page, and
 * adds security headers.
 */
interface Env {
  ASSETS: Fetcher;
  /**
   * Mapbox public token for the web map (map.html), restricted in Mapbox to novelroute.app.
   * A secret (`npx wrangler secret put MAPBOX_TOKEN`; `.dev.vars` locally) only to keep it out
   * of git like the app's token: it's visible in the page, as public tokens are.
   */
  MAPBOX_TOKEN?: string;
}

/**
 * What the pages may load. Scripts come only from this site (Mapbox GL JS included: build.mjs copies
 * it into public/vendor/) and Cloudflare Web Analytics (injected by Cloudflare); there is no inline
 * script, so injected markup can't run code. Mapbox GL needs blob: workers, data:/blob: images and
 * its tile and style hosts (docs.mapbox.com, "CSP directives"). Inline styles stay allowed: Mapbox
 * GL sets them.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.mapbox.com",
  "font-src 'self'",
  "connect-src 'self' https://api.novelroute.app https://*.mapbox.com https://cloudflareinsights.com",
  "worker-src 'self' blob:",
  'child-src blob:',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Nothing on the site is meant to be shown inside another site's frame.
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Frame-Options': 'DENY',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === 'www.novelroute.app') {
      url.hostname = 'novelroute.app';
      return Response.redirect(url.toString(), 301);
    }
    if (isRetiredPage(url.pathname)) return Response.redirect('https://novelroute.app/', 301);
    const asset = await env.ASSETS.fetch(request);
    let response = new Response(asset.body, asset);
    if (isMapPage(url.pathname) && response.ok && response.headers.get('Content-Type')?.startsWith('text/html')) {
      response = withMapboxToken(response, env.MAPBOX_TOKEN ?? '');
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
    return response;
  },
};

/**
 * The closed test's sign-up page, removed when the app reached Google Play. Its address was shared
 * publicly (social posts, messages), so it keeps leading somewhere.
 */
function isRetiredPage(pathname: string): boolean {
  return pathname === '/testing' || pathname === '/testing/' || pathname === '/testing.html';
}

/** The web map's page (served at /map; /map.html redirects there). */
function isMapPage(pathname: string): boolean {
  return pathname === '/map' || pathname === '/map/' || pathname === '/map.html';
}

/** Puts the Mapbox token into the page's `<meta name="mapbox-token">`, where map.ts reads it. */
function withMapboxToken(response: Response, token: string): Response {
  return new HTMLRewriter()
    .on('meta[name="mapbox-token"]', {
      element(element) {
        element.setAttribute('content', token);
      },
    })
    .transform(response);
}
