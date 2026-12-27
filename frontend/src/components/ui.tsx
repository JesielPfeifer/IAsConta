import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, House, X, type LucideIcon } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import { usePessoas, type Pessoa } from '../lib/pessoas';

/** Peças compartilhadas do visual "Conversa" (ver index.css). */

/** Do que se trata. Cada assunto tem uma cor só, igual em todas as telas. */
export type Cor = 'casa' | 'entrada' | 'gasto' | 'conta' | 'meta' | 'guardado' | 'conversa' | 'ajuste' | 'atraso';

const COR_DA_TELA: Record<string, Cor> = {
  '/conversa': 'conversa', '/mes': 'casa', '/bills': 'conta', '/transactions': 'gasto', '/goals': 'meta',
  '/income': 'entrada', '/salary': 'entrada', '/investments': 'guardado', '/annual': 'casa',
};
export const corDaTela = (caminho: string): Cor => COR_DA_TELA[caminho] || 'ajuste';

/** Ícone na cor cheia do assunto. */
export function Selo({ Icon, cor }: { Icon: LucideIcon; cor?: Cor }) {
  return <span className="selo" data-cor={cor} aria-hidden="true"><Icon className="h-[17px] w-[17px]" strokeWidth={2.2} /></span>;
}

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
  return <span className="inline-flex items-center gap-2 whitespace-nowrap align-middle">{bola}{label}</span>;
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
            className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-2xl px-2 font-medium ${valor === p ? `ring-2 ring-ink ${p === 'WIFE' ? 'bg-mark' : p === 'HUSBAND' ? 'bg-line' : 'bg-paper'}` : 'ring-1 ring-edge hover:bg-desk'}`}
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

/**
 * A dupla: o mascote e a marca. Dois balões encostados, um de cada um de vocês,
 * nas mesmas cores que cada um tem na conversa.
 */
export function Dupla({ size = 64, contorno = '#ffffff', clara = false, seria = false, className = '' }: {
  /** Largura em pixels. */
  size?: number;
  /** Cor do fundo onde ela está: separa um balão do outro. */
  contorno?: string;
  /** Em fundo escuro, o balão de trás fica branco. */
  clara?: boolean;
  /** Boca reta: quando algo não deu certo. */
  seria?: boolean;
  className?: string;
}) {
  return (
    <svg width={size} height={size * 0.8} viewBox="0 0 127 101" fill="none" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d="M74 6h24c15 0 25 10 25 24v7c0 10-4 17-11 21l3 13c.4 2-1.8 3.4-3.4 2.2L97 62H74c-15 0-25-10-25-24v-8c0-14 10-24 25-24z" fill={clara ? '#ffffff' : '#20242a'}/>
      <g fill={clara ? '#20242a' : '#fff'}><ellipse cx="85" cy="29" rx="4.1" ry="5.2"/><ellipse cx="104" cy="29" rx="4.1" ry="5.2"/></g>
      <path d={seria ? 'M90 43h10' : 'M89 41c3 4.2 9 4.2 12 0'} fill="none" stroke={clara ? '#20242a' : '#fff'} strokeWidth="3.4" strokeLinecap="round"/>
      <g fill="#ff8a65"><circle cx="112.5" cy="38.5" r="3.6"/></g>
      <path d="M29 30h25c15 0 25 10 25 24v6c0 14-10 24-25 24H34L18.6 96.2C17 97.4 14.8 96 15.2 94l3-13C10 77 4 69.5 4 60v-6c0-14 10-24 25-24z" fill="#ff8a65" stroke={contorno} strokeWidth="5" style={{ paintOrder: 'stroke' }}/>
      <g fill="#20242a"><ellipse cx="33" cy="53" rx="4.300" ry="5.4"/><ellipse cx="53" cy="53" rx="4.300" ry="5.4"/></g>
      <g fill="#fff"><circle cx="34.8" cy="51" r="1.5"/><circle cx="54.8" cy="51" r="1.5"/></g>
      <path d={seria ? 'M37 67.5h13' : 'M36 65.5c4 5.5 11 5.5 15 0'} fill="none" stroke="#20242a" strokeWidth="3.5" strokeLinecap="round"/>
      <g fill="#e0532b" opacity=".55"><circle cx="24" cy="62.5" r="4"/><circle cx="62" cy="62.5" r="4"/></g>
    </svg>
  );
}

/** O ícone do app: a dupla no quadrado pêssego. */
export function Mark({ size = 52 }: { size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-[27%] bg-mark" style={{ width: size, height: size }}>
      <Dupla size={size * 0.84} contorno="#ffd9cc" />
    </span>
  );
}

export function Brand({ size = 46 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Mark size={size} />
      <span className="font-bold leading-none tracking-tight" style={{ fontSize: size * 0.56 }}>IAsConta</span>
    </span>
  );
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
  // No celular, Mês e Gastos também ficam em Mais.
  const comVolta = dentroDeMais || pathname === '/mes' || pathname === '/transactions';
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="h-page flex items-center">
            {comVolta && (
              <Link to="/mais" aria-label="Voltar pra Mais" className="icon-btn -ml-2 mr-1 md:!hidden">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            )}
            {title}
          </h1>
          {beside}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      {dentroDeMais && (
        <nav aria-label="Mais" className="mt-4 hidden md:block">
          <div className="seg">
            {MAIS.map((m) => (
              <NavLink key={m.to} to={m.to} className={({ isActive }) => (isActive ? 'on' : '')}>{m.label}</NavLink>
            ))}
          </div>
        </nav>
      )}
      {note && <p className="mt-3 max-w-[62ch] text-ink-2">{note}</p>}
    </div>
  );
}

/** Bloco branco com a faixa na cor do assunto. Sem `cor`, usa a da tela. */
export function Sheet({ title, note, children, className = '', flush = false, cor, Icon }: {
  title?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Menos respiro em volta: para tabelas, que já têm o delas. */
  flush?: boolean;
  cor?: Cor;
  Icon?: LucideIcon;
}) {
  return (
    <section className={`sheet ${className}`} data-cor={cor}>
      {title && (
        <div className="sheet-head">
          <h2 className="h-sheet flex min-w-0 items-center gap-2.5">{Icon ? <Selo Icon={Icon} /> : <span className="w-1" />}<span className="min-w-0">{title}</span></h2>
          {note && <div className="text-[15px] font-medium">{note}</div>}
        </div>
      )}
      <div className={flush ? 'sheet-flush' : 'sheet-body'}>{children}</div>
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
export function Cell({ label, children, hint, className = '', cor, forte = false }: {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
  cor?: Cor;
  /** O número principal da tela: bloco cheio. Um por tela. */
  forte?: boolean;
}) {
  return (
    <div className={`cell ${forte ? 'cell-forte' : ''} ${className}`} data-cor={cor}>
      <p className="cell-label">{label}</p>
      <div className="mt-0.5">{children}</div>
      {hint && <div className="cell-hint">{hint}</div>}
    </div>
  );
}

/** `dentro`: bloco vazio no meio de uma tela com outros blocos, só o texto. */
export function Empty({ children, dentro }: { children: ReactNode; dentro?: boolean }) {
  if (dentro) return <p className="px-4 py-5 text-ink-2">{children}</p>;
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-7 text-center text-ink-2">
      <Dupla size={72} />
      <div>{children}</div>
    </div>
  );
}

export function Loading({ label = 'Carregando' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-ink-2" role="status">
      <Dupla size={54} contorno="#f2edea" className="animate-pulse" />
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
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,7.2rem)_1fr_auto] items-center gap-3" title={`${r.label}: ${format(r.value)}${r.note ? ` (${r.note})` : ''}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-desk">
            <span className="block h-full rounded-full bg-[var(--c-barra,var(--c))]" style={{ width: `${Math.max((r.value / max) * 100, 3)}%` }} />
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
      <div className="h-full rounded-full bg-[var(--c)]" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Dialog({ title, onClose, children, width = 'max-w-md', cor }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  cor?: Cor;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const caixa = useRef<HTMLDivElement>(null);
  // O foco entra no diálogo, fica nele e volta pra onde estava quando fecha.
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    const el = caixa.current;
    if (el && !el.contains(antes)) (el.querySelector<HTMLElement>('[data-foco]') ?? el).focus();
    return () => antes?.focus?.();
  }, []);
  const prender = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !caixa.current) return;
    const itens = [...caixa.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter((x) => x.offsetParent !== null);
    if (itens.length === 0) return;
    const [primeiro, ultimo] = [itens[0], itens[itens.length - 1]];
    const aqui = document.activeElement;
    if (e.shiftKey ? aqui === primeiro || aqui === caixa.current : aqui === ultimo) {
      e.preventDefault();
      (e.shiftKey ? ultimo : primeiro).focus();
    }
  };
  return createPortal(
    <div ref={caixa} tabIndex={-1} onKeyDown={prender} className="fixed inset-0 z-50 !m-0 flex items-center justify-center p-4 outline-none" role="dialog" aria-modal="true" aria-label={title} data-cor={cor}>
      <div className="absolute inset-0 bg-ink/45" onClick={onClose} />
      <div className={`dialog relative max-h-full w-full overflow-y-auto ${width}`}>
        <div className="dialog-head flex items-center justify-between gap-3 py-3 pl-6 pr-4">
          <h2 className="h-sheet !text-[19px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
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
