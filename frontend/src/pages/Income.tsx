import { useState, useEffect } from 'react';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import BillForm from '../components/BillForm';
import ConfirmModal from '../components/ConfirmModal';
import { Check, CircleCheck, HandCoins, Trash2, Undo2, X } from 'lucide-react';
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

/** Nome e valor, pra ninguém apagar a linha errada. */
const descreve = (b?: { name: string; amount: number }) => (b ? `${b.name}, de ${formatCurrency(b.amount)},` : 'A linha');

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

  async function loadEntries(silent = false) {
    if (!silent) setLoading(true);
    try {
      const data = await api('/api/income-entries');
      setEntries(Array.isArray(data) ? data : []);
    } catch { setEntries([]); }
    finally { setLoading(false); }
  }

  useAutoRefresh(loadEntries, [], { onPoll: () => loadEntries(true) });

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

  /** Marca ou desmarca só as entradas daquela lista. */
  function marcarTodas(linhas: { id: string }[]) {
    const todas = linhas.every((b) => selected.has(b.id));
    const nova = new Set(selected);
    linhas.forEach((b) => (todas ? nova.delete(b.id) : nova.add(b.id)));
    setSelected(nova);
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

  // Entrada que saiu da tela não pode ser apagada junto com as marcadas.
  const marcadas = filteredEntries.filter((b) => selected.has(b.id)).map((b) => b.id);
  const pending = filteredEntries.filter((b) => !b.isReceived);
  const received = filteredEntries.filter((b) => b.isReceived);

  const totalPending = pending.reduce((sum, b) => sum + b.amount, 0);
  const totalReceived = received.reduce((sum, b) => sum + b.amount, 0);

  const deleteMessage = Array.isArray(deleteTarget) && deleteTarget.length > 1
    ? `As ${deleteTarget.length} entradas marcadas vão ser apagadas. Depois não dá pra voltar atrás.`
    : `${descreve(entries.find((b) => b.id === String(deleteTarget)))} vai ser apagada. Depois não dá pra voltar atrás.`;

  const temParcela = filteredEntries.some((b) => b.totalInstallments > 1);
  const tabela = (linhas: typeof filteredEntries) => (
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
          <th className="w-1/2 @min-[760px]:w-auto">De onde vem</th>
          <th className="hidden @min-[760px]:w-[84px] @min-[540px]:table-cell">Quando</th>
          <th className="hidden @min-[760px]:w-[120px] @min-[640px]:table-cell">De quem</th>
          {temParcela && <th className="hidden @min-[780px]:table-cell">Parcela</th>}
          <th className="num @min-[760px]:w-[116px]">Valor</th>
          <th className="num hidden @min-[760px]:w-[148px] @min-[540px]:table-cell"><span className="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((b) => {
          const isSelected = selected.has(b.id);
          const isEditing = editingAmount?.id === b.id;
          return (
            <tr key={b.id} className={isSelected ? 'bg-mark-soft' : ''}>
              <td>
                <input type="checkbox" aria-label={`Marcar ${b.name}`} checked={isSelected} onChange={() => toggleSelect(b.id)} />
              </td>
              <td className="nome">
                <span className={`font-medium ${b.isReceived ? 'text-ink-2' : ''}`}>{b.name}</span>
                <span className="block text-[15px] text-ink-2">
                  {[b.category?.name, b.isRecurring && 'todo mês'].filter(Boolean).join(', ')}
                </span>
                <span className="mt-1 flex items-center gap-2 whitespace-nowrap text-[15px] text-ink-2 @min-[640px]:hidden">
                  <Quem p={b.person} size={20} /> <span className="@min-[540px]:hidden">{dayjs(b.dueDate).format('DD/MM')}</span>
                </span>
                {!b.isReceived && (
                  <button type="button" aria-label={`Recebi ${b.name}`} onClick={() => toggleReceived(b)} className="btn btn-sm mt-2 @min-[540px]:!hidden">Recebi</button>
                )}
                {b.isReceived && (
                  <button type="button" onClick={() => toggleReceived(b)} className="link py-1 text-[15px] @min-[540px]:hidden" aria-label={`${b.name} não caiu`}>Não caiu ainda</button>
                )}
              </td>
              <td className="hidden @min-[540px]:table-cell text-ink-2">{dayjs(b.dueDate).format('DD/MM')}</td>
              <td className="hidden @min-[640px]:table-cell text-ink-2"><Quem p={b.person} size={26} nome /></td>
              {temParcela && <td className="hidden @min-[780px]:table-cell whitespace-nowrap text-ink-2">{b.totalInstallments > 1 ? `${b.currentInstallment} de ${b.totalInstallments}` : ''}</td>}
              <td className="num font-medium">
                {isEditing ? (
                  <div className="flex flex-wrap items-center justify-end gap-1 @min-[540px]:flex-nowrap">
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
                  <button type="button" onClick={() => setEditingAmount({ id: b.id, value: String(b.amount) })} className="hover:underline" title="Editar valor">
                    {formatCurrency(b.amount)}
                  </button>
                )}
              </td>
              <td className="num hidden @min-[540px]:table-cell">
                <span className="flex items-center justify-end gap-0.5">
                  {!b.isReceived && (
                    <button type="button" aria-label={`Recebi ${b.name}`} onClick={() => toggleReceived(b)} className="btn btn-sm mr-1 iasconta-received-toggle" title="Marcar como recebido">
                      Recebi
                    </button>
                  )}
                  {b.isReceived && (
                    <button type="button" onClick={() => toggleReceived(b)} className="icon-btn" title="Não caiu ainda" aria-label={`${b.name} não caiu`}>
                      <Undo2 className="h-4 w-4" />
                    </button>
                  )}
                  <button type="button" onClick={() => handleDeleteRequest(b.id)} className="icon-btn icon-btn-due " title="Apagar" aria-label={`Apagar ${b.name}`}>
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
      <PageHead title="Contas a receber" beside={<MonthStepper value={monthKey} onChange={goToMonth} />}>
        <button type="button" onClick={() => setShowForm(true)} className="btn btn-ink iasconta-income-new">Anotar entrada</button>
      </PageHead>

      <section>
        <div className="cells grid-cols-2">
          <Cell forte label="Falta receber" hint={plural(pending.length, 'ainda não caiu', 'ainda não caíram')}>
            <Figure value={totalPending} large />
          </Cell>
          <Cell label="Já caiu na conta" hint={plural(received.length, 'já veio', 'já vieram')}>
            <Figure value={totalReceived} />
          </Cell>
        </div>
      </section>

      {marcadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{plural(marcadas.length, 'entrada marcada', 'entradas marcadas')}</span>
          <button type="button" onClick={() => handleDeleteRequest(marcadas)} className="btn btn-due btn-sm">Apagar</button>
          <button type="button" onClick={() => setSelected(new Set())} className="link text-[15px]">Desmarcar</button>
        </div>
      )}

      {loading ? (
        <Loading />
      ) : filteredEntries.length === 0 ? (
        <Sheet flush>
          <Empty>
            Nada a receber em {nomeDoMes(monthKey)}.{' '}
            <button type="button" onClick={() => setShowForm(true)} className="link">Anotar uma entrada</button>
          </Empty>
        </Sheet>
      ) : (
        <div className="lado-a-lado">
          {pending.length > 0 && <Sheet title="Ainda não caiu" Icon={HandCoins} flush>{tabela(pending)}</Sheet>}
          {received.length > 0 && <Sheet title="Já caiu na conta" Icon={CircleCheck} flush>{tabela(received)}</Sheet>}
        </div>
      )}

      {showForm && <BillForm cor="entrada" title="Anotar entrada" quem="Quem recebe" onSave={handleSave} onClose={() => setShowForm(false)} />}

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
