import { useState, useEffect, useCallback } from 'react';
import { Landmark, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Loading, Sheet, plural } from './ui';
import { useConfirmar } from './ConfirmModal';

interface PluggyConnection {
  id: string;
  bankName: string;
  itemId: string | null;
  connectorName: string | null;
  // Real institution behind the item (e.g. "Caixa") — resolved at sync time
  // from the Pluggy connector; null on connections never synced.
  bankLabel: string | null;
  status: string | null;
  lastSyncAt: string | null;
  errorMessage: string | null;
}

interface SyncResult {
  itemId: string;
  status: string;
  accounts: number;
  transactionsCreated: number;
  transactionsUpdated: number;
  billsCreated: number;
  billsUpdated: number;
  errors: string[];
}

/** Só voltam quando a pessoa entra no banco outra vez. */
const PEDE_LOGIN = ['LOGIN_ERROR', 'WAITING_USER_INPUT', 'WAITING_USER_ACTION'];

const STATUS_LABEL: Record<string, { label: string; ok: boolean }> = {
  UPDATED: { label: 'Em dia', ok: true },
  UPDATING: { label: 'Atualizando', ok: true },
  LOGIN_OK: { label: 'Conectado', ok: true },
  LOGIN_ERROR: { label: 'Pede login de novo', ok: false },
  OUTDATED: { label: 'Desatualizado', ok: false },
  WAITING_USER_INPUT: { label: 'Falta o código do banco', ok: false },
  WAITING_USER_ACTION: { label: 'Falta confirmar no banco', ok: false },
  ERROR: { label: 'Deu erro', ok: false },
  PARTIAL_SUCCESS: { label: 'Veio só uma parte', ok: true },
};

declare global {
  interface Window {
    PluggyConnect?: any;
  }
}

function shortBankName(n: string | null): string {
  const s = (n || '').toLowerCase();
  if (s.includes('nubank') || s.startsWith('nu ')) return 'nubank';
  if (s.includes('caixa')) return 'caixa';
  const first = s.replace(/s\.?a\.?$/, '').trim().split(/\s+/)[0] || s;
  return first.replace(/[^a-z0-9]/g, '');
}

