import { useState, type FormEvent } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { EntrouSemDados, useAuth } from '../hooks/useAuth';
import { Brand, Dupla, Field } from '../components/ui';
import { lerConvite } from '../lib/convite';

export default function Login() {
  const { user, login, register, entrar } = useAuth();
  const [params] = useSearchParams();
  const [convidado] = useState(() => Boolean(lerConvite()));
  const [isRegister, setIsRegister] = useState(params.has('novo'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [salary, setSalary] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  /** Já entrou no servidor: falta só buscar os dados, sem repetir o cadastro. */
  const [jaEntrou, setJaEntrou] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (jaEntrou) {
        await entrar();
      } else if (isRegister) {
        await register(email, password, name, salary ? parseFloat(salary) : undefined);
      } else {
        await login(email, password);
      }
    } catch (err: any) {
      if (err instanceof EntrouSemDados) setJaEntrou(true);
      setError(err.message || 'Não deu pra entrar. Confere o e-mail e a senha.');
    } finally {
      setLoading(false);
    }
  }

  function handleToggle() {
    setIsRegister(!isRegister);
    setError('');
  }

  // Quem já está com a sessão aberta (o app instalado, por exemplo) vai direto.
  if (user) return <Navigate to={convidado ? '/convite' : '/conversa'} replace />;

  return (
    <div className="px-lados grid min-h-dvh bg-ela pt-topo pb-base lg:bg-paper lg:grid-cols-[1fr_1.27fr]">
      <div className="flex flex-col pt-5 lg:px-[clamp(40px,6vw,88px)] lg:py-14">
        <div className="flex items-end justify-between px-6 pb-4 lg:p-0">
          <a href="/" className="self-center" aria-label="Voltar pra página inicial"><Brand size={56} /></a>
        </div>
        <div className="w-full flex-1 rounded-t-[32px] bg-paper px-6 pb-10 pt-7 lg:my-auto lg:max-w-[440px] lg:flex-none lg:rounded-none lg:px-0 lg:py-10">
          <h1 className="text-[clamp(32px,3.6vw,44px)] font-bold leading-tight tracking-tight">{isRegister ? 'Criar conta' : 'Entrar'}</h1>
          <p className="mt-1 text-ink-2">{convidado ? 'Depois é só aceitar o convite.' : isRegister ? 'Leva menos de um minuto.' : 'Bora ver as conta.'}</p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            {error && <div className="note note-due" role="alert">{error}</div>}

            {isRegister && (
              <Field label="Teu nome">
                <input type="text" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required className="input" />
              </Field>
            )}

            <Field label="E-mail">
              <input type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="input" />
            </Field>

            <Field label="Senha" help={isRegister ? 'Pelo menos 6 caracteres.' : undefined}>
              <input
                type="password"
                name="password"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="input"
              />
            </Field>

            {isRegister && !convidado && (
              <Field label="Salário por mês (opcional)" help="Dá pra pôr depois, na tela Salário.">
                <input type="number" step="0.01" min="0" value={salary} onChange={(e) => setSalary(e.target.value)} className="input" placeholder="0,00" />
              </Field>
            )}

            <button type="submit" disabled={loading} className="btn btn-ink !mt-6 min-h-[54px] w-full">
              {loading ? 'Só um segundo' : jaEntrou ? 'Tentar de novo' : isRegister ? 'Criar conta' : 'Entrar'}
            </button>
          </form>

          <p className="mt-6 text-ink-2">
            {isRegister ? 'Já tem conta?' : 'Ainda não tem conta?'}{' '}
            <button type="button" onClick={handleToggle} className="link">{isRegister ? 'Entrar' : 'Criar conta'}</button>
          </p>
        </div>
      </div>

      <div className="hidden p-5 lg:block" aria-hidden="true">
        <div className="flex h-full flex-col justify-center rounded-[36px] bg-ela px-[clamp(32px,4.5vw,72px)] py-10">
          <Dupla size={190} contorno="#ffb59d" className="mb-6" />
          <p className="max-w-[13ch] text-[clamp(36px,3.8vw,54px)] font-bold leading-[1.06] tracking-tight">Falar de dinheiro sem marcar conversa.</p>
          <div className="mt-8 max-w-[620px] space-y-3">
            <Fala ela inicial="M"><Linha nome="Feira de sábado" valor="R$ 94,50" sobre="Alimentação" /></Fala>
            <Fala inicial="C"><Linha nome="Supermercado Bom Dia" valor="R$ 312,48" sobre="Alimentação" escuro /></Fala>
            <div className="balao balao-app balao-esq ml-10 !max-w-none">
              <p className="font-semibold">A água venceu dia 22.</p>
              <p className="text-ink-2">R$ 96,40, e tá contigo.</p>
              <p className="mt-3 flex gap-2"><span className="btn btn-sm btn-ink">Paguei</span><span className="btn btn-sm">Passar pra Marina</span></p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Fala({ inicial, ela = false, children }: { inicial: string; ela?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-end gap-2.5 ${ela ? '' : 'flex-row-reverse'}`}>
      <span className={`quem h-[30px] w-[30px] text-sm ${ela ? 'bg-white' : 'quem-ele'}`}>{inicial}</span>
      <div className={`balao ${ela ? 'balao-ela balao-esq' : 'balao-ele balao-dir'}`}>{children}</div>
    </div>
  );
}

function Linha({ nome, valor, sobre, escuro = false }: { nome: string; valor: string; sobre: string; escuro?: boolean }) {
  return (
    <>
      <span className="block font-semibold">{nome}</span>
      <span className="flex justify-between gap-10"><span className={`text-[15px] ${escuro ? 'text-white/75' : 'text-[#8a2b0d]'}`}>{sobre}</span><span className="money font-bold">{valor}</span></span>
    </>
  );
}
