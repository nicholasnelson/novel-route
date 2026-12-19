import { createTestDb } from '../../test/testDb';
import { Db, isReleasedHandleError, reopenWhenReleased } from '../db';

const RELEASED =
  "Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: The 1st argument cannot be cast to type class expo.modules.sqlite.NativeDatabase (received class java.lang.Integer)\n→ Caused by: Cannot use shared object that was already released";

/** A Db whose native handle has been released: every call fails the way expo-sqlite's does. */
function released(): Db {
  const fail = async (): Promise<never> => { throw new Error(RELEASED); };
  return { execAsync: fail, runAsync: fail, getAllAsync: fail, getFirstAsync: fail, withTransactionAsync: fail };
}

async function withTable(): Promise<Db> {
  const db = await createTestDb();
  await db.execAsync('CREATE TABLE t (name TEXT)');
  return db;
}

describe('reopenWhenReleased (NOVEL-ROUTE-MOBILE-7)', () => {
  it('recognises the released-handle error', () => {
    expect(isReleasedHandleError(new Error(RELEASED))).toBe(true);
    expect(isReleasedHandleError(new Error('no such table: t'))).toBe(false);
  });

  it('reopens once and retries every call that hit the released handle', async () => {
    const fresh = await withTable();
    await fresh.runAsync('INSERT INTO t VALUES (?)', ['kept']);
    const reopen = jest.fn(async () => fresh);
    const db = reopenWhenReleased(released(), reopen);

    const [rows, first] = await Promise.all([
      db.getAllAsync<{ name: string }>('SELECT name FROM t', []),
      db.getFirstAsync<{ name: string }>('SELECT name FROM t', []),
      db.withTransactionAsync(async (tx) => { await tx.runAsync('INSERT INTO t VALUES (?)', ['added']); }),
    ]);
    expect(rows).toEqual([{ name: 'kept' }]);
    expect(first).toEqual({ name: 'kept' });
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(await db.getAllAsync('SELECT name FROM t ORDER BY name', [])).toEqual([{ name: 'added' }, { name: 'kept' }]);
  });

  it('passes other errors through without reopening', async () => {
    const reopen = jest.fn(async () => withTable());
    const db = reopenWhenReleased(await createTestDb(), reopen);
    await expect(db.getAllAsync('SELECT * FROM missing', [])).rejects.toThrow(/no such table/);
    expect(reopen).not.toHaveBeenCalled();
  });

  it('tries to reopen again later if a reopen fails', async () => {
    const fresh = await withTable();
    const reopen = jest.fn()
      .mockRejectedValueOnce(new Error('could not open'))
      .mockResolvedValueOnce(fresh);
    const db = reopenWhenReleased(released(), reopen);
    await expect(db.getAllAsync('SELECT name FROM t', [])).rejects.toThrow('could not open');
    expect(await db.getAllAsync('SELECT name FROM t', [])).toEqual([]);
    expect(reopen).toHaveBeenCalledTimes(2);
  });
});
