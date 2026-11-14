import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';

const DATABASE_NAME = 'cashya.db';
const STORAGE_TABLE = 'local_storage';
const MIGRATION_KEY = '@cashya:sqlite-migration-v1';
const SESSION_KEYS = new Set(['@cashya:api-token', '@cashya:refresh-token']);

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function migrateAsyncStorage(database: SQLite.SQLiteDatabase): Promise<void> {
  const migration = await database.getFirstAsync<{ value: string }>(
    `SELECT value FROM ${STORAGE_TABLE} WHERE key = ?`,
    MIGRATION_KEY
  );
  if (migration) return;

  const legacyKeys = (await AsyncStorage.getAllKeys()).filter(
    (key) => key.startsWith('@cashya:') && !SESSION_KEYS.has(key)
  );
  const legacyValues = await AsyncStorage.multiGet(legacyKeys);

  await database.withTransactionAsync(async () => {
    for (const [key, value] of legacyValues) {
      if (value !== null) {
        await database.runAsync(
          `INSERT OR IGNORE INTO ${STORAGE_TABLE} (key, value) VALUES (?, ?)`,
          key,
          value
        );
      }
    }
  });

  if (legacyKeys.length > 0) {
    await AsyncStorage.multiRemove(legacyKeys);
  }
  await database.runAsync(
    `INSERT OR REPLACE INTO ${STORAGE_TABLE} (key, value) VALUES (?, ?)`,
    MIGRATION_KEY,
    '1'
  );
}

async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await database.execAsync(
        `CREATE TABLE IF NOT EXISTS ${STORAGE_TABLE} (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );`
      );
      await migrateAsyncStorage(database);
      return database;
    })().catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

export const LocalDatabase = {
  async getItem(key: string): Promise<string | null> {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ value: string }>(
      `SELECT value FROM ${STORAGE_TABLE} WHERE key = ?`,
      key
    );
    return row?.value ?? null;
  },

  async setItem(key: string, value: string): Promise<void> {
    const database = await getDatabase();
    await database.runAsync(
      `INSERT OR REPLACE INTO ${STORAGE_TABLE} (key, value) VALUES (?, ?)`,
      key,
      value
    );
  },

  async removeItem(key: string): Promise<void> {
    const database = await getDatabase();
    await database.runAsync(`DELETE FROM ${STORAGE_TABLE} WHERE key = ?`, key);
  },

  async getAllKeys(): Promise<string[]> {
    const database = await getDatabase();
    const rows = await database.getAllAsync<{ key: string }>(
      `SELECT key FROM ${STORAGE_TABLE}`
    );
    return rows.map(({ key }) => key);
  },

  async multiRemove(keys: string[]): Promise<void> {
    const database = await getDatabase();
    await database.withTransactionAsync(async () => {
      for (const key of keys) {
        await database.runAsync(`DELETE FROM ${STORAGE_TABLE} WHERE key = ?`, key);
      }
    });
  },
};
