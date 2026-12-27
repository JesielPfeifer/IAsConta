import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BUSCA_EVENT, ErroApi, TENTAR_EVENT } from '../api/client';
import { Dupla } from './ui';

/** Buscas sem as quais a tela mentiria: se uma falha, "R$ 0,00" e "nenhuma conta" sairiam como verdade. */
const ESSENCIAIS: Record<string, string[]> = {
  '/conversa': ['/api/transactions', '/api/bills', '/api/dashboard/summary'],
  '/mes': ['/api/transactions', '/api/bills', '/api/dashboard/summary', '/api/dashboard/by-category', '/api/dashboard/by-payment', '/api/dashboard/income-detail', '/api/dashboard/credit-card-total'],
  '/bills': ['/api/bills'],
  '/transactions': ['/api/transactions'],
  '/goals': ['/api/goals'],
  '/investments': ['/api/investments'],
  '/annual': ['/api/annual'],
  '/income': ['/api/income-entries'],
  '/salary': ['/api/fixed-incomes'],
};

/** Acompanha o que falhou na tela atual, pra Layout decidir entre um aviso e trocar a tela pelo erro. */
export function useFalhas() {
  const { pathname } = useLocation();
  const [falhas, setFalhas] = useState<string[]>([]);
  const [naoSalvou, setNaoSalvou] = useState(false);

  useEffect(() => { setFalhas([]); setNaoSalvou(false); }, [pathname]);

  useEffect(() => {
    const aoBuscar = (e: Event) => {
      const { rota, ok } = (e as CustomEvent<{ rota: string; ok: boolean }>).detail;
      setFalhas((antes) => (ok ? (antes.includes(rota) ? antes.filter((r) => r !== rota) : antes) : antes.includes(rota) ? antes : [...antes, rota]));
    };
    // Botão que falhou sem formulário aberto pra mostrar o erro.
    const aoRejeitar = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof ErroApi && e.reason.metodo !== 'GET') setNaoSalvou(true);
    };
    // O que é essencial fica até a busca dar certo; o resto avisa de novo se falhar outra vez.
    const aoTentar = () => setFalhas((antes) => antes.filter((r) => (ESSENCIAIS[window.location.pathname] ?? []).includes(r)));
    window.addEventListener(BUSCA_EVENT, aoBuscar);
    window.addEventListener(TENTAR_EVENT, aoTentar);
    window.addEventListener('unhandledrejection', aoRejeitar);
    return () => {
      window.removeEventListener(BUSCA_EVENT, aoBuscar);
      window.removeEventListener(TENTAR_EVENT, aoTentar);
      window.removeEventListener('unhandledrejection', aoRejeitar);
    };
  }, []);

  const entendi = useCallback(() => setNaoSalvou(false), []);
  return {
    semDados: (ESSENCIAIS[pathname] ?? []).some((r) => falhas.includes(r)),
    faltando: falhas.length > 0,
    naoSalvou,
    entendi,
  };
}

/** Diz quando a tela tá incompleta ou quando algo não salvou. */
export default function Aviso({ falhas, onTentar }: { falhas: ReturnType<typeof useFalhas>; onTentar: () => void }) {
  const { semDados, faltando, naoSalvou, entendi } = falhas;
  return (
    <>
      {(naoSalvou || (faltando && !semDados)) && (
        <div className="note note-due m-3 mb-0 flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 md:mx-6" role="alert">
          <p>{naoSalvou ? 'Não deu pra salvar agora. Tenta de novo.' : 'Não deu pra buscar tudo agora, então pode faltar coisa nesta tela.'}</p>
          {naoSalvou
            ? <button type="button" onClick={entendi} className="btn btn-sm">Entendi</button>
            : <button type="button" onClick={onTentar} className="btn btn-sm">Tentar de novo</button>}
        </div>
      )}
      {semDados && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center" role="alert">
          <Dupla size={120} contorno="#f2edea" seria />
          <div className="max-w-[34ch]">
            <h1 className="text-xl font-bold">Não consegui buscar os dados agora.</h1>
            <p className="mt-1.5 text-ink-2">Nada foi perdido. Confere a internet e tenta de novo.</p>
          </div>
          <button type="button" onClick={onTentar} className="btn btn-ink">Tentar de novo</button>
        </div>
      )}
    </>
  );
}
