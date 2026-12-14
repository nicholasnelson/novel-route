import { app } from '../index';
import { createTestD1 } from './helpers';

const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
const context = { appVersion: '1.5.0', os: 'android-35', theme: 'dark', location: 'granted' };

function setup() {
  const points: AnalyticsEngineDataPoint[] = [];
  const env = { DB: createTestD1(), EVENTS: { writeDataPoint: (p: AnalyticsEngineDataPoint) => points.push(p) } };
  const post = (body: unknown) =>
    app.request('/v1/events', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }, env, ctx);
  return { points, post };
}

const event = (extra: Record<string, unknown> = {}) => ({ name: 'share', at: Date.now(), session: 'abc12345def', ...extra });

describe('POST /v1/events', () => {
  it('writes one data point per event, in fixed columns', async () => {
    const { points, post } = setup();
    const res = await post({
      context,
      events: [
        event({ name: 'screen', props: { screen: 'planner', from: 'menu' } }),
        event({ name: 'day_start', props: { sinceInstall: '2-7', sinceLast: '1' }, numbers: { streak: 3, days7: 3, days30: 4, newWeek: 0, newMonth: 1 } }),
      ],
    });
    expect(res.status).toBe(204);
    expect(points).toHaveLength(2);
    expect(points[0].indexes).toEqual(['screen']);
    expect(points[0].blobs!.slice(0, 8)).toEqual(['screen', 'abc12345def', '1.5.0', 'android-35', 'dark', 'granted', 'planner', 'menu']);
    // streak, days7, days30, newWeek, newMonth after the time
    expect(points[1].doubles!.slice(1)).toEqual([3, 3, 4, 0, 1]);
    expect(points[0].doubles!.slice(1)).toEqual([-1, -1, -1, -1, -1]);
  });

  it('drops events that are off the list, carry unknown values or are too old', async () => {
    const { points, post } = setup();
    const res = await post({
      context,
      events: [
        event(),
        event({ name: 'library_opened' }),
        event({ name: 'screen', props: { screen: 'planner', libraryId: 'sl:1' } }),
        event({ name: 'screen', props: { screen: 'somewhere' } }),
        event({ name: 'day_start', numbers: { streak: 99 } }),
        event({ session: 'Not A Session!' }),
        event({ at: Date.now() - 30 * 24 * 60 * 60 * 1000 }),
      ],
    });
    expect(res.status).toBe(204);
    expect(points).toHaveLength(1);
  });

  it('rejects anything that is not a batch', async () => {
    const { points, post } = setup();
    expect((await post('not json')).status).toBe(400);
    expect((await post({ events: [event()] })).status).toBe(400);
    expect((await post({ context: { ...context, appVersion: 'x' }, events: [event()] })).status).toBe(400);
    expect((await post({ context, events: [] })).status).toBe(400);
    expect((await post({ context, events: Array.from({ length: 51 }, () => event()) })).status).toBe(400);
    expect((await post({ context, events: [event()], padding: 'x'.repeat(20000) })).status).toBe(413);
    // Turned away by its declared length, before the body is read.
    const big = await app.request(
      '/v1/events',
      { method: 'POST', body: JSON.stringify({ context, events: [event()] }), headers: { 'Content-Length': '1000000' } },
      { DB: createTestD1() },
      ctx
    );
    expect(big.status).toBe(413);
    expect(points).toHaveLength(0);
  });
});

describe('POST /v1/events from the website', () => {
  const webContext = { appVersion: '1.0.0', os: 'web', theme: 'light', location: 'undetermined' };

  it('accepts the website events, in the shared columns', async () => {
    const { points, post } = setup();
    const res = await post({
      context: webContext,
      events: [
        event({ name: 'web_page', props: { screen: 'testing', source: 'social' } }),
        event({ name: 'web_testing', props: { result: 'join_tapped' } }),
        event({ name: 'web_locate', props: { result: 'granted' } }),
        event({ name: 'web_page', props: { screen: 'https://evil.example/' } }),
        event({ name: 'web_testing', props: { result: 'joined', email: 'x' } }),
      ],
    });
    expect(res.status).toBe(204);
    expect(points).toHaveLength(3);
    expect(points[0].blobs!.slice(0, 7)).toEqual(['web_page', 'abc12345def', '1.0.0', 'web', 'light', 'undetermined', 'testing']);
  });

  it('answers novelroute.app with CORS headers, and other sites without', async () => {
    const env = { DB: createTestD1() };
    const preflight = await app.request('/v1/events', {
      method: 'OPTIONS',
      headers: { Origin: 'https://novelroute.app', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    }, env, ctx);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://novelroute.app');
    const other = await app.request('/v1/events', {
      method: 'POST', headers: { Origin: 'https://example.com' }, body: JSON.stringify({ context: webContext, events: [event({ name: 'web_map_ready' })] }),
    }, env, ctx);
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
