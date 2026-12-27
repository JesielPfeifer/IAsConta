import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { useChat } from '../lib/chat';
import { usePessoas } from '../lib/pessoas';
import { Quem } from './ui';

/** Um balão com a bolinha de quem falou. Quem usa o app fica sempre à direita. */
export function Balao({ p, app = false, larga = false, children }: {
  p?: string | null;
  /** Fala do próprio IAsConta: sem bolinha, com contorno. */
  app?: boolean;
  larga?: boolean;
  children: ReactNode;
}) {
  const { eu } = usePessoas();
  if (app) return <div className={`balao balao-app balao-esq ${larga ? '!max-w-none' : ''}`}>{children}</div>;
  const meu = p === eu;
  const cor = p === 'HUSBAND' ? 'balao-ele' : p === 'WIFE' ? 'balao-ela' : 'balao-casa';
  return (
    <div className={`flex items-end gap-2.5 ${meu ? 'flex-row-reverse' : ''}`}>
      <Quem p={p} size={30} />
      <div className={`balao ${cor} ${meu ? 'balao-dir' : 'balao-esq'}`}>{children}</div>
    </div>
  );
}

/** O que já foi dito para o app, e o que ele respondeu. */
export function Falas({ larga = false }: { larga?: boolean }) {
  const { falas, pensando } = useChat();
  const { eu } = usePessoas();
  return (
    <div className="space-y-2.5" aria-live="polite">
      {falas.map((f) => f.role === 'user'
        ? <Balao key={f.id} p={eu}><span className="whitespace-pre-wrap">{f.content}</span></Balao>
        : <Balao key={f.id} app larga={larga}><span className="whitespace-pre-wrap">{f.content}</span></Balao>)}
      {pensando && <Balao app larga={larga}><span className="text-ink-2">Olhando as contas</span></Balao>}
    </div>
  );
}

export function Compor({ placeholder = 'gastei 50 no mercado' }: { placeholder?: string }) {
  const { enviar, pensando } = useChat();
  const [texto, setTexto] = useState('');
  function aoEnviar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim() || pensando) return;
    enviar(texto);
    setTexto('');
  }
  return (
    <form onSubmit={aoEnviar} className="compor">
      <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={placeholder} aria-label="Gasto ou pergunta" enterKeyHint="send" autoComplete="off" maxLength={2000} />
      <button type="submit" disabled={pensando || !texto.trim()} aria-label="Enviar" className="enviar"><ArrowRight className="h-5 w-5" /></button>
    </form>
  );
}
