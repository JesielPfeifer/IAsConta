import { Link } from 'react-router-dom';
import { ArrowLeftRight, CalendarDays, ChevronRight, CircleHelp, HandCoins, House, Settings, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import InstalarApp from '../components/InstalarApp';
import { PageHead } from '../components/ui';
import { useAuth } from '../hooks/useAuth';

const ITENS: { to: string; nome: string; sobre: string; Icon: LucideIcon; soNoCelular?: boolean }[] = [
  { to: '/mes', nome: 'Mês', sobre: 'entrou, saiu e sobrou', Icon: House, soNoCelular: true },
  { to: '/transactions', nome: 'Gastos', sobre: 'todas as compras', Icon: ArrowLeftRight, soNoCelular: true },
  { to: '/income', nome: 'Contas a receber', sobre: 'quem ainda vai pagar vocês', Icon: HandCoins },
  { to: '/salary', nome: 'Salário', sobre: 'o teu e o do teu par, já com desconto', Icon: Wallet },
  { to: '/investments', nome: 'Investimentos', sobre: 'reserva, renda fixa e variável', Icon: TrendingUp },
  { to: '/annual', nome: 'O ano', sobre: 'quanto sobrou em cada mês', Icon: CalendarDays },
  { to: '/setup', nome: 'Configuração', sobre: 'bancos, cartões e WhatsApp', Icon: Settings },
  { to: '/help', nome: 'Ajuda', sobre: 'dúvidas e primeiros passos', Icon: CircleHelp },
];

export default function Mais() {
  const { user, logout } = useAuth();
  async function sair() {
    try {
      await logout();
    } catch {
      alert('Não deu pra sair. Tenta de novo.');
    }
  }
  return (
    <div className="space-y-8">
      <PageHead title="Mais" />
      <ul className="!mt-0">
        {ITENS.map(({ to, nome, sobre, Icon, soNoCelular }) => (
          <li key={to} className={soNoCelular ? 'md:hidden' : ''}>
            <Link to={to} className="flex items-center gap-4 border-b border-line py-4 hover:bg-desk">
              <Icon className="ml-1 h-[22px] w-[22px] shrink-0" strokeWidth={1.9} />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold leading-tight">{nome}</span>
                <span className="block text-[15px] text-ink-2">{sobre}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-ink-2" />
            </Link>
          </li>
        ))}
      </ul>
      <InstalarApp />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-semibold">{user?.name}</p>
          <p className="truncate text-[15px] text-ink-2">{user?.email}</p>
        </div>
        <button type="button" onClick={sair} className="btn">Sair</button>
      </div>
    </div>
  );
}
