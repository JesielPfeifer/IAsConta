import { useCallback, useState } from 'react';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';

export interface ContaAberta {
  id: string;
  name: string;
  amount: number;
  dueDate: string;
  isPaid: boolean;
  person: string | null;
}

/** Contas que ainda faltam pagar: as atrasadas e as que vencem até o fim do mês que vem. */
export function useCombinado() {
  const [contas, setContas] = useState<ContaAberta[]>([]);
  const [pronto, setPronto] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const data = await api('/api/bills');
      const limite = dayjs().add(1, 'month').endOf('month');
      setContas(
        (Array.isArray(data) ? (data as ContaAberta[]) : [])
          .filter((b) => !b.isPaid && dayjs(b.dueDate).isBefore(limite))
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      );
    } catch {
      setContas([]);
    } finally {
      setPronto(true);
    }
  }, []);
  useAutoRefresh(carregar, []);

  const pagar = (id: string) => api(`/api/bills/${id}`, { method: 'PUT', body: JSON.stringify({ isPaid: true }) });
  const passar = (id: string, person: string) => api(`/api/bills/${id}`, { method: 'PUT', body: JSON.stringify({ person }) });

  return { contas, pronto, pagar, passar };
}
