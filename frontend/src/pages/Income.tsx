import { useState, useEffect } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import BillForm from '../components/BillForm';
import ConfirmModal from '../components/ConfirmModal';
import { Check, Trash2, X } from 'lucide-react';
import dayjs from 'dayjs';
import { useOnboarding } from '../hooks/useOnboarding';
import { Cell, Empty, Figure, Loading, MonthStepper, PageHead, Sheet, nomeDoMes, Quem, plural } from '../components/ui';

interface IncomeEntry {
  id: string;
  name: string;
  source?: 'MANUAL' | 'PLUGGY' | string;
  amount: number;
  dueDate: string;
  isRecurring: boolean;
  isShared: boolean;
  isReceived: boolean;
  person: string | null;
  totalInstallments: number;
  currentInstallment: number;
  category?: { id: string; name: string } | null;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export default function Income() {

  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('income', [
    { target: '.iasconta-income-new', title: 'Cadastrar o que vai entrar', description: 'Aluguel, venda, amigo que ficou de pagar. Põe a data e de quem é.' },
    { target: '.iasconta-received-toggle', title: 'Caiu na conta?', description: 'Clica em “Recebi” e a entrada sai do que falta receber.' },
  ]);
  const [entries, setEntries] = useState<IncomeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [monthFilter, setMonthFilter] = useState(dayjs().month() + 1);
  const [yearFilter, setYearFilter] = useState(dayjs().year());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<string | string[] | null>(null);
  const [editingAmount, setEditingAmount] = useState<{ id: string; value: string } | null>(null);

  const monthKey = `${yearFilter}-${String(monthFilter).padStart(2, '0')}`;

  function goToMonth(ym: string) {
    const [y, m] = ym.split('-').map(Number);
    setYearFilter(y);
    setMonthFilter(m);
    setSelected(new Set());
  }

  async function loadEntries() {
    setLoading(true);
    try {
      const data = await api('/api/income-entries');
      setEntries(Array.isArray(data) ? data : []);
    } catch { setEntries([]); }
    finally { setLoading(false); }
  }

  useAutoRefresh(loadEntries, []);

  async function toggleReceived(entry: IncomeEntry) {
    await api(`/api/income-entries/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isReceived: !entry.isReceived }),
    });
    loadEntries();
  }

  function handleDeleteRequest(ids: string | string[]) {
    setDeleteTarget(ids);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const ids = Array.isArray(deleteTarget) ? deleteTarget : [deleteTarget];
    for (const id of ids) {
      await api(`/api/income-entries/${id}`, { method: 'DELETE' });
    }
    setDeleteTarget(null);
    setSelected(new Set());
    loadEntries();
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
    await api('/api/income-entries', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setShowForm(false);
    loadEntries();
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
    if (selected.size === filteredEntries.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filteredEntries.map(b => b.id)));
    }
  }

  async function handleAmountSave(id: string) {
    if (!editingAmount) return;
    const newAmount = parseFloat(editingAmount.value);
    if (isNaN(newAmount) || newAmount <= 0) {
      setEditingAmount(null);
      return;
    }
    await api(`/api/income-entries/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ amount: newAmount }),
    });
    setEditingAmount(null);
    loadEntries();
  }

  const filteredEntries = entries.filter((b) => {
    const eMonth = dayjs(b.dueDate).month() + 1;
    const eYear = dayjs(b.dueDate).year();
    return eMonth === monthFilter && eYear === yearFilter;
  });

  const pending = filteredEntries.filter((b) => !b.isReceived);
  const received = filteredEntries.filter((b) => b.isReceived);

  const totalPending = pending.reduce((sum, b) => sum + b.amount, 0);
  const totalReceived = received.reduce((sum, b) => sum + b.amount, 0);

  const deleteMessage = Array.isArray(deleteTarget) && deleteTarget.length > 1
    ? `As ${deleteTarget.length} entradas marcadas vão ser apagadas. Depois não dá pra voltar atrás.`
    : 'A entrada vai ser apagada. Depois não dá pra voltar atrás.';

  return (
    <div className="space-y-8">
      {onboarding}
      <PageHead title="Contas a receber" beside={<MonthStepper value={monthKey} onChange={goToMonth} />}>
        <button type="button" onClick={() => setShowForm(true)} className="btn btn-ink iasconta-income-new">Anotar entrada</button>
      </PageHead>

      <section>
        <div className="cells grid-cols-2">
          <Cell label="Falta receber" hint={plural(pending.length, 'ainda não caiu', 'ainda não caíram')}>
            <Figure value={totalPending} large />
          </Cell>
          <Cell label="Já caiu na conta" hint={plural(received.length, 'já veio', 'já vieram')}>
            <Figure value={totalReceived} className="text-paid" />
          </Cell>
        </div>
      </section>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{plural(selected.size, 'entrada marcada', 'entradas marcadas')}</span>
          <button type="button" onClick={() => handleDeleteRequest(Array.from(selected))} className="btn btn-due btn-sm">Apagar</button>
          <button type="button" onClick={() => setSelected(new Set())} className="link text-[15px]">Desmarcar</button>
        </div>
      )}

      <Sheet flush>
        {loading ? (
          <Loading />
        ) : filteredEntries.length === 0 ? (
          <Empty>
            Nada a receber em {nomeDoMes(monthKey)}.{' '}
            <button type="button" onClick={() => setShowForm(true)} className="link">Anotar uma entrada</button>
          </Empty>
        ) : (
          <table className="ledger">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Marcar todas"
                    checked={selected.size === filteredEntries.length && filteredEntries.length > 0}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="max-sm:w-full">De onde vem</th>
                <th className="hidden sm:table-cell">Quando</th>
                <th className="hidden lg:table-cell">De quem</th>
                <th className="hidden lg:table-cell">Parcela</th>
                <th className="hidden sm:table-cell">Situação</th>
                <th className="num">Valor</th>
                <th className="num"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {[...pending, ...received].map((b) => {
                const isSelected = selected.has(b.id);
                const isEditing = editingAmount?.id === b.id;
                const status = b.isReceived ? (
                  <span className="tag">Recebido</span>
                ) : (
                  <span className="text-ink-2">Ainda não caiu</span>
                );
                return (
                  <tr key={b.id} className={isSelected ? 'bg-mark-soft' : ''}>
                    <td>
                      <input type="checkbox" aria-label={`Marcar ${b.name}`} checked={isSelected} onChange={() => toggleSelect(b.id)} />
                    </td>
                    <td>
                      <span className={`font-medium ${b.isReceived ? 'text-ink-2' : ''}`}>{b.name}</span>
                      <span className="block text-[14.5px] text-ink-2">
                        {[b.category?.name, b.isRecurring && 'todo mês'].filter(Boolean).join(', ')}
                      </span>
                      <span className="mt-1 flex items-center gap-2 whitespace-nowrap text-[14.5px] text-ink-2 sm:hidden">
                        {dayjs(b.dueDate).format('DD/MM')} {status}
                      </span>
                    </td>
                    <td className="hidden sm:table-cell text-ink-2">{dayjs(b.dueDate).format('DD/MM')}</td>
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
                        <button type="button" onClick={() => setEditingAmount({ id: b.id, value: String(b.amount) })} className="hover:underline" title="Editar valor">
                          {formatCurrency(b.amount)}
                        </button>
                      )}
                    </td>
                    <td className="num">
                      <span className="flex items-center justify-end gap-0.5">
                        {!b.isReceived && (
                          <button type="button" onClick={() => toggleReceived(b)} className="btn btn-sm mr-1 iasconta-received-toggle" title="Marcar como recebido">
                            Recebi
                          </button>
                        )}
                        <button type="button" onClick={() => handleDeleteRequest(b.id)} className="icon-btn icon-btn-due !hidden sm:!inline-flex" title="Apagar" aria-label={`Apagar ${b.name}`}>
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

      {showForm && <BillForm title="Anotar entrada" quem="Quem recebe" onSave={handleSave} onClose={() => setShowForm(false)} />}

      {deleteTarget && (
        <ConfirmModal
          title={Array.isArray(deleteTarget) && deleteTarget.length > 1 ? 'Apagar entradas' : 'Apagar entrada'}
          message={deleteMessage}
          confirmLabel="Apagar"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
