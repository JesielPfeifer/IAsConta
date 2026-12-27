import { useAuth } from './useAuth';
import { PLUGGY_POLL_MS, usePluggyAutoSync } from './usePluggyAutoSync';

/** Com duas pessoas mexendo nos mesmos dados, o que a outra anota aparece logo. */
const CASAL_POLL_MS = 20_000;

/** De quanto em quanto tempo a tela busca dado novo, e se precisa buscar. */
export function useAtualizacao(): { pollMs: number; enabled: boolean } {
  const autoSync = usePluggyAutoSync();
  const { user } = useAuth();
  const juntos = Boolean(user?.casal && user.casal.papel !== 'sozinho');
  return { pollMs: juntos ? CASAL_POLL_MS : PLUGGY_POLL_MS, enabled: autoSync || juntos };
}
