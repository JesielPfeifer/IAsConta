import { useCallback, useEffect, useRef, useState } from 'react';
import { api, DATA_CHANGED_EVENT, TENTAR_EVENT } from '../api/client';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from './usePluggyAutoSync';

export interface ContaNoBanco { id: string; name?: string; number?: string; balance: number }
export interface Banco { itemId: string; bank: string; total: number; accounts: ContaNoBanco[] }

/** Saldo de hoje nos bancos conectados. Se a busca falhar, fica o último saldo bom e `erro` avisa. */
export function useSaldo() {
  const [bancos, setBancos] = useState<Banco[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  const busca = useRef(0);

  const buscar = useCallback(async () => {
    const esta = ++busca.current;
    try {
      const d = await api<{ banks?: Banco[]; total?: number }>('/api/pluggy/accounts');
      if (esta !== busca.current) return;
      setBancos(Array.isArray(d?.banks) ? d.banks : []);
      setTotal(d?.total ?? 0);
      setErro(false);
    } catch {
      if (esta === busca.current) setErro(true);
    } finally {
      if (esta === busca.current) setCarregando(false);
    }
  }, []);

  // O saldo vem da Pluggy a cada busca: só repete quando mexem no banco ou com a atualização automática ligada.
  const autoSync = usePluggyAutoSync();
  useEffect(() => {
    buscar();
    const aoMudar = (e: Event) => {
      if (String((e as CustomEvent).detail?.path || '').startsWith('/api/pluggy/items')) buscar();
    };
    window.addEventListener(DATA_CHANGED_EVENT, aoMudar);
    window.addEventListener(TENTAR_EVENT, buscar);
    return () => {
      busca.current++;
      window.removeEventListener(DATA_CHANGED_EVENT, aoMudar);
      window.removeEventListener(TENTAR_EVENT, buscar);
    };
  }, [buscar]);
  useEffect(() => {
    if (!autoSync) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') buscar(); }, PLUGGY_POLL_MS);
    return () => window.clearInterval(t);
  }, [autoSync, buscar]);

  return { bancos, total, carregando, erro, buscar };
}
