import { useState } from 'react';
import { useInvestments } from '../hooks/useInvestments';
import { History, TableProperties, Trash2 } from 'lucide-react';
import { Cell, Dialog, Empty, Field, Figure, Loading, PageHead, Sheet } from '../components/ui';
import { useConfirmar } from '../components/ConfirmModal';
import dayjs from 'dayjs';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function getTypeLabel(type: string): string {
  if (type === 'RESERVA') return 'Reserva de emergência';
  if (type === 'RENDA_FIXA') return 'Renda fixa';
  if (type === 'RENDA_VARIAVEL') return 'Renda variável';
  return type;
}

function getMonthLabel(month: string): string {
  const m = parseInt(month.split('-')[1], 10);
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return names[m - 1] || month;
}

const TYPES = ['RESERVA', 'RENDA_FIXA', 'RENDA_VARIAVEL'] as const;

interface InvestmentForm {
  type: string;
  amount: string;
  month: string;
  date: string;
}

export default function Investments() {
  const { investments, byType, byMonth, loading, create, remove } = useInvestments();
  const { perguntar, dialogo } = useConfirmar();
  const [erro, setErro] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<InvestmentForm>({
    type: 'RENDA_FIXA',
    amount: '',
    month: dayjs().format('YYYY-MM'),
    date: dayjs().format('YYYY-MM-DD'),
  });
  const [saving, setSaving] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.amount || !form.month) return;
    setSaving(true);
    setErro('');
    try {
      await create({
        type: form.type,
        amount: parseFloat(form.amount),
        month: form.month,
        date: form.date || undefined,
      });
      setForm({
        type: 'RENDA_FIXA',
        amount: '',
        month: dayjs().format('YYYY-MM'),
        date: dayjs().format('YYYY-MM-DD'),
      });
      setShowModal(false);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!(await perguntar({ title: 'Apagar o aporte', message: 'Ele sai do total guardado. Depois não dá pra voltar atrás.', confirmLabel: 'Apagar' }))) return;
    await remove(id);
  }

  if (loading) {
    return <Loading />;
  }

  return (
    <div className="space-y-4">
      {dialogo}
      <PageHead title="Investimentos">
        <button type="button" onClick={() => setShowModal(true)} className="btn btn-ink">Anotar aporte</button>
      </PageHead>

      <section>
        <div className="cells grid-cols-2 lg:grid-cols-4">
          <Cell forte className="max-sm:col-span-2" label="Vocês já guardaram">
            <Figure value={byType.total} large />
          </Cell>
          {TYPES.map((type) => {
            const amount = byType[type] || 0;
            return (
              <Cell key={type} className="max-sm:last:col-span-2" label={<span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${CORES[TYPES.indexOf(type)]}`} />{getTypeLabel(type)}</span>} hint={byType.total > 0 ? `${Math.round((amount / byType.total) * 100)}% do total` : undefined}>
                <Figure value={amount} />
              </Cell>
            );
          })}
        </div>
        {byType.total > 0 && (
          <div className="mt-3 flex h-3.5 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
            {TYPES.map((type, i) => (byType[type] || 0) > 0 && (
              <span key={type} className={CORES[i]} style={{ width: `${((byType[type] || 0) / byType.total) * 100}%` }} />
            ))}
          </div>
        )}
      </section>

      <div className="lado-a-lado">
      <Sheet title="Mês a mês" Icon={TableProperties} note={<span className="sm:hidden">em R$</span>} flush>
        {byMonth.length === 0 ? (
          <Empty>
            Vocês ainda não anotaram nenhum aporte.{' '}
            <button type="button" onClick={() => setShowModal(true)} className="link">Anotar o primeiro</button>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="ledger ledger-justa">
              <thead>
                <tr>
                  <th>Mês</th>
                  <th className="num">Reserva</th>
                  <th className="num">Fixa</th>
                  <th className="num">Variável</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {byMonth.map((row) => (
                  <tr key={row.month}>
                    <td className="font-medium">{getMonthLabel(row.month)}/{row.month.slice(2, 4)}</td>
                    <td className="num text-ink-2">{valor(row.RESERVA)}</td>
                    <td className="num text-ink-2">{valor(row.RENDA_FIXA)}</td>
                    <td className="num text-ink-2">{valor(row.RENDA_VARIAVEL)}</td>
                    <td className="num font-semibold">{valor(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Sheet>

      {investments.length > 0 && (
        <Sheet title="O que guardaram por último" Icon={History} flush>
          <table className="ledger ledger-justa">
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo</th>
                <th className="num">Valor</th>
                <th className="num"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {investments.slice(0, 20).map((inv) => (
                <tr key={inv.id}>
                  <td className="text-ink-2">{inv.date ? dayjs(inv.date).format('DD/MM/YY') : `${getMonthLabel(inv.month)}/${inv.month.slice(2, 4)}`}</td>
                  <td className="font-medium">{getTypeLabel(inv.type)}</td>
                  <td className="num">{formatCurrency(inv.amount)}</td>
                  <td className="num w-12">
                    <button type="button" onClick={() => handleDelete(inv.id)} className="icon-btn icon-btn-due" title="Apagar aporte" aria-label="Apagar aporte">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      )}
      </div>

      {showModal && (
        <Dialog cor="guardado" title="Anotar aporte" onClose={() => setShowModal(false)}>
          <form onSubmit={handleCreate} className="dialog-body space-y-4">
            {erro && <p className="note note-due" role="alert">{erro}</p>}
            <Field label="Onde">
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="input">
                {TYPES.map((t) => (
                  <option key={t} value={t}>{getTypeLabel(t)}</option>
                ))}
              </select>
            </Field>
            <Field label="Valor (R$)">
              <input type="number" step="0.01" min="0" placeholder="0,00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="input" required autoFocus />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Conta em qual mês">
                <input type="month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} className="input" required />
              </Field>
              <Field label="Dia (opcional)">
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="input" />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="btn">Cancelar</button>
              <button type="submit" disabled={saving} className="btn btn-ink">{saving ? 'Salvando' : 'Salvar'}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** Do mais seguro ao mais arriscado, no petróleo desta tela. */
const CORES = ['bg-[#0d6e78]', 'bg-[#2c828b]', 'bg-[#cdeaec] shadow-[inset_0_0_0_1.5px_#0d6e78]'];

/** Zero fica quieto na tabela. */
function valor(v: number) {
  if (v === 0) return '0';
  return <><span className="max-sm:hidden">R$ </span>{v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</>;
}
