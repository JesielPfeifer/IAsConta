const formatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valor em reais com ponto de milhar e duas casas: 10690 vira "R$ 10.690,00". */
export function brl(value: number | null | undefined): string {
  const n = Number(value) || 0;
  const text = formatter.format(Math.abs(n));
  return `${n < 0 && text !== '0,00' ? '-' : ''}R$ ${text}`;
}
