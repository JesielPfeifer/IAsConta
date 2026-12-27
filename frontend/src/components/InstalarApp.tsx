import { SquarePlus, Share } from 'lucide-react';
import { Mark } from './ui';
import { aparelho, jaInstalado, useInstalar } from '../lib/instalar';

/** Como pôr o IAsConta na tela de início. Some quando o app já foi aberto de lá. */
export default function InstalarApp() {
  const { podeInstalar, instalar } = useInstalar();
  if (jaInstalado()) return null;
  const onde = aparelho();

  const iphone = (
    <li>
      <strong>iPhone:</strong> toca em Compartilhar <Share className="inline h-4 w-4 align-[-2px]" aria-hidden="true" /> e depois em “Adicionar à Tela de Início” <SquarePlus className="inline h-4 w-4 align-[-2px]" aria-hidden="true" />.
    </li>
  );
  const android = (
    <li><strong>Android:</strong> no menu do Chrome, toca em “Adicionar à tela inicial” e depois em “Instalar”.</li>
  );

  return (
    <section className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[20px] bg-ela p-5">
      <Mark size={76} />
      <div className="min-w-0 flex-1 basis-[250px]">
      <h2 className="text-[19px] font-bold leading-tight">Pôr o IAsConta na tela de início</h2>
      <p className="mt-1">Abre em tela cheia, com ícone próprio, sem passar pela loja.</p>
      {podeInstalar ? (
        <button type="button" onClick={instalar} className="btn btn-ink mt-4">Instalar</button>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {onde !== 'android' && iphone}
          {onde !== 'iphone' && android}
        </ul>
      )}
      </div>
    </section>
  );
}
