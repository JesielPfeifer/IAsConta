import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Target } from 'lucide-react';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useCombinado } from '../hooks/useCombinado';
import { useAtualizacao } from '../hooks/useAtualizacao';
import { useUltima } from '../hooks/useUltima';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from '../hooks/usePluggyAutoSync';
import { useSaldo } from '../hooks/useSaldo';
import { useTransactions, type Transaction } from '../hooks/useTransactions';
import { CalendarioMes, Semana } from '../components/Calendario';
import { Balao, Compor, Falas } from '../components/Conversa';
import { Figure, Loading, Mark, Progresso, Sheet, capitalizar, nomeDoMes, quandoVence } from '../components/ui';
import { useChat } from '../lib/chat';
import { emOrdem, lugarDasVencidas, type Item } from '../lib/conversa';
import { usePessoas } from '../lib/pessoas';
import { useConfirmar } from '../components/ConfirmModal';
import { useRecados, type Recado } from '../lib/recados';

const reais = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** Quantas mensagens a conversa mostra de cada vez. */
const QUANTOS = 40;

function dia(d: dayjs.Dayjs) {
  if (d.isSame(dayjs(), 'day')) return 'hoje';
  if (d.isSame(dayjs().subtract(1, 'day'), 'day')) return 'ontem';
  return `${SEMANA[d.day()]}, ${d.format('D')} de ${nomeDoMes(d.format('YYYY-MM'), false)}`;
}

