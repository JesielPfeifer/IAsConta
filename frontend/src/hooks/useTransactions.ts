import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';
import { useAtualizacao } from './useAtualizacao';
import { useUltima } from './useUltima';

export interface Transaction {
  id: string;
  amount: number;
  description: string;
  type: 'EXPENSE' | 'INCOME';
  categoryId?: string | null;
  category?: { id: string; name: string };
  categoryName?: string;
  person?: string;
  date: string;
  createdAt?: string;
  isShared: boolean;
  source?: string;
  paymentMethod?: string | null;
  totalInstallments?: number;
  currentInstallment?: number;
  isFixed?: boolean;
  isCreditCard?: boolean;
  billId?: string | null;
  referenceMonth?: string | null;
  // Decisão explícita do usuário sobre entrar nos totais (null = automático).
  countsInTotals?: boolean | null;
  // Resolvido pela API: a transação está somando nos totais do dashboard.
  isCounted?: boolean;
  countingReason?: string;
}

interface Filters {
  month?: string;
  categoryId?: string;
  person?: string;
  type?: string;
  paymentMethod?: string;
}

function normalize(tx: any): Transaction {
  return {
    ...tx,
    categoryName: tx.category?.name || undefined,
  };
}

export function useTransactions(filters: Filters = {}) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (filters.month) params.set('month', filters.month);
    if (filters.categoryId) params.set('categoryId', filters.categoryId);
    if (filters.person) params.set('person', filters.person);
    if (filters.type) params.set('type', filters.type);
    if (filters.paymentMethod) params.set('paymentMethod', filters.paymentMethod);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }, [filters.month, filters.categoryId, filters.person, filters.type, filters.paymentMethod]);

  const ultima = useUltima();
  const refresh = useCallback(async (silent = false) => {
    const vale = ultima();
    if (!silent) setLoading(true);
    try {
      const data = await api(`/api/transactions${buildQuery()}`);
      if (!vale()) return;
      const list = Array.isArray(data) ? data : data.transactions || [];
      setTransactions(list.map(normalize));
    } finally {
      if (vale()) setLoading(false);
    }
  }, [buildQuery, ultima]);

  // Atualização silenciosa quando os dados podem mudar sem esta tela saber: banco
  // sincronizando sozinho ou a outra pessoa anotando. Só com a aba visível.
  const atualizacao = useAtualizacao();
  useAutoRefresh(refresh, [buildQuery], {
    ...atualizacao,
    onPoll: () => refresh(true),
  });

  // Já salvou: se só a lista falhar, não pode parecer que o gasto não entrou.
  const atualizarLista = (silent = false) => refresh(silent).catch(() => {});

  const create = async (txData: Omit<Transaction, 'id' | 'categoryName'>) => {
    await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(txData),
    });
    await atualizarLista();
  };

  const update = async (id: string, txData: Partial<Transaction>) => {
    await api(`/api/transactions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(txData),
    });
    await atualizarLista();
  };

  const remove = async (id: string) => {
    await api(`/api/transactions/${id}`, { method: 'DELETE' });
    await atualizarLista();
  };

  // Liga/desliga a transação nos totais do dashboard (null = regra automática).
  const setCounted = async (id: string, counts: boolean | null) => {
    await api(`/api/transactions/${id}/counting`, {
      method: 'POST',
      body: JSON.stringify({ counts }),
    });
    await atualizarLista(true);
  };

  return { transactions, loading, create, update, remove, refresh, setCounted };
}
