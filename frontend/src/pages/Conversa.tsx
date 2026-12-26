import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useCombinado } from '../hooks/useCombinado';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from '../hooks/usePluggyAutoSync';
import { useTransactions, type Transaction } from '../hooks/useTransactions';
import { Combinado } from '../components/Lateral';
import { Balao, Compor, Falas } from '../components/Conversa';
import { Figure, Loading, Progresso, nomeDoMes, quandoVence } from '../components/ui';
import { useChat } from '../lib/chat';
import { usePessoas } from '../lib/pessoas';

const reais = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** Quantos lançamentos a conversa mostra. O resto fica em Gastos. */
const QUANTOS = 24;

function dia(d: dayjs.Dayjs) {
  if (d.isSame(dayjs(), 'day')) return 'hoje';
  if (d.isSame(dayjs().subtract(1, 'day'), 'day')) return 'ontem';
  return `${SEMANA[d.day()]}, ${d.format('D')} de ${nomeDoMes(d.format('YYYY-MM'), false)}`;
}

/** Um lançamento contado como mensagem. */
function Gasto({ t }: { t: Transaction }) {
  const escuro = t.person === 'HUSBAND';
  const parcela = t.totalInstallments && t.totalInstallments > 1 ? `${t.currentInstallment || 1} de ${t.totalInstallments}` : '';
  const detalhe = [t.type === 'INCOME' ? 'Entrou' : t.categoryName, parcela, t.type !== 'INCOME' && t.person !== 'COUPLE' && t.isShared && 'da casa'].filter(Boolean).join(', ');
  return (
    <Balao p={t.person}>
      <span className="block min-w-[13rem] font-semibold">{t.description}</span>
      <span className="mt-0.5 flex items-baseline justify-between gap-6">
        <span className={`text-[15px] ${escuro ? 'text-white/75' : t.person === 'WIFE' ? 'text-warn' : 'text-ink-2'}`}>{detalhe}</span>
        <span className="money font-bold">{t.type === 'INCOME' ? '+ ' : ''}{reais(Math.abs(t.amount))}</span>
      </span>
    </Balao>
  );
}

interface Resumo {
  balance: number;
  byPerson?: Record<'husband' | 'wife', { income: number; expense: number }>;
}
interface Meta { id: string; name: string; savedAmount: number; totalAmount: number }

function useResumo(month: string) {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const carregar = useCallback(async () => {
    const [s, g] = await Promise.all([
      api(`/api/dashboard/summary?month=${month}`).catch(() => null),
      api('/api/goals').catch(() => []),
    ]);
    setResumo(s);
    setMeta((Array.isArray(g) ? (g as Meta[]) : []).find((m) => m.totalAmount > m.savedAmount) || null);
  }, [month]);
  const autoSync = usePluggyAutoSync();
  useAutoRefresh(carregar, [month], { pollMs: PLUGGY_POLL_MS, enabled: autoSync });
  return { resumo, meta };
}

