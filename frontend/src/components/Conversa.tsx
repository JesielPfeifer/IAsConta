import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { ErroApi } from '../api/client';
import { useChat } from '../lib/chat';
import { usePessoas } from '../lib/pessoas';
import { useRecados } from '../lib/recados';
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

/**
 * Campo de escrever. Com `recados`, dá pra escolher se a mensagem é para a outra
 * pessoa ou para o app; "gastei 50 no mercado" é anotado nos dois casos.
 */
export function Compor({ recados = false }: { recados?: boolean }) {
  const { enviar, pensando } = useChat();
  const { juntos, mandar } = useRecados();
  const { nomeOutro } = usePessoas();
  const [texto, setTexto] = useState('');
  const [proApp, setProApp] = useState(false);
  const [mandando, setMandando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [falhou, setFalhou] = useState(false);
  const idAviso = useId();
  const paraOutro = recados && juntos && !proApp;
  const ocupado = pensando || mandando;

  async function aoEnviar(e: FormEvent) {
    e.preventDefault();
    const mensagem = texto.trim();
    if (!mensagem || ocupado) return;
    setAviso('');
    if (!paraOutro) {
      setTexto('');
      enviar(mensagem);
      return;
    }
    setMandando(true);
    setFalhou(false);
    try {
      const r = await mandar(mensagem);
      // Se a pessoa já começou outra mensagem enquanto esta ia, a nova fica.
      setTexto((agora) => (agora.trim() === mensagem ? '' : agora));
      if (r.reply) setAviso(r.reply);
    } catch (err) {
      // O texto fica no campo: ninguém perde o que escreveu.
      setFalhou(true);
      const { message, status } = err as ErroApi;
      // Sem resposta inteira, o servidor pode ter salvado: dizer que não foi faria mandar duas vezes.
      if (status === 0 || status >= 502) setAviso('Não deu pra confirmar se o recado foi. Vê se ele aparece aqui em cima antes de mandar de novo.');
      else setAviso(`O recado não foi. ${status === 500 ? 'O servidor falhou, tenta de novo daqui a pouco.' : message}`);
    } finally {
      setMandando(false);
    }
  }

  return (
    <form onSubmit={aoEnviar}>
      {recados && juntos && (
        <div className="mb-2 flex items-center gap-3">
          <div className="seg" role="group" aria-label="Pra quem é a mensagem">
            <button type="button" aria-pressed={!proApp} onClick={() => setProApp(false)} className={proApp ? '' : 'on'}>Pra {nomeOutro}</button>
            <button type="button" aria-pressed={proApp} onClick={() => setProApp(true)} className={proApp ? 'on' : ''}>Pro app</button>
          </div>
        </div>
      )}
      {recados && juntos && aviso && (
        <p id={idAviso} role={falhou ? 'alert' : 'status'} className={`note mb-2 !py-2.5 text-[15px] ${falhou ? 'note-due' : 'note-mark'}`}>{aviso}</p>
      )}
      <div className="compor">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={paraOutro ? `Recado pra ${nomeOutro}, ou um gasto` : 'gastei 50 no mercado'}
          aria-label={paraOutro ? `Recado pra ${nomeOutro}, ou um gasto` : 'Gasto ou pergunta'}
          aria-describedby={aviso ? idAviso : undefined}
          maxLength={paraOutro ? 1000 : 2000}
          enterKeyHint="send"
          autoComplete="off"
        />
        <button type="submit" disabled={ocupado || !texto.trim()} aria-label="Enviar" className="enviar"><ArrowRight className="h-5 w-5" /></button>
      </div>
    </form>
  );
}
