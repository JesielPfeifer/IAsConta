import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarDays, ChevronRight } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import type { ContaAberta } from '../hooks/useCombinado';
import { usePessoas } from '../lib/pessoas';
import { Sheet, plural, quandoVence } from './ui';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const chave = (d: Dayjs) => d.format('YYYY-MM-DD');
const diaDaConta = (c: ContaAberta) => dayjs(c.dueDate).format('YYYY-MM-DD');
/** Abre Contas no mês da conta, que pode não ser o de hoje. */
const linkDaConta = (c: ContaAberta) => `/bills?mes=${dayjs(c.dueDate).format('YYYY-MM')}`;
const atrasada = (c: ContaAberta) => !c.isPaid && quandoVence(c.dueDate).urgencia === 'atrasada';

/** A cor é de quem a conta é. O vermelho passa na frente quando ela atrasou. */
function corDaConta(c: ContaAberta) {
  if (c.isPaid) return 'dia-paga';
  if (atrasada(c)) return 'dia-atrasada';
  return c.person === 'WIFE' ? 'dia-ela' : c.person === 'HUSBAND' ? 'dia-ele' : 'dia-casa';
}

function Conta({ c }: { c: ContaAberta }) {
  const { nome } = usePessoas();
  const situacao = c.isPaid ? 'paga' : quandoVence(c.dueDate).texto;
  return (
    <Link to={linkDaConta(c)} title={`${c.name}, ${brl(c.amount)}, ${nome(c.person)}, ${situacao}`} className={`dia-conta ${corDaConta(c)}`}>
      <span className="line-clamp-2 font-semibold leading-tight">{c.name}</span>
      <span className="money block">{brl(c.amount)}</span>
      {atrasada(c) && <span className="block text-[13px] leading-tight">{situacao}</span>}
    </Link>
  );
}

function Legenda() {
  const { nome } = usePessoas();
  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-ink-2">
      {([['dia-ela', nome('WIFE')], ['dia-ele', nome('HUSBAND')], ['dia-casa', 'Da casa'], ['dia-atrasada', 'Atrasada'], ['dia-paga', 'Paga']] as const).map(([cor, texto]) => (
        <span key={cor} className="flex items-center gap-1.5"><span className={`dia-ponto ${cor}`} /><span>{texto}</span></span>
      ))}
    </p>
  );
}

/** Os próximos sete dias, com cada conta no dia em que vence. A atrasada fica em hoje, até alguém pagar. */
export function Semana({ contas }: { contas: ContaAberta[] }) {
  const hoje = dayjs().startOf('day');
  const dias = Array.from({ length: 7 }, (_, i) => hoje.add(i, 'day'));
  const abertas = contas.filter((c) => !c.isPaid);
  const doDia = (d: Dayjs, i: number) => abertas.filter((c) => diaDaConta(c) === chave(d) || (i === 0 && atrasada(c)));
  const daSemana = dias.flatMap(doDia);
  return (
    <Sheet
      cor="conta"
      Icon={CalendarClock}
      title="Vence nesta semana"
      note={daSemana.length > 0 ? <span className="money">{plural(daSemana.length, 'conta', 'contas')}, {brl(daSemana.reduce((s, c) => s + c.amount, 0))}</span> : 'nada pra pagar'}
      className="iasconta-semana"
    >
      <div className="@container">
      <ol className="semana">
        {dias.map((d, i) => (
          <li key={chave(d)} className={`semana-dia ${i === 0 ? 'semana-hoje' : ''}`}>
            <p className="mb-1.5 text-center leading-tight @min-[740px]:text-left">
              <span className="block text-[13px] font-medium @min-[740px]:inline @min-[740px]:text-[14px]">{i === 0 ? 'hoje' : DIAS[d.day()]}</span>{' '}
              <span className="text-[17px] font-bold">{d.date()}</span>
            </p>
            <div className="hidden space-y-1 @min-[740px]:block">{doDia(d, i).map((c) => <Conta key={c.id} c={c} />)}</div>
            <p className="flex min-h-2 justify-center gap-1 @min-[740px]:hidden" aria-hidden="true">
              {doDia(d, i).slice(0, 3).map((c) => <span key={c.id} className={`dia-ponto ${corDaConta(c)}`} />)}
            </p>
          </li>
        ))}
      </ol>
      {daSemana.length > 0 && (
        <ul className="semana-lista mt-1.5 @min-[740px]:hidden">
          {daSemana.slice(0, 3).map((c) => (
            <li key={c.id}>
              <Link to={linkDaConta(c)} className="flex items-center gap-2 py-1 text-[15px]">
                <span className={`dia-ponto ${corDaConta(c)}`} />
                <span className="min-w-0 flex-1 truncate"><strong className="font-semibold">{c.name}</strong> <span className={atrasada(c) ? 'text-due' : ''}>{quandoVence(c.dueDate).texto}</span></span>
                <span className="money font-semibold">{brl(c.amount)}</span>
              </Link>
            </li>
          ))}
          {daSemana.length > 3 && <li><Link to="/bills" className="link text-[15px]">mais {daSemana.length - 3}</Link></li>}
        </ul>
      )}
      </div>
    </Sheet>
  );
}

