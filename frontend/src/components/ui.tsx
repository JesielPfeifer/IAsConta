import { useEffect, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, House, X } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import { usePessoas, type Pessoa } from '../lib/pessoas';

/** Peças compartilhadas do visual "Conversa" (ver index.css). */

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** "2026-12" → "dezembro de 2026" */
export function nomeDoMes(ym: string, comAno = true): string {
  const [y, m] = ym.split('-');
  const nome = MESES[Number(m) - 1] || ym;
  return comAno ? `${nome} de ${y}` : nome;
}

export function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "1 conta" / "3 contas" */
export function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** Junta com vírgula e "e" no fim: "a, b e c". */
export function juntar(itens: (string | false | null | undefined)[]): string {
  const l = itens.filter(Boolean) as string[];
  return l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`;
}

const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Quando vence, em palavras: "venceu há 4 dias", "vence segunda", "vence dia 15". */
export function quandoVence(vence: string): { texto: string; urgencia: 'atrasada' | 'logo' | 'longe' } {
  const dia = dayjs(vence).startOf('day');
  const dias = dia.diff(dayjs().startOf('day'), 'day');
  if (dias < 0) return { texto: dias === -1 ? 'venceu ontem' : `venceu há ${-dias} dias`, urgencia: 'atrasada' };
  if (dias === 0) return { texto: 'vence hoje', urgencia: 'logo' };
  if (dias === 1) return { texto: 'vence amanhã', urgencia: 'logo' };
  if (dias <= 6) return { texto: `vence ${SEMANA[dia.day()]}`, urgencia: 'logo' };
  return { texto: `vence dia ${dia.format('D')}`, urgencia: 'longe' };
}

/** Situação de uma conta. A cor sobe com a urgência e some quando paga. */
export function Situacao({ paga, vence }: { paga: boolean; vence: string }) {
  if (paga) return <span className="tag"><Check className="h-3.5 w-3.5" strokeWidth={2.6} />Paga</span>;
  const { texto, urgencia } = quandoVence(vence);
  if (urgencia === 'longe') return <span className="text-ink-2">{capitalizar(texto)}</span>;
  return <span className={`tag ${urgencia === 'atrasada' ? 'tag-due' : 'tag-mark'}`}>{capitalizar(texto)}</span>;
}

/** Bolinha com a inicial de quem é. A casa é o que é dos dois. */
export function Quem({ p, size = 32, nome = false }: { p?: string | null; size?: number; nome?: boolean }) {
  const pessoas = usePessoas();
  const label = pessoas.nome(p);
  const cor = p === 'HUSBAND' ? 'quem-ele' : p === 'WIFE' ? 'quem-ela' : 'quem-casa';
  const bola = (
    <span className={`quem ${cor}`} style={{ width: size, height: size, fontSize: size * 0.47 }} title={label} aria-hidden={nome || undefined} aria-label={nome ? undefined : label} role={nome ? undefined : 'img'}>
      {p === 'HUSBAND' || p === 'WIFE' ? label.charAt(0).toUpperCase() : <House style={{ width: size * 0.52, height: size * 0.52 }} strokeWidth={2.2} />}
    </span>
  );
  if (!nome) return bola;
  return <span className="inline-flex items-center gap-2 whitespace-nowrap">{bola}{label}</span>;
}

/** Escolhe de quem é, com os nomes em vez de "marido" e "esposa". */
export function EscolheQuem({ value, onChange, label }: { value: string; onChange: (p: Pessoa) => void; label: string }) {
  const pessoas = usePessoas();
  const valor = value === 'HUSBAND' || value === 'WIFE' ? value : 'COUPLE';
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="grid grid-cols-3 gap-2">
        {(['WIFE', 'HUSBAND', 'COUPLE'] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={valor === p}
            onClick={() => onChange(p)}
            className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-2xl px-2 font-medium ${valor === p ? `ring-2 ring-ink ${p === 'WIFE' ? 'bg-mark' : p === 'HUSBAND' ? 'bg-ok-soft' : 'bg-paper'}` : 'ring-1 ring-edge hover:bg-desk'}`}
          >
            <Quem p={p} size={24} />
            <span className="truncate">{p === 'COUPLE' ? 'Os dois' : pessoas.nome(p)}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** As três opções de pessoa para um <select>, com os nomes de vocês. */
export function OpcoesQuem() {
  const { nome } = usePessoas();
  return (
    <>
      <option value="WIFE">{nome('WIFE')}</option>
      <option value="HUSBAND">{nome('HUSBAND')}</option>
      <option value="COUPLE">Os dois</option>
    </>
  );
}

/** Marca: as letras do nome num quadrado de canto redondo. */
export function Mark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
      <rect width="44" height="44" rx="13" fill="#20242a" />
      <path d="M13.2 14.5h3.6v15h-3.6zM23.6 14.5h4.2l5.2 15h-3.7l-1-3.1h-5.2l-1 3.1h-3.7zm.5 9h3.3l-1.65-5.1z" fill="#fff" />
    </svg>
  );
}

export function Brand() {
  return <span className="text-[21px] font-bold tracking-tight">IAsConta</span>;
}

