const API_URL = import.meta.env.VITE_API_URL || '';

// Evento global disparado após qualquer mutacao (POST/PUT/DELETE) bem-sucedida.
// Telas que escutam esse evento refazem o fetch, mantendo os dados atualizados
// sem precisar recarregar a página (ex.: edicao via ChatBot ou outra tela).
export const DATA_CHANGED_EVENT = 'iasconta:data-changed';

/** Uma busca falhou ou voltou a funcionar. O Aviso usa isso pra não deixar zero na tela passar por verdade. */
export const BUSCA_EVENT = 'iasconta:busca';

/** A pessoa apertou "Tentar de novo" ou a internet voltou: quem busca dado busca outra vez, sem recriar a tela. */
export const TENTAR_EVENT = 'iasconta:tentar';

export class ErroApi extends Error {
  /** `status` é 0 quando o servidor nem respondeu. */
  constructor(message: string, readonly metodo: string, readonly status = 0) { super(message); }
}

function avisar(path: string, ok: boolean) {
  // O banco tem aviso próprio em Mês e em Configuração.
  if (path.startsWith('/api/pluggy') || path.startsWith('/api/auth')) return;
  window.dispatchEvent(new CustomEvent(BUSCA_EVENT, { detail: { rota: path.split('?')[0], ok } }));
}

export interface ApiOptions extends RequestInit {
  /** Em 401, não redireciona para /login (ex.: sondagem inicial de sessão). */
  skipAuthRedirect?: boolean;
}

export async function api<T = any>(path: string, options: ApiOptions = {}): Promise<T> {
  const { skipAuthRedirect, ...fetchOptions } = options;
  const isFormData = fetchOptions.body instanceof FormData;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(fetchOptions.headers as Record<string, string> || {}),
  };
  // Sessao via cookie httpOnly (JWT de 30 min, deslizante) — o navegador
  // envia o cookie automaticamente em requisicoes same-origin.
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...fetchOptions, headers, credentials: 'same-origin' });
  } catch {
    if (method === 'GET' && !skipAuthRedirect) avisar(path, false);
    throw new ErroApi('Sem conexão com o servidor. Tenta de novo.', method);
  }
  const avisaBusca = method === 'GET' && !skipAuthRedirect && res.status !== 401;
  if (avisaBusca && !res.ok) avisar(path, res.status < 500);

  if (res.status === 401 && !skipAuthRedirect && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
    if (window.location.pathname !== '/login') window.location.href = '/login';
    throw new ErroApi('A sessão expirou. Entra de novo.', 'GET', 401);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.error || body?.message || 'Não deu certo agora. Tenta de novo.';
    throw new ErroApi(message, method, res.status);
  }

  // A conexão pode cair depois do 200: só deu certo quando a resposta chegou inteira.
  let corpo: T;
  try {
    corpo = await res.json();
  } catch {
    if (avisaBusca) avisar(path, false);
    throw new ErroApi('A resposta veio pela metade. Tenta de novo.', method);
  }
  if (avisaBusca) avisar(path, true);

  // Qualquer mutacao bem-sucedida invalida os dados em cache de todas as telas.
  // Conversar com o app nao muda dado nenhum; quando muda, quem avisa e o lib/chat.
  if (path !== '/api/chat' && (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH')) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { method, path } }));
    }
  }

  return corpo;
}
