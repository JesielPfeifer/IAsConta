import { api, ErroApi } from '../api/client';

/**
 * Convite do casal. O código vem depois do # do link, que o navegador não manda
 * para o servidor, e fica guardado só nesta aba até a pessoa entrar e aceitar.
 */
const CHAVE = 'iasconta.convite';

export function lerConvite(): string {
  const doLink = window.location.pathname === '/convite' ? window.location.hash.slice(1) : '';
  try {
    if (doLink) sessionStorage.setItem(CHAVE, doLink);
    return doLink || sessionStorage.getItem(CHAVE) || '';
  } catch {
    return doLink;
  }
}

export function esquecerConvite() {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch { /* navegador sem armazenamento */ }
}

export const linkDoConvite = (codigo: string) => `${window.location.origin}/convite#${codigo}`;

/** `tu`: o nome que a outra pessoa já pôs pra quem recebeu o link, se pôs. */
export interface Convite { de: string; tu: string }

export const verConvite = (codigo: string) =>
  api<Convite>('/api/casal/convite/ver', { method: 'POST', body: JSON.stringify({ codigo }), skipAuthRedirect: true });

/** O servidor disse que não vale mais. Falha de rede ou erro dele não é isso. */
export const conviteMorreu = (e: unknown) => e instanceof ErroApi && (e.status === 400 || e.status === 404);
