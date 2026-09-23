import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { signRequest } from './signing';

// ---------------------------------------------------------------------------------------------------------------------
// Contracts (mirror of BACKEND_SPEC.md / cashya-api schemas). All keys are camelCase.
// ---------------------------------------------------------------------------------------------------------------------

export type CardBrand = 'visa' | 'mastercard' | 'elo' | 'generic';
export type CardType = 'Credit' | 'Debit';
export type ExpenseSource = 'manual' | 'notification' | 'import';
export type ExpenseStatus = 'all' | 'pending' | 'paid';

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface ApiAuthData {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: ApiUser;
}

export interface ApiCard {
  id: string;
  holderName: string;
  brand: CardBrand;
  type: CardType;
  lastDigits: string;
  expiryDate: string; // MM/YY
  limit: number;
  colorAccent: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type ApiCardInput = Omit<ApiCard, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'isArchived' | 'colorAccent'> & {
  id?: string;
  colorAccent?: string;
  isArchived?: boolean;
};

export interface ApiCardSummary {
  cardId: string;
  limit: number;
  spent: number;
  pending: number;
  paid: number;
  available: number;
  usagePercent: number;
  expensesCount: number;
}

export interface ApiExpense {
  id: string;
  description: string;
  amount: number;
  person: string;
  date: string | Date;
  tags: string[];
  paid: boolean;
  source?: ExpenseSource;
  cardId?: string | null;
  groupId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
}

export interface ExpenseFilters {
  page?: number;
  limit?: number;
  searchText?: string;
  person?: string;
  tag?: string;
  status?: ExpenseStatus;
  cardId?: string;
  groupId?: string;
  startDate?: string;
  endDate?: string;
  since?: string;
  month?: number;
  year?: number;
}

export interface ApiCalendarDay {
  date: string; // YYYY-MM-DD
  total: number;
  pending: number;
  paid: number;
  count: number;
}

export interface ApiExpenseSummary {
  total: number;
  paid: number;
  pending: number;
  count: number;
  average: number;
}

export interface ApiDashboard {
  month: string;
  totalLimit: number;
  availableLimit: number;
  totalSpent: number;
  pending: number;
  paid: number;
  usagePercent: number;
  expensesCount: number;
  cards: { card: ApiCard; summary: ApiCardSummary }[];
  recentExpenses: ApiExpense[];
}

export type SyncMutation =
  | { type: 'CREATE_EXPENSE'; data: Partial<ApiExpense>; clientUpdatedAt?: string }
  | { type: 'UPDATE_EXPENSE'; id: string; data: Partial<ApiExpense>; clientUpdatedAt?: string }
  | { type: 'DELETE_EXPENSE'; id: string }
  | { type: 'TOGGLE_PAID'; id: string; data?: { paid: boolean }; clientUpdatedAt?: string }
  | { type: 'CREATE_CARD'; data: ApiCardInput; clientUpdatedAt?: string }
  | { type: 'UPDATE_CARD'; id: string; data: Partial<ApiCardInput>; clientUpdatedAt?: string }
  | { type: 'DELETE_CARD'; id: string };

export interface SyncBatchResponse {
  syncedAt: string;
  applied: { type: SyncMutation['type']; id: string }[];
  serverChanges: { expenses: ApiExpense[]; cards: ApiCard[] };
  conflicts: { type: SyncMutation['type']; id: string | null; reason: string; server: Record<string, unknown> | null }[];
}

/** Shape consumed by ExpensesContext (kept stable while the wire format moved to sync/batch). */
export interface SyncResponse {
  serverTime: string;
  pulled: { createdOrUpdated: ApiExpense[]; deletedIds: string[] };
  cards: ApiCard[];
  conflicts: SyncBatchResponse['conflicts'];
}

export interface ApiStatistics {
  summary: { total: number; paid: number; pending: number; count: number; average: number };
  by_person: Array<{ name: string; total: number; pending: number; count: number }>;
  by_tag: Array<{ name: string; total: number; pending: number; count: number }>;
  by_month: Array<{ month: string; total: number }>;
}

export interface BackupData {
  version: string;
  exportedAt: string;
  cards: ApiCard[];
  expenses: ApiExpense[];
}

interface ApiEnvelope<T> {
  success: true;
  data: T;
  message?: string;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------------------------------------------------

const DEFAULT_API_URL = Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';
export const API_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL;
export const API_PREFIX = '/api/v1';

// Shared with the backend's REQUEST_SIGNING_SECRET. Empty = unsigned requests (backend must match).
const SIGNING_KEY = process.env.EXPO_PUBLIC_API_SIGNING_KEY || '';
export const CLIENT_VERSION = Constants.expoConfig?.version || '0.0.0';

const ACCESS_TOKEN_KEY = '@cashya:api-token';
const REFRESH_TOKEN_KEY = '@cashya:refresh-token';

async function storage() {
  return (await import('@react-native-async-storage/async-storage')).default;
}

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const body = typeof options.body === 'string' ? options.body : undefined;
  // The signature covers method + path (without query string) + timestamp + nonce + body hash.
  const signedHeaders = SIGNING_KEY ? signRequest(SIGNING_KEY, method, `${API_PREFIX}${path.split('?')[0]}`, body) : {};
  const response = await fetch(`${API_URL}${API_PREFIX}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Version': CLIENT_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...signedHeaders,
      ...options.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401 && token) {
      await (await storage()).removeItem(ACCESS_TOKEN_KEY);
    }
    let message = `API request failed with status ${response.status}`;
    let code: string | undefined;
    try {
      const body = await response.json();
      message = body.error?.message || body.detail || message;
      code = body.error?.code;
    } catch {
      // Keep the status-based message when the response has no JSON body.
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

function query(params: object): string {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (entries.length === 0) return '';
  return `?${entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&')}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Session handling (device account until the login screen ships; refresh token rotation supported)
// ---------------------------------------------------------------------------------------------------------------------

function randomSecret(length = 32): string {
  return Array.from({ length }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

async function getOrCreateDeviceCredentials(): Promise<{ email: string; password: string }> {
  const AsyncStorage = await storage();
  let deviceId = await AsyncStorage.getItem('@cashya:device-id');
  let password = await AsyncStorage.getItem('@cashya:device-password');

  if (!deviceId) {
    deviceId = randomSecret(20);
    await AsyncStorage.setItem('@cashya:device-id', deviceId);
  }
  if (!password) {
    // Backend requires letters + numbers; guarantee both.
    password = `${randomSecret()}a1`;
    await AsyncStorage.setItem('@cashya:device-password', password);
  }

  return { email: `device-${deviceId}@cashya.local`, password };
}

export async function saveSession(auth: ApiAuthData): Promise<void> {
  const AsyncStorage = await storage();
  await AsyncStorage.setItem(ACCESS_TOKEN_KEY, auth.accessToken);
  await AsyncStorage.setItem(REFRESH_TOKEN_KEY, auth.refreshToken);
}

export async function clearSession(): Promise<void> {
  const AsyncStorage = await storage();
  await AsyncStorage.multiRemove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY]);
}

async function tryRefresh(): Promise<string | null> {
  const AsyncStorage = await storage();
  const refreshToken = await AsyncStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;
  try {
    const auth = await request<ApiEnvelope<ApiAuthData>>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    await saveSession(auth.data);
    return auth.data.accessToken;
  } catch {
    await AsyncStorage.removeItem(REFRESH_TOKEN_KEY);
    return null;
  }
}

export async function getApiToken(): Promise<string> {
  const AsyncStorage = await storage();
  const storedToken = await AsyncStorage.getItem(ACCESS_TOKEN_KEY);
  if (storedToken) {
    return storedToken;
  }

  const refreshed = await tryRefresh();
  if (refreshed) {
    return refreshed;
  }

  const credentials = await getOrCreateDeviceCredentials();
  let auth: ApiEnvelope<ApiAuthData>;
  try {
    auth = await request<ApiEnvelope<ApiAuthData>>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...credentials, name: 'Cashya user', deviceName: Platform.OS }),
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) {
      throw error;
    }
    auth = await request<ApiEnvelope<ApiAuthData>>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ ...credentials, deviceName: Platform.OS }),
    });
  }

  await saveSession(auth.data);
  return auth.data.accessToken;
}

