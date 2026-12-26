import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useCombinado, type ContaAberta } from '../hooks/useCombinado';
import { useChat } from '../lib/chat';
import { usePessoas } from '../lib/pessoas';
import { Compor, Falas } from './Conversa';
import { Quem, quandoVence } from './ui';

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
    <ul className="space-y-4">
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
  const { nomeOutro } = usePessoas();
  const { contas, pronto, erro } = useCombinado();
  const { falas, enviar, pensando } = useChat();
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [falas, pensando]);
  const sugestao = SUGESTAO[pathname] || 'Quanto sobra este mês?';

  return (
    <aside className="hidden w-[340px] shrink-0 flex-col border-l border-line xl:flex 2xl:w-[372px]">
      <div className="border-b border-line px-7 pb-4 pt-9">
        <p className="text-[20px] font-bold tracking-tight">{nomeOutro} e tu</p>
        <p className="text-[15px] text-ink-2">{ASSUNTO[pathname] || ''}</p>
      </div>
      <div className="border-b border-line px-7 py-5">
        <h2 className="mb-3 text-[15px] font-semibold text-ink-2">Combinado</h2>
        {pronto && <Combinado contas={contas} erro={erro} />}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-5">
        <div className="mt-auto">
          <Falas larga />
          {falas.length === 0 && (
            <button type="button" onClick={() => enviar(sugestao)} className="btn btn-sm">{sugestao}</button>
          )}
          <div ref={fim} />
        </div>
      </div>
      <div className="p-5"><Compor /></div>
    </aside>
  );
}
