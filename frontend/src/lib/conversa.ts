import dayjs from 'dayjs';

/** O que a tela Conversa mostra, na ordem em que aparece. */
export interface Item<G = unknown, R = unknown> { id: string; dia: string; hora: string; gasto?: G; recado?: R }
type Gasto = { id: string; date: string; createdAt?: string };
type Recado = { id: string; createdAt: string };

const diaDe = (quando: string) => dayjs(quando).format('YYYY-MM-DD');

/**
 * Gasto tem só o dia; dentro do dia vale a hora em que ele foi anotado. Com data
 * mais pra frente, vale o dia em que foi anotado: senão ele ficaria embaixo de tudo
 * que se escreve hoje, e o recado que acabou de sair sumiria lá pra cima.
 */
export function emOrdem<G extends Gasto, R extends Recado>(gastos: G[], recados: R[], hoje: string): Item<G, R>[] {
  const diaDoGasto = (g: G) => {
    const dia = diaDe(g.date);
    if (dia <= hoje) return dia;
    const anotado = g.createdAt ? diaDe(g.createdAt) : hoje;
    return anotado < hoje ? anotado : hoje;
  };
  const itens: Item<G, R>[] = [
    ...gastos.map((g) => ({ id: g.id, dia: diaDoGasto(g), hora: g.createdAt || g.date, gasto: g })),
    ...recados.map((r) => ({ id: r.id, dia: diaDe(r.createdAt), hora: r.createdAt, recado: r })),
  ];
  return itens.sort((a, b) => a.dia.localeCompare(b.dia) || a.hora.localeCompare(b.hora));
}

/**
 * Onde entram as contas vencidas: antes do que é de hoje e do que ainda não foi lido.
 * Embaixo de tudo, duas já tomavam a tela do celular e escondiam o recado novo.
 */
export function lugarDasVencidas(itens: Item[], hoje: string, novoId: string): number {
  const lugar = itens.findIndex((i) => i.dia >= hoje || (novoId !== '' && i.id === novoId));
  return lugar < 0 ? itens.length : lugar;
}
