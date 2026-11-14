import React, { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { ApiCard, api } from '../services/api';
import { StorageService } from '../services/storage';
import { CreditCard } from '../types';

export { CreditCard };

export const DEFAULT_CARDS: CreditCard[] = [
  {
    id: 'card-1',
    holderName: 'MAIN WALLET',
    brand: 'visa',
    type: 'Debit',
    lastDigits: '1234',
    expiryDate: '12/28',
    limit: 3000,
    colorAccent: '#9B1D20',
  },
  {
    id: 'card-2',
    holderName: 'CREDIT CARD',
    brand: 'mastercard',
    type: 'Credit',
    lastDigits: '5678',
    expiryDate: '09/29',
    limit: 5000,
    colorAccent: '#ff9f0a',
  },
];

interface CardsContextData {
  cards: CreditCard[];
  activeCardIndex: number;
  setActiveCardIndex: (index: number) => void;
  activeCard: CreditCard | null;
  addCard: (card: Omit<CreditCard, 'id'>) => Promise<void>;
  updateCard: (id: string, card: Partial<CreditCard>) => Promise<void>;
  removeCard: (id: string) => Promise<void>;
  reloadCards: () => Promise<void>;
  resetCards: (newCards: CreditCard[]) => Promise<void>;
  loading: boolean;
}

const CardsContext = createContext<CardsContextData>({} as CardsContextData);

const toCreditCard = (card: ApiCard): CreditCard => ({
  id: card.id,
  holderName: card.holderName,
  brand: card.brand,
  type: card.type,
  lastDigits: card.lastDigits,
  expiryDate: card.expiryDate,
  limit: card.limit,
  colorAccent: card.colorAccent,
});

export function CardsProvider({ children }: { children: ReactNode }) {
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const { isReady, user } = useAuth();

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      if (user) setCards(await StorageService.getCards(user.id));
      const data = user
        ? (await api.listCards()).map(toCreditCard)
        : await StorageService.getCards();
      if (user) await StorageService.saveCards(data, user.id);
      setCards(data);
    } catch (error) {
      console.error(user ? 'Error loading cards from API:' : 'Error loading cards:', error);
      if (user) setCards(await StorageService.getCards(user.id));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isReady) void loadCards();
  }, [isReady, loadCards]);

  const saveAndSetCards = async (newCards: CreditCard[]) => {
    try {
      await StorageService.saveCards(newCards);
      setCards(newCards);
    } catch (error) {
      console.error('Error saving cards:', error);
      throw error;
    }
  };

  const addCard = async (card: Omit<CreditCard, 'id'>) => {
    if (user) {
      try {
        const created = await api.createCard({
          ...card,
          type: card.type === 'Debit' || card.type === 'Débito' ? 'Debit' : 'Credit',
          colorAccent: card.colorAccent || '#9B1D20',
        });
        const next = [...cards, toCreditCard(created)];
        await StorageService.saveCards(next, user.id);
        setCards(next);
      } catch (error) {
        console.error('Error creating card in API:', error);
        throw error;
      }
      return;
    }

    const newCard: CreditCard = {
      ...card,
      id: Date.now().toString() + Math.random().toString(36).substring(2, 7),
    };
    const newCards = [...cards, newCard];
    await saveAndSetCards(newCards);
  };

  const updateCard = async (id: string, updated: Partial<CreditCard>) => {
    if (user) {
      try {
        const updatedCard = await api.updateCard(id, {
          ...updated,
          ...(updated.type !== undefined
            ? { type: updated.type === 'Debit' || updated.type === 'Débito' ? 'Debit' : 'Credit' }
            : {}),
        });
        const next = cards.map((card) => (card.id === id ? toCreditCard(updatedCard) : card));
        await StorageService.saveCards(next, user.id);
        setCards(next);
      } catch (error) {
        console.error('Error updating card in API:', error);
        throw error;
      }
      return;
    }

    const newCards = cards.map((c) => (c.id === id ? { ...c, ...updated } : c));
    await saveAndSetCards(newCards);
  };

  const removeCard = async (id: string) => {
    if (user) {
      try {
        await api.deleteCard(id);
        const newCards = cards.filter((card) => card.id !== id);
        await StorageService.saveCards(newCards, user.id);
        setCards(newCards);
        if (activeCardIndex >= newCards.length) {
          setActiveCardIndex(Math.max(0, newCards.length - 1));
        }
      } catch (error) {
        console.error('Error deleting card from API:', error);
        throw error;
      }
      return;
    }

    const newCards = cards.filter((c) => c.id !== id);
    await saveAndSetCards(newCards);
    if (activeCardIndex >= newCards.length) {
      setActiveCardIndex(Math.max(0, newCards.length - 1));
    }
  };

  const reloadCards = async () => {
    await loadCards();
  };

  const resetCards = async (newCards: CreditCard[]) => {
    if (user) {
      try {
        await Promise.all(cards.map((card) => api.deleteCard(card.id)));
        const created = await Promise.all(
          newCards.map(({ id: _id, ...card }) =>
            api.createCard({
              ...card,
              type: card.type === 'Debit' || card.type === 'Débito' ? 'Debit' : 'Credit',
              colorAccent: card.colorAccent || '#9B1D20',
            })
          )
        );
        const next = created.map(toCreditCard);
        await StorageService.saveCards(next, user.id);
        setCards(next);
        setActiveCardIndex(0);
      } catch (error) {
        console.error('Error resetting cards in API:', error);
        throw error;
      }
      return;
    }
    await saveAndSetCards(newCards);
    setActiveCardIndex(0);
  };

  const activeCard = cards[activeCardIndex] || cards[0] || null;

  return (
    <CardsContext.Provider
      value={{
        cards,
        activeCardIndex,
        setActiveCardIndex,
        activeCard,
        addCard,
        updateCard,
        removeCard,
        reloadCards,
        resetCards,
        loading,
      }}
    >
      {children}
    </CardsContext.Provider>
  );
}

export function useCards() {
  const context = useContext(CardsContext);
  if (!context) {
    throw new Error('useCards must be used within a CardsProvider');
  }
  return context;
}
