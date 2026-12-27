import { useState } from 'react';
import { useGoals, type Goal } from '../hooks/useGoals';
import { Target, Trash2 } from 'lucide-react';
import { Dialog, Empty, Field, Loading, PageHead, Progresso, Selo, Sheet, nomeDoMes } from '../components/ui';
import { useConfirmar } from '../components/ConfirmModal';
import dayjs from 'dayjs';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

const MONTHS = [
  { value: '01', label: 'Jan' }, { value: '02', label: 'Fev' },
  { value: '03', label: 'Mar' }, { value: '04', label: 'Abr' },
  { value: '05', label: 'Mai' }, { value: '06', label: 'Jun' },
  { value: '07', label: 'Jul' }, { value: '08', label: 'Ago' },
  { value: '09', label: 'Set' }, { value: '10', label: 'Out' },
  { value: '11', label: 'Nov' }, { value: '12', label: 'Dez' },
];

const currentYear = dayjs().year();

interface GoalFormData {
  name: string;
  totalAmount: string;
  targetDate: string;
}

export default function Goals() {
  const { goals, loading, create, remove, upsertMonth } = useGoals();
  const { perguntar, dialogo } = useConfirmar();
  const [erro, setErro] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<GoalFormData>({ name: '', totalAmount: '', targetDate: '' });
  const [saving, setSaving] = useState(false);
  const [editingMonth, setEditingMonth] = useState<{ goalId: string; month: string; amount: string } | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.totalAmount) return;
    setSaving(true);
    setErro('');
    try {
      await create({
        name: form.name,
        totalAmount: parseFloat(form.totalAmount),
        targetDate: form.targetDate ? new Date(form.targetDate).toISOString() : null,
      });
      setForm({ name: '', totalAmount: '', targetDate: '' });
      setShowModal(false);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!(await perguntar({ title: 'Apagar a meta', message: 'O que vocês anotaram nela também sai. Depois não dá pra voltar atrás.', confirmLabel: 'Apagar' }))) return;
    await remove(id);
  }

  function getMonthAmount(goal: Goal, monthNum: string): number {
    const month = `${currentYear}-${monthNum}`;
    const m = goal.months.find((gm) => gm.month === month);
    return m?.amount ?? 0;
  }

  async function handleMonthBlur(goalId: string, month: string, value: string) {
    const amount = parseFloat(value);
    if (isNaN(amount)) return;
    await upsertMonth(goalId, month, amount);
    setEditingMonth(null);
  }

  if (loading) {
    return <Loading />;
  }

  return (
    <div className="space-y-4">
      {dialogo}
      <PageHead title="Metas">
        <button type="button" onClick={() => setShowModal(true)} className="btn btn-ink">Nova meta</button>
      </PageHead>

      {goals.length === 0 ? (
        <Sheet flush>
          <Empty>
            Vocês ainda não têm uma meta. Pode ser a viagem, a reserva ou trocar de carro.{' '}
            <button type="button" onClick={() => setShowModal(true)} className="link">Criar a primeira</button>
          </Empty>
        </Sheet>
      ) : (
        <div className="lado-a-lado">
        {goals.map((goal) => {
          const progress = goal.totalAmount > 0 ? Math.min((goal.savedAmount / goal.totalAmount) * 100, 100) : 0;
          const remaining = Math.max(goal.totalAmount - goal.savedAmount, 0);
          const monthsLeft = goal.targetDate ? dayjs(goal.targetDate).diff(dayjs(), 'month') : 0;

          return (
            <section key={goal.id} className="sheet">
              <div className="sheet-head !flex-nowrap">
                <Selo Icon={Target} />
                <div className="min-w-0 flex-1">
                  <h2 className="break-words text-[19px] font-bold leading-tight tracking-tight">{goal.name}</h2>
                  <p className="text-[15px]">
                    {goal.targetDate ? (monthsLeft > 0 ? `até ${nomeDoMes(dayjs(goal.targetDate).format('YYYY-MM'))}, ${monthsLeft === 1 ? 'falta 1 mês' : `faltam ${monthsLeft} meses`}` : `até ${dayjs(goal.targetDate).format('DD/MM/YYYY')}`) : 'sem data marcada'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-[26px] font-bold leading-none tracking-tight">{progress.toFixed(0)}%</span>
                  <button type="button" onClick={() => handleDelete(goal.id)} className="icon-btn icon-btn-due" title="Apagar meta" aria-label={`Apagar ${goal.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="sheet-body">
              <Progresso value={progress} label={`${progress.toFixed(0)}% guardado`} className="!h-3.5" />
              <div className="mt-3 flex flex-wrap justify-between gap-x-8 gap-y-1">
                <p className="font-semibold">{formatCurrency(goal.savedAmount)} de {formatCurrency(goal.totalAmount)}</p>
                <p className="text-ink-2">
                  {remaining === 0 ? 'Conseguiram!' : monthsLeft > 0 ? `faltam ${formatCurrency(remaining / monthsLeft)} por mês` : `faltam ${formatCurrency(remaining)}`}
                </p>
              </div>

              <p className="mb-2 mt-4 text-[15px] text-ink-2">Quanto vocês puseram em cada mês de {currentYear}. Clica num deles pra mudar.</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {MONTHS.map(({ value, label }) => {
                  const monthStr = `${currentYear}-${value}`;
                  const currentAmount = getMonthAmount(goal, value);
                  const isEditing = editingMonth?.goalId === goal.id && editingMonth?.month === monthStr;
                  return isEditing ? (
                    <div key={value} className="rounded-xl bg-paper px-3 py-1.5 ring-2 ring-ink">
                      <p className="cell-label">{label.toLowerCase()}</p>
                      <input
                        type="number"
                        autoFocus
                        step="0.01"
                        min="0"
                        aria-label={`Valor de ${label}`}
                        className="w-full bg-transparent font-semibold focus:outline-none"
                        defaultValue={currentAmount || ''}
                        onBlur={(e) => handleMonthBlur(goal.id, monthStr, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          if (e.key === 'Escape') setEditingMonth(null);
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setEditingMonth({ goalId: goal.id, month: monthStr, amount: String(currentAmount || '') })}
                      className={`flex flex-col items-start rounded-xl px-3 py-1.5 text-left hover:ring-2 hover:ring-[var(--c)] ${currentAmount > 0 ? 'bg-[var(--c-soft)] text-[var(--c-deep)]' : 'bg-desk text-ink-2'}`}
                    >
                      <span className="cell-label block">{label.toLowerCase()}</span>
                      <span className={`money ${currentAmount > 0 ? 'font-semibold' : ''}`}>
                        {currentAmount > 0 ? currentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0'}
                      </span>
                    </button>
                  );
                })}
              </div>
              </div>
            </section>
          );
        })}
        </div>
      )}

      {showModal && (
        <Dialog cor="meta" title="Nova meta" onClose={() => setShowModal(false)}>
          <form onSubmit={handleCreate} className="dialog-body space-y-4">
            {erro && <p className="note note-due" role="alert">{erro}</p>}
            <Field label="Pra quê?">
              <input type="text" placeholder="Viagem" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input" required autoFocus />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quanto precisa (R$)">
                <input type="number" step="0.01" min="0" placeholder="0,00" value={form.totalAmount} onChange={(e) => setForm({ ...form, totalAmount: e.target.value })} className="input" required />
              </Field>
              <Field label="Até quando (opcional)">
                <input type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} className="input" />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="btn">Cancelar</button>
              <button type="submit" disabled={saving} className="btn btn-ink">{saving ? 'Criando' : 'Criar meta'}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
