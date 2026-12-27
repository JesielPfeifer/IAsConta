import { useState, useEffect, useCallback } from 'react';
import { CreditCard, Pencil, Trash2 } from 'lucide-react';
import { useTentar } from '../hooks/useAutoRefresh';
import { api } from '../api/client';
import { Loading, Sheet } from './ui';
import { useConfirmar } from './ConfirmModal';

interface PaymentMethod {
  id: string;
  name: string;
  type: 'CARD' | 'ACCOUNT';
  active: boolean;
}

interface MethodRowProps {
  m: PaymentMethod;
  editing: { id: string; name: string } | null;
  busyId: string | null;
  onStartEdit: (m: PaymentMethod) => void;
  onRename: (id: string) => void;
  onCancelEdit: () => void;
  onToggleType: (id: string, current: 'CARD' | 'ACCOUNT') => void;
  onDelete: (id: string, name: string) => void;
}

// Defined at MODULE SCOPE: a component declared inside PaymentMethodsCard is
// recreated on every parent render (setEditing runs per keystroke), which
// makes React remount the row and the input loses focus after each character.
function MethodRow({ m, editing, busyId, onStartEdit, onRename, onCancelEdit, onToggleType, onDelete }: MethodRowProps) {
  const isEditing = editing?.id === m.id;
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line py-1.5">
      {isEditing ? (
        <>
          <input
            autoFocus
            value={editing.name}
            onChange={(e) => onStartEdit({ ...m, name: e.target.value } as PaymentMethod)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onRename(m.id);
              if (e.key === 'Escape') onCancelEdit();
            }}
            aria-label="Nome"
            className="input"
          />
          <button type="button" onClick={() => onRename(m.id)} className="btn btn-ink btn-sm">Salvar</button>
          <button type="button" onClick={onCancelEdit} className="btn btn-sm">Cancelar</button>
        </>
      ) : (
        <>
          <span className="truncate font-medium">{m.name}</span>
          <span className="flex shrink-0 items-center gap-0.5">
            <button type="button" onClick={() => onToggleType(m.id, m.type)} disabled={busyId === m.id} className="link mr-2 whitespace-nowrap text-[15px] text-ink-2">
              {m.type === 'CARD' ? 'tirar do cartão' : 'mover pra cartão'}
            </button>
            <button type="button" onClick={() => onStartEdit(m)} title="Renomear" aria-label={`Renomear ${m.name}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
            <button type="button" onClick={() => onDelete(m.id, m.name)} title="Apagar" aria-label={`Apagar ${m.name}`} className="icon-btn icon-btn-due"><Trash2 className="h-4 w-4" /></button>
          </span>
        </>
      )}
    </div>
  );
}

export default function PaymentMethodsCard() {
  const { perguntar, dialogo } = useConfirmar();
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'CARD' | 'ACCOUNT'>('CARD');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/api/payment-methods');
      setMethods(Array.isArray(data) ? data : []);
    } catch {
      setMethods([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useTentar(load);
  useEffect(() => {
    load();
  }, [load]);

  function flash(ok: boolean, text: string) {
    setMsg({ ok, text });
    setTimeout(() => setMsg(null), 3000);
  }

  async function handleCreate() {
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      await api('/api/payment-methods', {
        method: 'POST',
        body: JSON.stringify({ name, type: newType }),
      });
      setNewName('');
      flash(true, `${name} entrou na lista.`);
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra adicionar. Tenta de novo.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(id: string) {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    setBusyId(id);
    try {
      await api(`/api/payment-methods/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      });
      setEditing(null);
      flash(true, 'Nome trocado.');
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra renomear. Tenta de novo.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleType(id: string, current: 'CARD' | 'ACCOUNT') {
    setBusyId(id);
    try {
      await api(`/api/payment-methods/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ type: current === 'CARD' ? 'ACCOUNT' : 'CARD' }),
      });
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra mudar. Tenta de novo.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!(await perguntar({ title: `Apagar ${name}`, message: 'Sai da lista de formas de pagamento.', confirmLabel: 'Apagar' }))) return;
    setBusyId(id);
    try {
      await api(`/api/payment-methods/${id}`, { method: 'DELETE' });
      flash(true, `${name} saiu da lista.`);
      await load();
    } catch (err: any) {
      flash(false, err.message || 'Não deu pra apagar. Tenta de novo.');
    } finally {
      setBusyId(null);
    }
  }

  const cards = methods.filter((m) => m.type === 'CARD');
  const accounts = methods.filter((m) => m.type === 'ACCOUNT');

  const list = (title: string, items: PaymentMethod[], empty: string) => (
    <div>
      <h3 className="border-b border-line pb-2 text-[15px] font-semibold text-ink-2">{title}</h3>
      {items.length === 0 && <p className="py-2 text-ink-2">{empty}</p>}
      {items.map((m) => (
        <MethodRow
          key={m.id}
          m={m}
          editing={editing}
          busyId={busyId}
          onStartEdit={(row) => setEditing({ id: row.id, name: row.name })}
          onRename={handleRename}
          onCancelEdit={() => setEditing(null)}
          onToggleType={handleToggleType}
          onDelete={handleDelete}
        />
      ))}
    </div>
  );

  return (
    <Sheet title="Cartões e formas de pagamento" cor="conta" Icon={CreditCard}>
      {dialogo}
      <p className="mb-4 max-w-[62ch] text-ink-2">
        Compra no cartão vai pra fatura. Débito, dinheiro e PIX saem da conta na hora.
      </p>

      {msg && <div className={`note mb-4 ${msg.ok ? 'note-paid' : 'note-due'}`}>{msg.text}</div>}

      {loading ? (
        <Loading />
      ) : (
        <div className="grid gap-y-4 [&>*]:min-w-0">
          {list('Cartão de crédito', cards, 'Nenhum cartão.')}
          {list('Direto da conta', accounts, 'Nada aqui ainda.')}
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          placeholder="Cartão Inter"
          aria-label="Nome da forma de pagamento"
          className="input min-w-[180px] !w-auto flex-1"
        />
        <select value={newType} onChange={(e) => setNewType(e.target.value as 'CARD' | 'ACCOUNT')} aria-label="Tipo" className="input !w-auto">
          <option value="CARD">Cartão de crédito</option>
          <option value="ACCOUNT">Direto da conta</option>
        </select>
        <button type="button" onClick={handleCreate} disabled={creating || !newName.trim()} className="btn">
          {creating ? 'Salvando' : 'Incluir'}
        </button>
      </div>
    </Sheet>
  );
}
