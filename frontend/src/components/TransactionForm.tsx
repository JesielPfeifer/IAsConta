import { useState, useEffect, type FormEvent } from 'react';
import { api } from '../api/client';
import { Dialog, EscolheQuem, Field } from './ui';
import dayjs from 'dayjs';

/** Categorias que costumam ser receita vêm primeiro na lista. */
const RENDA = /salário|salario|freelance|investimento|renda|extra/i;

interface Category {
  id: string;
  name: string;
}

interface PaymentMethod {
  id: string;
  name: string;
  type: 'CARD' | 'ACCOUNT';
  active: boolean;
}

interface TransactionFormData {
  referenceMonth?: string | null;
  amount: number;
  description: string;
  type: 'EXPENSE' | 'INCOME';
  categoryId: string;
  person: 'HUSBAND' | 'WIFE' | 'COUPLE';
  date: string;
  isShared: boolean;
  paymentMethod: string;
  totalInstallments: number;
  currentInstallment: number;
  isFixed: boolean;
}

/** O que vai para a API: o que ficou em branco vira null. */
type TransactionPayload = Omit<TransactionFormData, 'categoryId' | 'paymentMethod'> & {
  categoryId: string | null;
  paymentMethod: string | null;
};

interface Props {
  transaction?: {
    id: string;
    amount: number;
    description: string;
    type: string;
    categoryId?: string | null;
    category?: { id: string; name: string };
    person?: string;
    date: string;
    isShared?: boolean;
    categoryName?: string;
    paymentMethod?: string | null;
    totalInstallments?: number;
    currentInstallment?: number;
    isFixed?: boolean;
  } | null;
  onSave: (data: TransactionPayload) => void;
  onClose: () => void;
}

function normType(t: string): 'EXPENSE' | 'INCOME' {
  return t?.toUpperCase() === 'INCOME' ? 'INCOME' : 'EXPENSE';
}

function normPerson(p: string): 'HUSBAND' | 'WIFE' | 'COUPLE' {
  const up = p?.toUpperCase() || '';
  if (up === 'HUSBAND' || up === 'WIFE' || up === 'COUPLE') return up as 'HUSBAND' | 'WIFE' | 'COUPLE';
  return 'COUPLE';
}

