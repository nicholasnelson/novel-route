import {
  ANALYTICS_MAX_BATCH,
  ANALYTICS_NUMBER_COLUMNS,
  ANALYTICS_TEXT_COLUMNS,
  AnalyticsContext,
  AnalyticsEvent,
  isAnalyticsContext,
  isAnalyticsEvent,
} from '@novel-route/shared';

/**
 * Usage statistics (docs/analytics.md): one Analytics Engine data point per event. Nothing about
 * the sender is written (no IP address); events off the shared allowlist are dropped.
 *
 * Columns (never reorder, old data would be misread):
 *   index1  event name
 *   blob1   event name, blob2 session, blob3 app version, blob4 os, blob5 theme, blob6 location,
 *   blob7.. ANALYTICS_TEXT_COLUMNS (screen, from, start, ...)
 *   double1 event time (epoch ms), double2.. ANALYTICS_NUMBER_COLUMNS (streak, days7, ...)
 */
export function toDataPoint(event: AnalyticsEvent, context: AnalyticsContext): AnalyticsEngineDataPoint {
  return {
    indexes: [event.name],
    blobs: [
      event.name, event.session, context.appVersion, context.os, context.theme, context.location,
      ...ANALYTICS_TEXT_COLUMNS.map((key) => event.props?.[key] ?? null),
    ],
    doubles: [event.at, ...ANALYTICS_NUMBER_COLUMNS.map((key) => event.numbers?.[key] ?? -1)],
  };
}

/** Parse a batch: null if it isn't one at all, otherwise its valid events (invalid ones dropped). */
export function parseBatch(body: unknown, now: number): { context: AnalyticsContext; events: AnalyticsEvent[] } | null {
  const batch = body as { context?: unknown; events?: unknown } | null;
  if (!batch || typeof batch !== 'object' || !isAnalyticsContext(batch.context)) return null;
  if (!Array.isArray(batch.events) || batch.events.length === 0 || batch.events.length > ANALYTICS_MAX_BATCH) return null;
  return { context: batch.context, events: batch.events.filter((e): e is AnalyticsEvent => isAnalyticsEvent(e, now)) };
}
