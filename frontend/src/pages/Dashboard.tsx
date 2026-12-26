import { useCallback, useState, useEffect } from 'react';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useDashboard } from '../hooks/useDashboard';
import { useTransactions } from '../hooks/useTransactions';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api/client';
import TransactionForm from '../components/TransactionForm';
import { usePessoas } from '../lib/pessoas';
import { useOnboarding } from '../hooks/useOnboarding';
import { usePluggyLastSync } from '../hooks/usePluggyAutoSync';
import { BarList, Cell, Empty, Figure, Loading, MonthStepper, PageHead, Sheet, Situacao, juntar, nomeDoMes } from '../components/ui';

const MES_ABREV: Record<string, string> = {
  '01': 'jan', '02': 'fev', '03': 'mar', '04': 'abr', '05': 'mai', '06': 'jun',
  '07': 'jul', '08': 'ago', '09': 'set', '10': 'out', '11': 'nov', '12': 'dez',
};
function monthLabel(m: string): string {
  const [y, mo] = m.split('-');
  return `${MES_ABREV[mo] || mo}/${y.slice(2)}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

interface Bill {
  id: string;
  name: string;
  amount: number;
  isPaid: boolean;
  dueDate: string;
  categoryName?: string;
  categoryId?: string;
}

export default function Dashboard() {
  const pessoas = usePessoas();
  const [anotando, setAnotando] = useState(false);
  const [pixReceived, setPixReceived] = useState<any[]>([]);
  const [pixLoading, setPixLoading] = useState(false);
  const [pixAddedIds, setPixAddedIds] = useState<string[]>([]);
  const [pixAddingId, setPixAddingId] = useState<string | null>(null);
  // Dispensa o card de PIX/DOC por mês (localStorage: volta no mês seguinte)
  const currentMonth = dayjs().format('YYYY-MM');
  const [pixReceiptDismissed, setPixReceiptDismissed] = useState(
    () => localStorage.getItem('pixReceiptDismissMonth') === currentMonth
  );
  const dismissPixReceipt = () => {
    localStorage.setItem('pixReceiptDismissMonth', currentMonth);
    setPixReceiptDismissed(true);
  };

  // PIX/DOC recebidos via Pluggy que ainda não viraram entrada manual — o
  // usuário decide se quer adicionar como receita (regra: só fatura de cartão
  // conta automaticamente; PIX fica a critério).
  async function loadPixReceived() {
    try {
      setPixLoading(true);
      const rows = await api('/api/transactions/pix-received');
      setPixReceived(Array.isArray(rows) ? rows : []);
    } catch {
      setPixReceived([]);
    } finally {
      setPixLoading(false);
    }
  }

  useEffect(() => { loadPixReceived(); /* eslint-disable-next-line */ }, []);

  async function addPixAsIncome(id: string) {
    // Guarda de duplo clique: o backend já é atômico/idempotente, mas o botão
    // desabilitado evita o alerta de "já adicionado" em cliques rápidos.
    if (pixAddingId) return;
    setPixAddingId(id);
    try {
      await api(`/api/transactions/pix-received/${id}/add`, { method: 'POST' });
      setPixAddedIds((p) => [...p, id]);
      setPixReceived((p) => p.filter((t) => t.id !== id));
    } catch (err: any) {
      // Já convertido (duplo clique/aba repetida): remove da lista sem alarme.
      if (String(err.message || '').toLowerCase().includes('já adicionado')) {
        setPixReceived((p) => p.filter((t) => t.id !== id));
      } else {
        alert(err.message || 'Não deu pra adicionar. Tenta de novo.');
      }
    } finally {
      setPixAddingId(null);
    }
  }

  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('dashboard', [
    { target: '.iasconta-summary-cards', title: 'O mês em uma linha', description: 'O que entrou, o que saiu e o que sobrou. As setas lá em cima trocam o mês.' },
    { target: '.iasconta-month-compare', title: 'E no mês passado?', description: 'Aqui tu vê se gastaram mais ou menos que no mês anterior.' },
    { target: '.iasconta-ai-tip', title: 'Onde dá pra cortar', description: 'A IA olha os maiores gastos do mês e sugere um corte.' },
  ]);
  const [month, setMonth] = useState(dayjs().format('YYYY-MM'));
  const { summary, byCategory, byPayment, creditCardTotal, comparison, yearAnalysis, tip, loading } = useDashboard(month);
  const { transactions } = useTransactions({ month });
  
  const [bills, setBills] = useState<Bill[]>([]);
  const [incomeTx, setIncomeTx] = useState<any[]>([]);
  const [endingInst, setEndingInst] = useState<any>(null);
  const [endingInstError, setEndingInstError] = useState(false);
  const [loadingExtras, setLoadingExtras] = useState(true);
  const [accountBanks, setAccountBanks] = useState<any[]>([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [accountsLoading, setAccountsLoading] = useState(true);

  useEffect(() => {
    const loadBalances = async () => {
      try {
        const data = await api<any>('/api/pluggy/accounts');
        setAccountBanks(Array.isArray(data?.banks) ? data.banks : []);
        setAccountTotal(data?.total ?? 0);
      } catch {
        // silent — sem banco conectado ou Pluggy indisponível
      } finally {
        setAccountsLoading(false);
      }
    };
    loadBalances();
  }, []);

  const loadExtras = useCallback(async () => {
      try {
        setEndingInstError(false);
        const [billsData, incomeData, endingData] = await Promise.all([
          api('/api/bills').catch(() => []),
          api(`/api/dashboard/income-detail?month=${encodeURIComponent(month)}`).catch(() => []),
          api('/api/dashboard/ending-installments').catch(() => {
            // Falha de requisição ≠ resposta vazia legítima (card mostra erro).
            setEndingInstError(true);
            return null;
          }),
        ]);
        const mappedBills = Array.isArray(billsData)
          ? billsData.map((b: any) => ({ ...b, categoryName: b.category?.name || '-' }))
          : [];
        setBills(mappedBills);
        setIncomeTx(Array.isArray(incomeData) ? incomeData : []);
        setEndingInst(endingData);
      } catch {
        // silent
      } finally {
        setLoadingExtras(false);
      }
  }, [month]);
  // Também depois de salvar um lançamento, senão "Entrou" muda e "De onde veio" não.
  useAutoRefresh(loadExtras, [month]);
  const now = dayjs(month + '-01');
  const monthStart = now.startOf('month');
  const monthEnd = now.endOf('month');

  const monthBills = bills.filter((b) => {
    const due = dayjs(b.dueDate);
    return due.isAfter(monthStart.subtract(1, 'day')) && due.isBefore(monthEnd.add(1, 'day'));
  });

  // Exclude bill-linked transactions: the summary counts the fatura (Bill)
  // once, and showing the card purchases here too would double-display them.
  const variableExpenses = transactions.filter(
    (t) => t.type === 'EXPENSE' && !t.isFixed && !t.billId
  );
  
  const fixedExpenses = transactions.filter(
    (t) => t.type === 'EXPENSE' && t.isFixed && !t.billId
  );

  // Hooks SEMPRE antes de qualquer return condicional: quando este hook estava
  // depois do `if (loading)`, o primeiro render (com loading) executava menos
  // hooks que o seguinte e o React quebrava com o erro #310 ("Rendered more
  // hooks than during the previous render").
  const lastSync = usePluggyLastSync();

  if (loading) {
    return <Loading />;
  }

  const totalIncome = summary?.totalIncome ?? 0;
  const totalExpense = summary?.totalExpense ?? 0;
  const balance = summary?.balance ?? 0;
  // Composicao da despesa no mes vigente: contas/faturas com vencimento no mes
  // x lancamentos fora das contas. O cartao entra dentro das faturas (Bill) —
  // nao e somado individualmente.
  const billsTotal = summary?.billsTotal ?? 0;
  const billsCardTotal = summary?.billsCardTotal ?? billsTotal;
  const billsOtherTotal = summary?.billsOtherTotal ?? 0;
  const balanceUsed = summary?.balanceUsed ?? 0;
  const balanceUsedEstimated = summary?.balanceUsedEstimated ?? false;
  const expenseOthers = Math.max(0, totalExpense - billsTotal);

  const byPaymentData = byPayment.map((p) => ({ method: p.method, total: p.total }));

  const semBills = Math.abs(billsTotal) < 0.005;
  const mesAtual = month === currentMonth;
  const totalCategorias = byCategory.reduce((s, c) => s + Math.abs(c.total), 0);
  const saiuDetalhe = juntar([
    `${formatCurrency(billsCardTotal)} na fatura`,
    billsOtherTotal > 0.005 && `${formatCurrency(billsOtherTotal)} em contas`,
    expenseOthers > 0.005 && `${formatCurrency(expenseOthers)} no dia a dia`,
  ]);
  const mesAnterior = nomeDoMes(dayjs(month + '-01').subtract(1, 'month').format('YYYY-MM'), false);
  const faltaPagar = monthBills.filter((b) => !b.isPaid).length;

  return (
    <div className="space-y-8">
      {onboarding}
      <PageHead
        title="Mês"
        beside={<MonthStepper value={month} onChange={setMonth} />}
        note={lastSync ? `Última conferida no banco: ${dayjs(lastSync).format('DD/MM [às] HH:mm')}` : undefined}
      >
        <button type="button" onClick={() => setAnotando(true)} className="btn btn-ink">Anotar gasto</button>
      </PageHead>

      {/* O mês em um boleto */}
      <section className="iasconta-summary-cards">
        <div className="cells grid-cols-2 lg:grid-cols-4">
          <Cell label={balance >= 0 ? (mesAtual ? 'Sobram' : 'Sobraram') : (mesAtual ? 'Faltam' : 'Faltaram')}>
            <Figure value={Math.abs(balance)} className={balance < 0 ? 'text-due' : ''} />
          </Cell>
          <Cell label="Entrou">
            <Figure value={totalIncome} />
          </Cell>
          <Cell label="Saiu" hint={semBills ? undefined : saiuDetalhe}>
            <Figure value={totalExpense} />
          </Cell>
          <Cell label="No cartão de crédito">
            <Figure value={creditCardTotal} />
          </Cell>
        </div>
        {comparison && (
          <p className="mt-5 iasconta-month-compare">
            {comparison.diffExpense === 0 ? (
              `Vocês gastaram o mesmo que em ${mesAnterior}.`
            ) : (
              <>
                Vocês gastaram{' '}
                <strong className={comparison.diffExpense < 0 ? 'text-paid' : 'text-warn'}>
                  {String(Math.abs(comparison.diffPercent)).replace('.', ',')}% {comparison.diffExpense < 0 ? 'a menos' : 'a mais'}
                </strong>{' '}
                que em {mesAnterior}, quando saíram {formatCurrency(comparison.previous.expense)} e entraram{' '}
                {formatCurrency(comparison.previous.income)}.
              </>
            )}
          </p>
        )}
      </section>

      {/* PIX/DOC recebidos que ainda não viraram receita */}
      {pixReceived.length > 0 && !pixReceiptDismissed && (
        <section className="note note-mark">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">
              {pixReceived.length === 1 ? 'Caiu um PIX na conta. É renda de vocês?' : `Caíram ${pixReceived.length} PIX na conta. São renda de vocês?`}
            </p>
            <button type="button" onClick={dismissPixReceipt} className="link text-[15px]">
              Agora não
            </button>
          </div>
          <ul className="mt-2 divide-y divide-warn/20">
            {pixReceived.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">{dayjs(t.date).format('DD/MM')} {t.description}</span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="money font-semibold">{formatCurrency(Math.abs(t.amount))}</span>
                  <button type="button" onClick={() => addPixAsIncome(t.id)} disabled={pixAddingId === t.id} className="btn btn-sm">
                    {pixAddingId === t.id ? 'Somando' : 'Sim, somar'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid items-start gap-x-14 gap-y-10 lg:grid-cols-2">
        <Sheet
          title="Contas do mês"
          note={monthBills.length > 0 ? (faltaPagar === 0 ? 'tudo pago' : `${faltaPagar === 1 ? 'falta' : 'faltam'} ${faltaPagar} de ${monthBills.length}`) : undefined}
          flush
        >
          {monthBills.length > 0 ? (
            <table className="ledger">
              <thead>
                <tr>
                  <th>Conta</th>
                  <th className="hidden sm:table-cell">Vence</th>
                  <th>Situação</th>
                  <th className="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                {monthBills.map((bill) => (
                  <tr key={bill.id}>
                    <td>
                      <span className="font-medium">{bill.name}</span>
                      {bill.categoryName && bill.categoryName !== '-' && (
                        <span className="block text-[14.5px] text-ink-2">{bill.categoryName}</span>
                      )}
                    </td>
                    <td className="hidden sm:table-cell text-ink-2">{dayjs(bill.dueDate).format('DD/MM')}</td>
                    <td><Situacao paga={bill.isPaid} vence={bill.dueDate} /></td>
                    <td className="num">{formatCurrency(bill.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="hidden sm:table-cell" />
                  <td />
                  <td className="num">{formatCurrency(monthBills.reduce((s, b) => s + b.amount, 0))}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <Empty>Nenhuma conta vence neste mês.</Empty>
          )}
        </Sheet>

        <Sheet
          title="Gastos do dia a dia"
          note={variableExpenses.length > 10 ? `10 de ${variableExpenses.length}` : undefined}
          flush
        >
          {variableExpenses.length > 0 ? (
            <table className="ledger">
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Gasto</th>
                  <th className="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                {variableExpenses.slice(0, 10).map((t) => (
                  <tr key={t.id}>
                    <td className="text-ink-2">{dayjs(t.date).format('DD/MM')}</td>
                    <td>
                      <span className="font-medium">{t.description}</span>
                      {t.categoryName && <span className="block text-[14.5px] text-ink-2">{t.categoryName}</span>}
                    </td>
                    <td className="num">{formatCurrency(Math.abs(t.amount))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>{variableExpenses.length > 10 ? `Total dos ${variableExpenses.length}` : 'Total'}</td>
                  <td className="num">{formatCurrency(variableExpenses.reduce((s, t) => s + Math.abs(t.amount), 0))}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <Empty>Fora as contas, vocês não gastaram nada neste mês.</Empty>
          )}
        </Sheet>

        <Sheet title="Pra onde foi">
          {byCategory.length > 0 ? (
            <BarList
              format={formatCurrency}
              rows={byCategory.map((c) => ({
                label: c.category,
                value: Math.abs(c.total),
                note: totalCategorias > 0 ? `${Math.round((Math.abs(c.total) / totalCategorias) * 100)}%` : undefined,
              }))}
            />
          ) : (
            <Empty>Ainda não tem gasto neste mês.</Empty>
          )}
        </Sheet>

        <div className="space-y-10">
          <Sheet title="De onde veio" flush>
            {incomeTx.length > 0 ? (
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Dia</th>
                    <th>Entrada</th>
                    <th className="num">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {incomeTx.map((t) => (
                    <tr key={t.id}>
                      <td className="text-ink-2">{dayjs(t.date).format('DD/MM')}</td>
                      <td>
                        <span className="font-medium">{t.description}</span>
                        <span className="block text-[14.5px] text-ink-2">{pessoas.nome(t.person)}</span>
                      </td>
                      <td className="num text-paid">{formatCurrency(Math.abs(t.amount))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Total</td>
                    <td className="num">{formatCurrency(totalIncome)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <Empty>Ainda não entrou nada neste mês.</Empty>
            )}
          </Sheet>

          <Sheet title="Como pagaram">
            {byPaymentData.length > 0 ? (
              <BarList format={formatCurrency} rows={byPaymentData.map((p) => ({ label: p.method, value: p.total }))} />
            ) : (
              <Empty>Nenhum pagamento neste mês.</Empty>
            )}
          </Sheet>
        </div>
      </div>

      <Sheet
        title="No banco agora"
        note={accountBanks.length > 0 ? <span className="money">{formatCurrency(accountTotal)} no total</span> : undefined}
        flush={accountsLoading || accountBanks.length > 0}
      >
        {accountsLoading ? (
          <Loading label="Perguntando o saldo ao banco" />
        ) : accountBanks.length === 0 ? (
          <p className="text-ink-2">
            Conecta o banco pra ver o saldo aqui. <Link to="/setup" className="link">Conectar um banco</Link>
          </p>
        ) : (
          <>
            <div className="cells border-t border-line md:grid-cols-2 border-t border-line pt-5">
              {accountBanks.map((b) => (
                <Cell
                  key={b.itemId}
                  label={b.bank}
                  hint={b.accounts.length > 1 || b.accounts[0]?.name ? (
                    <>
                      {b.accounts.map((a: any) => (
                        <span key={a.id} className="flex justify-between gap-3">
                          <span className="truncate">{a.name}{a.number ? ` (${a.number})` : ''}</span>
                          <span className="money">{formatCurrency(a.balance)}</span>
                        </span>
                      ))}
                    </>
                  ) : undefined}
                >
                  <Figure value={b.total} />
                </Cell>
              ))}
            </div>
            {balanceUsed > 0.005 && (
              <p className="strip">
                {formatCurrency(balanceUsed)} das contas do mês saíram do saldo que já estava no banco
                {balanceUsedEstimated ? ' (estimativa)' : ''}.
              </p>
            )}
          </>
        )}
      </Sheet>

      <Sheet title="Prestações acabando" flush>
        {endingInstError ? (
          <Empty>Não deu pra carregar as prestações. Recarrega a página pra tentar de novo.</Empty>
        ) : endingInst && (endingInst.endingSoon?.length ?? 0) > 0 ? (
          <>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Compra</th>
                  <th>Parcela</th>
                  <th>Última em</th>
                  <th className="num">Por mês</th>
                </tr>
              </thead>
              <tbody>
                {endingInst.endingSoon.map((g: any, i: number) => (
                  <tr key={i}>
                    <td className="font-medium">{g.description}</td>
                    <td className="text-ink-2">{g.currentInstallment} de {g.totalInstallments}</td>
                    <td className="text-ink-2">{dayjs(g.endsAt).format('MM/YYYY')}</td>
                    <td className="num">{formatCurrency(g.monthlyAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Quando todas acabarem, sobram por mês</td>
                  <td className="num text-paid">{formatCurrency(endingInst.totalMonthlyFreed)}</td>
                </tr>
              </tfoot>
            </table>
            {endingInst.savings?.length > 0 && (
              <p className="strip text-[15px] text-ink-2">
                Vai aliviando aos poucos: {endingInst.savings.map((sv: any) => `${formatCurrency(sv.freed)} a partir de ${monthLabel(sv.month)}`).join(', ')}.
              </p>
            )}
          </>
        ) : (
          <Empty>Nenhuma prestação acaba nos próximos meses.</Empty>
        )}
      </Sheet>

      <div className="grid items-start gap-x-14 gap-y-10 lg:grid-cols-2">
        {yearAnalysis && (
          <Sheet title={`Como foi ${dayjs().year()} até aqui`} flush>
            <div className="cells border-t border-line grid-cols-2 pt-5">
              <Cell label="Mês mais caro" hint={yearAnalysis.worstMonth[0]}><Figure value={yearAnalysis.worstMonth[1]} /></Cell>
              <Cell label="Mês mais barato" hint={yearAnalysis.bestMonth[0]}><Figure value={yearAnalysis.bestMonth[1]} /></Cell>
              <Cell label="Onde mais gastaram" hint={yearAnalysis.topCategory[0]}><Figure value={yearAnalysis.topCategory[1]} /></Cell>
              <Cell label="Em média, por mês"><Figure value={yearAnalysis.avgPerMonth} /></Cell>
            </div>
          </Sheet>
        )}

        {tip && (
          <Sheet title="Onde dá pra cortar" note="sugestão da IA" className="iasconta-ai-tip">
            <p className="text-[17px] leading-relaxed">{tip.tip}</p>
            {tip.topCategories.length > 0 && (
              <p className="mt-4 text-sm text-ink-2">
                Onde mais foi dinheiro este mês: {tip.topCategories.map((c) => `${c.name} (${formatCurrency(c.total)})`).join(', ')}.
              </p>
            )}
          </Sheet>
        )}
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
    </div>
  );
}
