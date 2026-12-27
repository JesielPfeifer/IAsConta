import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../api/client';
import { Brand, Dupla } from './ui';

/**
 * Wizard de setup inicial (onboarding pós-login).
 *
 * Aparece logo após o login quando o usuário ainda não completou a
 * configuração básica (salário, cartão de crédito e nomes do casal),
 * decidido por GET /api/setup/status. Pode ser pulado em qualquer etapa;
 * a escolha de pular fica em localStorage (prefixo `iasconta.onboarding.`,
 * mesmo padrão do tour interativo das páginas).
 */

const DONE_KEY = 'iasconta.onboarding.setup-inicial';

interface SetupStatus {
  complete: boolean;
  missing: string[];
}

const STEP_LABELS = ['Começo', 'Salário', 'Cartão', 'Vocês', 'Fim'];

export default function SetupWizard() {
  const { user, updateUser } = useAuth();

  const [visible, setVisible] = useState(false);
  const [checking, setChecking] = useState(true);
  const [step, setStep] = useState(0);
  /** O que foi salvo de verdade em cada passo. Pulado fica vazio, mesmo com texto no campo. */
  const [respostas, setRespostas] = useState<Record<number, string>>({});

  const [salary, setSalary] = useState('');
  const [cardName, setCardName] = useState('');
  const [wifeName, setWifeName] = useState('');
  const [husbandName, setHusbandName] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const totalSteps = STEP_LABELS.length;
  const isLast = step === totalSteps - 1;

  // Decide se o wizard deve abrir: ainda não pulou E setup incompleto.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (localStorage.getItem(DONE_KEY) === 'done') return;
        const status = await api<SetupStatus>('/api/setup/status');
        if (!cancelled && !status.complete) {
          setVisible(true);
          setSalary(user?.salary ? String(user.salary) : '');
        }
      } catch {
        // Sem status (rede/erro) não bloqueia o acesso ao app.
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstName = useMemo(() => (user?.name || '').trim().split(/\s+/)[0] || '', [user]);

  async function finish() {
    try {
      localStorage.setItem(DONE_KEY, 'done');
    } catch {
      // localStorage indisponível — ignora
    }
    setVisible(false);
  }

  /** Avança uma etapa salvando os dados preenchidos (etapas são opcionais). */
  async function next() {
    setError('');
    setSaving(true);
    try {
      // Etapa 2 — Salário mensal
      if (step === 1 && salary.trim()) {
        const parsed = numero(salary);
        if (Number.isFinite(parsed) && parsed > 0) {
          const updated = await api<{ salary: number | null }>('/api/users/me', {
            method: 'PUT',
            body: JSON.stringify({ salary: parsed }),
          });
          updateUser({ salary: updated.salary });
        } else {
          setError('Põe só o número, como 4500, ou pula esta.');
          setSaving(false);
          return;
        }
      }
      // Etapa 3 — Cartão de crédito
      if (step === 2 && cardName.trim()) {
        await api('/api/payment-methods', {
          method: 'POST',
          body: JSON.stringify({ name: cardName.trim(), type: 'CARD' }),
        });
      }
      // Etapa 4 — Nomes do casal
      if (step === 3 && (wifeName.trim() || husbandName.trim())) {
        await api('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ wifeName: wifeName.trim(), husbandName: husbandName.trim() }),
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Não deu pra salvar. Tenta de novo.');
      setSaving(false);
      return;
    }
    responder(step === 1 && salary.trim() ? formatar(salary) : step === 2 ? cardName.trim() : step === 3 ? [husbandName.trim(), wifeName.trim()].filter(Boolean).join(' e ') : '');
    setSaving(false);
    if (isLast) {
      await finish();
    } else {
      setStep((s) => s + 1);
    }
  }

  function responder(texto: string) {
    if (texto) setRespostas((r) => ({ ...r, [step]: texto }));
  }

  // Pular não apaga o que já foi salvo: quem volta e pula continua com a resposta de antes.
  function pular() {
    setError('');
    setStep((s) => s + 1);
  }

  function back() {
    setError('');
    setStep((s) => Math.max(0, s - 1));
  }

  if (!visible || checking) return null;

  const perguntas = [
    `Oi${firstName ? `, ${firstName}` : ''}! Me conta três coisas pro mês não abrir vazio. Se não quiser responder, é só pular.`,
    'Quanto cai na tua conta por mês, já com os descontos?',
    'E qual cartão de crédito tu usa?',
    'Última: como vocês se chamam? Assim dá pra saber quem gastou o quê.',
    `${Object.values(respostas).some(Boolean) ? 'Pronto, tá salvo.' : 'Tranquilo, dá pra pôr tudo depois.'} Se quiser que as compras cheguem sozinhas, conecta o banco em Configuração. É lá que liga o WhatsApp também.`,
  ];

  return (
    <div className="fixed inset-0 z-50 !m-0 px-lados flex flex-col bg-ela pt-topo pb-base" role="dialog" aria-modal="true" aria-label="Primeira configuração">
      <header className="flex shrink-0 items-center justify-between px-5 py-3 md:px-8">
        <Brand />
        {!isLast && <button type="button" onClick={finish} className="font-semibold">Pular tudo</button>}
      </header>

      <form
        className="mx-auto my-auto flex max-h-full min-h-0 w-full max-w-[680px] flex-col rounded-[30px] bg-paper p-5 shadow-[0_28px_60px_-28px_rgb(138_43_13/.45)] max-sm:flex-1 max-sm:rounded-b-none md:p-7"
        onSubmit={(e) => { e.preventDefault(); if (!saving) next(); }}
      >
        <div className="min-h-0 space-y-2.5 overflow-y-auto overflow-x-hidden pb-4 max-sm:flex-1" aria-live="polite">
          {step === 0 && <Dupla size={150} className="mb-4" />}
          {perguntas.slice(0, step + 1).map((q, i) => (
            <div key={i} className="space-y-2.5">
              <div className="balao balao-ela balao-esq !max-w-none">
                {q}
                {i === 2 && step === 2 && (
                  <span className="mt-3 flex flex-wrap gap-2">
                    {CARTOES.map((c) => (
                      <button key={c} type="button" onClick={() => setCardName(c)} aria-pressed={cardName === c} className={`btn btn-sm ${cardName === c ? 'btn-ink' : ''}`}>{c}</button>
                    ))}
                  </span>
                )}
              </div>
              {i > 0 && i < step && (
                <div className="flex justify-end"><span className="balao balao-ele balao-dir font-medium">{respostas[i] || 'Pulei'}</span></div>
              )}
            </div>
          ))}
          {error && <div className="note note-due" role="alert">{error}</div>}
        </div>

        {step === 1 && <Resposta label="Salário por mês" value={salary} onChange={setSalary} placeholder="4.500,00" inputMode="decimal" />}
        {step === 2 && <Resposta label="Nome do cartão" value={cardName} onChange={setCardName} placeholder="Outro cartão" />}
        {step === 3 && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Resposta label="Nome dele" value={husbandName} onChange={setHusbandName} placeholder="Nome dele" />
            <Resposta label="Nome dela" value={wifeName} onChange={setWifeName} placeholder="Nome dela" foco={false} />
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="flex gap-4">
            {step > 0 && !isLast && <button type="button" onClick={back} className="link">Voltar</button>}
            {step > 0 && !isLast && <button type="button" onClick={pular} disabled={saving} className="link">Pular esta</button>}
          </span>
          <button type="submit" disabled={saving} className="btn btn-ink">
            {saving ? 'Salvando' : isLast ? 'Abrir a conversa' : step === 0 ? 'Bora' : 'Continuar'}
          </button>
        </div>
      </form>
    </div>
  );
}

const CARTOES = ['Nubank', 'Inter', 'Caixa'];

/** Aceita "4500", "4500,50" e "4.500,50". */
function numero(texto: string): number {
  const t = texto.trim().replace(/[R$\s]/g, '');
  return parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
}

function formatar(texto: string): string {
  const n = numero(texto);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : texto;
}

function Resposta({ label, value, onChange, placeholder, inputMode, foco = true }: {
  label: string; value: string; onChange: (v: string) => void; placeholder: string; inputMode?: 'decimal'; foco?: boolean;
}) {
  return (
    <div className="compor">
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} inputMode={inputMode} autoFocus={foco} autoComplete="off" />
    </div>
  );
}
