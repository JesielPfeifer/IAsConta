import { KeyRound, MessageCircle } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { useTentar } from '../hooks/useAutoRefresh';
import { api } from '../api/client';
import PluggySettingsCard from '../components/PluggySettingsCard';
import CasalCard from '../components/CasalCard';
import PaymentMethodsCard from '../components/PaymentMethodsCard';
import { useAuth } from '../hooks/useAuth';
import { useOnboarding } from '../hooks/useOnboarding';
import { Field, Loading, PageHead, Sheet } from '../components/ui';
import { useConfirmar } from '../components/ConfirmModal';

interface UserSettings {
  groqApiKey: string;
  wifeName: string;
  husbandName: string;
  whatsappGroupId: string;
  whatsappGroupName: string;
  botApiKey: string;
  evolutionApiKey: string;
  evolutionApiUrl: string;
  discordToken: string;
  telegramToken: string;
  geminiApiKey: string;
}

interface WhatsAppStatus {
  exists: boolean;
  instanceName?: string;
  connected: boolean;
  connectionState: string;
  phone?: string;
}

const EMPTY: UserSettings = {
  groqApiKey: '', wifeName: '', husbandName: '', whatsappGroupId: '', whatsappGroupName: '',
  botApiKey: '', evolutionApiKey: '', evolutionApiUrl: '',
  discordToken: '', telegramToken: '', geminiApiKey: '',
};

