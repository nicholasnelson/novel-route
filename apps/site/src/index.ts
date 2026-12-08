/**
 * novelroute.app: static site (public/) served by Workers static assets.
 * The script sends www.novelroute.app to the bare domain and adds security headers.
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

const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Nothing on the site is meant to be shown inside another site's frame.
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === 'www.novelroute.app') {
      url.hostname = 'novelroute.app';
      return Response.redirect(url.toString(), 301);
    }
    const asset = await env.ASSETS.fetch(request);
    let response = new Response(asset.body, asset);
    if (isMapPage(url.pathname) && response.ok && response.headers.get('Content-Type')?.startsWith('text/html')) {
      response = withMapboxToken(response, env.MAPBOX_TOKEN ?? '');
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
    return response;
  },
};

/** The web map's page (served at /map; /map.html redirects there). */
function isMapPage(pathname: string): boolean {
  return pathname === '/map' || pathname === '/map/' || pathname === '/map.html';
}

/** Puts the Mapbox token into the page's `<meta name="mapbox-token">`, where map.js reads it. */
function withMapboxToken(response: Response, token: string): Response {
  return new HTMLRewriter()
    .on('meta[name="mapbox-token"]', {
      element(element) {
        element.setAttribute('content', token);
      },
    })
    .transform(response);
}