export default function TransactionForm({ transaction, onSave, onClose }: Props) {
  const isEditing = !!transaction;
  const [categories, setCategories] = useState<Category[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState<TransactionFormData>({
    amount: transaction?.amount ?? 0,
    description: transaction?.description ?? '',
    type: normType(transaction?.type || ''),
    categoryId: transaction?.categoryId ?? transaction?.category?.id ?? '',
    person: normPerson(transaction?.person || ''),
    date: transaction?.date ? dayjs(transaction.date).format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
    referenceMonth: (transaction as any)?.referenceMonth || null as string | null,
    isShared: transaction?.isShared ?? false,
    paymentMethod: transaction?.paymentMethod ?? '',
    totalInstallments: transaction?.totalInstallments ?? 1,
    currentInstallment: transaction?.currentInstallment ?? 1,
    isFixed: transaction?.isFixed ?? false,
  });

  const isExpense = form.type === 'EXPENSE';

  useEffect(() => {
    api('/api/categories').then((data) => setCategories(Array.isArray(data) ? data : [])).catch(() => {});
    api('/api/payment-methods?active=true').then((data) => setPaymentMethods(Array.isArray(data) ? data : [])).catch(() => {});
  }, []);

  function updateField<K extends keyof TransactionFormData>(key: K, value: TransactionFormData[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'type' && value === 'INCOME') {
        next.paymentMethod = '';
        next.totalInstallments = 1;
        next.currentInstallment = 1;
        next.isFixed = false;
      }
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.amount || form.amount <= 0) { setError('O valor precisa ser maior que zero.'); return; }
    if (!form.description.trim()) { setError('Escreve com o que foi, como "mercado".'); return; }

    setLoading(true);
    try {
      // Campo vazio vai como null: a API recusa '' em categoria e mês.
      const payload = {
        ...form,
        categoryId: form.categoryId || null,
        paymentMethod: form.paymentMethod || null,
        referenceMonth: form.referenceMonth || null,
        date: new Date(form.date + 'T12:00:00.000Z').toISOString(),
      };
      await onSave(payload);
    } catch (err: any) {
      setError(err.message || 'Não deu pra salvar. Tenta de novo.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog cor={form.type === 'INCOME' ? 'entrada' : 'gasto'} title={isEditing ? 'Corrigir lançamento' : isExpense ? 'O que vocês gastaram?' : 'O que entrou?'} onClose={onClose} width="max-w-lg">
      <form onSubmit={handleSubmit} className="dialog-body space-y-4">
        {error && <div className="note note-due">{error}</div>}

        <div className="seg" role="group" aria-label="Tipo">
          {([['EXPENSE', 'Gasto'], ['INCOME', 'Entrada']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={form.type === value}
              onClick={() => updateField('type', value)}
              className={form.type === value ? 'on' : ''}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <Field label={isExpense ? 'Com o quê' : 'De onde veio'}>
            <input type="text" value={form.description} onChange={(e) => updateField('description', e.target.value)} required className="input" placeholder={isExpense ? 'Mercado' : 'Salário'} />
          </Field>
          <Field label="Valor (R$)">
            <input type="number" step="0.01" min="0.01" value={form.amount || ''} onChange={(e) => updateField('amount', parseFloat(e.target.value) || 0)} required className="input" placeholder="0,00" />
          </Field>
        </div>

        <EscolheQuem label={isExpense ? 'Quem gastou' : 'Quem recebeu'} value={form.person} onChange={(p) => updateField('person', p)} />

        <div className="grid grid-cols-2 gap-3">
        <Field label="Quando">
          <input type="date" value={form.date} onChange={(e) => updateField('date', e.target.value)} required className="input" />
        </Field>
        <Field label="Categoria">
          <select value={form.categoryId} onChange={(e) => updateField('categoryId', e.target.value)} required={isExpense} className="input">
            <option value="">Escolhe uma</option>
            {(isExpense
              ? categories
              : [
                  ...categories.filter((c) => RENDA.test(c.name)),
                  ...categories.filter((c) => !RENDA.test(c.name)),
                ]
            ).map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </select>
        </Field>
        </div>

        {isExpense && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Como pagou">
                <select value={form.paymentMethod} onChange={(e) => updateField('paymentMethod', e.target.value)} className="input">
                  <option value="">Escolhe um</option>
                  {paymentMethods.map((m) => (
                    <option key={m.id} value={m.name}>{m.name}</option>
                  ))}
                  {/* Preserva valores legados que não estão na lista de métodos */}
                  {form.paymentMethod &&
                    !paymentMethods.some((m) => m.name === form.paymentMethod) && (
                      <option value={form.paymentMethod}>{form.paymentMethod}</option>
                    )}
                </select>
              </Field>
              <Field label="Parcelas">
                <input type="number" min="1" max="24" value={form.totalInstallments} onChange={(e) => updateField('totalInstallments', parseInt(e.target.value) || 1)} className="input" />
              </Field>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={form.isShared} onChange={(e) => updateField('isShared', e.target.checked)} />
                Dividir entre os dois
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={form.isFixed} onChange={(e) => updateField('isFixed', e.target.checked)} />
                Vem todo mês
              </label>
            </div>
          </>
        )}

        <Field label="Contar em outro mês (opcional)" help="Serve pra conta que é de um mês e só foi debitada no outro, como a prestação de julho que caiu em agosto.">
          <input type="month" value={(form.referenceMonth as string) || ''} onChange={(e) => updateField('referenceMonth', e.target.value || null)} className="input" />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button type="submit" disabled={loading} className="btn btn-ink">{loading ? 'Salvando' : 'Salvar'}</button>
        </div>
      </form>
    </Dialog>
  );
}
