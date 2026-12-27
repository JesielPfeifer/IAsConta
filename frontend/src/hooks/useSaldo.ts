import { useEffect, useState } from 'react';
import { api } from '../api/client';

export interface ContaNoBanco { id: string; name?: string; number?: string; balance: number }
export interface Banco { itemId: string; bank: string; total: number; accounts: ContaNoBanco[] }

/** Saldo de hoje nos bancos conectados. Sem banco, ou com a Pluggy fora do ar, a lista vem vazia. */
export function useSaldo() {
  const [bancos, setBancos] = useState<Banco[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    let vivo = true;
    api<{ banks?: Banco[]; total?: number }>('/api/pluggy/accounts')
      .then((d) => {
        if (!vivo) return;
        setBancos(Array.isArray(d?.banks) ? d.banks : []);
        setTotal(d?.total ?? 0);
      })
      .catch(() => { /* sem banco conectado ou Pluggy indisponível */ })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, []);
  return { bancos, total, carregando };
}
