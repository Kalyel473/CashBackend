import React, { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, LayoutAnimation, Platform } from 'react-native';
import { useAuth } from './AuthContext';
import { ApiExpense, api } from '../services/api';
import { StorageService } from '../services/storage';
import { Expense } from '../types';
import {
  dropFutureCopies,
  generateRecurringExpenses,
  registerSkippedMonths,
} from '../utils/recurring';

export { Expense };

interface ExpensesContextData {
  expenses: Expense[];
  addExpense: (expense: Omit<Expense, 'id'>) => Promise<void>;
  editExpense: (id: string, expense: Partial<Expense>) => Promise<void>;
  removeExpense: (id: string) => Promise<void>;
  removeExpenses: (ids: string[]) => Promise<void>;
  togglePaid: (id: string) => Promise<void>;
  reloadExpenses: () => Promise<void>;
  resetExpenses: (newExpenses: Expense[]) => Promise<void>;
  loading: boolean;
}

const ExpensesContext = createContext<ExpensesContextData>({} as ExpensesContextData);

interface ExpensesProviderProps {
  children: ReactNode;
}

const withRecurring = (list: Expense[]): Expense[] => {
  const generated = generateRecurringExpenses(list);
  return generated.length > 0 ? [...generated, ...list] : list;
};

const toExpense = (expense: ApiExpense): Expense => ({
  id: expense.id,
  description: expense.description,
  amount: expense.amount,
  person: expense.person,
  date: new Date(expense.date),
  tags: expense.tags,
  paid: expense.paid,
  source: expense.source,
  ...(expense.cardId ? { cardId: expense.cardId } : {}),
});