export default function Conversa() {
  const mes = dayjs().format('YYYY-MM');
  const pessoas = usePessoas();
  const { transactions, loading } = useTransactions({ month: mes });
  const { contas, pronto, erro: erroContas, pagar, passar } = useCombinado();
  const { resumo, meta } = useResumo(mes);
  const { falas, pensando } = useChat();
  const [ocupada, setOcupada] = useState('');
  const [erro, setErro] = useState('');
  const fim = useRef<HTMLDivElement>(null);

  const recentes = useMemo(
    () => [...transactions].sort((a, b) => a.date.localeCompare(b.date)).slice(-QUANTOS),
    [transactions]
  );
  const atrasadas = contas.filter((b) => quandoVence(b.dueDate).urgencia === 'atrasada');

  // Dado novo só rola a tela de quem já estava no fim: quem subiu pra ler fica onde está.
  const noFim = useRef(true);
  useEffect(() => {
    if (noFim.current) fim.current?.scrollIntoView({ block: 'end' });
  }, [recentes, atrasadas.length]);
  // Conversar com o app sempre leva pro fim.
  useEffect(() => {
    if (falas.length > 0) fim.current?.scrollIntoView({ block: 'end' });
  }, [falas, pensando]);

  async function fazer(id: string, acao: () => Promise<unknown>) {
    setOcupada(id);
    setErro('');
    try {
      await acao();
    } catch {
      setErro('Não deu pra salvar. Tenta de novo.');
    } finally {
      setOcupada('');
    }
  }

  const porPessoa = resumo?.byPerson && [
    { p: pessoas.outro, nome: pessoas.nomeOutro, ...resumo.byPerson[pessoas.outro === 'WIFE' ? 'wife' : 'husband'] },
    { p: pessoas.eu, nome: 'Tu', ...resumo.byPerson[pessoas.eu === 'WIFE' ? 'wife' : 'husband'] },
  ];

  let ultimoDia = '';
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-end justify-between gap-4 border-b border-line px-4 pb-4 pt-5 md:min-h-[92px] md:px-14 md:pb-5">
          <div>
            <h1 className="h-page">{pessoas.nomeOutro} e tu</h1>
            {resumo && <p className="text-[15px] text-ink-2 xl:hidden">{resumo.balance < 0 ? 'faltam' : 'sobram'} {reais(Math.abs(resumo.balance))}</p>}
          </div>
          <span className="text-ink-2">{nomeDoMes(mes, false)}</span>
        </header>

        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 md:px-14"
          onScroll={(e) => {
            const el = e.currentTarget;
            noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          <div className="mx-auto flex min-h-full max-w-[920px] flex-col justify-end gap-3 py-6">
            {loading && transactions.length === 0 ? <Loading /> : recentes.length === 0 ? (
              <Balao app larga>
                <span className="block font-semibold">{nomeDoMes(mes, false).replace(/^./, (l) => l.toUpperCase())} ainda tá em branco.</span>
                <span className="mt-1 block text-ink-2">Escreve aqui embaixo o que gastaram, tipo “gastei 50 no mercado”, ou conecta o banco.</span>
                <Link to="/setup" className="btn btn-sm mt-3">Conectar o banco</Link>
              </Balao>
            ) : (
              <>
                {transactions.length > recentes.length && (
                  <Link to="/transactions" className="btn btn-sm self-center">Ver os {transactions.length} do mês</Link>
                )}
                {recentes.map((t) => {
                  const d = dia(dayjs(t.date));
                  const separa = d !== ultimoDia;
                  ultimoDia = d;
                  return (
                    <div key={t.id} className="space-y-3">
                      {separa && <p className="pt-2 text-center text-[15px] text-ink-2">{d}</p>}
                      <Gasto t={t} />
                    </div>
                  );
                })}
              </>
            )}

            {atrasadas.map((b) => {
              const { texto } = quandoVence(b.dueDate);
              const minha = b.person === pessoas.eu;
              const delaOuDele = b.person === pessoas.outro;
              return (
                <div key={b.id} className="balao balao-app balao-esq !max-w-none !p-5">
                  <p className="text-[18px] font-semibold">{b.name} {texto}.</p>
                  <p className="text-ink-2">{reais(b.amount)}{minha ? ', e tá contigo.' : delaOuDele ? `, e tá com ${pessoas.nomeOutro}.` : ', da casa.'}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={ocupada === b.id} onClick={() => fazer(b.id, () => pagar(b.id))} className="btn btn-due-solid">Paguei</button>
                    <button type="button" disabled={ocupada === b.id} onClick={() => fazer(b.id, () => passar(b.id, delaOuDele ? pessoas.eu : pessoas.outro))} className="btn">
                      {delaOuDele ? 'Deixa comigo' : `Passar pra ${pessoas.nomeOutro}`}
                    </button>
                  </div>
                </div>
              );
            })}
            {erro && <p className="note note-due" role="alert">{erro}</p>}
            <Falas />
            <div ref={fim} />
          </div>
        </div>

        <div className="px-3 pb-3 pt-1 md:px-14 md:pb-6"><div className="mx-auto max-w-[920px]"><Compor /></div></div>
      </div>

      <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-l border-line px-9 py-9 xl:block 2xl:w-[372px]">
        {resumo && (
          <>
            <p className="text-ink-2">{resumo.balance < 0 ? 'Faltam' : 'Sobram'}</p>
            <Figure value={Math.abs(resumo.balance)} large />
          </>
        )}
        {porPessoa && (
          <div className="mt-7 space-y-6">
            {porPessoa.map((x) => {
              const sobra = x.income - x.expense;
              const pct = x.income > 0 ? Math.min(Math.max((sobra / x.income) * 100, 0), 100) : 0;
              return (
                <div key={x.p}>
                  <p className="flex justify-between gap-3 font-semibold"><span className="truncate">{x.nome}</span><span className="money">{reais(sobra)}</span></p>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line">
                    <div className={`h-full rounded-full ${x.p === 'WIFE' ? 'bg-coral' : 'bg-band'}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-8 border-t border-line pt-6">
          <h2 className="h-sheet mb-4">Combinado</h2>
          {pronto && <Combinado contas={contas} erro={erroContas} />}
        </div>
        {meta && (
          <div className="mt-8 border-t border-line pt-6">
            <p className="flex justify-between gap-3 text-[18px] font-semibold"><span className="truncate">{meta.name}</span><span>{Math.round((meta.savedAmount / meta.totalAmount) * 100)}%</span></p>
            <Progresso value={(meta.savedAmount / meta.totalAmount) * 100} label={`${meta.name}, quanto já juntaram`} className="mt-3" />
            <p className="mt-2.5 text-[15px] text-ink-2">faltam {reais(meta.totalAmount - meta.savedAmount)}</p>
          </div>
        )}
      </aside>
    </div>
  );
}
