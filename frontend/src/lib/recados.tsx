import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useUltima } from '../hooks/useUltima';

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
  /** Até quando a pessoa já leu. */
  visto: string;
  /** Manda e devolve true quando virou lançamento em vez de recado. */
  mandar: (texto: string) => Promise<{ created: boolean; reply?: string }>;
  apagar: (id: string) => Promise<void>;
}

/** Cada login, com cada par, tem a sua marca: no mesmo aparelho pode entrar mais de uma pessoa. */
const chaveDoVisto = (par: string) => `iasconta.recados.visto.${par}`;
const POLL_MS = 15_000;

function lerVisto(par: string): string {
  try { return localStorage.getItem(chaveDoVisto(par)) || ''; } catch { return ''; }
}

const Contexto = createContext<Recados>({ juntos: false, recados: [], temNovo: false, visto: '', mandar: async () => ({ created: false }), apagar: async () => {} });

export function RecadosProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const juntos = Boolean(user?.casal && user.casal.papel !== 'sozinho');
  const par = juntos ? `${user?.id}.${user?.casal?.outro}` : '';
  const [recados, setRecados] = useState<Recado[]>([]);
  const [visto, setVisto] = useState(() => lerVisto(par));
  const ultima = useUltima();

  const carregar = useCallback(async () => {
    // Resposta atrasada não pode trazer de volta um recado apagado, nem a conversa de outro par.
    const vale = ultima();
    if (!par) return;
    try {
      const lista = await api('/api/recados');
      if (vale()) setRecados(lista);
    } catch { /* tenta de novo na próxima volta */ }
  }, [par, ultima]);

  const parAntes = useRef(par);
  useEffect(() => {
    if (parAntes.current === par) return;
    parAntes.current = par;
    setRecados([]);
    setVisto(lerVisto(par));
  }, [par]);
  useAutoRefresh(carregar, [par], { pollMs: POLL_MS, enabled: juntos });

  // Só conta como lido com a tela na frente da pessoa.
  const [naFrente, setNaFrente] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const aoMudar = () => setNaFrente(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', aoMudar);
    return () => document.removeEventListener('visibilitychange', aoMudar);
  }, []);

  const ultimo = [...recados].reverse().find((r) => !r.meu)?.createdAt || '';
  const lendo = naFrente && pathname === '/conversa';
  useEffect(() => {
    if (!lendo || !ultimo || ultimo <= visto) return;
    setVisto(ultimo);
    try { localStorage.setItem(chaveDoVisto(par), ultimo); } catch { /* navegador sem armazenamento */ }
  }, [lendo, ultimo, visto, par]);

  const mandar = useCallback((texto: string) => api('/api/recados', { method: 'POST', body: JSON.stringify({ texto }) }), []);
  const apagar = useCallback(async (id: string) => { await api(`/api/recados/${id}`, { method: 'DELETE' }); }, []);

  const valor = useMemo(
    () => ({ juntos, recados, temNovo: !lendo && ultimo > visto, visto, mandar, apagar }),
    [juntos, recados, lendo, ultimo, visto, mandar, apagar]
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const useRecados = () => useContext(Contexto);
