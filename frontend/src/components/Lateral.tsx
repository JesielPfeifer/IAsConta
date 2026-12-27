import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { useCombinado, type ContaAberta } from '../hooks/useCombinado';
import { useChat } from '../lib/chat';
import { usePessoas } from '../lib/pessoas';
import { Compor, Falas } from './Conversa';
import { Dupla, Quem, Sheet, quandoVence } from './ui';

const ASSUNTO: Record<string, string> = {
  '/mes': 'sobre o mês', '/bills': 'sobre as contas', '/transactions': 'sobre os gastos', '/goals': 'sobre as metas',
  '/income': 'sobre o que vai entrar', '/salary': 'sobre os salários', '/investments': 'sobre o que guardaram',
  '/annual': 'sobre o ano', '/setup': 'sobre os ajustes', '/help': 'pra tirar dúvida', '/mais': 'sobre tudo',
};

const SUGESTAO: Record<string, string> = {
  '/bills': 'O que falta pagar?', '/transactions': 'Onde a gente gastou mais?', '/goals': 'Quanto sobra por mês?',
};

/** Contas em aberto e com quem estão. */
export function Combinado({ contas, erro = false }: { contas: ContaAberta[]; erro?: boolean }) {
  const pessoas = usePessoas();
  if (contas.length === 0 && erro) return <p className="text-ink-2">Não deu pra buscar as contas agora.</p>;
  if (contas.length === 0) return <p className="text-ink-2">Nada pra pagar por enquanto.</p>;
  return (
    <ul className="space-y-3">
      {contas.slice(0, 3).map((b) => {
        const { texto, urgencia } = quandoVence(b.dueDate);
        const dono = b.person === pessoas.eu ? 'contigo' : b.person === pessoas.outro ? `com ${pessoas.nomeOutro}` : 'da casa';
        return (
          <li key={b.id} className="flex items-center gap-3">
            <Quem p={b.person} size={31} />
            <span className="min-w-0">
              <span className="block truncate font-semibold leading-tight">{b.name}</span>
              <span className={`block text-[15px] ${urgencia === 'atrasada' ? 'text-due' : 'text-ink-2'}`}>{dono}, {texto}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Coluna da direita nas telas de dentro, em tela larga. */
export default function Lateral() {
  const { pathname } = useLocation();
  const { contas, pronto, erro } = useCombinado();
  const { falas, enviar, pensando } = useChat();
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [falas, pensando]);
  const sugestao = SUGESTAO[pathname] || 'Quanto sobra este mês?';

  return (
    <aside data-cor="conversa" className="hidden w-[340px] shrink-0 flex-col bg-mark-soft xl:flex 2xl:w-[372px]">
      <div className="bg-ela px-5 py-4">
        <p className="text-[19px] font-bold leading-tight tracking-tight">Fala com o IAsConta</p>
        <p className="text-[15px]">{ASSUNTO[pathname] || ''}</p>
      </div>
      {pathname !== '/bills' && <div className="px-4 pt-4">
        <Sheet title="Combinado" cor="conta" Icon={CalendarClock}>
          {pronto && <Combinado contas={contas} erro={erro} />}
        </Sheet>
      </div>}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4">
        <div className={falas.length > 0 ? 'mt-auto' : ''}>
          <Falas larga />
          {falas.length === 0 && (
            <>
            <div className="mb-3 flex items-center gap-3">
              <Dupla size={72} contorno="#fff0ea" />
              <p className="min-w-0 font-semibold leading-snug">Me conta um gasto ou pergunta do mês. Eu ponho no lugar certo.</p>
            </div>
            <button type="button" onClick={() => enviar(sugestao)} className="btn btn-sm">{sugestao}</button>
            </>
          )}
          <div ref={fim} />
        </div>
      </div>
      <div className="p-4"><Compor /></div>
    </aside>
  );
}