/** Um lançamento contado como mensagem. */
function Gasto({ t }: { t: Transaction }) {
  const escuro = t.person === 'HUSBAND';
  const parcela = t.totalInstallments && t.totalInstallments > 1 ? `${t.currentInstallment || 1} de ${t.totalInstallments}` : '';
  const adiante = dayjs(t.date).isAfter(dayjs(), 'day') && `pra ${dayjs(t.date).format('DD/MM')}`;
  const detalhe = [t.type === 'INCOME' ? 'Entrou' : t.categoryName, adiante, parcela, t.type !== 'INCOME' && t.person !== 'COUPLE' && t.isShared && 'da casa'].filter(Boolean).join(', ');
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

function RecadoBalao({ r, apagar }: { r: Recado; apagar: () => void }) {
  const { eu, outro } = usePessoas();
  return (
    <div className="group relative">
      <Balao p={r.meu ? eu : outro}><span className="whitespace-pre-wrap">{r.texto}</span></Balao>
      <p className={`mt-1 flex items-center gap-2 text-[13.5px] text-ink-2 ${r.meu ? 'justify-end pr-10' : 'pl-10'}`}>
        <time dateTime={r.createdAt}>{dayjs(r.createdAt).format('HH:mm')}</time>
        {r.meu && <button type="button" onClick={apagar} className="relative underline underline-offset-2 before:absolute before:-inset-x-3 before:-inset-y-3 hover:text-ink">apagar</button>}
      </p>
    </div>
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
  const ultima = useUltima();
  const carregar = useCallback(async () => {
    const vale = ultima();
    const [s, g] = await Promise.all([
      api(`/api/dashboard/summary?month=${month}`).catch(() => null),
      api('/api/goals').catch(() => []),
    ]);
    if (!vale()) return;
    setResumo(s);
    setMeta((Array.isArray(g) ? (g as Meta[]) : []).find((m) => m.totalAmount > m.savedAmount) || null);
  }, [month, ultima]);
  useAutoRefresh(carregar, [month], useAtualizacao());
  return { resumo, meta };
}

function SemSaldo({ onTentar }: { onTentar: () => void }) {
  return (
    <p className="text-[14px] leading-snug text-white/85">
      O banco não respondeu.{' '}
      <button type="button" onClick={onTentar} className="underline underline-offset-4">Tentar de novo</button>
    </p>
  );
}

export default function Conversa() {
  const mes = dayjs().format('YYYY-MM');
  const pessoas = usePessoas();
  const { transactions, loading } = useTransactions({ month: mes });
  const { contas, todas, pronto, erro: erroContas, pagar, passar } = useCombinado();
  const { resumo, meta } = useResumo(mes);
  const saldo = useSaldo();
  const { falas, pensando } = useChat();
  const { juntos, recados, mandados, visto, apagar } = useRecados();
  const { perguntar, dialogo } = useConfirmar();
  const [ocupada, setOcupada] = useState('');
  const [erro, setErro] = useState('');
  const [paga, setPaga] = useState<{ id: string; name: string } | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  const hoje = dayjs().format('YYYY-MM-DD');
  const itens = useMemo(() => emOrdem(transactions, recados, hoje), [transactions, recados, hoje]);
  // Recado que chegou desde a última vez aparece sempre, mesmo com muita coisa depois dele.
  const [vistoAoAbrir] = useState(visto);
  const [quantos, setQuantos] = useState(QUANTOS);
  const novoMaisAntigo = itens.findIndex((i) => i.recado && !i.recado.meu && i.recado.createdAt > vistoAoAbrir);
  const mostra = Math.max(quantos, novoMaisAntigo < 0 ? 0 : itens.length - novoMaisAntigo);
  const recentes = itens.slice(-mostra);
  const gastosNaTela = recentes.filter((i) => i.gasto).length;
  const atrasadas = contas.filter((b) => quandoVence(b.dueDate).urgencia === 'atrasada');
  const novoId = novoMaisAntigo < 0 ? '' : itens[novoMaisAntigo].id;
  const lugar = lugarDasVencidas(recentes, hoje, novoId);

  // Dado novo só rola a tela de quem já estava no fim: quem subiu pra ler fica onde está.
  // O saldo e a semana chegam depois e encolhem a conversa, por isso olha o tamanho e não só os dados.
  const rolagem = useRef<HTMLDivElement>(null);
  const noFim = useRef(true);
  const altura = useRef(0);
  // Quem abre com recado por ler começa nele, até mexer na tela ou escrever.
  const noNovo = useRef(true);
  useEffect(() => {
    const el = rolagem.current;
    if (!el) return;
    const segue = () => {
      const novo = noNovo.current && el.querySelector('[data-novo]');
      if (novo) {
        el.scrollTop += novo.getBoundingClientRect().top - el.getBoundingClientRect().top - 24;
        noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      } else if (noFim.current) el.scrollTop = el.scrollHeight;
    };
    segue();
    const olho = new ResizeObserver(segue);
    olho.observe(el);
    if (el.firstElementChild) olho.observe(el.firstElementChild);
    return () => olho.disconnect();
  }, []);
  // Escrever, pro app ou pra outra pessoa, sempre leva pro fim. Apagar não.
  // O que já tinha saído antes de abrir esta tela não conta: não pode passar por cima do que falta ler.
  const falasAntes = useRef(falas.length);
  const mandadosAntes = useRef(mandados);
  useEffect(() => {
    if (falas.length === falasAntes.current) return;
    noNovo.current = false;
    fim.current?.scrollIntoView({ block: 'end' });
  }, [falas, pensando]);
  useEffect(() => {
    if (mandados === mandadosAntes.current) return;
    noNovo.current = false;
    noFim.current = true;
    fim.current?.scrollIntoView({ block: 'end' });
  }, [mandados]);

  // As mais antigas entram por cima, e o que a pessoa estava lendo fica no lugar.
  const antes = useRef<{ altura: number; topo: number } | null>(null);
  function verAntigas() {
    const el = rolagem.current;
    if (el) antes.current = { altura: el.scrollHeight, topo: el.scrollTop };
    noFim.current = false;
    noNovo.current = false;
    setQuantos(mostra + QUANTOS);
  }
  useLayoutEffect(() => {
    const el = rolagem.current;
    if (!el || !antes.current) return;
    el.scrollTop = antes.current.topo + el.scrollHeight - antes.current.altura;
    antes.current = null;
  }, [quantos]);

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
  const linha = (i: Item<Transaction, Recado>) => {
    const d = dia(dayjs(i.dia));
    const separa = d !== ultimoDia;
    ultimoDia = d;
    return (
      <div key={i.id} data-novo={i.id === novoId || undefined} className="space-y-3">
        {separa && <p className="text-center"><span className="inline-block rounded-full bg-mark px-3.5 py-1 text-[14px] font-medium text-[#8a2b0d]">{d}</span></p>}
        {i.gasto && <Gasto t={i.gasto} />}
        {i.recado && <RecadoBalao r={i.recado} apagar={async () => {
          if (await perguntar({ title: 'Apagar recado', message: 'O recado some pra vocês dois. Depois não dá pra voltar atrás.', confirmLabel: 'Apagar' })) fazer(i.id, () => apagar(i.id));
        }} />}
      </div>
    );
  };

  const vencida = (b: (typeof atrasadas)[number]) => {
    const { texto } = quandoVence(b.dueDate);
    const minha = b.person === pessoas.eu;
    const delaOuDele = b.person === pessoas.outro;
    return (
      <div key={b.id} className="balao balao-esq border-2 border-due-solid bg-paper !max-w-none">
        <p className="text-[18px] font-semibold">{b.name} {texto}.</p>
        <p className="text-ink-2">{reais(b.amount)}{minha ? ', e tá contigo.' : delaOuDele ? `, e tá com ${pessoas.nomeOutro}.` : ', da casa.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={ocupada === b.id} onClick={() => fazer(b.id, async () => { await pagar(b.id); setPaga(b); })} className="btn btn-ink">Paguei</button>
          <button type="button" disabled={ocupada === b.id || !pessoas.certo} onClick={() => fazer(b.id, () => passar(b.id, delaOuDele ? pessoas.eu : pessoas.outro))} className="btn">
            {delaOuDele ? 'Deixa comigo' : `Passar pra ${pessoas.nomeOutro}`}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1">
      {dialogo}
      <div className="flex min-w-0 flex-1 flex-col bg-mark-soft">
        <header className="flex items-center justify-between gap-4 bg-ela px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <span className="md:hidden"><Mark size={46} /></span>
            <div>
            <h1 className="h-page">{pessoas.nomeOutro} e tu</h1>
            </div>
          </div>
          <span className="font-medium">{capitalizar(nomeDoMes(mes, false))}</span>
        </header>

        {(resumo || saldo.bancos.length > 0 || saldo.erro) && (
          <div data-cor="casa" className="flex shrink-0 items-center justify-between gap-3 bg-[var(--c)] px-4 py-2.5 text-white md:px-6 xl:hidden">
            {saldo.bancos.length > 0 && (
              <p><span className="block text-[13px] leading-tight text-white/80">{saldo.erro ? 'Último saldo do banco' : 'No banco agora'}</span><span className="money text-[26px] font-bold leading-tight tracking-tight">{reais(saldo.total)}</span></p>
            )}
            {saldo.bancos.length === 0 && saldo.erro && <SemSaldo onTentar={saldo.buscar} />}
            {resumo && (
              <p className={saldo.bancos.length > 0 ? 'text-right' : ''}><span className="block text-[13px] leading-tight text-white/80">{resumo.balance < 0 ? 'Faltam no mês' : 'Sobram no mês'}</span><span className="money text-[17px] font-semibold">{reais(Math.abs(resumo.balance))}</span></p>
            )}
          </div>
        )}

        {pronto && (todas.length > 0 || !erroContas) && (
          <div className="max-h-[42dvh] shrink-0 overflow-y-auto overflow-x-hidden px-3 pb-1 pt-3 md:px-6 md:pt-4"><div className="mx-auto max-w-[1280px]"><Semana contas={todas} /></div></div>
        )}

        <div
          className="esmaece min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 md:px-6"
          ref={rolagem}
          onWheel={() => { noNovo.current = false; }}
          onTouchMove={() => { noNovo.current = false; }}
          onPointerDown={() => { noNovo.current = false; }}
          onKeyDown={() => { noNovo.current = false; }}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) noFim.current = true;
            else if (el.scrollTop < altura.current - 2) noFim.current = false;
            altura.current = el.scrollTop;
          }}
        >
          <div className="mx-auto flex min-h-full max-w-[1280px] flex-col justify-end gap-2.5 py-4">
            {loading && transactions.length === 0 ? <Loading /> : recentes.length === 0 ? (
              <Balao app larga>
                <span className="block font-semibold">{nomeDoMes(mes, false).replace(/^./, (l) => l.toUpperCase())} ainda tá em branco.</span>
                <span className="mt-1 block text-ink-2">Escreve aqui embaixo o que gastaram, tipo “gastei 50 no mercado”, ou conecta o banco.</span>
                <Link to="/setup" className="btn btn-sm mt-3">Conectar o banco</Link>
              </Balao>
            ) : (
              <>
                {juntos && itens.length > recentes.length && (
                  <button type="button" onClick={verAntigas} className="btn btn-sm self-center">Ver as mais antigas</button>
                )}
                {!juntos && transactions.length > gastosNaTela && (
                  <Link to="/transactions" className="btn btn-sm self-center">Ver os {transactions.length} do mês</Link>
                )}
                {recentes.slice(0, lugar).map(linha)}
              </>
            )}

            {atrasadas.map(vencida)}
            {recentes.slice(lugar).map(linha)}
            {paga && (
              <p className="note note-paid flex flex-wrap items-center justify-between gap-x-4 gap-y-2" role="status">
                {paga.name} foi pras pagas.
                <button type="button" disabled={ocupada === paga.id} onClick={() => fazer(paga.id, async () => { await pagar(paga.id, false); setPaga(null); })} className="btn btn-sm">Desfazer</button>
              </p>
            )}
            {erro && <p className="note note-due" role="alert">{erro}</p>}
            <Falas />
            <div ref={fim} />
          </div>
        </div>

        <div className="px-3 pb-3 pt-1 md:px-6 md:pb-5"><div className="mx-auto max-w-[1280px]"><Compor recados /></div></div>
      </div>

      <aside className="hidden w-[340px] shrink-0 space-y-3 overflow-y-auto p-4 xl:block 2xl:w-[372px] largo:w-[640px]">
        <section className="cell cell-forte !p-5" data-cor="casa">
          {saldo.bancos.length === 0 && saldo.erro && <div className="mb-3 border-b border-white/20 pb-3"><SemSaldo onTentar={saldo.buscar} /></div>}
          {saldo.bancos.length > 0 && (
            <div className="mb-3 border-b border-white/20 pb-3">
              <p className="cell-label">{saldo.erro ? 'Último saldo do banco' : 'No banco agora'}</p>
              <Figure value={saldo.total} large />
            </div>
          )}
          {resumo && (
            <>
              <p className="cell-label">{resumo.balance < 0 ? 'Faltam' : 'Sobram'} em {nomeDoMes(mes, false)}</p>
              <Figure value={Math.abs(resumo.balance)} large={saldo.bancos.length === 0} />
            </>
          )}
          {porPessoa && (
            <div className="mt-4 space-y-3.5">
              {porPessoa.map((x) => {
                const sobra = x.income - x.expense;
                const pct = x.income > 0 ? Math.min(Math.max((sobra / x.income) * 100, 0), 100) : 0;
                return (
                  <div key={x.p}>
                    <p className="flex justify-between gap-3 font-semibold"><span className="truncate">{x.nome}</span><span className="money">{reais(sobra)}</span></p>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/20">
                      <div className={`h-full rounded-full ${x.p === 'WIFE' ? 'bg-coral' : 'bg-white'}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        {pronto && (erroContas && todas.length === 0
          ? <p className="note note-due">Não deu pra buscar as contas agora.</p>
          : <CalendarioMes mes={mes} contas={todas} semLista />)}
        {meta && (
          <Sheet title={meta.name} note={`${Math.round((meta.savedAmount / meta.totalAmount) * 100)}%`} cor="meta" Icon={Target}>
            <Progresso value={(meta.savedAmount / meta.totalAmount) * 100} label={`${meta.name}, quanto já juntaram`} />
            <p className="mt-2 text-[15px] text-ink-2">faltam {reais(meta.totalAmount - meta.savedAmount)}</p>
          </Sheet>
        )}
      </aside>
    </div>
  );
}
