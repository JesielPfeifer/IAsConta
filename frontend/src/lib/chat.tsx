import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { api, DATA_CHANGED_EVENT } from '../api/client';

/** A conversa com o app é uma só: a tela inicial e a lateral mostram a mesma. */
export interface Fala {
  id: number;
  role: 'user' | 'assistant';
  content: string;
}

interface Chat {
  falas: Fala[];
  pensando: boolean;
  enviar: (texto: string) => Promise<void>;
}

const Contexto = createContext<Chat>({ falas: [], pensando: false, enviar: async () => {} });

let proximoId = 1;

export function ChatProvider({ children }: { children: ReactNode }) {
  const [falas, setFalas] = useState<Fala[]>([]);
  const [pensando, setPensando] = useState(false);

  const enviar = useCallback(async (texto: string) => {
    const message = texto.trim();
    if (!message) return;
    const history = falas.slice(-10).map(({ role, content }) => ({ role, content }));
    setFalas((f) => [...f, { id: proximoId++, role: 'user', content: message }]);
    setPensando(true);
    try {
      const data = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message, history }) });
      setFalas((f) => [...f, { id: proximoId++, role: 'assistant', content: data.reply }]);
      if (data.created) window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { method: 'POST', path: '/api/transactions' } }));
    } catch {
      setFalas((f) => [...f, { id: proximoId++, role: 'assistant', content: 'Não deu pra responder agora. Vê se a internet tá boa e tenta de novo.' }]);
    } finally {
      setPensando(false);
    }
  }, [falas]);

  return <Contexto.Provider value={{ falas, pensando, enviar }}>{children}</Contexto.Provider>;
}

export const useChat = () => useContext(Contexto);
