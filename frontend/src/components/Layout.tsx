import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeftRight, Ellipsis, House, MessageCircle, Plus, ReceiptText, Target, type LucideIcon } from 'lucide-react';
import { api, TENTAR_EVENT } from '../api/client';
import { ChatProvider } from '../lib/chat';
import { RecadosProvider, useRecados } from '../lib/recados';
import Aviso, { useFalhas } from './Aviso';
import Lateral from './Lateral';
import TransactionForm from './TransactionForm';
import { MAIS, Mark, corDaTela } from './ui';

const MENU: { to: string; label: string; Icon: LucideIcon }[] = [
  { to: '/conversa', label: 'Conversa', Icon: MessageCircle },
  { to: '/mes', label: 'Mês', Icon: House },
  { to: '/bills', label: 'Contas', Icon: ReceiptText },
  { to: '/transactions', label: 'Gastos', Icon: ArrowLeftRight },
  { to: '/goals', label: 'Metas', Icon: Target },
  { to: '/mais', label: 'Mais', Icon: Ellipsis },
];
/** No celular, Mês e Gastos ficam em Mais para sobrar lugar pro botão do meio. */
const RODAPE = MENU.filter((m) => m.to !== '/mes' && m.to !== '/transactions');

export default function Layout() {
  return <RecadosProvider><Estrutura /></RecadosProvider>;
}

function Estrutura() {
  const { temNovo } = useRecados();
  const { pathname } = useLocation();
  const [anotando, setAnotando] = useState(false);
  const falhas = useFalhas();
  const tentar = useCallback(() => window.dispatchEvent(new Event(TENTAR_EVENT)), []);
  // Internet voltou: busca sozinho o que tinha falhado.
  const faltando = falhas.faltando;
  useEffect(() => {
    if (!faltando) return;
    window.addEventListener('online', tentar);
    return () => window.removeEventListener('online', tentar);
  }, [faltando, tentar]);
  const naConversa = pathname === '/conversa';
  const emMais = pathname === '/mais' || MAIS.some((m) => m.to === pathname);
  const emMaisNoCelular = emMais || pathname === '/mes' || pathname === '/transactions';

  const aba = ({ to, label, Icon }: (typeof MENU)[number]) => {
    const on = to === '/mais' ? emMaisNoCelular : pathname === to;
    return (
      <NavLink key={to} to={to} data-cor={corDaTela(on ? pathname : to)} className={`tab-link ${on ? 'tab-link-on' : ''}`} aria-current={on ? 'page' : undefined}>
        <Icone Icon={Icon} strokeWidth={on ? 2.4 : 1.9} novo={to === '/conversa' && temNovo} />
        {label}
      </NavLink>
    );
  };

  return (
    <ChatProvider>
      <div className="px-lados flex h-dvh overflow-hidden">
        <nav aria-label="Menu" className="hidden w-[92px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-band py-5 md:flex">
          <Link to="/conversa" aria-label="IAsConta, início" className="mb-1.5"><Mark /></Link>
          {MENU.map(({ to, label, Icon }) => {
            const on = to === '/mais' ? emMais : pathname === to;
            return (
              <NavLink key={to} to={to} data-cor={corDaTela(on ? pathname : to)} className={`rail-link ${on ? 'rail-link-on' : ''}`} aria-current={on ? 'page' : undefined}>
                <Icone Icon={Icon} strokeWidth={2} novo={to === '/conversa' && temNovo} />
                {label}
              </NavLink>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col pt-topo">
          <Aviso falhas={falhas} onTentar={tentar} />
          {naConversa ? (
            <main hidden={falhas.semDados} data-cor="conversa" className="flex min-h-0 flex-1 flex-col"><Outlet /></main>
          ) : (
            <main hidden={falhas.semDados} data-cor={corDaTela(pathname)} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-8 pt-4 md:px-6 md:pt-5">
              <div className="mx-auto max-w-[2200px]"><Outlet /></div>
            </main>
          )}

          <nav aria-label="Menu" className="flex shrink-0 items-stretch border-t border-line bg-paper pb-base md:hidden">
            {RODAPE.slice(0, 2).map(aba)}
            <div className="flex flex-1 items-center justify-center">
              <button type="button" onClick={() => setAnotando(true)} aria-label="Anotar gasto" className="enviar !h-[50px] !w-[50px]">
                <Plus className="h-6 w-6" />
              </button>
            </div>
            {RODAPE.slice(2).map(aba)}
          </nav>
        </div>

        {!naConversa && <Lateral />}
      </div>

      {anotando && (
        <TransactionForm
          onSave={async (data) => {
            await api('/api/transactions', { method: 'POST', body: JSON.stringify(data) });
            setAnotando(false);
          }}
          onClose={() => setAnotando(false)}
        />
      )}
    </ChatProvider>
  );
}

function Icone({ Icon, strokeWidth, novo }: { Icon: LucideIcon; strokeWidth: number; novo: boolean }) {
  return (
    <span className="relative">
      <Icon className="h-[22px] w-[22px]" strokeWidth={strokeWidth} />
      {novo && <span className="absolute -right-1.5 -top-1 max-md:right-2 max-md:top-0 h-2.5 w-2.5 rounded-full bg-ink ring-2 ring-paper md:bg-coral md:ring-band"><span className="sr-only">Tem recado novo</span></span>}
    </span>
  );
}
