import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

/** Recados entre os dois. Só existem quando os dois logins estão ligados. */
export interface Recado {
  id: string;
  texto: string;
  createdAt: string;
  meu: boolean;
}

interface Recados {
  /** false quando a pessoa ainda usa o app sozinha. */
  juntos: boolean;
  recados: Recado[];
  /** Tem recado da outra pessoa que ainda não apareceu nesta tela. */
  temNovo: boolean;
  /** Manda e devolve true quando virou lançamento em vez de recado. */
  mandar: (texto: string) => Promise<{ created: boolean; reply?: string }>;
  apagar: (id: string) => Promise<void>;
}

const VISTO = 'iasconta.recados.visto';
const POLL_MS = 15_000;

function lerVisto(): string {
  try { return localStorage.getItem(VISTO) || ''; } catch { return ''; }
}

const Contexto = createContext<Recados>({ juntos: false, recados: [], temNovo: false, mandar: async () => ({ created: false }), apagar: async () => {} });

export function RecadosProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const juntos = Boolean(user?.casal && user.casal.papel !== 'sozinho');
  const [recados, setRecados] = useState<Recado[]>([]);
  const [visto, setVisto] = useState(lerVisto);
  const busca = useRef(0);

  const carregar = useCallback(async () => {
    // Resposta atrasada não pode trazer de volta um recado apagado.
    const esta = ++busca.current;
    if (!juntos) {
      setRecados([]);
      return;
    }
    try {
      const lista = await api('/api/recados');
      if (esta === busca.current) setRecados(lista);
    } catch { /* tenta de novo na próxima volta */ }
  }, [juntos]);
  useAutoRefresh(carregar, [juntos], { pollMs: POLL_MS, enabled: juntos });

  const ultimo = [...recados].reverse().find((r) => !r.meu)?.createdAt || '';
  const lendo = pathname === '/conversa';
  useEffect(() => {
    if (!lendo || !ultimo || ultimo <= visto) return;
    setVisto(ultimo);
    try { localStorage.setItem(VISTO, ultimo); } catch { /* navegador sem armazenamento */ }
  }, [lendo, ultimo, visto]);

  const mandar = useCallback((texto: string) => api('/api/recados', { method: 'POST', body: JSON.stringify({ texto }) }), []);
  const apagar = useCallback(async (id: string) => { await api(`/api/recados/${id}`, { method: 'DELETE' }); }, []);

  const valor = useMemo(
    () => ({ juntos, recados, temNovo: !lendo && ultimo > visto, mandar, apagar }),
    [juntos, recados, lendo, ultimo, visto, mandar, apagar]
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const useRecados = () => useContext(Contexto);
