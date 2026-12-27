import { useCallback, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAutoRefresh } from './useAutoRefresh';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from './usePluggyAutoSync';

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
  /** Todas, pagas também: é o que o calendário mostra. */
  const [todas, setTodas] = useState<ContaAberta[]>([]);
  const [pronto, setPronto] = useState(false);
  const [erro, setErro] = useState(false);
  const busca = useRef(0);

  const carregar = useCallback(async () => {
    // Resposta atrasada não pode trazer de volta uma conta que acabou de ser paga.
    const esta = ++busca.current;
    try {
      const data = await api('/api/bills');
      if (esta !== busca.current) return;
      setErro(false);
      const limite = dayjs().add(1, 'month').endOf('month');
      const lista = Array.isArray(data) ? (data as ContaAberta[]) : [];
      setTodas(lista);
      setContas(
        lista
          .filter((b) => !b.isPaid && dayjs(b.dueDate).isBefore(limite))
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      );
    } catch {
      // Fica a última lista boa: "nada pra pagar" por falha de rede seria mentira.
      if (esta === busca.current) setErro(true);
    } finally {
      if (esta === busca.current) setPronto(true);
    }
  }, []);
  const autoSync = usePluggyAutoSync();
  useAutoRefresh(carregar, [], { pollMs: PLUGGY_POLL_MS, enabled: autoSync });

  const pagar = (id: string, paga = true) => api(`/api/bills/${id}`, { method: 'PUT', body: JSON.stringify({ isPaid: paga }) });
  const passar = (id: string, person: string) => api(`/api/bills/${id}`, { method: 'PUT', body: JSON.stringify({ person }) });

  return { contas, todas, pronto, erro, pagar, passar };
}
