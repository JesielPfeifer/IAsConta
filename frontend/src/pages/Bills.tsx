import { useState, useEffect } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from '../hooks/usePluggyAutoSync';
import BillForm from '../components/BillForm';
import ConfirmModal from '../components/ConfirmModal';
import { Check, Trash2, Pencil, X } from 'lucide-react';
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
  const [monthFilter, setMonthFilter] = useState(dayjs().month() + 1);
  const [yearFilter, setYearFilter] = useState(dayjs().year());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<string | string[] | null>(null);
  const [editingAmount, setEditingAmount] = useState<{ id: string; value: string } | null>(null);
  const [editingBill, setEditingBill] = useState<{ id: string; name: string; amount: string; dueDate: string; person: string } | null>(null);

  function goToMonth(ym: string) {
    const [y, m] = ym.split('-').map(Number);
    setYearFilter(y);
    setMonthFilter(m);
    setSelected(new Set());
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

  function toggleSelectAll() {
    if (selected.size === filteredBills.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filteredBills.map(b => b.id)));
    }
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
    : 'A conta vai ser apagada. Depois não dá pra voltar atrás.';

  return (
    <div className="space-y-8">
      {onboarding}
      <PageHead title="Contas" beside={<MonthStepper value={forecastKey} onChange={goToMonth} />}>
        <button type="button" onClick={() => setShowForm(true)} className="btn btn-ink">Nova conta</button>
      </PageHead>

      <section>
        <div className="cells grid-cols-2 sm:grid-cols-3">
          <Cell
            label="Falta pagar"
            className="iasconta-total-pendente max-sm:col-span-2"
            hint={totalForecast > 0
              ? `${plural(pending.length, 'conta', 'contas')} e ${formatCurrency(totalForecast)} de fatura que ainda não fechou`
              : plural(pending.length, 'conta', 'contas')}
          >
            <Figure value={totalPending + totalForecast} large />
          </Cell>
          <Cell label="Já pago" hint={plural(paid.length, 'conta', 'contas')}>
            <Figure value={totalPaid} className="text-paid" />
          </Cell>
          <Cell
            label="Atrasado"
            hint={overdue.length > 0 ? overdue.map((b) => b.name).join(', ') : 'Nada atrasado'}
          >
            <Figure value={overdue.reduce((s, b) => s + b.amount, 0)} className={overdue.length > 0 ? 'text-due' : ''} />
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

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{plural(selected.size, 'conta marcada', 'contas marcadas')}</span>
          <button type="button" onClick={() => handleDeleteRequest(Array.from(selected))} className="btn btn-due btn-sm">Apagar</button>
          <button type="button" onClick={() => setSelected(new Set())} className="link text-[15px]">Desmarcar</button>
        </div>
      )}

      <Sheet flush>
        {loading ? (
          <Loading />
        ) : filteredBills.length === 0 ? (
          <Empty>
            Nenhuma conta em {nomeDoMes(forecastKey)}.{' '}
            <button type="button" onClick={() => setShowForm(true)} className="link">Anotar a primeira</button>
          </Empty>
        ) : (
          <table className="ledger">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Marcar todas"
                    checked={selected.size === filteredBills.length && filteredBills.length > 0}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="max-sm:w-full">Conta</th>
                <th className="hidden sm:table-cell">Vence</th>
                <th className="hidden lg:table-cell">De quem</th>
                <th className="hidden lg:table-cell">Parcela</th>
                <th className="hidden sm:table-cell">Situação</th>
                <th className="num">Valor</th>
                <th className="num"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {[...pending, ...paid].map((b) => {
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
                    <td>
                      <span className={`font-semibold ${b.isPaid ? 'text-ink-2' : ''}`}>{b.name}</span>
                      <span className="block text-[14.5px] text-ink-2">
                        {[b.category?.name, b.isRecurring && 'todo mês'].filter(Boolean).join(', ')}
                      </span>
                      <span className="mt-1 flex items-center gap-2 whitespace-nowrap text-[14.5px] text-ink-2 sm:hidden">
                        {b.isPaid && <span>{dayjs(b.dueDate).format('DD/MM')}</span>}
                        {status}
                      </span>
                      <button type="button" onClick={() => openBillEdit(b)} className="link mt-1.5 text-[14.5px] sm:hidden" aria-label={`Editar ${b.name}`}>Editar</button>
                    </td>
                    <td className={`hidden sm:table-cell ${isOverdue ? 'font-semibold text-due' : 'text-ink-2'}`}>{dayjs(b.dueDate).format('DD/MM')}</td>
                    <td className="hidden lg:table-cell text-ink-2"><Quem p={b.person} size={26} nome /></td>
                    <td className="hidden lg:table-cell text-ink-2">{b.totalInstallments > 1 ? `${b.currentInstallment} de ${b.totalInstallments}` : ''}</td>
                    <td className="hidden sm:table-cell">{status}</td>
                    <td className="num font-medium">
                      {isEditing ? (
                        <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={editingAmount.value}
                              onChange={(e) => setEditingAmount({ id: b.id, value: e.target.value })}
                              onKeyDown={(e) => { if (e.key === 'Enter') handleAmountSave(b.id); if (e.key === 'Escape') setEditingAmount(null); }}
                              autoFocus
                              aria-label="Novo valor"
                              className="input !w-28 text-right"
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
                    <td className="num">
                      <span className="flex items-center justify-end gap-0.5">
                        {!b.isPaid && (
                          <button type="button" onClick={() => togglePaid(b)} className={`btn btn-sm mr-1 iasconta-paid-toggle ${isOverdue ? 'btn-due-solid' : ''}`} title="Marcar como pago">
                            Paguei
                          </button>
                        )}
                        <button type="button" onClick={() => openBillEdit(b)} className="icon-btn !hidden sm:!inline-flex" title="Editar conta" aria-label={`Editar ${b.name}`}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => handleDeleteRequest(b.id)} className="icon-btn icon-btn-due !hidden sm:!inline-flex" title="Apagar conta" aria-label={`Apagar ${b.name}`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Sheet>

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
