import { useState, useMemo, useEffect, useCallback, type ReactNode } from 'react';
import { useTransactions, type Transaction } from '../hooks/useTransactions';
import TransactionForm from '../components/TransactionForm';
import FileImport from '../components/FileImport';
import ConfirmModal from '../components/ConfirmModal';
import { api, DATA_CHANGED_EVENT } from '../api/client';
import { useAutoRefresh, useTentar } from '../hooks/useAutoRefresh';
import { Check, ChevronDown, CircleHelp, CreditCard, Eye, EyeOff, HandCoins, Pencil, ShoppingBasket, Trash2, Wallet, X, type LucideIcon } from 'lucide-react';
import dayjs from 'dayjs';
import { citaCasal, usePessoas } from '../lib/pessoas';
import { useOnboarding } from '../hooks/useOnboarding';
import { Cell, Empty, Figure, Loading, MonthStepper, PageHead, Quem, Sheet, capitalizar, nomeDoMes, plural } from '../components/ui';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

/** O que a pessoa tirou da soma aparece na lista, mas não entra no total. */
const naSoma = (t: Transaction) => (t.isCounted === false ? 0 : Math.abs(t.amount));

export default function Transactions() {
  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('transactions', [
    { target: '.iasconta-group-cards', title: 'Um cartão por linha', description: 'Cada cartão e cada forma de pagamento vira uma linha com o total. Clica pra abrir os lançamentos.' },
    { target: '.iasconta-receitas-group', title: 'O que entrou', description: 'O que caiu na conta no mês fica separado aqui embaixo.' },
    { target: '.iasconta-bulk-actions', title: 'Apagar vários de uma vez', description: 'Marca as caixinhas e o botão Apagar aparece aqui.' },
    { target: '.iasconta-tx-amount', title: 'Corrigir o valor', description: 'Clica no valor, digita o certo e aperta Enter. O banco não sobrescreve o que tu corrigiu.' },
  ]);

  const pessoas = usePessoas();
  const nomes = pessoas.nomes.join(' ');
  const [month, setMonth] = useState(dayjs().format('YYYY-MM'));
  const [categoryId, setCategoryId] = useState('');
  const [person, setPerson] = useState('');
  const [type, setType] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [search, setSearch] = useState('');

  const filters = useMemo(() => ({
    month: month || undefined,
    categoryId: categoryId || undefined,
    person: person || undefined,
    type: type || undefined,
    paymentMethod: paymentMethod || undefined,
  }), [month, categoryId, person, type, paymentMethod]);

  const { transactions, loading, create, update, remove, refresh, setCounted } = useTransactions(filters);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<string | string[] | null>(null);
  const [editingAmount, setEditingAmount] = useState<{ id: string; value: string } | null>(null);

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set([]));
  const [cardCycles, setCardCycles] = useState<any[]>([]);

  // Prompt de revisão de salário: TED de salário com valor diferente da
  // Rendas Fixas configurada. O usuário decide se atualiza o mês vigente.
  const salaryReview = useMemo(
    () => transactions.filter((t) => (t as any).salaryReviewPending),
    [transactions]
  );
  const [salaryUpdating, setSalaryUpdating] = useState(false);

  async function updateSalaryFromReview(id: string, novoValor: number) {
    try {
      setSalaryUpdating(true);
      await api(`/api/transactions/${id}/salary-review`, {
        method: 'POST',
        body: JSON.stringify({ action: 'update', amount: novoValor }),
      });
      await refresh();
    } catch (e: any) {
      alert(e.message || 'Não deu pra atualizar o salário. Tenta de novo.');
    } finally {
      setSalaryUpdating(false);
    }
  }

  async function dismissSalaryReview(id: string) {
    try {
      await api(`/api/transactions/${id}/salary-review`, {
        method: 'POST',
        body: JSON.stringify({ action: 'dismiss' }),
      });
      await refresh();
    } catch (e: any) {
      alert(e.message || 'Algo deu errado. Tenta de novo.');
    }
  }


  const filtered = useMemo(() => {
    if (!search) return transactions;
    const q = search.toLowerCase();
    return transactions.filter((t) =>
      t.description.toLowerCase().includes(q) ||
      (t.categoryName || '').toLowerCase().includes(q)
    );
  }, [transactions, search]);

  // ── Agrupadores: cartões/contas (Pluggy) + formas de pagamento (débito) + casal ──
  const grouped = useMemo(() => {
    const cartões: Record<string, { total: number; count: number }> = {};
    const formas: Record<string, { total: number; count: number }> = {};
    for (const t of filtered) {
      if (t.type !== 'EXPENSE') continue;
      if (t.isCreditCard) {
        const k = t.paymentMethod || 'Cartao';
        cartões[k] = cartões[k] || { total: 0, count: 0 };
        cartões[k].total += Math.abs(t.amount);
        cartões[k].count += 1;
      } else if (!t.paymentMethod) {
        // Sem forma de pagamento: só entra em DINHEIRO quando é transferência
        // do casal; as demais aparecem APENAS em "Outros" (sem duplicar).
        const ehCasalTx =
          /transfer|pix|ted/.test((t.description || '').toLowerCase()) &&
          (citaCasal(t.description || '', nomes.split(' ')) || t.person === 'WIFE');
        if (!ehCasalTx) continue;
        formas['DINHEIRO'] = formas['DINHEIRO'] || { total: 0, count: 0 };
        formas['DINHEIRO'].total += naSoma(t);
        formas['DINHEIRO'].count += 1;
      } else {
        const k = t.paymentMethod.toUpperCase();
        formas[k] = formas[k] || { total: 0, count: 0 };
        formas[k].total += naSoma(t);
        formas[k].count += 1;
      }
    }
    const desc = (t: Transaction) => (t.description || '').toLowerCase();
    const ehTransferencia = (t: Transaction) => /transfer|pix|ted/.test(desc(t));
    const ehCasal = (t: Transaction) => citaCasal(t.description || '', nomes.split(' ')) || t.person === 'WIFE';
    const casal = filtered.filter((t) => t.type === 'EXPENSE' && ehTransferencia(t) && ehCasal(t));
    // Lançamentos manuais/legados SEM forma de pagamento não podem ficar
    // invisíveis na listagem: caem no grupo "Outros" (exceto os já mostrados
    // em "Transferências entre o casal").
    const idsCasal = new Set(casal.map((t) => t.id));
    const outros = filtered
      .filter((t) => t.type === 'EXPENSE' && !t.paymentMethod && !idsCasal.has(t.id))
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const receitas = filtered
      .filter((t) => t.type === 'INCOME')
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return {
      cartões: Object.entries(cartões).sort((a, b) => b[1].total - a[1].total),
      formas: Object.entries(formas).sort((a, b) => b[1].total - a[1].total),
      casal,
      receitas,
      outros,
    };
  }, [filtered, nomes]);

  const groupTxs = (key: string): Transaction[] => {
    if (key.startsWith('cc-')) {
      const id = key.slice(3);
      const found = ciclos.find((cc) => (cc.id || cc.paymentMethod || '') === id);
      const listCC: any[] = found ? (found.txs || []) : [];
      return listCC.slice().sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }
    if (key.startsWith('fp-')) {
      const name = key.slice(3);
      const list = filtered.filter((t) => t.type === 'EXPENSE' && !t.isCreditCard && (t.paymentMethod ? t.paymentMethod.toUpperCase() === name : name === 'DINHEIRO' && grouped.casal.includes(t)));
      return list.slice().sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }
    if (key.startsWith('rec-')) {
      return filtered
        .filter((t) => t.type === 'INCOME')
        .slice()
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }
    if (key.startsWith('outros-')) {
      const idsCasal = new Set(grouped.casal.map((t) => t.id));
      return filtered
        .filter((t) => t.type === 'EXPENSE' && !t.paymentMethod && !idsCasal.has(t.id))
        .slice()
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }
    return [];
  };

  // Alterna a contabilização da linha nos totais do dashboard.
  async function handleToggleCounted(tx: Transaction) {
    try {
      await setCounted(tx.id, !(tx.isCounted ?? true));
    } catch {
      // Falha de rede: o auto-refresh seguinte reconcilia a tela.
    }
  }

  function handleEdit(tx: Transaction) {
    setEditing(tx);
    setShowForm(true);
  }

  // Espera salvar para fechar: se a API recusar, o erro aparece no formulário.
  async function handleSave(data: Omit<Transaction, 'id' | 'categoryName'>) {
    if (editing) await update(editing.id, data);
    else await create(data);
    setShowForm(false);
    setEditing(null);
  }

  function handleDeleteRequest(ids: string | string[]) {
    setDeleteTarget(ids);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const ids = Array.isArray(deleteTarget) ? deleteTarget : [deleteTarget];
    for (const id of ids) {
      try {
        await remove(id);
      } catch {
        // ignora erro de item individual (ex.: já removido em cascata)
      }
    }
    setDeleteTarget(null);
    setSelected(new Set());
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleAmountSave(txId: string) {
    if (!editingAmount) return;
    const newAmount = parseFloat(editingAmount.value);
    if (isNaN(newAmount) || newAmount <= 0) {
      setEditingAmount(null);
      return;
    }
    const tx = transactions.find(t => t.id === txId);
    if (tx) {
      await update(txId, { ...tx, amount: newAmount });
    }
    setEditingAmount(null);
  }

  const deleteMessage = Array.isArray(deleteTarget) && deleteTarget.length > 1
    ? `Os ${deleteTarget.length} lançamentos marcados vão ser apagados. Depois não dá pra voltar atrás.`
    : (() => {
      const t = transactions.find((x) => x.id === String(deleteTarget));
      return `${t ? `${t.description}, de ${formatCurrency(Math.abs(t.amount))},` : 'O lançamento'} vai ser apagado. Depois não dá pra voltar atrás.`;
    })();

  const typeOptions = [
    { value: '', label: 'Entradas e saídas' },
    { value: 'INCOME', label: 'Só entradas' },
    { value: 'EXPENSE', label: 'Só gastos' },
  ];

  const personOptions = [
    { value: '', label: 'De todo mundo' },
    { value: 'WIFE', label: pessoas.nome('WIFE') },
    { value: 'HUSBAND', label: pessoas.nome('HUSBAND') },
    { value: 'COUPLE', label: 'Casa' },
  ];

  const [paymentMethods, setPaymentMethods] = useState<{ name: string; type: string }[]>([]);

  const buscarFormas = useCallback(async () => {
    try {
      const data = await api('/api/payment-methods');
      setPaymentMethods(Array.isArray(data) ? data : []);
    } catch { /* o Aviso mostra */ }
  }, []);
  useEffect(() => { buscarFormas(); }, [buscarFormas]);
  useTentar(buscarFormas);

  const fetchCardCycles = useCallback(async () => {
    try {
      const data = await api(`/api/transactions/card-cycle?month=${month}`);
      setCardCycles(Array.isArray(data) ? data : []);
    } catch {
      setCardCycles([]);
    }
  }, [month]);

  useAutoRefresh(fetchCardCycles, [month]);

  const paymentOptions = useMemo(() => [
    { value: '', label: 'Qualquer forma' },
    ...paymentMethods.map((m) => ({
      value: m.name,
      label: `${m.name}${m.type === 'CARD' ? ' (cartão)' : ''}`,
    })),
  ], [paymentMethods]);

  function toggleGroup(key: string) {
    const isOpen = expandedGroups.has(key);
    setExpandedGroups(new Set(isOpen ? [] : [key]));
  }

  // Com busca ou filtro, o cartão mostra (e soma) só as compras que combinam. O que saiu da soma fica fora.
  const filtrando = Boolean(search || person || type || paymentMethod || categoryId);
  const ciclos = useMemo(() => {
    const q = search.toLowerCase();
    return cardCycles
      .map((c) => {
        const txs = (c.txs || []).filter((t: any) => !filtrando ||
          (!q || (t.description || '').toLowerCase().includes(q) || (t.categoryName || t.category?.name || '').toLowerCase().includes(q)) &&
          (!person || t.person === person) &&
          (!type || t.type === type) &&
          (!paymentMethod || (t.paymentMethod || c.paymentMethod) === paymentMethod) &&
          (!categoryId || t.categoryId === categoryId));
        return { ...c, txs, total: txs.reduce((soma: number, t: any) => (t.type === 'INCOME' ? soma : soma + naSoma(t)), 0) };
      })
      .filter((c) => !filtrando || c.txs.length > 0);
  }, [cardCycles, filtrando, search, person, type, paymentMethod, categoryId]);

  // Uma linha por cartão, forma de pagamento, receitas e o que ficou sem forma.
  const groups: { key: string; name: string; note: string; total: number; className?: string; Icon: LucideIcon }[] = [
    ...ciclos.map((c) => {
      const periodo = c.invoiceMonth
        ? `fatura de ${nomeDoMes(c.invoiceMonth, false)}`
        : c.start && c.end
          ? `de ${dayjs(c.start).format('DD/MM')} a ${dayjs(c.end).format('DD/MM')}`
          : 'fatura';
      return {
        key: 'cc-' + (c.id || c.pluggyAccountId || c.paymentMethod),
        name: c.paymentMethod || 'Cartão',
        note: `${capitalizar(periodo)}, ${plural((c.txs || []).length, 'compra', 'compras')}`,
        total: c.total || 0,
        Icon: CreditCard,
        className: 'iasconta-group-cards',
      };
    }),
    ...grouped.formas.map(([nome, g]) => ({
      key: 'fp-' + nome,
      name: nome === 'PIX' ? 'PIX' : capitalizar(nome.toLowerCase()),
      note: `Direto da conta, ${plural(g.count, 'gasto', 'gastos')}`,
      total: g.total,
      Icon: Wallet,
    })),
    ...(grouped.outros.length > 0
      ? [{
          key: 'outros-sem-pagamento',
          name: 'Falta dizer como pagou',
          note: `${plural(grouped.outros.length, 'gasto', 'gastos')} sem cartão nem conta`,
          total: grouped.outros.reduce((sum, t) => sum + naSoma(t), 0),
          Icon: CircleHelp,
        }]
      : []),
  ];
  const receitasTotal = grouped.receitas.reduce((sum, t) => sum + naSoma(t), 0);
  const hasFilter = filtrando;
  const nada = hasFilter ? 'Nada por aqui com esses filtros.' : month ? `Nenhum gasto em ${nomeDoMes(month)}.` : 'Nenhum gasto por aqui ainda.';

  const rowsFor = (key: string) => (
    <TxTable
      rows={groupTxs(key)}
      selected={selected}
      onSelect={toggleSelect}
      onToggleCounted={handleToggleCounted}
      onEdit={handleEdit}
      onDelete={(id) => handleDeleteRequest(id)}
      editingAmount={editingAmount}
      setEditingAmount={setEditingAmount}
      onSaveAmount={handleAmountSave}
    />
  );

  return (
    <div className="space-y-4">
      {onboarding}
      <PageHead title="Gastos" beside={<MonthStepper value={month} onChange={setMonth} />}>
        <button type="button" onClick={() => setShowImport(true)} className="btn">Importar fatura</button>
        <button type="button" onClick={() => { setEditing(null); setShowForm(true); }} className="btn btn-ink">Anotar gasto</button>
      </PageHead>

      {salaryReview.map((t) => (
        <div key={t.id} className="note note-mark flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p>
            <strong>O salário de {dayjs(t.date).format('DD/MM')} caiu com {formatCurrency(Math.abs(t.amount))}</strong>, diferente do que tá nas rendas fixas.
          </p>
          <span className="flex gap-2">
            <button type="button" onClick={() => dismissSalaryReview(t.id)} className="btn btn-sm">Deixar como tá</button>
            <button type="button" disabled={salaryUpdating} onClick={() => updateSalaryFromReview(t.id, Math.abs(t.amount))} className="btn btn-ink btn-sm">Atualizar a renda</button>
          </span>
        </div>
      ))}

      <section className="cells grid-cols-2">
        <Cell forte label={month ? `Gastos de ${nomeDoMes(month, false)}` : 'Gastos'} hint="compras no cartão e o que saiu direto da conta">
          <Figure value={groups.reduce((t, g) => t + g.total, 0)} large />
        </Cell>
        <Cell cor="entrada" label="Entrou" hint={plural(grouped.receitas.length, 'entrada', 'entradas')}>
          <Figure value={receitasTotal} />
        </Cell>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome ou categoria"
          aria-label="Buscar"
          className="input min-w-[200px] !w-auto flex-1 max-sm:basis-full"
        />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo" className="input !w-auto">
          {typeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Pessoa" className="input !w-auto">
          {personOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} aria-label="Pagamento" className="input !w-auto">
          {paymentOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {hasFilter && (
          <button
            type="button"
            onClick={() => { setSearch(''); setCategoryId(''); setPerson(''); setType(''); setPaymentMethod(''); }}
            className="link px-1 text-sm"
          >
            Limpar filtros
          </button>
        )}
        {!hasFilter && month && (
          <button type="button" onClick={() => setMonth('')} className="link px-1 text-sm">Ver todos os meses</button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 iasconta-bulk-actions">
          <span>{plural(selected.size, 'lançamento marcado', 'lançamentos marcados')}</span>
          <button type="button" onClick={() => handleDeleteRequest(Array.from(selected))} className="btn btn-due btn-sm">Apagar</button>
          <button type="button" onClick={() => setSelected(new Set())} className="link text-[15px]">Desmarcar</button>
        </div>
      )}

      {loading ? (
        <Loading />
      ) : filtered.length === 0 && groups.length === 0 ? (
        <Sheet flush>
          <Empty>
            {nada}
            {!hasFilter && <>{' '}<button type="button" onClick={() => { setEditing(null); setShowForm(true); }} className="link">Anotar o primeiro</button></>}
          </Empty>
        </Sheet>
      ) : (
        <div className="lado-a-lado lado-maior">
          {groups.length > 0 && (
            <Sheet title="Compras e pagamentos" note="Clica numa linha pra abrir" cor="gasto" Icon={ShoppingBasket} flush>
              <div>
                {groups.map((g) => (
                  <Group key={g.key} Icon={g.Icon} name={g.name} note={g.note} total={g.total} className={g.className} open={expandedGroups.has(g.key)} onToggle={() => toggleGroup(g.key)}>
                    {rowsFor(g.key)}
                  </Group>
                ))}
              </div>
            </Sheet>
          )}
          {grouped.receitas.length > 0 && (
            <Sheet title="O que entrou" cor="entrada" Icon={HandCoins} flush className="iasconta-receitas-group">
              <div>
                <Group
                  Icon={HandCoins}
                  name="Caiu na conta"
                  note={plural(grouped.receitas.length, 'entrada', 'entradas')}
                  total={receitasTotal}
                  income
                  open={expandedGroups.has('rec-todas')}
                  onToggle={() => toggleGroup('rec-todas')}
                >
                  {rowsFor('rec-todas')}
                </Group>
              </div>
            </Sheet>
          )}
        </div>
      )}

      {showForm && (
        <TransactionForm transaction={editing} onSave={handleSave} onClose={() => { setShowForm(false); setEditing(null); }} />
      )}

      {showImport && <FileImport onClose={() => setShowImport(false)} onSuccess={() => { setShowImport(false); refresh(); }} />}

      {deleteTarget && (
        <ConfirmModal
          title={Array.isArray(deleteTarget) && deleteTarget.length > 1 ? 'Apagar lançamentos' : 'Apagar lançamento'}
          message={deleteMessage}
          confirmLabel="Apagar"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

function Group({ Icon, name, note, total, open, onToggle, children, income = false, className = '' }: {
  Icon: LucideIcon;
  name: string;
  note: string;
  total: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  income?: boolean;
  className?: string;
}) {
  return (
    <div className={`border-b border-line last:border-b-0 ${className}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-4 rounded-xl py-2 text-left ${open ? '' : 'hover:bg-desk'}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <Icon className="mx-1 h-5 w-5 shrink-0 text-[var(--c-deep)]" strokeWidth={2.1} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold leading-tight">{name}</span>
            <span className="block text-[14px] text-ink-2">{note}</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <Figure value={total} className={`!text-[16px] ${income ? 'text-paid' : ''}`} />
          <ChevronDown className={`h-4 w-4 text-ink-2 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && <div className="mb-3 rounded-2xl border border-line bg-[#fffaf7] px-3 py-1">{children}</div>}
    </div>
  );
}

function TxTable({ rows, selected, onSelect, onToggleCounted, onEdit, onDelete, editingAmount, setEditingAmount, onSaveAmount }: {
  rows: Transaction[];
  selected: Set<string>;
  onSelect: (id: string) => void;
  onToggleCounted: (t: Transaction) => void;
  onEdit: (t: Transaction) => void;
  onDelete: (id: string) => void;
  editingAmount: { id: string; value: string } | null;
  setEditingAmount: (v: { id: string; value: string } | null) => void;
  onSaveAmount: (id: string) => void;
}) {
  if (rows.length === 0) return <Empty>Nada por aqui com esses filtros.</Empty>;
  return (
    <div className="@container">
    <table className="ledger">
      <thead>
        <tr>
          <th className="w-7 sm:w-10"><span className="sr-only">Marcar</span></th>
          <th className="hidden @min-[540px]:table-cell">Dia</th>
          <th className="w-1/2">Descrição</th>
          <th className="hidden @min-[540px]:table-cell">Categoria</th>
          <th className="hidden @min-[780px]:table-cell">De quem</th>
          <th className="hidden @min-[780px]:table-cell">Parcela</th>
          <th className="num">Valor</th>
          <th className="num hidden @min-[540px]:table-cell"><span className="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const income = t.type === 'INCOME';
          const parcela = t.totalInstallments && t.totalInstallments > 1 ? `${t.currentInstallment || 1} de ${t.totalInstallments}` : '';
          return (
            <tr key={t.id} className={selected.has(t.id) ? 'bg-mark-soft' : ''}>
              <td>
                <input type="checkbox" aria-label={`Marcar ${t.description}`} checked={selected.has(t.id)} onChange={() => onSelect(t.id)} />
              </td>
              <td className="hidden @min-[540px]:table-cell text-ink-2">{dayjs(t.date).format('DD/MM')}</td>
              <td className="nome">
                <span className="font-medium">{t.description}</span>
                <span className="flex items-center gap-1.5 text-[15px] text-ink-2">
                  <span className="@min-[780px]:hidden"><Quem p={t.person} size={20} /></span>
                  <span className="@min-[540px]:hidden">{[dayjs(t.date).format('DD/MM'), t.categoryName].filter(Boolean).join(', ')}</span>
                  {parcela && <span className="@min-[780px]:hidden">parcela {parcela}</span>}
                </span>
                <span className="mt-1 flex gap-4 @min-[540px]:hidden">
                  <button type="button" onClick={() => onEdit(t)} className="link py-1 text-[15px]" aria-label={`Editar ${t.description}`}>Editar</button>
                  <button type="button" onClick={() => onToggleCounted(t)} className="link py-1 text-[15px]" aria-label={t.isCounted === false ? `Somar ${t.description}` : `Não somar ${t.description}`}>{t.isCounted === false ? 'Somar' : 'Não somar'}</button>
                </span>
                {t.isCounted === false && (
                  <span className="tag mt-1" title={t.countingReason}>não entra na soma</span>
                )}
              </td>
              <td className="hidden @min-[540px]:table-cell text-ink-2">{t.categoryName || <span className="text-warn">Sem categoria</span>}</td>
              <td className="hidden @min-[780px]:table-cell text-ink-2"><Quem p={t.person} size={26} nome /></td>
              <td className="hidden @min-[780px]:table-cell whitespace-nowrap text-ink-2">{parcela}</td>
              <td className={`num font-medium ${income ? 'text-paid' : ''}`}>
                {editingAmount?.id === t.id ? (
                  <div className="flex flex-wrap items-center justify-end gap-1 @min-[540px]:flex-nowrap">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={editingAmount.value}
                      onChange={(e) => setEditingAmount({ id: t.id, value: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') onSaveAmount(t.id); if (e.key === 'Escape') setEditingAmount(null); }}
                      autoFocus
                      aria-label="Novo valor"
                      className="input !w-24 !px-3 text-right @min-[320px]:!w-28"
                    />
                    <button type="button" onClick={() => onSaveAmount(t.id)} aria-label="Salvar valor" className="icon-btn"><Check className="h-4 w-4" /></button>
                    <button type="button" onClick={() => setEditingAmount(null)} aria-label="Cancelar" className="icon-btn"><X className="h-4 w-4" /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setEditingAmount({ id: t.id, value: String(t.amount) })} className="hover:underline iasconta-tx-amount" title="Editar valor">
                    {formatCurrency(Math.abs(t.amount))}
                  </button>
                )}
              </td>
              <td className="num hidden @min-[540px]:table-cell">
                <span className="flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    onClick={() => onToggleCounted(t)}
                    aria-pressed={t.isCounted !== false}
                    title={t.isCounted === false ? 'Voltar a somar nos totais' : 'Tirar da soma dos totais'}
                    aria-label={t.isCounted === false ? `Somar ${t.description}` : `Não somar ${t.description}`}
                    className="icon-btn"
                  >
                    {t.isCounted === false ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  </button>
                  <button type="button" onClick={() => onEdit(t)} className="icon-btn" title="Editar" aria-label={`Editar ${t.description}`}><Pencil className="h-4 w-4" /></button>
                  <button type="button" onClick={() => onDelete(t.id)} className="icon-btn icon-btn-due " title="Apagar" aria-label={`Apagar ${t.description}`}><Trash2 className="h-4 w-4" /></button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
