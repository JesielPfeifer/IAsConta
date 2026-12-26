import { useState } from 'react';
import { useGoals, type Goal } from '../hooks/useGoals';
import { Trash2 } from 'lucide-react';
import { Dialog, Empty, Field, Loading, PageHead, Progresso, Sheet, nomeDoMes } from '../components/ui';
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
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<GoalFormData>({ name: '', totalAmount: '', targetDate: '' });
  const [saving, setSaving] = useState(false);
  const [editingMonth, setEditingMonth] = useState<{ goalId: string; month: string; amount: string } | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.totalAmount) return;
    setSaving(true);
    try {
      await create({
        name: form.name,
        totalAmount: parseFloat(form.totalAmount),
        targetDate: form.targetDate ? new Date(form.targetDate).toISOString() : null,
      });
      setForm({ name: '', totalAmount: '', targetDate: '' });
      setShowModal(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Apagar esta meta? Depois não dá pra voltar atrás.')) return;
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
    <div className="space-y-8">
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
        goals.map((goal) => {
          const progress = goal.totalAmount > 0 ? Math.min((goal.savedAmount / goal.totalAmount) * 100, 100) : 0;
          const remaining = Math.max(goal.totalAmount - goal.savedAmount, 0);
          const monthsLeft = goal.targetDate ? dayjs(goal.targetDate).diff(dayjs(), 'month') : 0;

          return (
            <section key={goal.id} className="border-b border-line pb-9 last:border-b-0">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-[23px] font-bold tracking-tight">{goal.name}</h2>
                  <p className="text-ink-2">
                    {goal.targetDate ? (monthsLeft > 0 ? `até ${nomeDoMes(dayjs(goal.targetDate).format('YYYY-MM'))}, ${monthsLeft === 1 ? 'falta 1 mês' : `faltam ${monthsLeft} meses`}` : `até ${dayjs(goal.targetDate).format('DD/MM/YYYY')}`) : 'sem data marcada'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-[25px] font-bold tracking-tight">{progress.toFixed(0)}%</span>
                  <button type="button" onClick={() => handleDelete(goal.id)} className="icon-btn icon-btn-due" title="Apagar meta" aria-label={`Apagar ${goal.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <Progresso value={progress} label={`${progress.toFixed(0)}% guardado`} className="mt-4 !h-3" />
              <div className="mt-3 flex flex-wrap justify-between gap-x-8 gap-y-1">
                <p className="font-semibold">{formatCurrency(goal.savedAmount)} de {formatCurrency(goal.totalAmount)}</p>
                <p className="text-ink-2">
                  {remaining === 0 ? 'Conseguiram!' : monthsLeft > 0 ? `faltam ${formatCurrency(remaining / monthsLeft)} por mês` : `faltam ${formatCurrency(remaining)}`}
                </p>
              </div>

              <p className="mb-3 mt-7 text-[15px] text-ink-2">Quanto vocês puseram em cada mês de {currentYear}. Clica num deles pra mudar.</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {MONTHS.map(({ value, label }) => {
                  const monthStr = `${currentYear}-${value}`;
                  const currentAmount = getMonthAmount(goal, value);
                  const isEditing = editingMonth?.goalId === goal.id && editingMonth?.month === monthStr;
                  return isEditing ? (
                    <div key={value} className="rounded-2xl bg-paper px-3 py-2.5 ring-2 ring-ink">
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
                      className="flex flex-col items-start rounded-2xl bg-desk px-3 py-2.5 text-left hover:bg-line"
                    >
                      <span className="cell-label block">{label.toLowerCase()}</span>
                      <span className={`money ${currentAmount > 0 ? 'font-semibold' : 'text-ink-2'}`}>
                        {currentAmount > 0 ? currentAmount.toLocaleString('pt-BR') : '0'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      {showModal && (
        <Dialog title="Nova meta" onClose={() => setShowModal(false)}>
          <form onSubmit={handleCreate} className="dialog-body space-y-4">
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
