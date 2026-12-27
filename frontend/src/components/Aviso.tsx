import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BUSCA_EVENT, ErroApi } from '../api/client';

/** Diz quando a tela tá incompleta ou quando algo não salvou. Sem isso, "R$ 0,00" por falha parece verdade. */
export default function Aviso({ onTentar }: { onTentar: () => void }) {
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
    window.addEventListener(BUSCA_EVENT, aoBuscar);
    window.addEventListener('unhandledrejection', aoRejeitar);
    return () => {
      window.removeEventListener(BUSCA_EVENT, aoBuscar);
      window.removeEventListener('unhandledrejection', aoRejeitar);
    };
  }, []);

  if (falhas.length === 0 && !naoSalvou) return null;
  return (
    <div className="note note-due m-3 mb-0 flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 md:mx-6" role="alert">
      <p>{naoSalvou ? 'Não deu pra salvar agora. Tenta de novo.' : 'Não deu pra buscar tudo agora, então pode faltar coisa nesta tela.'}</p>
      {naoSalvou
        ? <button type="button" onClick={() => setNaoSalvou(false)} className="btn btn-sm">Entendi</button>
        : <button type="button" onClick={onTentar} className="btn btn-sm">Tentar de novo</button>}
    </div>
  );
}
