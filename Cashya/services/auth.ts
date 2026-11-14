import { ApiError, api, clearSession } from './api';
import { LocalDatabase } from './localDatabase';

const USER_KEY = '@cashya:api-user';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailReportsEnabled: boolean;
  createdAt: string;
}

export interface AuthResult<T = undefined> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface ResetPasswordPayload {
  email: string;
  code: string;
  newPassword: string;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

function toAuthUser(user: {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailReportsEnabled: boolean;
  createdAt: string;
}): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    emailNotificationsEnabled: user.emailNotificationsEnabled,
    emailReportsEnabled: user.emailReportsEnabled,
    createdAt: user.createdAt,
  };
}

async function saveUser(user: AuthUser): Promise<void> {
  await LocalDatabase.setItem(USER_KEY, JSON.stringify(user));
}

async function readUser(): Promise<AuthUser | null> {
  const raw = await LocalDatabase.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch (error) {
    console.error('Error reading cached account:', error);
    await LocalDatabase.removeItem(USER_KEY);
    return null;
  }
}

function failure(error: unknown, fallback: string): AuthResult<never> {
  console.error(fallback, error);
  return {
    success: false,
    message: error instanceof ApiError ? error.message : 'Unable to reach Cashya. Check your connection and try again.',
  };
}

export const AuthService = {
  async getAccountSummary(): Promise<{ count: number; firstEmail: string | null }> {
    const user = await readUser();
    return { count: user ? 1 : 0, firstEmail: user?.email ?? null };
  },

  getFirstUser: readUser,

  async register(payload: RegisterPayload): Promise<AuthResult<AuthUser>> {
    try {
      const auth = await api.register({
        ...payload,
        email: normalizeEmail(payload.email),
        name: payload.name.trim(),
      });
      const user = toAuthUser(auth.user);
      await saveUser(user);
      return { success: true, data: user };
    } catch (error) {
      return failure(error, 'Could not create account:');
    }
  },

  async login(payload: LoginPayload): Promise<AuthResult<AuthUser>> {
    try {
      const auth = await api.login({
        ...payload,
        email: normalizeEmail(payload.email),
      });
      const user = toAuthUser(auth.user);
      await saveUser(user);
      return { success: true, data: user };
    } catch (error) {
      return failure(error, 'Could not log in:');
    }
  },

  async logout(): Promise<AuthResult> {
    try {
      await api.logout();
      await LocalDatabase.removeItem(USER_KEY);
      return { success: true };
    } catch (error) {
      await clearSession();
      await LocalDatabase.removeItem(USER_KEY);
      return failure(error, 'Could not revoke the server session:');
    }
  },

  async removeAccounts(): Promise<AuthResult> {
    return this.logout();
  },

  async requestPasswordReset(email: string): Promise<AuthResult> {
    try {
      await api.requestPasswordReset(normalizeEmail(email));
      return { success: true };
    } catch (error) {
      return failure(error, 'Could not request a password reset:');
    }
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<AuthResult> {
    try {
      await api.resetPassword({ ...payload, email: normalizeEmail(payload.email) });
      return { success: true };
    } catch (error) {
      return failure(error, 'Could not reset the password:');
    }
  },
};
