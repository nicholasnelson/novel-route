import * as Application from 'expo-application';
import * as SQLite from 'expo-sqlite';
import { addBreadcrumb } from '../monitoring/sentry';
import { settleAfterRestore } from '../store/restore';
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
  if (!fresh) await checkForRestore(db);
  addBreadcrumb('db', fresh ? 'Database reopened after its handle was released' : 'Database opened');
  return db;
}

/** Before anyone gets the database, so nothing from a restored backup is sent again. */
async function checkForRestore(db: Db): Promise<void> {
  try {
    const installedAt = (await Application.getInstallationTimeAsync()).getTime();
    if (await settleAfterRestore(db, installedAt)) addBreadcrumb('db', 'Database restored from a backup');
  } catch (err: any) {
    console.warn('Checking for a restored backup failed:', err?.message); // the app still works
  }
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
