import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';
import { useUltima } from './useUltima';

export interface Investment {
  id: string;
  type: 'RESERVA' | 'RENDA_FIXA' | 'RENDA_VARIAVEL';
  amount: number;
  month: string;
  date: string | null;
  createdAt: string;
}

export interface ByType {
  RESERVA: number;
  RENDA_FIXA: number;
  RENDA_VARIAVEL: number;
  total: number;
}

export interface MonthRow {
  month: string;
  RESERVA: number;
  RENDA_FIXA: number;
  RENDA_VARIAVEL: number;
  total: number;
}

export interface InvestmentsData {
  investments: Investment[];
  byType: ByType;
  byMonth: MonthRow[];
}

export function useInvestments(month?: string) {
  const [data, setData] = useState<InvestmentsData>({
    investments: [],
    byType: { RESERVA: 0, RENDA_FIXA: 0, RENDA_VARIAVEL: 0, total: 0 },
    byMonth: [],
  });
  const [loading, setLoading] = useState(true);

  const ultima = useUltima();
  const refresh = useCallback(async (silent = false) => {
    const vale = ultima();
    if (!silent) setLoading(true);
    try {
      const params = month ? `?month=${encodeURIComponent(month)}` : '';
      const result = await api(`/api/investments${params}`);
      if (vale()) setData({
        investments: result.investments || [],
        byType: result.byType || { RESERVA: 0, RENDA_FIXA: 0, RENDA_VARIAVEL: 0, total: 0 },
        byMonth: result.byMonth || [],
      });
    } finally {
      if (vale()) setLoading(false);
    }
  }, [month, ultima]);

  useAutoRefresh(refresh, [month], { onPoll: () => refresh(true) });

  const create = async (invData: { type: string; amount: number; month: string; date?: string }) => {
    await api('/api/investments', {
      method: 'POST',
      body: JSON.stringify(invData),
    });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  const update = async (id: string, invData: Partial<Investment>) => {
    await api(`/api/investments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(invData),
    });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  const remove = async (id: string) => {
    await api(`/api/investments/${id}`, { method: 'DELETE' });
    // Já salvou: se só a lista falhar, não pode parecer que não entrou.
    await refresh().catch(() => {});
  };

  return { ...data, loading, create, update, remove, refresh };
}
