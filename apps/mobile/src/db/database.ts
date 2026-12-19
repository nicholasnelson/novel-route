import * as SQLite from 'expo-sqlite';
import { addBreadcrumb } from '../monitoring/sentry';
import { Db, reopenWhenReleased, serializeWrites } from './db';
import { migrateSchema } from './schema';

const DATABASE_NAME = 'novelroute.db';

let dbPromise: Promise<Db> | null = null;

/**
 * `fresh` asks expo-sqlite for a new native connection instead of the one it caches by path,
 * which is the released one when this is a reopen (WAL allows several connections).
 */
async function open(fresh = false): Promise<Db> {
  const db = serializeWrites(await SQLite.openDatabaseAsync(DATABASE_NAME, fresh ? { useNewConnection: true } : undefined));
  await db.execAsync('PRAGMA journal_mode = WAL');
  await migrateSchema(db);
  addBreadcrumb('db', fresh ? 'Database reopened after its handle was released' : 'Database opened');
  return db;
}

/** The app's database, opened and migrated on first use, and reopened if its handle is released. */
export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = open()
      .then((db) =>
        reopenWhenReleased(db, () => {
          console.warn('Database handle was released; reopening');
          return open(true);
        })
      )
      .catch((err) => {
        dbPromise = null; // allow a retry on next call
        throw err;
      });
  }
  return dbPromise;
}
