import { useCallback, useState } from 'react';
import { Dialog } from './ui';

interface Props {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Dialog cor="atraso" title={title} onClose={onCancel} width="max-w-sm">
      <div className="dialog-body">
        <p>{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" data-foco onClick={onCancel} className="btn">{cancelLabel}</button>
          <button type="button" onClick={onConfirm} className="btn btn-due-solid">{confirmLabel}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Pergunta com o diálogo do app, no lugar do confirm() do navegador: `if (!(await perguntar({...}))) return`. */
export function useConfirmar() {
  const [aberta, setAberta] = useState<{ title: string; message: string; confirmLabel: string; responder: (sim: boolean) => void } | null>(null);
  const perguntar = useCallback((p: { title: string; message: string; confirmLabel: string }) =>
    new Promise<boolean>((responder) => setAberta((antes) => { antes?.responder(false); return { ...p, responder }; })), []);
  const fechar = (sim: boolean) => { aberta?.responder(sim); setAberta(null); };
  const dialogo = aberta && (
    <ConfirmModal title={aberta.title} message={aberta.message} confirmLabel={aberta.confirmLabel} onConfirm={() => fechar(true)} onCancel={() => fechar(false)} />
  );
  return { perguntar, dialogo };
}
