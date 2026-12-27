import { useState, useRef, type DragEvent } from 'react';
import { api } from '../api/client';
import { Dialog, Field, nomeDoMes } from './ui';
import dayjs from 'dayjs';

interface Props {
  onClose: () => void;
  onSuccess: () => void;
}

interface ParsedTx {
  date: string;
  description: string;
  amount: number;
  category?: string;
  source: string;
  installments?: { current: number; total: number };
}

interface ParseResult {
  success: boolean;
  transactions: ParsedTx[];
  errors: string[];
  metadata?: { bank: string; period?: string; totalAmount?: number; accountHolder?: string };
}

interface ImportSummary {
  transactions: number;
  bills: number;
  failed: number;
  months: string[];
}

function parseInstallment(description: string, provided?: { current: number; total: number }): { current: number; total: number } | null {
  if (provided) return provided;

  const match = description.match(/parcela\s+(\d+)\s*(?:\/|de\s+)\s*(\d+)/i);
  if (match) {
    const current = parseInt(match[1]);
    const total = parseInt(match[2]);
    if (current >= 1 && total >= 1 && current <= total) return { current, total };
  }

  const slashMatch = description.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\s|$)/);
  if (slashMatch) {
    const current = parseInt(slashMatch[1]);
    const total = parseInt(slashMatch[2]);
    if (current >= 1 && total >= 1 && current <= total && total <= 120) {
      return { current, total };
    }
  }

  const deMatch = description.match(/(\d{1,2})\s+de\s+(\d{1,2})/i);
  if (deMatch) {
    const current = parseInt(deMatch[1]);
    const total = parseInt(deMatch[2]);
    if (current >= 1 && total >= 1 && current <= total && total <= 120) {
      return { current, total };
    }
  }

  return null;
}

export default function FileImport({ onClose, onSuccess }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) setFile(f);
  }

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const isPdf = file.name.toLowerCase().endsWith('.pdf');
      const parseEndpoint = isPdf ? '/api/parse/caixa' : '/api/parse/nubank';

      if (password && isPdf) {
        formData.append('password', password);
      }

      const result: ParseResult = await api(parseEndpoint, {
        method: 'POST',
        body: formData,
      });

      if (!result.success && result.transactions.length === 0) {
        setError(result.errors?.join('; ') || 'Não reconhecemos esse arquivo. Vale o PDF da Caixa ou o CSV do Nubank.');
        setUploading(false);
        return;
      }

      if (!result.transactions || result.transactions.length === 0) {
        setError('Não achamos nenhum lançamento nesse arquivo.');
        setUploading(false);
        return;
      }

      let importedTx = 0;
      let importedBills = 0;
      let failed = 0;
      const monthsSet = new Set<string>();

      for (const tx of result.transactions) {
        try {
          const isIncome = isPdf ? false : tx.amount < 0;
          const absAmount = Math.abs(tx.amount);
          const installment = parseInstallment(tx.description, tx.installments);
          const txDate = new Date(tx.date + 'T12:00:00.000Z');
          const txMonth = dayjs(txDate).format('YYYY-MM');
          monthsSet.add(txMonth);

          if (installment && !isIncome) {
            const remaining = installment.total - installment.current;

            await api('/api/transactions', {
              method: 'POST',
              body: JSON.stringify({
                amount: absAmount,
                type: 'EXPENSE',
                description: tx.description,
                date: txDate.toISOString(),
                person: 'COUPLE',
                isShared: true,
                source: isPdf ? 'CAIXA_PDF' : 'NUBANK_CSV',
                categoryId: null,
              }),
            });
            importedTx++;

            if (remaining > 0) {
              const baseDate = new Date(txDate);
              for (let i = 1; i <= remaining; i++) {
                const nextDate = new Date(baseDate);
                nextDate.setMonth(nextDate.getMonth() + i);
                const targetMonth = nextDate.getMonth();
                nextDate.setDate(Math.min(baseDate.getDate(), new Date(nextDate.getFullYear(), targetMonth + 1, 0).getDate()));
                monthsSet.add(dayjs(nextDate).format('YYYY-MM'));

                await api('/api/bills', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: tx.description,
                    amount: absAmount,
                    dueDate: nextDate.toISOString(),
                    person: 'COUPLE',
                    isShared: true,
                    totalInstallments: installment.total,
                    currentInstallment: installment.current + i,
                  }),
                });
                importedBills++;
              }
            }
          } else {
            await api('/api/transactions', {
              method: 'POST',
              body: JSON.stringify({
                amount: absAmount,
                type: isIncome ? 'INCOME' : 'EXPENSE',
                description: tx.description,
                date: txDate.toISOString(),
                person: 'COUPLE',
                isShared: true,
                source: isPdf ? 'CAIXA_PDF' : 'NUBANK_CSV',
                categoryId: null,
              }),
            });
            importedTx++;
          }
        } catch {
          failed++;
        }
      }

      setSummary({
        transactions: importedTx,
        bills: importedBills,
        failed,
        months: Array.from(monthsSet).sort(),
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Não deu pra ler o arquivo.');
    } finally {
      setUploading(false);
    }
  }

  if (summary) {
    return (
      <Dialog cor="gasto" title="Fatura importada" onClose={onClose}>
        <div className="dialog-body">
          <dl className="border-t border-line">
            <Row label="Lançamentos" value={summary.transactions} />
            {summary.bills > 0 && <Row label="Parcelas que ainda vão vencer" value={summary.bills} />}
            {summary.failed > 0 && <Row label="Não entraram" value={summary.failed} due />}
          </dl>
          <p className="mt-3 text-ink-2">Foi pra {summary.months.map((m) => nomeDoMes(m)).join(', ')}.</p>
          <div className="mt-5 flex justify-end">
            <button type="button" onClick={onClose} className="btn btn-ink">Pronto</button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog cor="gasto" title="Importar fatura" onClose={onClose}>
      <div className="dialog-body space-y-4">
        {!file ? (
          <button
            type="button"
            onDrop={handleDrop}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onClick={() => inputRef.current?.click()}
            className={`w-full rounded-3xl border-2 border-dashed px-6 py-10 text-center ${dragOver ? 'border-ink bg-mark-soft' : 'border-edge bg-desk hover:bg-line'}`}
          >
            <span className="block font-semibold">Solta o arquivo aqui ou clica pra escolher</span>
            <span className="mt-1 block text-ink-2">PDF da Caixa ou CSV do Nubank</span>
          </button>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{file.name}</p>
              <p className="text-[15px] text-ink-2">{(file.size / 1024).toFixed(0)} KB</p>
            </div>
            <button type="button" onClick={() => { setFile(null); setPassword(''); }} className="link text-[15px]">Trocar</button>
          </div>
        )}
        <input ref={inputRef} type="file" accept=".csv,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPassword(''); } }} />

        {file && file.name.toLowerCase().endsWith('.pdf') && (
          <Field label="Senha do PDF, se tiver">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input" />
          </Field>
        )}

        {error && <div className="note note-due">{error}</div>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button type="button" onClick={handleUpload} disabled={!file || uploading} className="btn btn-ink">{uploading ? 'Lendo o arquivo' : 'Importar'}</button>
        </div>
      </div>
    </Dialog>
  );
}

function Row({ label, value, due = false }: { label: string; value: number; due?: boolean }) {
  return (
    <div className="flex justify-between border-b border-line py-2">
      <dt>{label}</dt>
      <dd className={`money font-semibold ${due ? 'text-due' : ''}`}>{value}</dd>
    </div>
  );
}
