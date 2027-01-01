import { Db } from '../db/db';
import { getKv, KV_KEYS, setKv } from './kv';

/**
 * Coming back from a phone backup (docs/backup.md). The backup holds the whole database, including
 * visit reports and usage statistics that were waiting to be sent when it was made. The old install
 * most likely sent them afterwards, and the server can't tell a repeat (reports have no ID), so a
 * restored phone must not send them again. Visits, settings and opt-outs are kept as they are.
 *
 * A restore is noticed by the install time, which the database remembers: updating the app keeps
 * it, reinstalling or moving to another phone gives a new one.
 *
 * Call before anything can be sent. Returns true if the database came from another install.
 */
export async function settleAfterRestore(db: Db, installedAt: number): Promise<boolean> {
  const current = String(installedAt);
  const stored = await getKv(db, KV_KEYS.installedAt);
  if (stored === current) return false;
  await db.withTransactionAsync(async (tx) => {
    if (stored !== null) {
      // Kept as sent rather than deleted: your own "couldn't find it" still counts as yours.
      await tx.runAsync('UPDATE outbox SET sent = 1 WHERE sent = 0', []);
      await tx.runAsync('DELETE FROM analytics_queue', []);
    }
    await setKv(tx, KV_KEYS.installedAt, current);
  });
  return stored !== null;
}