export function ExpensesProvider({ children }: ExpensesProviderProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const expensesRef = useRef<Expense[]>([]);
  const { isReady, user } = useAuth();

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      let data: Expense[];
      if (user) {
        const cached = await StorageService.getExpenses(user.id);
        const cachedExpenses = withRecurring(cached);
        expensesRef.current = cachedExpenses;
        setExpenses(cachedExpenses);
        const cachedById = new Map(cached.map((expense) => [expense.id, expense]));
        data = (await api.listExpenses()).map((expense) => {
          const remote = toExpense(expense);
          const local = cachedById.get(remote.id);
          return local
            ? {
                ...remote,
                recurring: local.recurring,
                recurringMonths: local.recurringMonths,
                recurringSourceId: local.recurringSourceId,
                skippedMonths: local.skippedMonths,
              }
            : remote;
        });
      } else {
        data = await StorageService.getExpenses();
      }
      const merged = withRecurring(data);
      if (user) {
        await StorageService.saveExpenses(merged, user.id);
      } else if (merged.length !== data.length) {
        await StorageService.saveExpenses(merged);
      }
      expensesRef.current = merged;
      setExpenses(merged);
    } catch (error) {
      console.error(user ? 'Error loading expenses from API:' : 'Error loading expenses:', error);
      if (user) {
        const cached = withRecurring(await StorageService.getExpenses(user.id));
        expensesRef.current = cached;
        setExpenses(cached);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isReady) void loadExpenses();
  }, [isReady, loadExpenses]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isReady) void loadExpenses();
    });
    return () => subscription.remove();
  }, [isReady, loadExpenses]);

  const saveAndSetExpenses = async (newExpenses: Expense[]) => {
    try {
      const finalList = withRecurring(newExpenses);
      expensesRef.current = finalList;
      if (Platform.OS !== 'web') {
        LayoutAnimation.configureNext({
          duration: 320,
          create: {
            type: LayoutAnimation.Types.easeInEaseOut,
            property: LayoutAnimation.Properties.opacity,
          },
          update: {
            type: LayoutAnimation.Types.spring,
            springDamping: 0.75,
          },
          delete: {
            type: LayoutAnimation.Types.easeInEaseOut,
            property: LayoutAnimation.Properties.opacity,
          },
        });
      }
      await StorageService.saveExpenses(finalList);
      setExpenses(finalList);
    } catch (error) {
      console.error('Error saving expenses:', error);
      throw error;
    }
  };

  const addExpense = async (expense: Omit<Expense, 'id'>) => {
    if (user) {
      try {
        const created = await api.createExpense({
          ...expense,
          date: expense.date.toISOString(),
        });
        const next = withRecurring([
          {
            ...toExpense(created),
            recurring: expense.recurring,
            recurringMonths: expense.recurringMonths,
            recurringSourceId: expense.recurringSourceId,
            skippedMonths: expense.skippedMonths,
          },
          ...expensesRef.current,
        ]);
        await StorageService.saveExpenses(next, user.id);
        expensesRef.current = next;
        setExpenses(next);
      } catch (error) {
        console.error('Error creating expense in API:', error);
        throw error;
      }
      return;
    }

    const newExpense: Expense = {
      ...expense,
      id: Date.now().toString() + Math.random().toString(36).substring(2, 9),
    };
    await saveAndSetExpenses([newExpense, ...expensesRef.current]);
  };

  const editExpense = async (id: string, updatedExpense: Partial<Expense>) => {
    const current = expensesRef.current;
    const target = current.find((e) => e.id === id);
    if (user) {
      if (!target) return;
      try {
        const { date, ...fields } = updatedExpense;
        const updated = await api.updateExpense(id, {
          ...fields,
          ...(date ? { date: date.toISOString() } : {}),
        });
        const next = withRecurring(
          current.map((expense) => (expense.id === id ? { ...target, ...updatedExpense, ...toExpense(updated) } : expense))
        );
        await StorageService.saveExpenses(next, user.id);
        expensesRef.current = next;
        setExpenses(next);
      } catch (error) {
        console.error('Error updating expense in API:', error);
        throw error;
      }
      return;
    }

    let next = current.map((e) => (e.id === id ? { ...e, ...updatedExpense } : e));
    if (target && !target.recurringSourceId) {
      next = dropFutureCopies(next, new Set([id]));
      if ('recurringMonths' in updatedExpense) {
        next = next.map((e) =>
          e.recurringSourceId === id ? { ...e, recurringMonths: updatedExpense.recurringMonths } : e
        );
      }
    }
    await saveAndSetExpenses(next);
  };

  const removeExpense = async (id: string) => {
    await removeExpenses([id]);
  };

  const removeExpenses = async (ids: string[]) => {
    const idSet = new Set(ids);
    const current = expensesRef.current;
    const removed = current.filter((e) => idSet.has(e.id));
    if (user) {
      try {
        await Promise.all(
          removed
            .filter((expense) => !expense.recurringSourceId)
            .map((expense) => api.deleteExpense(expense.id))
        );
        const remaining = current.filter((expense) => !idSet.has(expense.id));
        const next = withRecurring(registerSkippedMonths(remaining, removed));
        await StorageService.saveExpenses(next, user.id);
        expensesRef.current = next;
        setExpenses(next);
      } catch (error) {
        console.error('Error deleting expenses from API:', error);
        throw error;
      }
      return;
    }

    const remaining = current.filter((e) => !idSet.has(e.id));
    const cleaned = dropFutureCopies(remaining, idSet);
    await saveAndSetExpenses(registerSkippedMonths(cleaned, removed));
  };

  const togglePaid = async (id: string) => {
    if (user) {
      try {
        const updated = await api.togglePaid(id);
        const next = withRecurring(
          expensesRef.current.map((expense) =>
            expense.id === id ? { ...expense, paid: updated.paid } : expense
          )
        );
        await StorageService.saveExpenses(next, user.id);
        expensesRef.current = next;
        setExpenses(next);
      } catch (error) {
        console.error('Error toggling expense in API:', error);
        throw error;
      }
      return;
    }

    const newExpenses = expensesRef.current.map((e) =>
      e.id === id ? { ...e, paid: !e.paid } : e
    );
    await saveAndSetExpenses(newExpenses);
  };

  const reloadExpenses = async () => {
    await loadExpenses();
  };

  const resetExpenses = async (newExpenses: Expense[]) => {
    if (user) {
      try {
        await Promise.all(
          expensesRef.current
            .filter((expense) => !expense.recurringSourceId)
            .map((expense) => api.deleteExpense(expense.id))
        );
        const created = await Promise.all(
          newExpenses.map((expense) =>
            api.createExpense({ ...expense, date: expense.date.toISOString() })
          )
        );
        const next = withRecurring(
          created.map((expense, index) => ({
            ...toExpense(expense),
            recurring: newExpenses[index].recurring,
            recurringMonths: newExpenses[index].recurringMonths,
            recurringSourceId: newExpenses[index].recurringSourceId,
            skippedMonths: newExpenses[index].skippedMonths,
          }))
        );
        await StorageService.saveExpenses(next, user.id);
        expensesRef.current = next;
        setExpenses(next);
      } catch (error) {
        console.error('Error resetting expenses in API:', error);
        throw error;
      }
      return;
    }
    await saveAndSetExpenses(newExpenses);
  };

  return (
    <ExpensesContext.Provider
      value={{
        expenses,
        addExpense,
        editExpense,
        removeExpense,
        removeExpenses,
        togglePaid,
        reloadExpenses,
        resetExpenses,
        loading,
      }}
    >
      {children}
    </ExpensesContext.Provider>
  );
}

export function useExpenses() {
  const context = useContext(ExpensesContext);
  if (!context) {
    throw new Error('useExpenses must be used within an ExpensesProvider');
  }
  return context;
}