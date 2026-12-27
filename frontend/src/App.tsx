import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import Layout from './components/Layout';
import Login from './pages/Login';
import SetupWizard from './components/SetupWizard';
import Conversa from './pages/Conversa';
import Convite from './pages/Convite';
import Mais from './pages/Mais';
import { PessoasProvider } from './lib/pessoas';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Bills from './pages/Bills';
import Income from './pages/Income';
import Goals from './pages/Goals';
import Investments from './pages/Investments';
import Salary from './pages/Salary';
import Setup from './pages/Setup';
import Annual from './pages/Annual';
import Help from './pages/Help';
import { Loading } from './components/ui';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <Loading />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  // Mudou de quem são os dados (aceitou o convite ou separou): a tela recomeça, sem
  // nome, formulário ou lista que era do outro.
  const dados = user.casal?.papel === 'convidado' ? `com ${user.casal.outro}` : 'meus';
  return (
    <PessoasProvider key={`${user.id} ${dados}`}>
      {children}
      {/* Wizard de setup inicial: aparece após o login para usuários sem configuração básica */}
      <SetupWizard />
    </PessoasProvider>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/convite" element={<Convite />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        {/* A raiz do site é a página inicial (nginx), então o app mora em /conversa. */}
        <Route index element={<Navigate to="/conversa" replace />} />
        <Route path="conversa" element={<Conversa />} />
        <Route path="mes" element={<Dashboard />} />
        <Route path="mais" element={<Mais />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="bills" element={<Bills />} />
        <Route path="income" element={<Income />} />
        <Route path="goals" element={<Goals />} />
        <Route path="investments" element={<Investments />} />
        <Route path="salary" element={<Salary />} />
        <Route path="setup" element={<Setup />} />
        <Route path="annual" element={<Annual />} />
        <Route path="help" element={<Help />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
