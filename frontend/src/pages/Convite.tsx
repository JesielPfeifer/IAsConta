import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { CalendarClock, ShoppingBasket, Target } from 'lucide-react';
import { Brand, Dupla, Loading, Selo } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { conviteMorreu, esquecerConvite, lerConvite, verConvite, type Convite as Dados } from '../lib/convite';

/** Quem recebeu o link cai aqui, com ou sem login. */
export default function Convite() {
  const { user, loading, atualizar } = useAuth();
  const navigate = useNavigate();
  const [codigo] = useState(lerConvite);
  const [convite, setConvite] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [aceitando, setAceitando] = useState(false);
  /** O convite pode estar bom: falhou só a busca. */
  const [tentarDeNovo, setTentarDeNovo] = useState(false);
  /** Já aceitou no servidor: o convite serve uma vez, então daqui em diante só falta abrir o app. */
  const [aceito, setAceito] = useState(false);

  const buscar = useCallback(() => {
    setErro('');
    setTentarDeNovo(false);
    verConvite(codigo).then(setConvite).catch((e: Error) => {
      setErro(e.message);
      if (conviteMorreu(e)) esquecerConvite();
      else setTentarDeNovo(true);
    });
  }, [codigo]);

  useEffect(() => {
    // Tira o código da barra de endereço: já está guardado na aba.
    if (window.location.hash) window.history.replaceState(null, '', '/convite');
    if (!codigo) {
      setErro('Esse link veio incompleto. Pede pra mandar de novo.');
      return;
    }
    buscar();
  }, [codigo, buscar]);

  async function aceitar() {
    setAceitando(true);
    setErro('');
    try {
      if (!aceito) {
        await api('/api/casal/convite/aceitar', { method: 'POST', body: JSON.stringify({ codigo }) });
        setAceito(true);
        esquecerConvite();
      }
    } catch (e) {
      setErro((e as Error).message);
      setAceitando(false);
      return;
    }
    try {
      await atualizar();
      navigate('/conversa', { replace: true });
    } catch {
      setErro('Vocês já tão dividindo as contas. Só não deu pra abrir o app agora.');
      setAceitando(false);
    }
  }

  return (
    <div className="px-lados flex min-h-dvh flex-col bg-ela pt-topo pb-base">
      <header className="px-5 py-4 md:px-8"><a href="/" aria-label="IAsConta, página inicial" className="inline-block"><Brand size={54} /></a></header>
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col justify-center px-4 pb-10 md:px-6">
        <div className="grid overflow-hidden rounded-[32px] bg-paper shadow-[0_28px_60px_-28px_rgb(138_43_13/.45)] md:grid-cols-[0.85fr_1.15fr]">
          <div className="flex flex-col items-center justify-center bg-band px-6 py-7 text-white max-md:rounded-t-[32px] md:rounded-l-[32px] md:py-16">
            <Dupla size={270} contorno="#20242a" clara className="max-md:!h-auto max-md:!w-[150px]" />
            <p className="mt-4 text-center text-[21px] font-bold leading-tight">{convite?.de ? `${convite.de} e tu` : 'IAsConta'}</p>
            <p className="text-center text-[15.5px] text-white/80">no mesmo app, cada um no seu login</p>
          </div>
          <div className="p-6 md:p-11">
            {loading || (!convite && !erro) ? <Loading /> : !convite ? (
              <>
                <h1 className="h-page">Não deu pra abrir o convite</h1>
                <p className="mt-2 text-ink-2">{erro}</p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  {tentarDeNovo && <button type="button" onClick={buscar} className="btn btn-ink">Tentar de novo</button>}
                  <Link to={user ? '/conversa' : '/login'} className={`btn ${tentarDeNovo ? '' : 'btn-ink'}`}>{user ? 'Voltar pro app' : 'Entrar'}</Link>
                </div>
              </>
            ) : (
              <>
                <h1 className="text-[clamp(27px,3vw,34px)] font-bold leading-[1.12] tracking-tight">{convite.de} te chamou pra dividir as conta.</h1>
                <p className="mt-2.5 text-ink-2">
                  Vocês passam a ver e mexer nas mesmas contas, gastos e metas. São os dados de {convite.de} que ficam valendo.
                </p>
                <ul className="mt-4 grid grid-cols-3 gap-2">
                  {([['conta', CalendarClock, 'Contas'], ['gasto', ShoppingBasket, 'Gastos'], ['meta', Target, 'Metas']] as const).map(([cor, Icon, nome]) => (
                    <li key={nome} data-cor={cor} className="cell flex flex-col items-center gap-1.5 !py-3 font-semibold"><Selo Icon={Icon} />{nome}</li>
                  ))}
                </ul>
                {erro && <p className="note note-due mt-3" role="alert">{erro}</p>}
                {user ? (
                  <>
                    <button type="button" disabled={aceitando} onClick={aceitar} className="btn btn-ink mt-5 min-h-[54px] w-full">{aceito ? 'Abrir o app' : `Dividir com ${convite.de}`}</button>
                    {!aceito && convite.tu && <p className="mt-3 text-[14.5px] text-ink-2">Lá tu aparece como <strong className="font-semibold">{convite.tu}</strong>.</p>}
                    <p className="mt-3 text-[14.5px] text-ink-2">
                      Tu entrou como {user.email}. Se tu já anotou coisa nesse login, ela fica guardada e volta se vocês se separarem no app.
                    </p>
                  </>
                ) : (
                  <div className="mt-5 flex flex-wrap gap-2.5">
                    <Link to="/login?novo" className="btn btn-ink min-h-[52px]">Criar meu login</Link>
                    <Link to="/login" className="btn min-h-[52px]">Já tenho login</Link>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
