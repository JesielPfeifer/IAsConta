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
          <button type="button" onClick={onCancel} className="btn">{cancelLabel}</button>
          <button type="button" onClick={onConfirm} className="btn btn-due-solid">{confirmLabel}</button>
        </div>
      </div>
    </Dialog>
  );
}
