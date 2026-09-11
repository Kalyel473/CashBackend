import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { api, ApiExpense, getApiToken } from '../api';

export interface Expense {
  id: string;
  description: string;
  amount: number;
  person: string;
  date: Date;
  tags: string[];
  paid: boolean;
}

interface ExpensesContextData {
  expenses: Expense[];
  addExpense: (expense: Omit<Expense, 'id'>) => Promise<void>;
  editExpense: (id: string, expense: Partial<Expense>) => Promise<void>;
  removeExpense: (id: string) => Promise<void>;
  togglePaid: (id: string) => Promise<void>;
  loading: boolean;
}

const ExpensesContext = createContext<ExpensesContextData>({} as ExpensesContextData);

const STORAGE_KEY = '@cashya:expenses';
const SYNC_KEY = '@cashya:last-synced-at';

interface ExpensesProviderProps {
  children: ReactNode;
}

export function ExpensesProvider({ children }: ExpensesProviderProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadExpenses();
  }, []);

  const toExpense = (expense: ApiExpense): Expense => ({
    ...expense,
    date: new Date(expense.date),
  });

  const cacheExpenses = async (newExpenses: Expense[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newExpenses));
    setExpenses(newExpenses);
  };

  const loadExpenses = async () => {
    let localExpenses: Expense[] = [];
    try {
      const expensesJSON = await AsyncStorage.getItem(STORAGE_KEY);
      if (expensesJSON) {
        const expensesParsed = JSON.parse(expensesJSON);
        localExpenses = expensesParsed.map((e: Expense) => ({
          ...e,
          date: new Date(e.date),
        }));
      }
      const token = await getApiToken();
      let remoteExpenses = (await api.listExpenses(token)).map(toExpense);
      const lastSyncedAt = await AsyncStorage.getItem(SYNC_KEY);
      const sync = await api.syncExpenses(token, lastSyncedAt);
      const remoteById = new Map(remoteExpenses.map((expense) => [expense.id, expense]));
      sync.pulled.createdOrUpdated.forEach((expense) => remoteById.set(expense.id, toExpense(expense)));
      sync.pulled.deletedIds.forEach((id) => remoteById.delete(id));
      remoteExpenses = Array.from(remoteById.values());
      await AsyncStorage.setItem(SYNC_KEY, sync.serverTime);

      if (remoteExpenses.length === 0 && localExpenses.length > 0) {
        for (const expense of localExpenses) {
          const created = await api.createExpense(token, {
            ...expense,
            date: expense.date.toISOString(),
          });
          remoteExpenses.push(toExpense(created));
        }
      }
      await cacheExpenses(remoteExpenses);
    } catch (error) {
      console.error('Error loading expenses from API:', error);
      setExpenses(localExpenses);
    } finally {
      setLoading(false);
    }
  };

  const addExpense = async (expense: Omit<Expense, 'id'>) => {
    try {
      const token = await getApiToken();
      const created = await api.createExpense(token, {
        ...expense,
        date: expense.date.toISOString(),
      });
      await cacheExpenses([...expenses, toExpense(created)]);
    } catch (error) {
      console.error('Error saving expense to API:', error);
      const newExpense: Expense = { ...expense, id: `${Date.now()}-${Math.random()}` };
      await cacheExpenses([...expenses, newExpense]);
    }
  };

  const editExpense = async (id: string, updatedExpense: Partial<Expense>) => {
    try {
      const token = await getApiToken();
      const current = expenses.find((expense) => expense.id === id);
      if (!current) return;
      const updated = await api.updateExpense(token, id, {
        ...current,
        ...updatedExpense,
        date: updatedExpense.date || current.date,
      });
      await cacheExpenses(expenses.map((expense) => expense.id === id ? toExpense(updated) : expense));
    } catch (error) {
      console.error('Error updating expense in API:', error);
      await cacheExpenses(expenses.map((expense) => expense.id === id ? { ...expense, ...updatedExpense } : expense));
    }
  };

  const removeExpense = async (id: string) => {
    try {
      const token = await getApiToken();
      await api.deleteExpense(token, id);
    } catch (error) {
      console.error('Error deleting expense from API:', error);
    }
    await cacheExpenses(expenses.filter((expense) => expense.id !== id));
  };

  const togglePaid = async (id: string) => {
    try {
      const token = await getApiToken();
      const updated = await api.togglePaid(token, id);
      await cacheExpenses(expenses.map((expense) => expense.id === id ? { ...expense, paid: updated.paid } : expense));
    } catch (error) {
      console.error('Error toggling expense in API:', error);
      await cacheExpenses(expenses.map((expense) => expense.id === id ? { ...expense, paid: !expense.paid } : expense));
    }
  };

  return (
    <ExpensesContext.Provider
      value={{
        expenses,
        addExpense,
        editExpense,
        removeExpense,
        togglePaid,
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