function expensePayload(expense: Partial<ApiExpense>) {
  return {
    ...(expense.id ? { id: expense.id } : {}),
    description: expense.description,
    amount: expense.amount,
    person: expense.person,
    date: expense.date instanceof Date ? expense.date.toISOString() : expense.date,
    tags: expense.tags || [],
    paid: expense.paid ?? false,
    ...(expense.source ? { source: expense.source } : {}),
    ...(expense.cardId !== undefined ? { cardId: expense.cardId } : {}),
    ...(expense.groupId !== undefined ? { groupId: expense.groupId } : {}),
  };
}

const unwrap = <T>(promise: Promise<ApiEnvelope<T>>) => promise.then((response) => response.data);

// ---------------------------------------------------------------------------------------------------------------------
// API surface
// ---------------------------------------------------------------------------------------------------------------------

export const api = {
  // auth & profile
  register: (data: { email: string; name: string; password: string }) =>
    unwrap(request<ApiEnvelope<ApiAuthData>>('/auth/register', { method: 'POST', body: JSON.stringify({ ...data, deviceName: Platform.OS }) })),
  login: (data: { email: string; password: string }) =>
    unwrap(request<ApiEnvelope<ApiAuthData>>('/auth/login', { method: 'POST', body: JSON.stringify({ ...data, deviceName: Platform.OS }) })),
  logout: async (token: string) => {
    const refreshToken = await (await storage()).getItem(REFRESH_TOKEN_KEY);
    await request<ApiEnvelope<null>>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }, token);
    await clearSession();
  },
  me: (token: string) => unwrap(request<ApiEnvelope<ApiUser>>('/users/me', {}, token)),
  updateProfile: (token: string, data: { name?: string; email?: string; avatarUrl?: string | null; currentPassword?: string }) =>
    unwrap(request<ApiEnvelope<ApiUser>>('/users/me', { method: 'PATCH', body: JSON.stringify(data) }, token)),
  changePassword: (token: string, data: { currentPassword: string; newPassword: string }) =>
    request<ApiEnvelope<null>>('/users/me/change-password', { method: 'POST', body: JSON.stringify(data) }, token),

  // expenses
  listExpenses: async (token: string, filters: ExpenseFilters = {}) =>
    (await request<ApiEnvelope<{ items: ApiExpense[]; pagination: ApiPagination }>>(`/expenses${query(filters)}`, {}, token)).data.items,
  listExpensesPaged: (token: string, filters: ExpenseFilters = {}) =>
    unwrap(request<ApiEnvelope<{ items: ApiExpense[]; pagination: ApiPagination }>>(`/expenses${query(filters)}`, {}, token)),
  createExpense: (token: string, expense: Omit<ApiExpense, 'id'> & { id?: string }) =>
    unwrap(request<ApiEnvelope<ApiExpense>>('/expenses', { method: 'POST', body: JSON.stringify(expensePayload(expense)) }, token)),
  updateExpense: (token: string, id: string, expense: ApiExpense) =>
    unwrap(request<ApiEnvelope<ApiExpense>>(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(expensePayload(expense)) }, token)),
  patchExpense: (token: string, id: string, expense: Partial<ApiExpense>) =>
    unwrap(request<ApiEnvelope<ApiExpense>>(`/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(expensePayload(expense)) }, token)),
  deleteExpense: (token: string, id: string) =>
    request<ApiEnvelope<{ id: string; deletedAt: string }>>(`/expenses/${id}`, { method: 'DELETE' }, token),
  togglePaid: (token: string, id: string) =>
    unwrap(request<ApiEnvelope<{ id: string; paid: boolean; updatedAt: string }>>(`/expenses/${id}/toggle-paid`, { method: 'PATCH' }, token)),
  expenseSummary: (token: string, month: number, year: number) =>
    unwrap(request<ApiEnvelope<ApiExpenseSummary>>(`/expenses/summary${query({ month, year })}`, {}, token)),
  calendar: (token: string, month: number, year: number) =>
    unwrap(request<ApiEnvelope<{ month: string; summary: ApiExpenseSummary; days: ApiCalendarDay[] }>>(`/expenses/calendar${query({ month, year })}`, {}, token)),

  // cards & wallet
  listCards: (token: string, includeArchived = false) =>
    unwrap(request<ApiEnvelope<ApiCard[]>>(`/cards${query({ includeArchived })}`, {}, token)),
  createCard: (token: string, card: ApiCardInput) =>
    unwrap(request<ApiEnvelope<ApiCard>>('/cards', { method: 'POST', body: JSON.stringify(card) }, token)),
  updateCard: (token: string, id: string, card: Partial<ApiCardInput>) =>
    unwrap(request<ApiEnvelope<ApiCard>>(`/cards/${id}`, { method: 'PATCH', body: JSON.stringify(card) }, token)),
  deleteCard: (token: string, id: string) =>
    request<ApiEnvelope<{ id: string; detachedExpenses: number }>>(`/cards/${id}`, { method: 'DELETE' }, token),
  cardSummary: (token: string, id: string, month?: number, year?: number) =>
    unwrap(request<ApiEnvelope<ApiCardSummary>>(`/cards/${id}/summary${query({ month, year })}`, {}, token)),
  dashboard: (token: string, month?: number, year?: number) =>
    unwrap(request<ApiEnvelope<ApiDashboard>>(`/dashboard/summary${query({ month, year })}`, {}, token)),

  // sync & backup
  syncBatch: (token: string, lastSyncTimestamp: string | null, mutations: SyncMutation[] = []) =>
    unwrap(request<ApiEnvelope<SyncBatchResponse>>('/sync/batch', { method: 'POST', body: JSON.stringify({ lastSyncTimestamp, mutations }) }, token)),
  syncExpenses: async (token: string, lastSyncedAt: string | null, mutations: SyncMutation[] = []): Promise<SyncResponse> => {
    const result = await api.syncBatch(token, lastSyncedAt, mutations);
    return {
      serverTime: result.syncedAt,
      pulled: {
        createdOrUpdated: result.serverChanges.expenses.filter((expense) => !expense.deletedAt),
        deletedIds: result.serverChanges.expenses.filter((expense) => expense.deletedAt).map((expense) => expense.id),
      },
      cards: result.serverChanges.cards,
      conflicts: result.conflicts,
    };
  },
  importBackup: (token: string, backup: Partial<BackupData>) =>
    unwrap(request<ApiEnvelope<{ cardsCreated: number; cardsUpdated: number; expensesCreated: number; expensesUpdated: number; warnings: unknown[] }>>('/sync/import-backup', { method: 'POST', body: JSON.stringify(backup) }, token)),
  exportBackup: (token: string) => unwrap(request<ApiEnvelope<BackupData>>('/sync/export-backup', {}, token)),

  // statistics (screen still present in the app)
  getStatistics: (token: string) => request<ApiStatistics>('/statistics', {}, token),
};
