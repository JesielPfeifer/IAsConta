import { Heart } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { linkDoConvite } from '../lib/convite';
import ConfirmModal from './ConfirmModal';
import { Dupla, Sheet } from './ui';

interface Casal {
  papel: 'sozinho' | 'dono' | 'convidado';
  outro: { name: string; email: string } | null;
  conviteAte: string | null;
}

/** Chamar a outra pessoa, ver com quem as contas estão divididas e separar. */
export default function CasalCard() {
  const { user, atualizar } = useAuth();
  const [casal, setCasal] = useState<Casal | null>(null);
  const [link, setLink] = useState('');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [separando, setSeparando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setCasal(await api('/api/casal'));
    } catch {
      setErro('Não deu pra ver com quem tu divide as contas. Recarrega a página.');
    }
  }, []);
  // O outro pode aceitar ou separar com esta tela aberta: aí o link velho já não serve.
  const papelAgora = user?.casal?.papel;
  const outroAgora = user?.casal?.outro;
  useEffect(() => {
    if (outroAgora) setLink('');
    carregar();
  }, [carregar, papelAgora, outroAgora]);

  async function fazer(acao: () => Promise<unknown>) {
    setOcupado(true);
    setErro('');
    setAviso('');
    try {
      await acao();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const criar = () => fazer(async () => {
    const { codigo } = await api('/api/casal/convite', { method: 'POST' });
    setLink(linkDoConvite(codigo));
    await carregar();
  });
  const cancelar = () => fazer(async () => {
    await api('/api/casal/convite', { method: 'DELETE' });
    setLink('');
    await carregar();
  });
  const separar = () => fazer(async () => {
    setSeparando(false);
    await api('/api/casal', { method: 'DELETE' });
    // Já separou. Se só a busca seguinte falhar, o botão não pode voltar.
    setCasal({ papel: 'sozinho', outro: null, conviteAte: null });
    try {
      await atualizar();
    } catch {
      throw new Error('As contas já tão separadas, mas esta tela não atualizou. Recarrega a página pra ver só as tuas.');
    }
  });

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setAviso('Copiado.');
    } catch {
      setAviso('Não deu pra copiar sozinho. Seleciona o link e copia.');
    }
  }
  async function compartilhar() {
    try {
      await navigator.share({ title: 'IAsConta', text: 'Bora dividir as conta no IAsConta?', url: link });
    } catch { /* fechou a janela de compartilhar */ }
  }

  if (!casal) return erro ? <Sheet title="Vocês dois" cor="conversa" Icon={Heart}><p className="note note-due">{erro}</p></Sheet> : null;
  const { papel, outro, conviteAte } = casal;
  const primeiro = outro?.name.split(' ')[0];

  return (
    <Sheet title="Vocês dois" cor="conversa" Icon={Heart} note={outro ? 'Vendo os mesmos dados' : undefined}>
      {erro && <p className="note note-due mb-4" role="alert">{erro}</p>}
      {outro ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-semibold">{outro.name}</p>
            <p className="truncate text-[15px] text-ink-2">{outro.email}</p>
          </div>
          <button type="button" onClick={() => setSeparando(true)} disabled={ocupado} className="btn btn-due">Separar as contas</button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-4">
          <Dupla size={96} />
          <p className="min-w-0 max-w-[62ch] text-ink-2">
            Cada um com o próprio login e os dois vendo as mesmas contas. Manda o link pra outra pessoa; ela entra, aceita e pronto.
          </p>
          </div>
          {link ? (
            <>
              <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link do convite" className="input mt-4" />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {'share' in navigator && <button type="button" onClick={compartilhar} className="btn btn-ink">Mandar o link</button>}
                <button type="button" onClick={copiar} className="btn">Copiar</button>
                <button type="button" onClick={cancelar} disabled={ocupado} className="btn">Cancelar convite</button>
                {aviso && <span className="text-[15px] text-ink-2" role="status">{aviso}</span>}
              </div>
              <p className="help">Vale por 7 dias e serve pra uma pessoa só. Quem abrir vê tudo que tá aqui, então manda só pra ela.</p>
            </>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" onClick={criar} disabled={ocupado} className="btn btn-ink">{conviteAte ? 'Fazer outro link' : 'Chamar a outra pessoa'}</button>
              {conviteAte && (
                <>
                  <button type="button" onClick={cancelar} disabled={ocupado} className="btn">Cancelar convite</button>
                  <span className="text-[15px] text-ink-2">Tem um convite esperando até {new Date(conviteAte).toLocaleDateString('pt-BR')}. Outro link cancela esse.</span>
                </>
              )}
            </div>
          )}
        </>
      )}
      {separando && outro && (
        <ConfirmModal
          title="Separar as contas?"
          message={papel === 'dono'
            ? `${outro.name} deixa de ver os teus dados e volta a ver só os do próprio login. Nada é apagado. Banco que ${primeiro} conectou aqui continua nas tuas contas: se não for pra ficar, desconecta antes em Bancos.`
            : `Tu deixa de ver os dados de ${outro.name}, inclusive o que tu anotou aqui, e volta pro que tinha no teu login. Nada é apagado. Se tu conectou um banco aqui, desconecta antes em Bancos, senão ele continua chegando pra ${primeiro}.`}
          confirmLabel="Separar"
          onConfirm={separar}
          onCancel={() => setSeparando(false)}
        />
      )}
    </Sheet>
  );
}
