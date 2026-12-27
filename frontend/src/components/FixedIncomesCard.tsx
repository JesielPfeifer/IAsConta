import { useState, useEffect, useCallback } from 'react';
import { Pencil, Repeat, Trash2 } from 'lucide-react';
import { usePessoas } from '../lib/pessoas';
import { api } from '../api/client';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { Empty, Loading, Sheet, OpcoesQuem } from './ui';
import { useConfirmar } from './ConfirmModal';

interface FixedIncome {
  id: string;
  name: string;
  amount: number;
  person: 'HUSBAND' | 'WIFE' | 'COUPLE' | null;
  active: boolean;
}

function parseNumber(input: string): number {
  if (!input || !input.trim()) return 0;
  let s = input.trim();
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  // pt-BR thousands without decimals: "1.000" or "1.000.000" -> 1000/1000000
  else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const parsed = parseFloat(s);
  return isNaN(parsed) ? 0 : parsed;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export default function FixedIncomesCard({ className = '' }: { className?: string }) {
  const { perguntar, dialogo } = useConfirmar();
  const [incomes, setIncomes] = useState<FixedIncome[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newPerson, setNewPerson] = useState<'HUSBAND' | 'WIFE' | 'COUPLE'>('HUSBAND');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; amount: string; person: string } | null>(null);
  const [applying, setApplying] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api('/api/fixed-incomes');
      setIncomes(Array.isArray(data) ? data : []);
    } catch {
      setIncomes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useAutoRefresh(load, [], { onPoll: () => load(true) });

  function flash(ok: boolean, text: string) {
    setMsg({ ok, text });
    setTimeout(() => setMsg(null), 4000);
  }

  async function handleCreate() {
    const name = newName.trim();
    const amount = parseNumber(newAmount);
    if (!name || amount <= 0 || creating) return;
    setCreating(true);
    try {
      await api('/api/fixed-incomes', {
        method: 'POST',
        body: JSON.stringify({ name, amount, person: newPerson }),
      });
      setNewName('');
      setNewAmount('');
      flash(true, `${name} entrou na lista, com ${formatCurrency(amount)} por mês.`);
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra salvar. Tenta de novo.');
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveEdit(id: string) {
    if (!editing) return;
    const name = editing.name.trim();
    const amount = parseNumber(editing.amount);
    if (!name || amount <= 0) return;
    setBusyId(id);
    try {
      await api(`/api/fixed-incomes/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, amount, person: editing.person }),
      });
      setEditing(null);
      flash(true, 'Renda atualizada.');
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra atualizar. Tenta de novo.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!(await perguntar({ title: `Apagar ${name}`, message: 'Sai das rendas fixas. O que já foi posto no mês continua lá.', confirmLabel: 'Apagar' }))) return;
    setBusyId(id);
    try {
      await api(`/api/fixed-incomes/${id}`, { method: 'DELETE' });
      flash(true, `${name} saiu da lista.`);
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra apagar. Tenta de novo.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleApply() {
    setApplying(true);
    try {
      // Derive the month in LOCAL time: toISOString() is UTC and in Brazilian
      // timezones the final hours of a month would send the NEXT month,
      // creating records in the wrong month and changing the idempotency key.
      const now = new Date();
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const result = await api<{ month: string; created: string[]; skipped: string[] }>(
        `/api/fixed-incomes/apply?month=${month}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (result.created.length > 0) {
        flash(true, `Entrou neste mês: ${result.created.join(', ')}`);
      } else if (result.skipped.length > 0) {
        flash(true, `Já estava no mês: ${result.skipped.join(', ')}`);
      } else {
        flash(true, 'Ainda não tem renda fixa pra somar.');
      }
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra somar as rendas. Tenta de novo.');
    } finally {
      setApplying(false);
    }
  }

  const total = incomes.filter((i) => i.active).reduce((s, i) => s + i.amount, 0);

  return (
    <Sheet title="Rendas fixas" cor="entrada" Icon={Repeat} note={<span className="money">{formatCurrency(total)} por mês</span>} className={className} flush>
      {dialogo}
      <p className="py-3 text-[15px] text-ink-2">
        O que entra todo mês, como o salário de cada um ou um aluguel. “Pôr no mês” soma tudo de uma vez e não repete o que já estava lá.
      </p>

      {msg && <div className={`note mb-4 ${msg.ok ? 'note-paid' : 'note-due'}`}>{msg.text}</div>}

      <div className="border-t border-line">
        {loading && <Loading />}
        {!loading && incomes.length === 0 && <Empty>Ainda não tem nada que entra todo mês.</Empty>}
        {incomes.map((inc) => (
          <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-1.5">
            {editing?.id === inc.id ? (
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Nome" className="input min-w-[140px] !w-auto flex-1" />
                <input value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: e.target.value })} inputMode="decimal" aria-label="Valor" className="input !w-28" />
                <select value={editing.person} onChange={(e) => setEditing({ ...editing, person: e.target.value })} aria-label="De quem" className="input !w-auto">
                  <OpcoesQuem />
                </select>
                <button type="button" onClick={() => handleSaveEdit(inc.id)} disabled={busyId === inc.id} className="btn btn-ink btn-sm">Salvar</button>
                <button type="button" onClick={() => setEditing(null)} className="btn btn-sm">Cancelar</button>
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="truncate font-medium">{inc.name}</p>
                  <p className="text-[15px] text-ink-2"><NomeDe p={inc.person} />{inc.active ? '' : ', parada'}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="money mr-2 font-medium">{formatCurrency(inc.amount)}</span>
                  <button type="button" onClick={() => setEditing({ id: inc.id, name: inc.name, amount: String(inc.amount).replace('.', ','), person: inc.person || 'COUPLE' })} title="Editar" aria-label={`Editar ${inc.name}`} className="icon-btn">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => handleDelete(inc.id, inc.name)} disabled={busyId === inc.id} title="Apagar" aria-label={`Apagar ${inc.name}`} className="icon-btn icon-btn-due">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 py-3 iasconta-fixed-incomes-add">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleCreate()} placeholder="Outra renda" aria-label="Nome da renda" className="input min-w-[150px] !w-auto flex-1" />
        <input value={newAmount} onChange={(e) => setNewAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleCreate()} placeholder="0,00" inputMode="decimal" aria-label="Valor da renda" className="input !w-28 text-right" />
        <select value={newPerson} onChange={(e) => setNewPerson(e.target.value as 'HUSBAND' | 'WIFE' | 'COUPLE')} aria-label="De quem" className="input !w-auto">
          <OpcoesQuem />
        </select>
        <button type="button" onClick={handleCreate} disabled={creating || !newName.trim() || parseNumber(newAmount) <= 0} className="btn">
          {creating ? 'Salvando' : 'Incluir'}
        </button>
      </div>

      <div className="border-t border-line py-3">
        <button type="button" onClick={handleApply} disabled={applying || incomes.length === 0} className="btn btn-ink">
          {applying ? 'Somando' : 'Pôr no mês'}
        </button>
      </div>
    </Sheet>
  );
}

function NomeDe({ p }: { p: string | null }) {
  return <>{usePessoas().nome(p)}</>;
}