/** O mês inteiro. Estreito, mostra pontos e a lista do dia escolhido; largo, o nome das contas. */
export function CalendarioMes({ mes, contas, semLista = false, className = '' }: {
  /** YYYY-MM */
  mes: string;
  contas: ContaAberta[];
  /** Só abre a lista quando a pessoa escolhe um dia. */
  semLista?: boolean;
  className?: string;
}) {
  const inicio = dayjs(`${mes}-01`);
  const hoje = chave(dayjs());
  const doMes = contas.filter((c) => diaDaConta(c).startsWith(mes)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const abertas = doMes.filter((c) => !c.isPaid);
  const [escolhido, setEscolhido] = useState('');
  const dia = escolhido.startsWith(mes) ? escolhido : '';
  const lista = dia ? doMes.filter((c) => diaDaConta(c) === dia) : semLista ? [] : abertas;
  const casas = [...Array<null>(inicio.day()).fill(null), ...Array.from({ length: inicio.daysInMonth() }, (_, i) => inicio.add(i, 'day'))];

  return (
    <Sheet
      cor="conta"
      Icon={CalendarDays}
      title="Quando vence"
      note={abertas.length > 0 ? `${abertas.length === 1 ? 'falta' : 'faltam'} ${plural(abertas.length, 'conta', 'contas')}` : doMes.length > 0 ? 'tudo pago' : undefined}
      className={className}
    >
      <div className="calendario">
      <div className="mes" role="group" aria-label="Contas por dia do mês">
        {DIAS.map((d) => <span key={d} className="pb-1 text-center text-[13px] font-medium text-ink-2" aria-hidden="true">{d}</span>)}
        {casas.map((d, i) => {
          if (!d) return <span key={`v${i}`} />;
          const id = chave(d);
          const itens = doMes.filter((c) => diaDaConta(c) === id);
          return (
            <button
              key={id}
              type="button"
              disabled={itens.length === 0}
              onClick={() => setEscolhido(dia === id ? '' : id)}
              aria-pressed={dia === id}
              aria-label={`Dia ${d.date()}${itens.length ? `: ${itens.map((c) => `${c.name}, ${brl(c.amount)}${c.isPaid ? ', paga' : atrasada(c) ? ', atrasada' : ''}`).join('; ')}` : ''}`}
              className={`mes-dia ${id === hoje ? 'mes-hoje' : ''} ${itens.length ? 'mes-tem' : ''} ${dia === id ? 'mes-escolhido' : ''}`}
            >
              <span className="mes-numero">{d.date()}</span>
              <span className="mes-pontos">{itens.slice(0, 3).map((c) => <span key={c.id} className={`dia-ponto ${corDaConta(c)}`} />)}</span>
              <span className="mes-nomes">
                {itens.slice(0, 2).map((c) => <span key={c.id} className={`dia-conta dia-curta ${corDaConta(c)}`}>{c.name}</span>)}
                {itens.length > 2 && <span className="text-[13px] text-ink-2">mais {itens.length - 2}</span>}
              </span>
            </button>
          );
        })}
      </div>
      </div>
      <Legenda />
      {lista.length > 0 && (
        <ul className="mt-3 border-t border-line pt-1.5" aria-live="polite">
          {lista.slice(0, 5).map((c) => (
            <li key={c.id}>
              <Link to={linkDaConta(c)} className="flex items-center gap-2.5 rounded-xl py-1.5 hover:bg-desk">
                <span className={`dia-ponto ${corDaConta(c)}`} />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className={`block text-[14px] ${atrasada(c) ? 'font-semibold text-due' : 'text-ink-2'}`}>{c.isPaid ? 'paga' : quandoVence(c.dueDate).texto}</span>
                </span>
                <span className="money font-semibold">{brl(c.amount)}</span>
                <ChevronRight className="h-4 w-4 text-ink-2" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