/** `convidado`: entrou pelo convite do casal, usa as chaves de quem convidou e não mexe nelas. */
export default function PluggySettingsCard({ convidado = false }: { convidado?: boolean }) {
  const { perguntar, dialogo } = useConfirmar();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [userConfigured, setUserConfigured] = useState(false);
  const [globalConfigured, setGlobalConfigured] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<null | { ok: boolean; message: string }>(null);
  const [connections, setConnections] = useState<PluggyConnection[]>([]);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [registeringWebhooks, setRegisteringWebhooks] = useState(false);
  const [autoSync, setAutoSync] = useState<null | { registered: boolean; active: boolean; events: string[] }>(null);
  const [attachItemId, setAttachItemId] = useState('');
  const [attaching, setAttaching] = useState(false);

  const loadConnections = useCallback(async () => {
    setLoadingConnections(true);
    try {
      const data = await api('/api/pluggy/items').catch(() => []);
      setConnections(Array.isArray(data) ? data : []);
    } finally {
      setLoadingConnections(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const status = await api('/api/pluggy/status');
      setUserConfigured(Boolean(status.userConfigured));
      setGlobalConfigured(Boolean(status.globalConfigured));
      setAutoSync(status.autoSync ?? null);
      if (status.userConfigured) {
        const settings = await api('/api/settings');
        setClientId(settings.pluggyClientId || '');
      }
      await loadConnections();
    } catch {
      // silent
    }
  }, [loadConnections]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSave() {
    setSaving(true);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (clientId.trim()) body.pluggyClientId = clientId.trim();
      if (clientSecret.trim()) body.pluggyClientSecret = clientSecret.trim();
      await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
      setUserConfigured(true);
      setTestResult({ ok: true, message: 'Chaves salvas.' });
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'Não deu pra salvar. Tenta de novo.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      // Saves first, then lists connectors (validates auth against Pluggy)
      const body: Record<string, string> = {};
      if (clientId.trim()) body.pluggyClientId = clientId.trim();
      if (clientSecret.trim()) body.pluggyClientSecret = clientSecret.trim();
      if (Object.keys(body).length) {
        await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
      }
      const connectors = await api('/api/pluggy/connectors?search=nubank');
      setUserConfigured(true);
      setTestResult({
        ok: true,
        message: `A Pluggy respondeu. Achamos ${(connectors as any[]).length} conexões pra “nubank”.`,
      });
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'A Pluggy não aceitou essas chaves.' });
    } finally {
      setTesting(false);
    }
  }

  /** Com itemId, entra de novo no mesmo banco em vez de criar outra conexão. */
  async function handleConnect(itemId?: string | null) {
    setConnecting(true);
    setSyncMessage('');
    try {
      const { accessToken } = await api('/api/pluggy/connect-token', {
        method: 'POST',
        body: JSON.stringify(itemId ? { itemId } : {}),
      });

      // Load the Pluggy Connect widget script on demand
      if (!window.PluggyConnect) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.pluggy.ai/pluggy-connect/v2.8.2/pluggy-connect.js';
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('Falha ao carregar o widget Pluggy'));
          document.head.appendChild(s);
        });
      }

      const handler = new (window as any).PluggyConnect({
        connectToken: accessToken,
        ...(itemId ? { updateItem: itemId } : {}),
        onSuccess: async ({ itemId }: { itemId: string }) => {
          setSyncMessage('Banco conectado. Buscando os lançamentos.');
          try {
            const result = await api<SyncResult>(`/api/pluggy/items/${itemId}/sync`, {
              method: 'POST',
              body: JSON.stringify({}),
            });
            setSyncMessage(
              `Vieram ${result.transactionsCreated} lançamentos e ${result.billsCreated} faturas.` +
                (result.errors.length ? ` Com erro: ${result.errors.join('; ')}` : '')
            );
          } catch (err: any) {
            setSyncMessage(`O banco conectou, mas os lançamentos não vieram: ${err.message}`);
          }
          await loadConnections();
          // Widget completed — always re-enable the connect button, even if
          // onClose never fires.
          setConnecting(false);
        },
        onClose: () => setConnecting(false),
        onError: (err: any) => {
          setConnecting(false);
          setSyncMessage(`Não deu pra conectar: ${err?.message || 'desconhecido'}`);
        },
      });
      handler.init();
      // Widget is open; keep connecting state until closed
    } catch (err: any) {
      setConnecting(false);
      setSyncMessage(`Não deu certo: ${err.message}`);
    }
  }

  async function handleSync(conn: PluggyConnection) {
    if (!conn.itemId) return;
    setSyncingId(conn.itemId);
    setSyncMessage('');
    try {
      const result = await api<SyncResult>(`/api/pluggy/items/${conn.itemId}/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSyncMessage(
        `${conn.bankName}: ${result.transactionsCreated} novas, ${result.transactionsUpdated} atualizadas, ${result.billsCreated} faturas.` +
          (result.errors.length ? ` Com erro: ${result.errors.join('; ')}` : '')
      );
    } catch (err: any) {
      setSyncMessage(`Não deu pra atualizar: ${err.message}`);
    } finally {
      setSyncingId(null);
      await loadConnections();
    }
  }

  async function handleRemove(conn: PluggyConnection) {
    if (!conn.itemId) return;
    if (!(await perguntar({ title: `Remover ${conn.bankName}`, message: 'Os lançamentos que vieram dele também saem.', confirmLabel: 'Remover' }))) return;
    try {
      await api(`/api/pluggy/items/${conn.itemId}`, { method: 'DELETE' });
      setSyncMessage('Banco removido.');
      await loadConnections();
    } catch (err: any) {
      setSyncMessage(`Não deu pra remover: ${err.message}`);
    }
  }

  async function handleAttach() {
    const itemId = attachItemId.trim();
    if (!itemId || attaching) return;
    setAttaching(true);
    setSyncMessage('');
    try {
      const result = await api<{ sync: SyncResult; connection: PluggyConnection }>('/api/pluggy/items/attach', {
        method: 'POST',
        body: JSON.stringify({ itemId }),
      });
      setAttachItemId('');
      setSyncMessage(
        `Conexão aproveitada: ${result.sync.transactionsCreated} transações, ${result.sync.billsCreated} faturas, ${result.sync.accounts} contas.` +
          (result.sync.errors.length ? ` Com erro: ${result.sync.errors.join('; ')}` : '')
      );
      await loadConnections();
    } catch (err: any) {
      setSyncMessage(`Não deu pra usar essa conexão: ${err.message}`);
    } finally {
      setAttaching(false);
    }
  }

  async function handleRegisterWebhooks() {
    setRegisteringWebhooks(true);
    setSyncMessage('');
    try {
      const result = await api<{ ok: boolean; results: Array<{ event: string; id?: string; error?: string }> }>(
        '/api/pluggy/webhooks/register',
        { method: 'POST', body: JSON.stringify({}) }
      );
      const okCount = result.results.filter((r) => r.id).length;
      setSyncMessage(`Atualização automática ligada (${okCount} de ${result.results.length} avisos).`);
      const st = await api('/api/pluggy/status');
      setAutoSync(st.autoSync ?? null);
    } catch (err: any) {
      setSyncMessage(`Não deu pra ligar: ${err.message}`);
    } finally {
      setRegisteringWebhooks(false);
    }
  }

  const canUse = userConfigured || globalConfigured;
  const parados = connections.filter((c) => !STATUS_LABEL[c.status || '']?.ok).length;

  return (
    <Sheet
      cor="casa"
      Icon={Landmark}
      title="Bancos"
      note={parados > 0 ? <span className="tag tag-mark">{plural(parados, 'banco parado', 'bancos parados')}</span> : autoSync?.active ? <span className="text-paid">Atualizando sozinho</span> : canUse ? 'Atualização manual' : undefined}
    >
      {dialogo}
      <p className="max-w-[62ch] text-ink-2">
        Conecta o banco e as compras e faturas chegam sozinhas, pelo Open Finance. Quem faz essa ponte é a Pluggy, e cada um de vocês entra com a própria conta em{' '}
        <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer" className="link">dashboard.pluggy.ai</a>.
      </p>

      {canUse && (
        <div className="mt-5">
          <h3 className="border-b border-line pb-2 text-[15px] font-semibold text-ink-2">Conectados</h3>
          {loadingConnections && <Loading />}
          {!loadingConnections && connections.length === 0 && <p className="py-3 text-ink-2">Vocês ainda não conectaram nenhum banco.</p>}
          {connections.map((conn) => {
            const st = STATUS_LABEL[conn.status || ''] || { label: conn.status || 'Situação desconhecida', ok: false };
            return (
              <div key={conn.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-1.5">
                <div className="min-w-0">
                  <p className="font-medium capitalize">{shortBankName(conn.bankLabel || conn.connectorName || conn.bankName)}</p>
                  <p className="text-[15px] text-ink-2">
                    {conn.lastSyncAt ? `Atualizado em ${new Date(conn.lastSyncAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Nunca atualizado'}
                    {PEDE_LOGIN.includes(conn.status || '') && `. ${st.label}`}
                    {conn.errorMessage ? `. ${conn.errorMessage}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {st.ok
                    ? <span className="tag mr-2">{st.label}</span>
                    : PEDE_LOGIN.includes(conn.status || '')
                      ? <button type="button" onClick={() => handleConnect(conn.itemId)} disabled={connecting || !conn.itemId} className="btn btn-sm btn-ink mr-1">Entrar de novo</button>
                      : <span className="tag tag-mark mr-2">{st.label}</span>}
                  {conn.itemId && (
                    <>
                      <button type="button" onClick={() => handleSync(conn)} disabled={syncingId === conn.itemId} title="Atualizar agora" aria-label="Atualizar agora" className="icon-btn">
                        <RefreshCw className={`h-4 w-4 ${syncingId === conn.itemId ? 'animate-spin' : ''}`} />
                      </button>
                      <button type="button" onClick={() => handleRemove(conn)} title="Remover banco" aria-label="Remover banco" className="icon-btn icon-btn-due">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {syncMessage && <div className="note mt-4">{syncMessage}</div>}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={() => handleConnect()} disabled={connecting} className="btn btn-ink">
              {connecting ? 'Abrindo' : 'Conectar um banco'}
            </button>
            {autoSync?.active ? (
              <button type="button" onClick={handleRegisterWebhooks} disabled={registeringWebhooks} className="link text-[15px]">
                Refazer a atualização automática
              </button>
            ) : (
              <button type="button" onClick={handleRegisterWebhooks} disabled={registeringWebhooks} className="btn">
                {registeringWebhooks ? 'Ligando' : 'Ligar atualização automática'}
              </button>
            )}
          </div>
          {autoSync && !autoSync.active && (
            <p className="help">
              {autoSync.registered
                ? 'A Pluggy desligou os avisos automáticos. Clica em “Ligar atualização automática” pra voltar.'
                : 'Sem ela, os dados só mudam quando tu clica em atualizar.'}
            </p>
          )}
        </div>
      )}

      {!convidado && <details className="mt-4" open={!userConfigured}>
        <summary className="cursor-pointer font-semibold">Chaves da Pluggy</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="pluggy-client-id" className="label">Client ID</label>
            <input id="pluggy-client-id" type="text" value={clientId} onChange={(e) => setClientId(e.target.value)} className="input" />
          </div>
          <div>
            <label htmlFor="pluggy-client-secret" className="label">Client Secret</label>
            <input
              id="pluggy-client-secret"
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={userConfigured ? 'Já salvo' : ''}
              className="input"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={handleSave} disabled={saving || !clientId.trim()} className="btn">{saving ? 'Salvando' : 'Salvar chaves'}</button>
          <button type="button" onClick={handleTest} disabled={testing} className="btn">{testing ? 'Testando' : 'Testar'}</button>
        </div>
        {testResult && <div className={`note mt-3 ${testResult.ok ? 'note-paid' : 'note-due'}`}>{testResult.message}</div>}
      </details>}

      {canUse && (
        <details className="mt-4">
          <summary className="cursor-pointer font-semibold">O banco já estava conectado na Pluggy</summary>
          <p className="help max-w-[62ch]">
            Se apareceu o erro <code>ITEM_USER_ALREADY_EXISTS</code>, cola aqui o ID que tá no endereço do item, no painel da Pluggy.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="text"
              value={attachItemId}
              onChange={(e) => setAttachItemId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAttach()}
              placeholder="00000000-0000-0000-0000-000000000000"
              aria-label="ID do item na Pluggy"
              className="input min-w-[220px] !w-auto flex-1"
            />
            <button type="button" onClick={handleAttach} disabled={attaching || !attachItemId.trim()} className="btn">{attaching ? 'Trazendo' : 'Usar essa conexão'}</button>
          </div>
        </details>
      )}
    </Sheet>
  );
}