export default function Setup() {
  const { user } = useAuth();
  const convidado = user?.casal?.papel === 'convidado';
  const { perguntar, dialogo } = useConfirmar();

  // ── Onboarding interativo (primeira visita) ──
  const onboarding = useOnboarding('setup', [
    { target: '#pluggy-client-id', title: 'Conecta o banco', description: 'Com as chaves da Pluggy salvas, clica em “Conectar um banco” e os lançamentos passam a vir de lá.' },
    { target: '.iasconta-wa-card', title: 'Lançar por mensagem', description: 'Lê o QR Code com o celular e diz qual é o grupo de vocês.' },
    { target: '.iasconta-setup-save', title: 'Não esquece de salvar', description: 'Os nomes de vocês e as chaves só valem depois deste botão.' },
  ]);
  // WhatsApp connection (single instance per logged-in user)
  const [waStatus, setWaStatus] = useState<WhatsAppStatus>({ exists: false, connected: false, connectionState: 'none' });
  const [qrLoading, setQrLoading] = useState(false);
  const [qrcode, setQrcode] = useState<string | null>(null);
  const [qrError, setQrError] = useState('');
  const [actionError, setActionError] = useState('');
  const [creating, setCreating] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Settings form
  const [form, setForm] = useState<UserSettings>(EMPTY);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [finding, setFinding] = useState(false);
  const [groupFound, setGroupFound] = useState<'idle' | 'found' | 'notfound'>('idle');
  const [foundGroupName, setFoundGroupName] = useState('');

  // Load WhatsApp status
  const fetchStatus = useCallback(async () => {
    try {
      const data = await api('/api/whatsapp-users');
      setWaStatus(data);
      if (data.connected) {
        setQrcode(null);
        setQrError('');
      }
    } catch {
      // ignore
    }
  }, []);

  // Load settings
  const veio = useRef(false);
  const buscarConfiguracao = useCallback(async () => {
    try {
      const data = await api('/api/settings');
      veio.current = true;
      setForm({ ...EMPTY, ...data });
    } catch { /* o Aviso mostra */ } finally {
      setSettingsLoading(false);
    }
  }, []);
  useEffect(() => {
    fetchStatus();
    buscarConfiguracao();
  }, [fetchStatus, buscarConfiguracao]);
  // Só repete o que não veio: o que a pessoa já digitou não pode sumir.
  useTentar(() => { if (!veio.current) buscarConfiguracao(); });

  // Poll while QR is showing
  useEffect(() => {
    if (waStatus.connected || !qrcode) return;
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [waStatus.connected, qrcode, fetchStatus]);

  // Create/link WhatsApp instance
  async function handleCreate() {
    setCreating(true);
    setQrError('');
    try {
      await api('/api/whatsapp-users', { method: 'POST', body: JSON.stringify({}) });
      await fetchStatus();
      // Now fetch QR code
      await fetchQR();
    } catch (err: any) {
      setQrError(err.message || 'Não deu pra ligar o WhatsApp. Tenta de novo.');
    } finally {
      setCreating(false);
    }
  }

  // Fetch QR code
  async function fetchQR() {
    setQrLoading(true);
    setQrError('');
    try {
      const data = await api('/api/whatsapp-users/qrcode');
      if (data.connected) {
        setQrcode(null);
        await fetchStatus();
      } else if (data.base64) {
        setQrcode(data.base64);
      } else {
        setQrError('QR Code não disponível');
      }
    } catch (err: any) {
      setQrError(err.message || 'Não deu pra gerar o QR Code. Tenta de novo.');
    } finally {
      setQrLoading(false);
    }
  }

  // Disconnect
  async function handleDisconnect() {
    setDisconnecting(true);
    try {
      await api('/api/whatsapp-users/disconnect', { method: 'POST' });
      setQrcode(null);
      await fetchStatus();
    } catch (err: any) {
      setActionError(err.message || 'Não deu pra desconectar. Tenta de novo.');
    } finally {
      setDisconnecting(false);
    }
  }

  // Delete instance
  async function handleUnlink() {
    if (!(await perguntar({ title: 'Desligar o WhatsApp', message: 'Pra usar de novo, vai ser preciso ler outro QR Code.', confirmLabel: 'Desligar' }))) return;
    try {
      await api('/api/whatsapp-users', { method: 'DELETE' });
      setQrcode(null);
      setWaStatus({ exists: false, connected: false, connectionState: 'none' });
    } catch (err: any) {
      setActionError(err.message || 'Não deu pra desligar. Tenta de novo.');
    }
  }

  // -- Settings form --
  function setField(name: keyof UserSettings) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [name]: e.target.value }));
  }

  const safeTrim = (val: string | null | undefined) => (val || '').trim();

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaveMsg('');
    setSaving(true);
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify(form) });
      setSaveMsg(SAVED);
    } catch {
      setSaveMsg('Não deu pra salvar. Tenta de novo.');
    } finally {
      setSaving(false);
      setTimeout(() => setSaveMsg(''), 3000);
    }
  }

  async function findGroup() {
    const name = safeTrim(form.whatsappGroupName);
    if (!name) return;
    setFinding(true);
    setGroupFound('idle');
    try {
      const instanceParam = waStatus.instanceName ? `&instance=${encodeURIComponent(waStatus.instanceName)}` : '';
      const data = await api(`/api/whatsapp/find-group?name=${encodeURIComponent(name)}${instanceParam}`);
      setForm(prev => ({ ...prev, whatsappGroupId: data.id }));
      setGroupFound('found');
      setFoundGroupName(data.name);
    } catch {
      setGroupFound('notfound');
      setForm(prev => ({ ...prev, whatsappGroupId: '' }));
    } finally {
      setFinding(false);
    }
  }

  const connected = waStatus.connected;

  return (
    <div className="space-y-4">
      {onboarding}
      {dialogo}
      <PageHead title="Configuração" />

      <div className="mosaico">
      <CasalCard />

      <PluggySettingsCard convidado={convidado} />

      <PaymentMethodsCard />

      <Sheet
        cor="entrada"
        Icon={MessageCircle}
        title="WhatsApp"
        note={connected ? <span className="text-paid">Conectado</span> : waStatus.exists ? <span className="text-warn">Desconectado</span> : undefined}
        className="iasconta-wa-card"
      >
        {actionError && <div className="note note-due mb-4">{actionError}</div>}

        {!waStatus.exists && (
          <>
            <p className="mb-4 max-w-[62ch] text-ink-2">Liga o teu WhatsApp e anota gasto mandando mensagem, no privado ou no grupo de vocês.</p>
            <button type="button" onClick={handleCreate} disabled={creating} className="btn btn-ink">{creating ? 'Gerando o código' : 'Ligar o WhatsApp'}</button>
          </>
        )}

        {qrLoading && <Loading label="Gerando o QR Code" />}

        {qrError && !qrLoading && (
          <div className="note note-due">
            {qrError}{' '}
            <button type="button" onClick={fetchQR} className="link">Tentar de novo</button>
          </div>
        )}

        {!qrLoading && !qrError && !connected && qrcode && (
          <div className="flex flex-wrap items-center gap-6">
            <img src={qrcode} alt="QR Code do WhatsApp" className="h-56 w-56 rounded-3xl border border-line p-3" />
            <div>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Abre o WhatsApp no celular.</li>
                <li>Entra em Configurações, Dispositivos conectados.</li>
                <li>Toca em Conectar dispositivo.</li>
                <li>Aponta a câmera pro código.</li>
              </ol>
              <button type="button" onClick={fetchQR} className="link mt-3 text-[15px]">Gerar outro código</button>
            </div>
          </div>
        )}

        {!connected && waStatus.exists && (
          <div className="mt-4 flex flex-wrap items-center gap-3 first:mt-0">
            {!qrLoading && !qrError && !qrcode && <button type="button" onClick={fetchQR} className="btn btn-ink">Conectar de novo</button>}
            <button type="button" onClick={handleUnlink} className="btn btn-due">Desvincular</button>
          </div>
        )}

        {connected && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              Manda mensagem com <code className="rounded-lg bg-mark px-2 py-0.5 font-sans font-semibold">@contas</code> no grupo ou no privado.
            </p>
            <button type="button" onClick={handleDisconnect} disabled={disconnecting} className="btn btn-due btn-sm">
              {disconnecting ? 'Desligando' : 'Desligar'}
            </button>
          </div>
        )}

        <div className="mt-4 border-t border-line pt-3">
          <Field label="Nome do grupo de vocês (opcional)">
            <span className="flex gap-2">
              <input type="text" value={form.whatsappGroupName} onChange={setField('whatsappGroupName')} placeholder="Contas" className="input" />
              <button type="button" onClick={findGroup} disabled={finding || !safeTrim(form.whatsappGroupName)} className="btn">{finding ? 'Buscando' : 'Buscar'}</button>
            </span>
          </Field>
          {groupFound === 'found' && (
            <div className="note note-paid mt-3">Achamos o grupo {foundGroupName}. Falta salvar, no fim da página.</div>
          )}
          {groupFound === 'notfound' && (
            <div className="note note-due mt-3">Não achamos esse grupo. Vê se o WhatsApp tá ligado e se o nome tá igual ao do grupo.</div>
          )}
        </div>

        <div className="mt-4">
          <h3 className="border-b border-line pb-2 text-[15px] font-semibold text-ink-2">O que dá pra mandar</h3>
          <dl>
            <Example msg="gastei 50 no supermercado" desc="anota o gasto de R$ 50,00" />
            <Example msg="recebi 3000 de salário" desc="anota a entrada de R$ 3.000,00" />
            <Example msg="lembrete: pagar luz dia 25" desc="põe a conta pro dia 25" />
            <Example msg="saldo" desc="diz quanto entrou, saiu e sobrou" />
          </dl>
        </div>
      </Sheet>

      {!settingsLoading && (
        <form onSubmit={handleSave}>
          <Sheet title={convidado ? 'Os nomes de vocês' : 'Vocês e as chaves'} Icon={KeyRound}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Text label="Ele" help="O nome que aparece nos balões escuros." value={form.husbandName} onChange={setField('husbandName')} />
              <Text label="Ela" help="O nome que aparece nos balões pêssego." value={form.wifeName} onChange={setField('wifeName')} />
              {!convidado && (<>
              <Text label="Chave da Groq" help="Entende as mensagens do WhatsApp e do chat." value={form.groqApiKey} onChange={setField('groqApiKey')} type="password" />
              <Text label="Chave do Gemini" value={form.geminiApiKey} onChange={setField('geminiApiKey')} type="password" />
              <Text label="Token do Telegram" value={form.telegramToken} onChange={setField('telegramToken')} type="password" />
              <Text label="Token do Discord" value={form.discordToken} onChange={setField('discordToken')} type="password" />
              </>)}
            </div>
            <div className="mt-5 flex items-center gap-4">
              <button type="submit" disabled={saving} className="btn btn-ink iasconta-setup-save">{saving ? 'Salvando' : convidado ? 'Salvar nomes' : 'Salvar configuração'}</button>
              {saveMsg && <p className={saveMsg === SAVED ? 'text-paid' : 'text-due'}>{saveMsg}</p>}
            </div>
          </Sheet>
        </form>
      )}
      </div>
    </div>
  );
}

const SAVED = 'Salvo.';

function Text({ label, help, value, onChange, type = 'text' }: {
  label: string; help?: string; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; type?: string;
}) {
  return (
    <Field label={label} help={help}>
      <input type={type} value={value} onChange={onChange} autoComplete="off" className="input" />
    </Field>
  );
}

function Example({ msg, desc }: { msg: string; desc: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-line py-1.5">
      <dt className="font-medium">{msg}</dt>
      <dd className="text-ink-2">{desc}</dd>
    </div>
  );
}
