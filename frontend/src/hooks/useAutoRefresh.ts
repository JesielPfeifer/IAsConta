import { useEffect, useRef } from 'react';
import { DATA_CHANGED_EVENT, TENTAR_EVENT } from '../api/client';

interface AutoRefreshOptions {
  /** Intervalo de polling em ms (usado só quando `enabled`). */
  pollMs?: number;
  /** Liga o polling (ex.: sync automático da Pluggy ativo). */
  enabled?: boolean;
  /** Callback do polling — permite atualização silenciosa (sem spinner). */
  onPoll?: () => void | Promise<void>;
}

/** Busca que falha não estoura no console: quem mostra é o Aviso, pelo api client. */
async function rodar(f: () => void | Promise<void>) {
  try { await f(); } catch { /* ver Aviso.tsx */ }
}

/**
 * Executa `callback` no mount e toda vez que qualquer dado mudar em qualquer
 * tela (evento global `iasconta:data-changed` disparado pelo api client após
 * POST/PUT/DELETE). Garante que edições feitas em outro lugar (ex.: ChatBot,
 * outra aba da aplicação) reflitam na tela atual sem reload.
 *
 * Com `enabled` + `pollMs`, também busca em intervalo fixo — só com a aba
 * visível — usando `onPoll` (ou o próprio callback). Serve para o caso em que
 * os dados mudam no SERVIDOR sem ação do usuário: sync automático da Pluggy
 * (webhook). Sem o sync ativo não há motivo para polling, e ele fica desligado.
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  deps: unknown[] = [],
  options: AutoRefreshOptions = {}
) {
  const saved = useRef(callback);
  const polled = useRef(options.onPoll ?? callback);
  const buscando = useRef(0);
  const buscar = useRef(async (qual: typeof saved) => {
    buscando.current++;
    await rodar(qual.current);
    buscando.current--;
  }).current;
  const { pollMs, enabled = false } = options;

  // Refs sincronizadas em efeito, nunca durante o render: React pode descartar
  // um render e o valor vazaria para o timer/handler.
  useEffect(() => {
    saved.current = callback;
    polled.current = options.onPoll ?? callback;
  });

  // Busca inicial + recarga em qualquer mudança global de dados.
  useEffect(() => {
    // fetch inicial
    buscar(saved);

    const handler = () => {
      buscar(saved);
    };
    window.addEventListener(DATA_CHANGED_EVENT, handler);
    window.addEventListener(TENTAR_EVENT, handler);
    return () => {
      window.removeEventListener(DATA_CHANGED_EVENT, handler);
      window.removeEventListener(TENTAR_EVENT, handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // Voltar para o app (trocar de aba, abrir pela tela de início do celular)
  // também busca de novo: o que está na tela pode ter horas.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') buscar(polled);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, []);

  // Polling em efeito separado: ligar/desligar o auto-sync só inicia/para o
  // timer, sem refazer a busca inicial. (`enabled` começa false e vira true
  // quando o /status carrega — juntar os efeitos repetiria todas as requests
  // da tela nesse momento.)
  useEffect(() => {
    if (!enabled || !pollMs || pollMs <= 0) return;
    const timer = window.setInterval(() => {
      // Aba em segundo plano não busca — economiza rede e CPU do servidor.
      // Se a anterior ainda não voltou, espera ela: numa rede lenta, uma atropelaria a outra pra sempre.
      if (document.visibilityState === 'visible' && buscando.current === 0) buscar(polled);
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [enabled, pollMs]);
}

/** Pra busca que roda uma vez só: repete quando a pessoa aperta "Tentar de novo". */
export function useTentar(callback: () => void | Promise<void>) {
  const saved = useRef(callback);
  useEffect(() => { saved.current = callback; });
  useEffect(() => {
    const aoTentar = () => { rodar(saved.current); };
    window.addEventListener(TENTAR_EVENT, aoTentar);
    return () => window.removeEventListener(TENTAR_EVENT, aoTentar);
  }, []);
}
