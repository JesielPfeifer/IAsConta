import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';
import { useUltima } from './useUltima';

export interface MonthData {
  month: string;
  income: number;
  expense: number;
  balance: number;
}

export interface AnnualData {
  months: MonthData[];
  totals: {
    income: number;
    expense: number;
    balance: number;
  };
  avgPerMonth: {
    income: number;
    expense: number;
  };
}

export function useAnnual(year?: number) {
  const [data, setData] = useState<AnnualData | null>(null);
  const [loading, setLoading] = useState(true);

  const ultima = useUltima();
  const refresh = useCallback(async (silent = false) => {
    const vale = ultima();
    if (!silent) setLoading(true);
    try {
      const params = year ? `?year=${year}` : '';
      const result = await api(`/api/annual${params}`);
      if (vale()) setData(result);
    } catch (err) {
      console.error('Failed to fetch annual data:', err);
      if (vale()) setData(null);
    } finally {
      if (vale()) setLoading(false);
    }
  }, [year, ultima]);

  useAutoRefresh(refresh, [year], { onPoll: () => refresh(true) });

  return { data, loading, refresh };
}
