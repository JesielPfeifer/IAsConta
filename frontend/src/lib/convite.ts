import { api } from '../api/client';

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

export interface Convite { de: string; ele: string; ela: string }

export const verConvite = (codigo: string) =>
  api<Convite>('/api/casal/convite/ver', { method: 'POST', body: JSON.stringify({ codigo }), skipAuthRedirect: true });