/** Telas que ficam dentro de "Mais". */
export const MAIS = [
  { to: '/income', label: 'A receber' },
  { to: '/salary', label: 'Salário' },
  { to: '/investments', label: 'Investimentos' },
  { to: '/annual', label: 'O ano' },
  { to: '/setup', label: 'Configuração' },
  { to: '/help', label: 'Ajuda' },
];

export function PageHead({ title, beside, note, children }: {
  title: string;
  /** Ao lado do título, como o mês com as setas. */
  beside?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}) {
  const { pathname } = useLocation();
  const dentroDeMais = MAIS.some((m) => m.to === pathname);
  return (
    <div>
      <div className="-mx-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line px-4 pb-4 md:-mx-10 md:min-h-[76px] md:px-10 md:pb-5 md:pt-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
          <h1 className="h-page flex items-center">
            {dentroDeMais && (
              <Link to="/mais" aria-label="Voltar pra Mais" className="icon-btn -ml-2 mr-1 md:!hidden">
                <ChevronLeft className="h-5 w-5" />
              </Link>
            )}
            {title}
          </h1>
          {beside}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      {dentroDeMais && (
        <nav aria-label="Mais" className="mt-5 hidden md:block">
          <div className="seg">
            {MAIS.map((m) => (
              <NavLink key={m.to} to={m.to} className={({ isActive }) => (isActive ? 'on' : '')}>{m.label}</NavLink>
            ))}
          </div>
        </nav>
      )}
      {note && <p className="mt-4 max-w-[62ch] text-ink-2">{note}</p>}
    </div>
  );
}

export function Sheet({ title, note, children, className = '', flush = false }: {
  title?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Sem linha nem respiro no alto: para tabelas, que já têm a delas. */
  flush?: boolean;
}) {
  return (
    <section className={className}>
      {title && (
        <div className="sheet-head">
          <h2 className="h-sheet">{title}</h2>
          {note && <div className="text-[15px] text-ink-2">{note}</div>}
        </div>
      )}
      <div className={title && !flush ? 'border-t border-line pt-5' : ''}>{children}</div>
    </section>
  );
}

const brl = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valor grande. */
export function Figure({ value, large = false, className = '' }: { value: number; large?: boolean; className?: string }) {
  return (
    <span className={`figure ${large ? 'figure-lg' : ''} ${className}`}>
      {value < 0 ? '-R$ ' : 'R$ '}
      {brl.format(Math.abs(value))}
    </span>
  );
}

/** Um número do alto da tela, com o nome em cima e o apoio embaixo. */
export function Cell({ label, children, hint, className = '' }: {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`cell ${className}`}>
      <p className="cell-label">{label}</p>
      <div className="mt-0.5">{children}</div>
      {hint && <div className="mt-1.5 text-[15px] leading-snug text-ink-2">{hint}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-3xl bg-desk px-6 py-10 text-center text-ink-2">{children}</div>;
}

export function Loading({ label = 'Carregando' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-ink-2" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-ink" />
      {label}
    </div>
  );
}

/** Mês com seta para os lados. `value` no formato YYYY-MM; vazio = todos. */
export function MonthStepper({ value, onChange }: { value: string; onChange: (ym: string) => void }) {
  const hoje = dayjs().format('YYYY-MM');
  const base = value || hoje;
  const move = (n: number) => onChange(dayjs(base + '-01').add(n, 'month').format('YYYY-MM'));
  const mesmoAno = base.slice(0, 4) === hoje.slice(0, 4);
  return (
    <div className="flex items-center">
      <button type="button" onClick={() => move(-1)} aria-label="Mês anterior" className="icon-btn">
        <ChevronLeft className="h-[18px] w-[18px]" />
      </button>
      <span className="px-1 text-ink-2" aria-live="polite">{value ? nomeDoMes(value, !mesmoAno) : 'todos os meses'}</span>
      <button type="button" onClick={() => move(1)} aria-label="Próximo mês" className="icon-btn">
        <ChevronRight className="h-[18px] w-[18px]" />
      </button>
      {value !== hoje && (
        <button type="button" onClick={() => onChange(hoje)} className="link ml-2 text-[15px]">voltar pra hoje</button>
      )}
    </div>
  );
}

/** Barras deitadas, com nome, barra e valor na mesma linha. */
export function BarList({ rows, format }: {
  rows: { label: string; value: number; note?: string }[];
  format: (v: number) => string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,7.2rem)_1fr_auto] items-center gap-3" title={`${r.label}: ${format(r.value)}${r.note ? ` (${r.note})` : ''}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-desk">
            <span className="block h-full rounded-full bg-band" style={{ width: `${Math.max((r.value / max) * 100, 3)}%` }} />
          </span>
          <span className="money min-w-[6.4rem] text-right font-medium">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Andamento de uma meta. */
export function Progresso({ value, label, className = '' }: { value: number; label: string; className?: string }) {
  const v = Math.min(Math.max(value, 0), 100);
  return (
    <div className={`h-2.5 overflow-hidden rounded-full bg-line ${className}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-full rounded-full bg-coral" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Dialog({ title, onClose, children, width = 'max-w-md' }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-ink/45" onClick={onClose} />
      <div className={`dialog relative max-h-full w-full overflow-y-auto ${width}`}>
        <div className="flex items-center justify-between gap-3 pb-2 pl-6 pr-4 pt-5">
          <h2 className="h-sheet !text-[21px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {help && <span className="help block">{help}</span>}
    </label>
  );
}
