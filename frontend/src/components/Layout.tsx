import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeftRight, Ellipsis, House, MessageCircle, Plus, ReceiptText, Target, type LucideIcon } from 'lucide-react';
import { api } from '../api/client';
import { ChatProvider } from '../lib/chat';
import Lateral from './Lateral';
import TransactionForm from './TransactionForm';
import { MAIS, Mark } from './ui';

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
  const { pathname } = useLocation();
  const [anotando, setAnotando] = useState(false);
  const naConversa = pathname === '/conversa';
  const emMais = pathname === '/mais' || MAIS.some((m) => m.to === pathname);
  const emMaisNoCelular = emMais || pathname === '/mes' || pathname === '/transactions';

  const aba = ({ to, label, Icon }: (typeof MENU)[number]) => {
    const on = to === '/mais' ? emMaisNoCelular : pathname === to;
    return (
      <NavLink key={to} to={to} className={`tab-link ${on ? 'tab-link-on' : ''}`} aria-current={on ? 'page' : undefined}>
        <Icon className="h-[22px] w-[22px]" strokeWidth={on ? 2.4 : 1.9} />
        {label}
      </NavLink>
    );
  };

  return (
    <ChatProvider>
      <div className="px-lados flex h-dvh overflow-hidden">
        <nav aria-label="Menu" className="hidden w-[92px] shrink-0 flex-col items-center gap-3 overflow-y-auto bg-desk py-6 md:flex">
          <Link to="/conversa" aria-label="IAsConta, início" className="mb-3"><Mark /></Link>
          {MENU.map(({ to, label, Icon }) => {
            const on = to === '/mais' ? emMais : pathname === to;
            return (
              <NavLink key={to} to={to} className={`rail-link ${on ? 'rail-link-on' : ''}`} aria-current={on ? 'page' : undefined}>
                <Icon className="h-[22px] w-[22px]" strokeWidth={2} />
                {label}
              </NavLink>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col pt-topo">
          {naConversa ? (
            <main className="flex min-h-0 flex-1 flex-col"><Outlet /></main>
          ) : (
            <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-5 md:px-10 md:pt-7">
              <div className="mx-auto max-w-[1080px]"><Outlet /></div>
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
