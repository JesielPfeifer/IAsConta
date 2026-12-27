import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { lerConvite } from '../lib/convite';

interface User {
  id: string;
  email: string;
  name: string;
  salary: number | null;
  partnerId: string | null;
  /** Qual das duas pessoas do casal é este login. */
  person?: 'HUSBAND' | 'WIFE' | 'COUPLE' | null;
  /** "convidado" usa os dados de quem mandou o convite. */
  casal?: { papel: 'sozinho' | 'dono' | 'convidado'; outro: string | null };
}

/** O login deu certo no servidor, mas não deu pra buscar quem é. Não pode repetir o cadastro. */
export class EntrouSemDados extends Error {}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string, salary?: number) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (patch: Partial<User>) => void;
  /** Busca de novo quem está logado (ex.: depois de aceitar o convite). */
  atualizar: () => Promise<void>;
  /** Depois do login: busca quem entrou e segue pro app, ou pro convite. */
  entrar: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  // Entrar ou sair muda a sessão; resposta de /me pedida antes disso é de outra
  // sessão e não pode trazer de volta quem saiu nem derrubar quem entrou.
  const sessao = useRef(0);

  const buscarEu = useCallback(async (skipAuthRedirect: boolean) => {
    const minha = sessao.current;
    const eu = await api('/api/users/me', { skipAuthRedirect });
    if (minha === sessao.current) setUser(eu);
  }, []);

  useEffect(() => {
    // Sessao via cookie httpOnly: o navegador reenvia o cookie automaticamente;
    // sem sessao valida o /me responde 401 (sem redirect global — o
    // ProtectedRoute cuida da navegacao) e o fluxo cai no login.
    buscarEu(true)
      .catch(() => { /* sem sessao */ })
      .finally(() => setLoading(false));
  }, [buscarEu]);

  const atualizar = useCallback(() => buscarEu(false), [buscarEu]);

  // O outro pode aceitar o convite (ou separar) enquanto este app está em segundo plano.
  const logado = Boolean(user);
  useEffect(() => {
    if (!logado) return;
    const aoVoltar = () => {
      if (document.visibilityState !== 'visible') return;
      buscarEu(true).catch(() => { /* a próxima busca da tela trata */ });
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [logado, buscarEu]);

  const entrar = useCallback(async () => {
    sessao.current++;
    try {
      await atualizar();
    } catch {
      throw new EntrouSemDados('Tu já entrou, mas não deu pra buscar teus dados agora.');
    }
    navigate(lerConvite() ? '/convite' : '/conversa');
  }, [atualizar, navigate]);

  const login = useCallback(async (email: string, password: string) => {
    await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    await entrar();
  }, [entrar]);

  const register = useCallback(async (email: string, password: string, name: string, salary?: number) => {
    await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name, salary }),
    });
    await entrar();
  }, [entrar]);

  const logout = useCallback(async () => {
    // Encerra a sessao no servidor PRIMEIRO (limpa o cookie httpOnly). Se o
    // POST falhar, o cookie continua valido no navegador — manter o estado
    // local e propagar o erro evita um "logout" apenas de fachada.
    await api('/api/auth/logout', { method: 'POST' });
    sessao.current++;
    setUser(null);
    navigate('/login');
  }, [navigate]);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((cur) => (cur ? { ...cur, ...patch } : cur));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateUser, atualizar, entrar }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
