import { useState, useEffect, type FormEvent } from 'react';
import dayjs from 'dayjs';
import { api } from '../api/client';
import { Dialog, EscolheQuem, Field } from './ui';

interface Category {
  id: string;
  name: string;
}

interface Props {
  title?: string;
  cor?: 'conta' | 'entrada';
  quem?: string;
  onSave: (data: {
    name: string;
    amount: number;
    dueDate: string;
    person?: string | null;
    categoryId?: string | null;
    totalInstallments?: number;
    currentInstallment?: number;
  }) => void | Promise<void>;
  onClose: () => void;
}

export default function BillForm({ title = 'Nova conta', cor = 'conta', quem = 'Quem paga', onSave, onClose }: Props) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [person, setPerson] = useState<string>('COUPLE');
  const [categoryId, setCategoryId] = useState('');
  const [totalInstallments, setTotalInstallments] = useState(1);
  const [error, setError] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    api('/api/categories').then(setCategories).catch(() => {});
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Põe um nome.'); return; }
    if (!amount || parseFloat(amount) <= 0) { setError('O valor precisa ser maior que zero.'); return; }
    setSalvando(true);
    try {
      await onSave({
      name: name.trim(),
      amount: parseFloat(amount),
      dueDate: new Date(dueDate + 'T12:00:00.000Z').toISOString(),
      person,
      categoryId: categoryId || null,
      totalInstallments: totalInstallments >= 1 ? totalInstallments : 1,
      currentInstallment: 1,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog cor={cor} title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} className="dialog-body space-y-4">
        {error && <div className="note note-due" role="alert">{error}</div>}
        <Field label="Nome">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} required autoFocus className="input" placeholder="Conta de luz" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor (R$)">
            <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required className="input" placeholder="0,00" />
          </Field>
          <Field label={quem === 'Quem paga' ? 'Vence' : 'Quando'}>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required className="input" />
          </Field>
        </div>
        <EscolheQuem label={quem} value={person} onChange={setPerson} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Parcelas">
            <input type="number" min="1" max="120" value={totalInstallments} onChange={(e) => setTotalInstallments(parseInt(e.target.value) || 1)} className="input" />
          </Field>
          <Field label="Categoria">
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="input">
              <option value="">Sem categoria</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
          </Field>
        </div>
        {totalInstallments > 1 && <p className="help !-mt-2">Entra agora como parcela 1 de {totalInstallments}.</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button type="submit" disabled={salvando} className="btn btn-ink">{salvando ? 'Salvando' : 'Salvar'}</button>
        </div>
      </form>
    </Dialog>
  );
}
