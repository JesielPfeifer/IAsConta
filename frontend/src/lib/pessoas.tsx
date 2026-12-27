import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, DATA_CHANGED_EVENT } from '../api/client';
import { useAuth } from '../hooks/useAuth';

/**
 * Quem é quem no casal. O banco guarda a pessoa como HUSBAND, WIFE ou COUPLE;
 * na tela aparecem os nomes que vocês puseram em Configuração.
 */
export type Pessoa = 'HUSBAND' | 'WIFE' | 'COUPLE';

interface Nomes {
  HUSBAND: string;
  WIFE: string;
  /** Pessoa de quem está usando o app. */
  eu: 'HUSBAND' | 'WIFE';
  /** false enquanto não se sabe quem está usando: nada pode ser passado de um pro outro. */
  certo: boolean;
}

const primeiro = (s?: string | null) => (s || '').trim().split(/\s+/)[0] || '';
const igual = (a: string, b: string) =>
  a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;

function resolver(settings: { husbandName?: string; wifeName?: string } | null, userName?: string, person?: string | null): Nomes {
  const eu = primeiro(userName);
  const h = primeiro(settings?.husbandName);
  const w = primeiro(settings?.wifeName);
  // Quem veio pelo convite disse quem é; nos outros, descobre pelo nome.
  const souEla = person === 'WIFE' || (person !== 'HUSBAND' && Boolean(w && eu && igual(w, eu) && !igual(h, eu)));
  return {
    HUSBAND: h || (souEla ? 'Teu par' : eu || 'Tu'),
    WIFE: w || (souEla ? eu : 'Teu par'),
    eu: souEla ? 'WIFE' : 'HUSBAND',
    certo: settings !== null,
  };
}

const Contexto = createContext<Nomes>({ HUSBAND: 'Tu', WIFE: 'Teu par', eu: 'HUSBAND', certo: false });

export function PessoasProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<{ husbandName?: string; wifeName?: string } | null>(null);
  const [pronto, setPronto] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setSettings(await api('/api/settings'));
    } catch {
      // Sem os nomes o app segue com "Tu" e "Teu par".
    } finally {
      setPronto(true);
    }
  }, []);

  useEffect(() => {
    carregar();
    const aoMudar = (e: Event) => {
      if (String((e as CustomEvent).detail?.path || '').startsWith('/api/settings')) carregar();
    };
    window.addEventListener(DATA_CHANGED_EVENT, aoMudar);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, aoMudar);
  }, [carregar, user?.id, user?.casal?.papel]);

  // Falhou? Tenta de novo sozinho, porque sem isso ninguém passa conta pro outro.
  useEffect(() => {
    if (!pronto || settings) return;
    const t = window.setInterval(carregar, 10_000);
    return () => window.clearInterval(t);
  }, [pronto, settings, carregar]);

  // Espera os nomes um instante para a tela não trocar "Teu par" pelo nome na cara
  // da pessoa, mas nunca segura o app por causa deles.
  useEffect(() => {
    const t = window.setTimeout(() => setPronto(true), 1200);
    return () => window.clearTimeout(t);
  }, []);

  if (!pronto) return null;
  return <Contexto.Provider value={resolver(settings, user?.name, user?.person)}>{children}</Contexto.Provider>;
}

export function usePessoas() {
  const nomes = useContext(Contexto);
  const outro: 'HUSBAND' | 'WIFE' = nomes.eu === 'HUSBAND' ? 'WIFE' : 'HUSBAND';
  return {
    eu: nomes.eu,
    certo: nomes.certo,
    outro,
    nomeOutro: nomes[outro],
    /** Nome da pessoa; "Casa" quando é dos dois. */
    nome: (p?: string | null) => (p === 'HUSBAND' || p === 'WIFE' ? nomes[p] : 'Casa'),
  };
}
