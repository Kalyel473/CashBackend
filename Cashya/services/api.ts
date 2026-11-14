import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000');
const API_PREFIX = '/api/v1';
const ACCESS_TOKEN_KEY = '@cashya:api-token';
const REFRESH_TOKEN_KEY = '@cashya:refresh-token';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: { message?: string; code?: string };
  detail?: string;
}

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailReportsEnabled: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface ApiEmailPreferences {
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailReportsEnabled: boolean;
}

export interface ApiAuthData {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: ApiUser;
}

export interface ApiExpense {
  id: string;
  description: string;
  amount: number;
  person: string;
  date: string;
  tags: string[];
  paid: boolean;
  source?: 'manual' | 'notification' | 'import';
  cardId?: string | null;
}

export interface ApiCard {
  id: string;
  holderName: string;
  brand: 'visa' | 'mastercard' | 'elo' | 'generic';
  type: 'Credit' | 'Debit';
  lastDigits: string;
  expiryDate: string;
  limit: number;
  colorAccent: string;
  isArchived: boolean;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let refreshPromise: Promise<string | null> | null = null;
let sessionMigrationPromise: Promise<void> | null = null;

async function migrateSessionToSecureStore(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!sessionMigrationPromise) {
    sessionMigrationPromise = (async () => {
      const [[, legacyAccessToken], [, legacyRefreshToken]] = await AsyncStorage.multiGet([
        ACCESS_TOKEN_KEY,
        REFRESH_TOKEN_KEY,
      ]);
      const [accessToken, refreshToken] = await Promise.all([
        SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
        SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
      ]);

      if (!accessToken && legacyAccessToken) {
        await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, legacyAccessToken);
      }
      if (!refreshToken && legacyRefreshToken) {
        await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, legacyRefreshToken);
      }
      await AsyncStorage.multiRemove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY]);
    })().catch((error: unknown) => {
      sessionMigrationPromise = null;
      throw error;
    });
  }
  await sessionMigrationPromise;
}

async function getSessionItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(key);
  await migrateSessionToSecureStore();
  return SecureStore.getItemAsync(key);
}

