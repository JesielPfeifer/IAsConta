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
  /** Primeiros nomes dos dois, do cadastro e da Configuração, pra achar em descrição de Pix. */
  todos: string[];
}

const primeiro = (s?: string | null) => (s || '').trim().split(/\s+/)[0] || '';
const igual = (a: string, b: string) =>
  a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;

const palavras = (s: string): string[] => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];

function resolver(settings: { husbandName?: string; wifeName?: string } | null, userName?: string, person?: string | null, outro?: string | null): Nomes {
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
    todos: [settings?.husbandName, settings?.wifeName, userName, outro].flatMap((n) => palavras(primeiro(n)).slice(0, 1)).filter((n) => n.length > 2),
  };
}

const Contexto = createContext<Nomes>({ HUSBAND: 'Tu', WIFE: 'Teu par', eu: 'HUSBAND', certo: false, todos: [] });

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
  return <Contexto.Provider value={resolver(settings, user?.name, user?.person, user?.casal?.outro)}>{children}</Contexto.Provider>;
}

/** true quando o texto traz o nome de um dos dois, como em "Pix enviado MARINA SOUZA". */
export const citaCasal = (texto: string, nomes: string[]) => palavras(texto).some((p) => nomes.includes(p));

export function usePessoas() {
  const nomes = useContext(Contexto);
  const outro: 'HUSBAND' | 'WIFE' = nomes.eu === 'HUSBAND' ? 'WIFE' : 'HUSBAND';
  return {
    eu: nomes.eu,
    certo: nomes.certo,
    nomes: nomes.todos,
    outro,
    nomeOutro: nomes[outro],
    /** Nome da pessoa; "Casa" quando é dos dois. */
    nome: (p?: string | null) => (p === 'HUSBAND' || p === 'WIFE' ? nomes[p] : 'Casa'),
  };
}
