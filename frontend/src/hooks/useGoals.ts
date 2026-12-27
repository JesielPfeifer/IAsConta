import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';
import { useUltima } from './useUltima';

export interface GoalMonth {
  id: string;
  goalId: string;
  month: string;
  amount: number;
}

export interface Goal {
  id: string;
  name: string;
  totalAmount: number;
  targetDate: string | null;
  savedAmount: number;
  months: GoalMonth[];
  createdAt: string;
}

export function useGoals() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);

  const ultima = useUltima();
  const refresh = useCallback(async (silent = false) => {
    const vale = ultima();
    if (!silent) setLoading(true);
    try {
      const data = await api('/api/goals');
      if (vale()) setGoals(Array.isArray(data) ? data : []);
    } finally {
      if (vale()) setLoading(false);
    }
  }, [ultima]);

  // Voltar pro app atualiza sem trocar a tela por "carregando": pode ter formulário aberto.
  useAutoRefresh(refresh, [], { onPoll: () => refresh(true) });

  const create = async (data: { name: string; totalAmount: number; targetDate?: string | null }) => {
    await api('/api/goals', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  const update = async (id: string, data: Partial<Goal>) => {
    await api(`/api/goals/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  const remove = async (id: string) => {
    await api(`/api/goals/${id}`, { method: 'DELETE' });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  const upsertMonth = async (goalId: string, month: string, amount: number) => {
    await api(`/api/goals/${goalId}/months`, {
      method: 'POST',
      body: JSON.stringify({ month, amount }),
    });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  return { goals, loading, create, update, remove, upsertMonth, refresh };
}
