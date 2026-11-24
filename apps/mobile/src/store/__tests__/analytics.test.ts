import { AnalyticsEvent, isAnalyticsEvent } from '@novel-route/shared';
import { createTestDb } from '../../test/testDb';
import { MAX_QUEUED, nextBatch, queueEvent, queuedCount, removeEvents, setAnalyticsOn, startDay } from '../analytics';

const DAY = 24 * 60 * 60 * 1000;
// A Tuesday afternoon.
const NOW = new Date(2026, 10, 24, 15, 0).getTime();
const event = (at = NOW): AnalyticsEvent => ({ name: 'share', at, session: 'abc12345' });

describe('analytics queue', () => {
  it('queues events and hands them out in batches', async () => {
    const db = await createTestDb();
    for (let i = 0; i < 60; i++) await queueEvent(db, event(), NOW);
    const first = await nextBatch(db);
    expect(first.events).toHaveLength(50);
    await removeEvents(db, first.ids);
    expect(await queuedCount(db)).toBe(10);
  });

  it('caps the queue and drops old events', async () => {
    const db = await createTestDb();
    await queueEvent(db, event(NOW - 9 * DAY), NOW - 9 * DAY);
    await queueEvent(db, event(), NOW);
    expect(await queuedCount(db)).toBe(1);
    for (let i = 0; i < MAX_QUEUED + 20; i++) await queueEvent(db, event(), NOW);
    expect(await queuedCount(db)).toBe(MAX_QUEUED);
  });

  it('queues nothing while off, and turning it off drops what is waiting', async () => {
    const db = await createTestDb();
    await queueEvent(db, event(), NOW);
    await setAnalyticsOn(db, false);
    expect(await queuedCount(db)).toBe(0);
    await queueEvent(db, event(), NOW);
    expect(await queuedCount(db)).toBe(0);
    expect(await startDay(db, NOW)).toBeNull();
  });
});

describe('daily return stats', () => {
  it('counts the first open of each day only', async () => {
    const db = await createTestDb();
    const first = await startDay(db, NOW);
    expect(first).toEqual({
      props: { sinceInstall: '0', sinceLast: 'first' },
      numbers: { streak: 1, days7: 1, days30: 1, newWeek: 1, newMonth: 1 },
    });
    expect(await startDay(db, NOW + 60 * 60 * 1000)).toBeNull();
  });

  it('works out streaks, days used and gaps without an ID', async () => {
    const db = await createTestDb();
    await startDay(db, NOW - 10 * DAY);
    await startDay(db, NOW - 2 * DAY);
    await startDay(db, NOW - DAY);
    const today = await startDay(db, NOW);
    expect(today).toEqual({
      props: { sinceInstall: '8-30', sinceLast: '1' },
      // Sunday, Monday and Tuesday: Monday is the same week, so not a new week; same month.
      numbers: { streak: 3, days7: 3, days30: 4, newWeek: 0, newMonth: 0 },
    });
  });

  it('flags a new week and month, and forgets days over a month old', async () => {
    const db = await createTestDb();
    await startDay(db, NOW - 40 * DAY);
    const back = await startDay(db, NOW);
    expect(back!.props).toEqual({ sinceInstall: '30+', sinceLast: '30+' });
    expect(back!.numbers).toEqual({ streak: 1, days7: 1, days30: 1, newWeek: 1, newMonth: 1 });
  });

  it('produces events the server accepts', async () => {
    const db = await createTestDb();
    const day = (await startDay(db, NOW))!;
    expect(isAnalyticsEvent({ name: 'day_start', at: NOW, session: 'abc12345', props: day.props, numbers: day.numbers }, NOW)).toBe(true);
  });
});
