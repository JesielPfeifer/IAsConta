import { useEffect, useState } from 'react';

/** Evento do Chrome e do Edge que permite abrir a instalação por um botão nosso. */
interface PedidoDeInstalacao extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let pedido: PedidoDeInstalacao | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

// O evento chega cedo, antes de a tela Mais existir: guarda aqui.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pedido = e as PedidoDeInstalacao;
    avisar();
  });
  window.addEventListener('appinstalled', () => { pedido = null; avisar(); });
}

export function jaInstalado(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function aparelho(): 'iphone' | 'android' | 'outro' {
  const ua = navigator.userAgent;
  // iPad novo se apresenta como Mac, mas tem tela de toque.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  return 'outro';
}

export function useInstalar() {
  const [, atualizar] = useState(0);
  useEffect(() => {
    const f = () => atualizar((n) => n + 1);
    ouvintes.add(f);
    return () => { ouvintes.delete(f); };
  }, []);
  return {
    podeInstalar: Boolean(pedido),
    async instalar() {
      if (!pedido) return;
      const p = pedido;
      await p.prompt();
      await p.userChoice;
      pedido = null;
      avisar();
    },
  };
}
