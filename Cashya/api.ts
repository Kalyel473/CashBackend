import { Platform } from 'react-native';

export interface ApiExpense {
  id: string;
  description: string;
  amount: number;
  person: string;
  date: string | Date;
  tags: string[];
  paid: boolean;
  source?: 'manual' | 'notification' | 'import';
  category_id?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

interface ApiEnvelope<T> {
  success: true;
  data: T;
  message?: string;
}

interface ExpenseListData {
  items: ApiExpense[];
  pagination: { page: number; limit: number; total: number };
}

export interface SyncResponse {
  serverTime: string;
  pulled: { createdOrUpdated: ApiExpense[]; deletedIds: string[] };
}

export interface ApiStatistics {
  summary: { total: number; paid: number; pending: number; count: number; average: number };
  by_person: Array<{ name: string; total: number; pending: number; count: number }>;
  by_tag: Array<{ name: string; total: number; pending: number; count: number }>;
  by_month: Array<{ month: string; total: number }>;
}

export interface ApiCategory {
  id: string;
  user_id: string;
  name: string;
  color: string | null;
}

export interface ApiBudget {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  month: string;
  category_id: string | null;
  spent: number;
  created_at: string;
}

interface AuthResponse {
  data: { token: string };
}

export interface SpendingAnalysis {
  status: 'ok' | 'insufficient_data';
  message: string;
  insights: string[];
  metrics: {
    total: number;
    count: number;
    average: number;
    median?: number;
    paid: number;
    pending: number;
    payment_rate?: number;
  };
  top_categories: Array<{ name: string; total: number; share: number }>;
  top_people: Array<{ name: string; total: number; count: number; pending: number }>;
  monthly_totals: Array<{ month: string; total: number }>;
  alerts: Array<{ type: string; description: string; amount: number; message: string }>;
}

export interface SpendingPrediction {
  status: 'ok' | 'insufficient_data';
  monthly_average: number;
  next_month_prediction: number;
  confidence: number;
  trend: 'increasing' | 'decreasing' | 'stable' | 'unknown';
  trend_delta?: number;
  months_used?: number;
  history: Array<{ month: string; total: number }>;
  method?: string;
}

export interface SavingsRecommendations {
  status: 'ok' | 'insufficient_data';
  recommendations: Array<{
    category: string;
    spent: number;
    suggested_reduction: number;
    estimated_monthly_saving: number;
    priority: 'high' | 'medium';
    message: string;
  }>;
  potential_monthly_saving: number;
  based_on_categories?: number;
}

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const DEFAULT_API_URL = Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';
export const API_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL;

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401 && token) {
      const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
      await AsyncStorage.removeItem('@cashya:api-token');
    }
    let message = `API request failed with status ${response.status}`;
    try {
      const body = await response.json();
      message = body.error?.message || body.detail || message;
    } catch {
      // Keep the status-based message when the response has no JSON body.
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

function randomSecret(length = 32): string {
  return Array.from({ length }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

async function getOrCreateDeviceCredentials(): Promise<{ email: string; password: string }> {
  const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
  let deviceId = await AsyncStorage.getItem('@cashya:device-id');
  let password = await AsyncStorage.getItem('@cashya:device-password');

  if (!deviceId) {
    deviceId = randomSecret(20);
    await AsyncStorage.setItem('@cashya:device-id', deviceId);
  }
  if (!password) {
    password = randomSecret();
    await AsyncStorage.setItem('@cashya:device-password', password);
  }

  return { email: `device-${deviceId}@cashya.local`, password };
}

export async function getApiToken(): Promise<string> {
  const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
  const storedToken = await AsyncStorage.getItem('@cashya:api-token');
  if (storedToken) {
    return storedToken;
  }

  const credentials = await getOrCreateDeviceCredentials();
  const registerBody = JSON.stringify({ ...credentials, name: 'Cashya user' });
  let auth: AuthResponse;

  try {
    auth = await request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: registerBody,
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) {
      throw error;
    }
    auth = await request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  }

  await AsyncStorage.setItem('@cashya:api-token', auth.data.token);
  return auth.data.token;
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
    ...(expense.category_id !== undefined ? { category_id: expense.category_id } : {}),
  };
}

export const api = {
  listExpenses: async (token: string) => (await request<ApiEnvelope<ExpenseListData>>('/expenses', {}, token)).data.items,
  createExpense: (token: string, expense: Omit<ApiExpense, 'id'>) =>
    request<ApiEnvelope<ApiExpense>>('/expenses', { method: 'POST', body: JSON.stringify(expensePayload(expense)) }, token).then((response) => response.data),
  updateExpense: (token: string, id: string, expense: ApiExpense) =>
    request<ApiEnvelope<ApiExpense>>(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(expensePayload(expense)) }, token).then((response) => response.data),
  deleteExpense: (token: string, id: string) =>
    request<ApiEnvelope<null>>(`/expenses/${id}`, { method: 'DELETE' }, token),
  togglePaid: async (token: string, id: string) =>
    (await request<ApiEnvelope<{ id: string; paid: boolean; updatedAt: string }>>(`/expenses/${id}/toggle-paid`, { method: 'PATCH' }, token)).data,
  syncExpenses: async (token: string, lastSyncedAt: string | null) =>
    (await request<ApiEnvelope<SyncResponse>>('/sync', {
      method: 'POST',
      body: JSON.stringify({ lastSyncedAt, created: [], updated: [], deletedIds: [] }),
    }, token)).data,
  analyzeSpending: (token: string) => request<SpendingAnalysis>('/ai/analysis', {}, token),
  predictSpending: (token: string) => request<SpendingPrediction>('/ai/prediction', {}, token),
  getSavingsRecommendations: (token: string) =>
    request<SavingsRecommendations>('/ai/recommendations', {}, token),
  getStatistics: (token: string) => request<ApiStatistics>('/statistics', {}, token),
  listCategories: (token: string) => request<ApiCategory[]>('/categories', {}, token),
  createCategory: (token: string, data: { name: string; color?: string | null }) =>
    request<ApiCategory>('/categories', { method: 'POST', body: JSON.stringify(data) }, token),
  deleteCategory: (token: string, id: string) =>
    request<void>(`/categories/${id}`, { method: 'DELETE' }, token),
  listBudgets: (token: string) => request<ApiBudget[]>('/budgets', {}, token),
  createBudget: (token: string, data: { name: string; amount: number; month: string; category_id?: string | null }) =>
    request<ApiBudget>('/budgets', { method: 'POST', body: JSON.stringify(data) }, token),
  updateBudget: (token: string, id: string, data: Partial<Pick<ApiBudget, 'name' | 'amount' | 'month' | 'category_id'>>) =>
    request<ApiBudget>(`/budgets/${id}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  deleteBudget: (token: string, id: string) =>
    request<void>(`/budgets/${id}`, { method: 'DELETE' }, token),
};