async function requestRaw<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const response = await fetch(`${API_URL}${API_PREFIX}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Version': Constants.expoConfig?.version || '0.0.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    let message = `API request failed with status ${response.status}`;
    let code: string | undefined;
    try {
      const body = await response.json();
      message = body.error?.message || body.detail || message;
      code = body.error?.code;
    } catch {
      // Some errors, such as a proxy failure, do not include a JSON body.
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function unwrap<T>(promise: Promise<ApiEnvelope<T>>): Promise<T> {
  return promise.then((response) => response.data);
}

async function performTokenRefresh(): Promise<string | null> {
  const refreshToken = await getSessionItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;

  try {
    const response = await requestRaw<ApiEnvelope<ApiAuthData>>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
    await saveSession(response.data);
    return response.data.accessToken;
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      await clearSession();
      return null;
    }
    throw error;
  }
}

function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = performTokenRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function authorizedRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let token = await getSessionItem(ACCESS_TOKEN_KEY);
  if (!token) token = await refreshAccessToken();
  if (!token) throw new ApiError(401, 'Please log in to continue.');

  try {
    return await requestRaw<T>(path, options, token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    const latestToken = await getSessionItem(ACCESS_TOKEN_KEY);
    const refreshed =
      latestToken && latestToken !== token ? latestToken : await refreshAccessToken();
    if (!refreshed) throw error;
    return requestRaw<T>(path, options, refreshed);
  }
}

export async function saveSession(auth: ApiAuthData): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.multiSet([
      [ACCESS_TOKEN_KEY, auth.accessToken],
      [REFRESH_TOKEN_KEY, auth.refreshToken],
    ]);
    return;
  }
  await migrateSessionToSecureStore();
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, auth.accessToken),
    SecureStore.setItemAsync(REFRESH_TOKEN_KEY, auth.refreshToken),
  ]);
}

export async function clearSession(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.multiRemove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY]);
    return;
  }
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    AsyncStorage.multiRemove([ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY]),
  ]);
}

export async function hasApiSession(): Promise<boolean> {
  return Boolean(await getSessionItem(ACCESS_TOKEN_KEY));
}

async function query<T>(path: string): Promise<T> {
  return unwrap(authorizedRequest<ApiEnvelope<T>>(path));
}

export const api = {
  register: async (data: { name: string; email: string; password: string }): Promise<ApiAuthData> => {
    const auth = await unwrap(
      requestRaw<ApiEnvelope<ApiAuthData>>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ ...data, deviceName: Platform.OS }),
      })
    );
    await saveSession(auth);
    return auth;
  },
  login: async (data: { email: string; password: string }): Promise<ApiAuthData> => {
    const auth = await unwrap(
      requestRaw<ApiEnvelope<ApiAuthData>>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ ...data, deviceName: Platform.OS }),
      })
    );
    await saveSession(auth);
    return auth;
  },
  me: () => query<ApiUser>('/users/me'),
  requestPasswordReset: (email: string) =>
    requestRaw<ApiEnvelope<null>>('/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (data: { email: string; code: string; newPassword: string }) =>
    requestRaw<ApiEnvelope<null>>('/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getEmailPreferences: () => query<ApiEmailPreferences>('/users/me/email-preferences'),
  updateEmailPreferences: (data: Partial<Pick<ApiEmailPreferences, 'emailNotificationsEnabled' | 'emailReportsEnabled'>>) =>
    unwrap(
      authorizedRequest<ApiEnvelope<ApiEmailPreferences>>('/users/me/email-preferences', {
        method: 'PATCH',
        body: JSON.stringify(data),
      })
    ),
  requestEmailVerification: () =>
    unwrap(
      authorizedRequest<ApiEnvelope<null>>('/auth/email-verification/request', {
        method: 'POST',
      })
    ),
  confirmEmailVerification: (code: string) =>
    unwrap(
      authorizedRequest<ApiEnvelope<null>>('/auth/email-verification/confirm', {
        method: 'POST',
        body: JSON.stringify({ code }),
      })
    ),
  logout: async (): Promise<void> => {
    await authorizedRequest<ApiEnvelope<ApiUser>>('/users/me');
    const refreshToken = await getSessionItem(REFRESH_TOKEN_KEY);
    await unwrap(
      authorizedRequest<ApiEnvelope<null>>('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      })
    );
    await clearSession();
  },
  listExpenses: async (): Promise<ApiExpense[]> => {
    const items: ApiExpense[] = [];
    let page = 1;
    let hasNext = true;
    while (hasNext) {
      const result = await query<{ items: ApiExpense[]; pagination: { hasNext: boolean } }>(
        `/expenses?page=${page}&limit=200`
      );
      items.push(...result.items);
      hasNext = result.pagination.hasNext;
      page += 1;
    }
    return items;
  },
  createExpense: (data: Omit<ApiExpense, 'id'> & { id?: string }) =>
    unwrap(
      authorizedRequest<ApiEnvelope<ApiExpense>>('/expenses', {
        method: 'POST',
        body: JSON.stringify(data),
      })
    ),
  updateExpense: (id: string, data: Partial<ApiExpense>) =>
    unwrap(
      authorizedRequest<ApiEnvelope<ApiExpense>>(`/expenses/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      })
    ),
  deleteExpense: (id: string) =>
    authorizedRequest<ApiEnvelope<unknown>>(`/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  togglePaid: (id: string) =>
    unwrap(
      authorizedRequest<ApiEnvelope<{ paid: boolean }>>(
        `/expenses/${encodeURIComponent(id)}/toggle-paid`,
        { method: 'PATCH' }
      )
    ),
  listCards: () => query<ApiCard[]>('/cards'),
  createCard: (data: Omit<ApiCard, 'isArchived'> & { isArchived?: boolean }) =>
    unwrap(
      authorizedRequest<ApiEnvelope<ApiCard>>('/cards', {
        method: 'POST',
        body: JSON.stringify(data),
      })
    ),
  updateCard: (id: string, data: Partial<ApiCard>) =>
    unwrap(
      authorizedRequest<ApiEnvelope<ApiCard>>(`/cards/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      })
    ),
  deleteCard: (id: string) =>
    authorizedRequest<ApiEnvelope<unknown>>(`/cards/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  exportBackup: () => query<{
    version: string;
    exportedAt: string;
    expenses: ApiExpense[];
    cards: ApiCard[];
  }>('/sync/export-backup'),
  importBackup: (data: {
    version: string;
    exportedAt?: string;
    expenses: ApiExpense[];
    cards: ApiCard[];
  }) =>
    unwrap(
      authorizedRequest<ApiEnvelope<unknown>>('/sync/import-backup', {
        method: 'POST',
        body: JSON.stringify(data),
      })
    ),
};
