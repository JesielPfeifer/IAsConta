import { useCallback, useRef } from 'react';

/**
 * Cada busca pega uma senha, e só a última pode pôr dado na tela: resposta
 * atrasada, de outro mês ou de antes de salvar, é descartada.
 */
export function useUltima() {
  const senha = useRef(0);
  return useCallback(() => {
    const minha = ++senha.current;
    return () => minha === senha.current;
  }, []);
}
