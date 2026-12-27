import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { CalendarioMes } from '../components/Calendario';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from '../hooks/usePluggyAutoSync';
import BillForm from '../components/BillForm';
import ConfirmModal from '../components/ConfirmModal';
import { CalendarClock, Check, CircleCheck, Pencil, Trash2, Undo2, X } from 'lucide-react';
import dayjs from 'dayjs';
import { useOnboarding } from '../hooks/useOnboarding';
import { Cell, Empty, Field, Figure, Loading, MonthStepper, PageHead, Sheet, OpcoesQuem, Situacao, nomeDoMes, Quem, plural } from '../components/ui';

interface Bill {
  id: string;
  name: string;
  source?: 'MANUAL' | 'PLUGGY' | string;
  paymentMethod?: string | null;
  amount: number;
  dueDate: string;
  isRecurring: boolean;
  isShared: boolean;
  isPaid: boolean;
  person: string | null;
  totalInstallments: number;
  currentInstallment: number;
  category?: { id: string; name: string } | null;
}

// A fatura oficial (Pluggy) "cobre" o cartão quando o método normalizado
// bate; bills antigas sem paymentMethod caem no fallback por nome.
function billCoversMethod(b: Bill, pm: string): boolean {
  if (b.source !== 'PLUGGY') return false;
  return b.paymentMethod
    ? String(b.paymentMethod).toLowerCase() === String(pm).toLowerCase()
    : b.name.toLowerCase().includes(String(pm).toLowerCase());
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

interface ForecastCard {
  paymentMethod: string;
  total: number;
  count: number;
  month: string;
}

/** Nome e valor, pra ninguém apagar a linha errada. */
const descreve = (b?: { name: string; amount: number }) => (b ? `${b.name}, de ${formatCurrency(b.amount)},` : 'A linha');

export default function Bills() {

  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('bills', [
    { target: '.iasconta-total-pendente', title: 'Quanto falta pagar', description: 'É a soma do que ainda não foi pago no mês. A fatura do cartão já entra, mesmo antes de fechar.' },
    { target: '.iasconta-forecast-cards', title: 'Fatura que ainda não fechou', description: 'É a soma das compras do cartão até agora. “Pôr na lista” cria a conta, e tu pode mudar o valor depois.' },
    { target: '.iasconta-paid-toggle', title: 'Marcar como paga', description: 'O botão “Paguei” só marca a conta como paga no IAsConta. O pagamento tu faz no banco.' },
    { target: '.iasconta-bill-amount', title: 'Corrigir o valor', description: 'Clica no valor e digita o certo. Serve pra quando a fatura fecha diferente do previsto.' },
  ]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [forecasts, setForecasts] = useState<ForecastCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  // O mês mora no endereço: o calendário manda pra cá e o Voltar do navegador funciona.
  const [endereco, setEndereco] = useSearchParams();
  const mesPedido = /^\d{4}-(0[1-9]|1[0-2])$/.test(endereco.get('mes') || '') ? dayjs(`${endereco.get('mes')}-01`) : dayjs();
  const monthFilter = mesPedido.month() + 1;
  const yearFilter = mesPedido.year();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<string | string[] | null>(null);
  const [editingAmount, setEditingAmount] = useState<{ id: string; value: string } | null>(null);
  const [editingBill, setEditingBill] = useState<{ id: string; name: string; amount: string; dueDate: string; person: string } | null>(null);

  useEffect(() => { setSelected(new Set()); }, [monthFilter, yearFilter]);
  function goToMonth(ym: string) {
    setEndereco({ mes: ym }, { replace: true });
  }

  async function loadBills(silent = false) {
    if (!silent) setLoading(true);
    try {
      const data = await api('/api/bills');
      setBills(Array.isArray(data) ? data : []);
    } catch { setBills([]); }
    finally { if (!silent) setLoading(false); }
  }

  // Polling só com o sync automático (webhook da Pluggy) ativo.
  const autoSync = usePluggyAutoSync();
  useAutoRefresh(loadBills, [], {
    pollMs: PLUGGY_POLL_MS,
    enabled: autoSync,
    onPoll: () => loadBills(true),
  });

  // Faturas previstas por mês: enquanto a fatura oficial (Pluggy) não é
  // publicada em Contas a pagar, mostra a projeção dos lançamentos do cartão.
  // Busca o mês atual e o anterior (fatura acumulando do ciclo aberto).
  async function loadForecasts(currentBills?: Bill[]) {
    try {
      const months = [0, -1].map((d) => dayjs().add(d, 'month').format('YYYY-MM'));
      const results = await Promise.all(
        months.map((m) => api<any[]>('/api/transactions/card-cycle?month=' + m).then((cards) => ({ m, cards })))
      );
      const base = currentBills ?? bills;
      const list: ForecastCard[] = [];
      for (const { m, cards } of results) {
        for (const c of cards || []) {
          if (!c.total || !c.count) continue;
          const official = base.some(
            (b) => billCoversMethod(b, c.paymentMethod) && dayjs(b.dueDate).format('YYYY-MM') === m
          );
          if (!official) {
            list.push({ paymentMethod: c.paymentMethod, total: c.total, count: c.count, month: m });
          }
        }
      }
      setForecasts(list);
    } catch {
      // silencioso: card prevista é auxiliar
    }
  }
  useEffect(() => { loadForecasts(); }, [bills]);

  // Registra a fatura prevista como Conta a Pagar real (MANUAL, editavel).
  // A partir dai ela entra no Total Pendente E no dashboard (Despesas do mes),
  // e pode ter o valor corrigido direto na tabela.
  async function handleRegisterForecast(f: ForecastCard) {
    const [y, m] = f.month.split('-').map(Number);
    const dueDate = dayjs(`${y}-${String(m).padStart(2, '0')}-10T12:00:00.000Z`).toISOString();
    // Mesmo formato da fatura oficial ("out. de 2026") + paymentMethod, para o
    // sync remover a prevista automaticamente quando a oficial chegar.
    const monthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('pt-BR', {
      month: 'short',
      year: 'numeric',
    });
    await api('/api/bills', {
      method: 'POST',
      body: JSON.stringify({
        name: `Fatura ${f.paymentMethod} — prevista ${monthLabel}`,
        amount: f.total,
        dueDate,
        isPaid: false,
        paymentMethod: f.paymentMethod,
      }),
    });
    setForecasts((prev: ForecastCard[]) => prev.filter((x) => !(x.paymentMethod === f.paymentMethod && x.month === f.month)));
    loadBills();
  }

  async function togglePaid(bill: Bill) {
    await api(`/api/bills/${bill.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isPaid: !bill.isPaid }),
    });
    loadBills();
  }

  function handleDeleteRequest(ids: string | string[]) {
    setDeleteTarget(ids);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const ids = Array.isArray(deleteTarget) ? deleteTarget : [deleteTarget];
    for (const id of ids) {
      await api(`/api/bills/${id}`, { method: 'DELETE' });
    }
    setDeleteTarget(null);
    setSelected(new Set());
    loadBills();
  }

  async function handleSave(data: {
    name: string;
    amount: number;
    dueDate: string;
    person?: string | null;
    categoryId?: string | null;
    totalInstallments?: number;
    currentInstallment?: number;
  }) {
    await api('/api/bills', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setShowForm(false);
    loadBills();
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Marca ou desmarca só as contas daquela lista. */
  function marcarTodas(linhas: { id: string }[]) {
    const todas = linhas.every((b) => selected.has(b.id));
    const nova = new Set(selected);
    linhas.forEach((b) => (todas ? nova.delete(b.id) : nova.add(b.id)));
    setSelected(nova);
  }

  async function handleAmountSave(billId: string) {
    if (!editingAmount) return;
    const newAmount = parseFloat(editingAmount.value);
    if (isNaN(newAmount) || newAmount <= 0) {
      setEditingAmount(null);
      return;
    }
    await api(`/api/bills/${billId}`, {
      method: 'PUT',
      body: JSON.stringify({ amount: newAmount }),
    });
    setEditingAmount(null);
    loadBills();
  }

  async function handleBillSave(billId: string) {
    if (!editingBill) return;
    const newAmount = parseFloat(editingBill.amount);
    if (isNaN(newAmount) || newAmount <= 0) { setEditingBill(null); return; }
    const payload: Record<string, unknown> = {
      name: editingBill.name.trim() || undefined,
      amount: newAmount,
      person: editingBill.person || null,
    };
    if (editingBill.dueDate) payload.dueDate = dayjs(editingBill.dueDate).toISOString();
    await api(`/api/bills/${billId}`, { method: 'PUT', body: JSON.stringify(payload) });
    setEditingBill(null);
    loadBills();
  }

  function openBillEdit(b: { id: string; name: string; amount: number; dueDate: Date | string }) {
    setEditingAmount(null);
    setEditingBill({
      id: b.id,
      name: b.name,
      amount: String(b.amount),
      dueDate: dayjs(b.dueDate).format('YYYY-MM-DD'),
      person: 'person' in b ? (b as unknown as { person?: string }).person ?? '' : '',
    });
  }

  // Faturas previstas do mês (cartões) — enquanto a oficial não é publicada

const filteredBills = bills.filter((b) => {
    const billMonth = dayjs(b.dueDate).month() + 1;
    const billYear = dayjs(b.dueDate).year();
    return billMonth === monthFilter && billYear === yearFilter;
  });

  // Conta que mudou de mês sai da tela e não pode ser apagada junto com as marcadas.
  const marcadas = filteredBills.filter((b) => selected.has(b.id)).map((b) => b.id);

  const pending = filteredBills.filter((b) => !b.isPaid);
  const paid = filteredBills.filter((b) => b.isPaid);
  const overdue = pending.filter((b) => dayjs(b.dueDate).isBefore(dayjs(), 'day'));

  const totalPending = pending.reduce((sum, b) => sum + b.amount, 0);

  // Faturas previstas do mês filtrado (oficial ainda não publicada): entram no
  // Total Pendente para o planejamento bater com a realidade do mês.
  const forecastKey = `${yearFilter}-${String(monthFilter).padStart(2, '0')}`;
  const hasOfficialFor = (pm: string) => bills.some(
    (b) => billCoversMethod(b, pm) && dayjs(b.dueDate).format('YYYY-MM') === forecastKey
  );
  const monthForecasts = forecasts.filter(
    (f: ForecastCard) => f.month === forecastKey && !hasOfficialFor(f.paymentMethod)
  );
  const totalForecast = monthForecasts.reduce((sum: number, f: ForecastCard) => sum + (f.total || 0), 0);
  const totalPaid = paid.reduce((sum, b) => sum + b.amount, 0);

  const deleteMessage = Array.isArray(deleteTarget) && deleteTarget.length > 1
    ? `As ${deleteTarget.length} contas marcadas vão ser apagadas. Depois não dá pra voltar atrás.`
    : `${descreve(bills.find((b) => b.id === String(deleteTarget)))} vai ser apagada. Depois não dá pra voltar atrás.`;

  const tabela = (linhas: typeof filteredBills) => (
    <table className="ledger">
      <thead>
        <tr>
          <th className="w-7 sm:w-10">
            <input
              type="checkbox"
              aria-label="Marcar todas"
              checked={linhas.length > 0 && linhas.every((b) => selected.has(b.id))}
              onChange={() => marcarTodas(linhas)}
            />
          </th>
          <th className="w-1/2 @min-[900px]:w-auto">Conta</th>
          <th className="hidden @min-[900px]:w-[70px] @min-[650px]:table-cell">Vence</th>
          <th className="hidden @min-[900px]:w-[108px] @min-[780px]:table-cell">De quem</th>
          <th className="hidden @min-[900px]:w-[92px] @min-[780px]:table-cell">Parcela</th>
          <th className="hidden @min-[900px]:w-[150px] @min-[650px]:table-cell">Situação</th>
          <th className="num @min-[900px]:w-[110px]">Valor</th>
          <th className="num hidden @min-[900px]:w-[184px] @min-[650px]:table-cell"><span className="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((b) => {
          const isOverdue = !b.isPaid && dayjs(b.dueDate).isBefore(dayjs(), 'day');
          const isSelected = selected.has(b.id);
          const isEditing = editingAmount?.id === b.id;
          const isEditingBill = editingBill?.id === b.id;
          const status = <Situacao paga={b.isPaid} vence={b.dueDate} />;

          if (isEditingBill) {
            return (
              <tr key={b.id}>
                <td colSpan={8}>
                  <form
                    className="flex flex-wrap items-end gap-3 py-2"
                    onSubmit={(e) => { e.preventDefault(); handleBillSave(b.id); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') setEditingBill(null); }}
                  >
                    <Field label="Conta">
                      <input type="text" value={editingBill.name} onChange={(e) => setEditingBill({ ...editingBill, name: e.target.value })} autoFocus className="input" />
                    </Field>
                    <Field label="Vence">
                      <input type="date" value={editingBill.dueDate} onChange={(e) => setEditingBill({ ...editingBill, dueDate: e.target.value })} className="input" />
                    </Field>
                    <Field label="De quem">
                      <select value={editingBill.person} onChange={(e) => setEditingBill({ ...editingBill, person: e.target.value })} className="input">
                        <option value="">Não informado</option>
                        <OpcoesQuem />
                      </select>
                    </Field>
                    <Field label="Valor (R$)">
                      <input type="number" step="0.01" min="0.01" value={editingBill.amount} onChange={(e) => setEditingBill({ ...editingBill, amount: e.target.value })} className="input" />
                    </Field>
                    <button type="submit" className="btn btn-ink">Salvar</button>
                    <button type="button" onClick={() => setEditingBill(null)} className="btn">Cancelar</button>
                  </form>
                </td>
              </tr>
            );
          }

          return (
            <tr key={b.id} className={isSelected ? 'bg-mark-soft' : ''}>
              <td>
                <input type="checkbox" aria-label={`Marcar ${b.name}`} checked={isSelected} onChange={() => toggleSelect(b.id)} />
              </td>
              <td className="nome">
                <span className={`font-semibold ${b.isPaid ? 'text-ink-2' : ''}`}>{b.name}</span>
                <span className="flex items-center gap-1.5 text-[15px] text-ink-2">
                  <span className="@min-[780px]:hidden"><Quem p={b.person} size={20} /></span>
                  <span>
                    {[b.category?.name, b.isRecurring && 'todo mês'].filter(Boolean).join(', ')}
                    {b.totalInstallments > 1 && <span className="@min-[780px]:hidden">, {b.currentInstallment} de {b.totalInstallments}</span>}
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-2 whitespace-nowrap text-[15px] text-ink-2 @min-[650px]:hidden">
                  {b.isPaid && <span>{dayjs(b.dueDate).format('DD/MM')}</span>}
                  {status}
                </span>
                <span className="mt-2 flex items-center gap-4 @min-[650px]:hidden">
                  {!b.isPaid && <button type="button" aria-label={`Paguei ${b.name}`} onClick={() => togglePaid(b)} className={`btn btn-sm ${isOverdue ? 'btn-ink' : ''}`}>Paguei</button>}
                  {b.isPaid && <button type="button" onClick={() => togglePaid(b)} className="link py-1 text-[15px]" aria-label={`${b.name} não foi paga`}>Não paguei</button>}
                  <button type="button" onClick={() => openBillEdit(b)} className="link py-1 text-[15px]" aria-label={`Editar ${b.name}`}>Editar</button>
                </span>
              </td>
              <td className={`hidden @min-[650px]:table-cell ${isOverdue ? 'font-semibold text-due' : 'text-ink-2'}`}>{dayjs(b.dueDate).format('DD/MM')}</td>
              <td className="hidden @min-[780px]:table-cell text-ink-2"><Quem p={b.person} size={26} nome /></td>
              <td className="hidden @min-[780px]:table-cell whitespace-nowrap text-ink-2">{b.totalInstallments > 1 ? `${b.currentInstallment} de ${b.totalInstallments}` : ''}</td>
              <td className="hidden @min-[650px]:table-cell">{status}</td>
              <td className="num font-medium">
                {isEditing ? (
                  <div className="flex flex-wrap items-center justify-end gap-1 @min-[900px]:flex-nowrap">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={editingAmount.value}
                        onChange={(e) => setEditingAmount({ id: b.id, value: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleAmountSave(b.id); if (e.key === 'Escape') setEditingAmount(null); }}
                        autoFocus
                        aria-label="Novo valor"
                        className="input !w-24 !px-3 text-right @min-[320px]:!w-28"
                      />
                      <button type="button" onClick={() => handleAmountSave(b.id)} aria-label="Salvar valor" className="icon-btn"><Check className="h-4 w-4" /></button>
                      <button type="button" onClick={() => setEditingAmount(null)} aria-label="Cancelar" className="icon-btn"><X className="h-4 w-4" /></button>
                    </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingAmount({ id: b.id, value: String(b.amount) })}
                    className="hover:underline iasconta-bill-amount"
                    title="Editar valor"
                  >
                    {formatCurrency(b.amount)}
                  </button>
                )}
              </td>
              <td className="num hidden @min-[650px]:table-cell">
                <span className="flex items-center justify-end gap-0.5">
                  {!b.isPaid && (
                    <button type="button" aria-label={`Paguei ${b.name}`} onClick={() => togglePaid(b)} className={`btn btn-sm mr-1 iasconta-paid-toggle ${isOverdue ? 'btn-ink' : ''}`} title="Marcar como pago">
                      Paguei
                    </button>
                  )}
                  {b.isPaid && (
                    <button type="button" onClick={() => togglePaid(b)} className="icon-btn" title="Não paguei ainda" aria-label={`${b.name} não foi paga`}>
                      <Undo2 className="h-4 w-4" />
                    </button>
                  )}
                  <button type="button" onClick={() => openBillEdit(b)} className="icon-btn " title="Editar conta" aria-label={`Editar ${b.name}`}>
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => handleDeleteRequest(b.id)} className="icon-btn icon-btn-due " title="Apagar conta" aria-label={`Apagar ${b.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className="space-y-4">
      {onboarding}
      <PageHead title="Contas" beside={<MonthStepper value={forecastKey} onChange={goToMonth} />}>
        <button type="button" onClick={() => setShowForm(true)} className="btn btn-ink">Nova conta</button>
      </PageHead>

      <section>
        <div className="cells grid-cols-2 sm:grid-cols-3">
          <Cell
            label="Falta pagar"
            forte
            className="iasconta-total-pendente max-sm:col-span-2"
            hint={totalForecast > 0
              ? `${formatCurrency(totalPending)} em ${plural(pending.length, 'conta', 'contas')} e ${formatCurrency(totalForecast)} de fatura que ainda não fechou`
              : plural(pending.length, 'conta', 'contas')}
          >
            <Figure value={totalPending + totalForecast} large />
          </Cell>
          <Cell cor="entrada" label="Já pago" hint={plural(paid.length, 'conta', 'contas')}>
            <Figure value={totalPaid} />
          </Cell>
          <Cell
            cor={overdue.length > 0 ? 'atraso' : 'ajuste'}
            label="Atrasado"
            hint={overdue.length > 0 ? overdue.map((b) => b.name).join(', ') : 'Nada atrasado'}
          >
            <Figure value={overdue.reduce((s, b) => s + b.amount, 0)} />
          </Cell>
        </div>
      </section>

      {/* Fatura do cartão que o banco ainda não publicou */}
      {monthForecasts.map((f) => (
        <div key={f.paymentMethod + f.month} className="note note-mark flex flex-wrap items-center justify-between gap-x-6 gap-y-3 iasconta-forecast-cards">
          <div>
            <p>
              <strong>Fatura {f.paymentMethod} deve fechar em {formatCurrency(f.total)}</strong>
            </p>
            <p className="text-ink-2">
              {f.count === 1 ? 'É 1 compra' : `São ${f.count} compras`} até agora. O banco ainda não fechou a fatura.
            </p>
          </div>
          <button type="button" onClick={() => handleRegisterForecast(f)} className="btn">Pôr na lista</button>
        </div>
      ))}

      {marcadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{plural(marcadas.length, 'conta marcada', 'contas marcadas')}</span>
          <button type="button" onClick={() => handleDeleteRequest(marcadas)} className="btn btn-due btn-sm">Apagar</button>
          <button type="button" onClick={() => setSelected(new Set())} className="link text-[15px]">Desmarcar</button>
        </div>
      )}

      {loading ? (
        <Loading />
      ) : filteredBills.length === 0 ? (
        <Sheet flush>
          <Empty>
            Nenhuma conta em {nomeDoMes(forecastKey)}.{' '}
            <button type="button" onClick={() => setShowForm(true)} className="link">Anotar a primeira</button>
          </Empty>
        </Sheet>
      ) : (
        <div className="duplo">
          <CalendarioMes mes={forecastKey} contas={filteredBills} semLista className="duplo-lado" />
          <div className="min-w-0 space-y-4">
            {pending.length > 0 && (
              <Sheet title="Contas abertas" note={<span className="money">{formatCurrency(totalPending)}</span>} cor="conta" Icon={CalendarClock} flush>{tabela(pending)}</Sheet>
            )}
            {paid.length > 0 && (
              <Sheet title="Já pagas" note={<span className="money">{formatCurrency(totalPaid)}</span>} cor="entrada" Icon={CircleCheck} flush>{tabela(paid)}</Sheet>
            )}
          </div>
        </div>
      )}

      {showForm && <BillForm onSave={handleSave} onClose={() => setShowForm(false)} />}

      {deleteTarget && (
        <ConfirmModal
          title={Array.isArray(deleteTarget) && deleteTarget.length > 1 ? 'Apagar contas' : 'Apagar conta'}
          message={deleteMessage}
          confirmLabel="Apagar"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
