import { ThemeMode } from '../theme';
import { CreditCard, Expense } from '../types';
import { LocalDatabase } from './localDatabase';

const STORAGE_KEYS = {
  EXPENSES: '@cashya:expenses',
  CARDS: '@cashya:cards',
  LAST_ACTIVE: '@cashya:last_active_at',
  THEME_MODE: '@cashya:theme_mode',
  ACCENT_COLOR: '@cashya:accent_color',
} as const;

const userExpensesKey = (userId: string) => `${STORAGE_KEYS.EXPENSES}:${userId}`;
const userCardsKey = (userId: string) => `${STORAGE_KEYS.CARDS}:${userId}`;

export const StorageService = {
  async getExpenses(userId?: string): Promise<Expense[]> {
    try {
      const data = await LocalDatabase.getItem(userId ? userExpensesKey(userId) : STORAGE_KEYS.EXPENSES);
      if (!data) return [];
      const parsed = JSON.parse(data);
      return parsed.map((item: any) => ({
        ...item,
        date: new Date(item.date),
      }));
    } catch (error) {
      console.error('Error reading expenses from storage:', error);
      return [];
    }
  },

  async saveExpenses(expenses: Expense[], userId?: string): Promise<void> {
    try {
      await LocalDatabase.setItem(
        userId ? userExpensesKey(userId) : STORAGE_KEYS.EXPENSES,
        JSON.stringify(expenses)
      );
    } catch (error) {
      console.error('Error saving expenses to storage:', error);
      throw error;
    }
  },

  async getLastActiveAt(): Promise<Date | null> {
    try {
      const val = await LocalDatabase.getItem(STORAGE_KEYS.LAST_ACTIVE);
      return val ? new Date(val) : null;
    } catch {
      return null;
    }
  },

  async setLastActiveAt(date: Date = new Date()): Promise<void> {
    try {
      await LocalDatabase.setItem(STORAGE_KEYS.LAST_ACTIVE, date.toISOString());
    } catch (error) {
      console.error('Error saving last active timestamp:', error);
    }
  },

  async getCards(userId?: string): Promise<CreditCard[]> {
    try {
      const data = await LocalDatabase.getItem(userId ? userCardsKey(userId) : STORAGE_KEYS.CARDS);
      if (!data) return [];
      return JSON.parse(data);
    } catch (error) {
      console.error('Error reading cards from storage:', error);
      return [];
    }
  },

  async saveCards(cards: CreditCard[], userId?: string): Promise<void> {
    try {
      await LocalDatabase.setItem(
        userId ? userCardsKey(userId) : STORAGE_KEYS.CARDS,
        JSON.stringify(cards)
      );
    } catch (error) {
      console.error('Error saving cards to storage:', error);
      throw error;
    }
  },

  async getThemeMode(): Promise<ThemeMode | null> {
    try {
      const mode = await LocalDatabase.getItem(STORAGE_KEYS.THEME_MODE);
      if (mode === 'dark' || mode === 'light') {
        return mode;
      }
      return null;
    } catch (error) {
      console.error('Error reading theme mode from storage:', error);
      return null;
    }
  },

  async saveThemeMode(mode: ThemeMode): Promise<void> {
    try {
      await LocalDatabase.setItem(STORAGE_KEYS.THEME_MODE, mode);
    } catch (error) {
      console.error('Error saving theme mode to storage:', error);
      throw error;
    }
  },

  async getAccentColor(): Promise<string | null> {
    try {
      const color = await LocalDatabase.getItem(STORAGE_KEYS.ACCENT_COLOR);
      return color;
    } catch (error) {
      console.error('Error reading accent color from storage:', error);
      return null;
    }
  },

  async saveAccentColor(color: string): Promise<void> {
    try {
      await LocalDatabase.setItem(STORAGE_KEYS.ACCENT_COLOR, color);
    } catch (error) {
      console.error('Error saving accent color to storage:', error);
      throw error;
    }
  },

  async clearAllData(): Promise<void> {
    try {
      const keys = await LocalDatabase.getAllKeys();
      const accountDataKeys = keys.filter(
        (key) => key.startsWith(`${STORAGE_KEYS.EXPENSES}:`) || key.startsWith(`${STORAGE_KEYS.CARDS}:`)
      );
      await LocalDatabase.multiRemove([
        STORAGE_KEYS.EXPENSES,
        STORAGE_KEYS.CARDS,
        STORAGE_KEYS.LAST_ACTIVE,
        ...accountDataKeys,
      ]);
    } catch (error) {
      console.error('Error clearing data:', error);
      throw error;
    }
  },
};
