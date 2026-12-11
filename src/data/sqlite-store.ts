import * as SQLite from 'expo-sqlite';
import type { Cadastro, CadastroStore, Catalog, CloudClient } from '../lib/types';

const CATALOG_KEY = 'catalog';
const HISTORY_KEY = 'history';
const DB_NAME = 'juriflow.db';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS cadastros (
    id TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
`;

export type AppStore = CadastroStore & {
  readCatalog(): Promise<Catalog | null>;
  saveCatalog(catalog: Catalog): Promise<void>;
  readHistory(): Promise<CloudClient[]>;
  saveHistory(items: CloudClient[]): Promise<void>;
};

function isBrokenSqliteError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('prepareAsync') ||
    message.includes('execAsync') ||
    message.includes('NullPointerException') ||
    message.includes('already released')
  );
}

let db: SQLite.SQLiteDatabase | null = null;
let queue = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function closeDatabase(): Promise<void> {
  const current = db;
  db = null;
  if (!current) return;
  try {
    await current.closeAsync();
  } catch {
    /* ignore */
  }
}

async function connectDatabase(forceNewConnection: boolean): Promise<SQLite.SQLiteDatabase> {
  await closeDatabase();
  const options = forceNewConnection ? { useNewConnection: true as const } : undefined;
  const opened = await SQLite.openDatabaseAsync(DB_NAME, options);
  await opened.execAsync(SCHEMA);
  db = opened;
  return opened;
}

async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  return connectDatabase(false);
}

async function withDatabase<T>(task: (database: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  return enqueue(async () => {
    try {
      const database = await getDatabase();
      return await task(database);
    } catch (error) {
      if (!isBrokenSqliteError(error)) throw error;
      const database = await connectDatabase(true);
      return await task(database);
    }
  });
}

function buildStore(): AppStore {
  async function readMeta<T>(database: SQLite.SQLiteDatabase, key: string): Promise<T | null> {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM meta WHERE key = ?',
      key,
    );
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  async function writeMeta(database: SQLite.SQLiteDatabase, key: string, value: unknown): Promise<void> {
    await database.runAsync(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      JSON.stringify(value),
    );
  }

  return {
    list() {
      return withDatabase(async (database) => {
        const rows = await database.getAllAsync<{ json: string }>('SELECT json FROM cadastros');
        const items = rows.map((row) => JSON.parse(row.json) as Cadastro);
        items.sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
        return items;
      });
    },
    get(id) {
      return withDatabase(async (database) => {
        const row = await database.getFirstAsync<{ json: string }>(
          'SELECT json FROM cadastros WHERE id = ?',
          id,
        );
        return row ? (JSON.parse(row.json) as Cadastro) : null;
      });
    },
    save(item) {
      return withDatabase(async (database) => {
        await database.runAsync(
          'INSERT INTO cadastros (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json',
          item.id,
          JSON.stringify(item),
        );
      });
    },
    remove(id) {
      return withDatabase(async (database) => {
        await database.runAsync('DELETE FROM cadastros WHERE id = ?', id);
      });
    },
    readCatalog() {
      return withDatabase((database) => readMeta<Catalog>(database, CATALOG_KEY));
    },
    saveCatalog(catalog) {
      return withDatabase((database) => writeMeta(database, CATALOG_KEY, catalog));
    },
    readHistory() {
      return withDatabase(async (database) => {
        const saved = await readMeta<CloudClient[]>(database, HISTORY_KEY);
        return Array.isArray(saved) ? saved : [];
      });
    },
    saveHistory(items) {
      return withDatabase((database) => writeMeta(database, HISTORY_KEY, items));
    },
  };
}

let storePromise: Promise<AppStore> | null = null;

export function openStore(): Promise<AppStore> {
  if (!storePromise) {
    storePromise = Promise.resolve()
      .then(() => buildStore())
      .catch((error) => {
        storePromise = null;
        throw error;
      });
  }
  return storePromise;
}

/** Apenas para testes: libera o singleton entre casos. */
export async function resetStoreForTests(): Promise<void> {
  storePromise = null;
  await closeDatabase();
  queue = Promise.resolve();
}