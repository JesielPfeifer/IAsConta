import { extractCategory, extractPaymentMethod, isShared } from "../bot/nlp/regex.js";

/**
 * Entende um gasto ou entrada escrito na conversa: "gastei 50 no mercado",
 * "paguei R$ 1.250,90 no conserto do carro ontem", "recebi 300 da Paula".
 *
 * É conservador de propósito: só aceita frase que começa com o verbo no passado
 * e, quando o valor não está claro, pergunta em vez de chutar.
 */
export interface Lancamento {
  tipo: "EXPENSE" | "INCOME";
  valor: number;
  descricao: string;
  categoria: string | null;
  /** true quando a frase fala do casal ("gastamos", "a gente"): vai no nome dos dois. */
  dosDois: boolean;
  /** Coisa da casa, mesmo que um só tenha pago. */
  daCasa: boolean;
  metodo: string | null;
  /** "YYYY-MM-DD" */
  data: string;
}

export type Leitura =
  | { ok: true; lancamento: Lancamento }
  | { ok: false; motivo: "valor" | "parcelado" };

const VERBO = /^(?:eu\s+|a gente\s+|n[oó]s\s+)?(gastei|paguei|comprei|recebi|ganhei|gastou|pagou|comprou|recebeu|ganhou|gastamos|pagamos|compramos|recebemos|ganhamos)(?![\p{L}\d])/iu;
const PERGUNTA = /\?|(?<![\p{L}])(quanto|quantos|quantas|qual|quais|por que|porque|ser[aá] que)(?![\p{L}])/iu;
const PARCELADO = /(?<![\d.,])\d+\s*x(?![\p{L}\d])|parcela|(?<![\p{L}])em \d+ vezes/iu;
const MOEDA = "reais|real|pilas?|contos?";
const NUMERO = new RegExp(
  `(?<![\\p{L}\\d.,/])(r\\$\\s*)?(\\d[\\d.,]*\\d|\\d)(\\s*mil(?:\\s+e\\s+(\\d{1,3})(?![\\d.,/]))?(?![\\p{L}\\d]))?(\\s*(?:${MOEDA})(?:\\s+e\\s+(\\d{1,2})(?:\\s+centavos)?(?![\\d.,/\\p{L}]))?(?![\\p{L}\\d]))?(?![\\p{L}\\d/])`,
  "giu"
);
const DEPOIS_DE_VALOR = /^\s*(?:$|[.,;!]|(?:no|na|nos|nas|em|de|do|da|dos|das|com|pra|pro|pras|pros|para|a|ao|à|hoje|ontem|anteontem|dia|e)(?![\p{L}]))/iu;

const NEGATIVO = /(?:^|\s)[-−–](?:r\$\s*)?\d|r\$\s*[-−–]\s*\d/i;
const CARTAO_ANTES = /(?:cr[eé]dito|cart[aã]o)\s*$/i;

/** "1.250,90", "1250,9", "1.250" e "12.50" viram número. Formato estranho vira null. */
export function lerValor(texto: string): number | null {
  const t = texto.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^\d+(,\d{1,2})?$/.test(t)) return Number(t.replace(",", "."));
  if (/^\d+\.\d{1,2}$/.test(t)) return Number(t);
  return null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const somarDias = (dia: string, n: number) => iso(new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000));

function montar(ano: number, mes: number, dia: number): string | null {
  const d = new Date(Date.UTC(ano, mes - 1, dia, 12));
  return d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? iso(d) : null;
}

/** Tira a data da frase. Sem data, vale hoje. Como o verbo é no passado, nunca cai no futuro. */
function lerData(frase: string, hoje: string): { data: string; resto: string } {
  const [ano, mes, diaDeHoje] = hoje.split("-").map(Number);
  let data = hoje;
  const resto = frase
    .replace(/(?<![\d.,/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/, (tudo, d, m, a) => {
      let lida = montar(a ? (a.length === 2 ? 2000 + Number(a) : Number(a)) : ano, Number(m), Number(d));
      if (lida && !a && lida > hoje) lida = montar(ano - 1, Number(m), Number(d));
      if (!lida || lida > hoje) return tudo;
      data = lida;
      return " ";
    })
    .replace(/(?<![\p{L}])(?:no |do )?dia (\d{1,2})(?![\d/.,])/iu, (tudo, d) => {
      const lida = Number(d) <= diaDeHoje ? montar(ano, mes, Number(d)) : montar(mes === 1 ? ano - 1 : ano, mes === 1 ? 12 : mes - 1, Number(d));
      if (!lida) return tudo;
      data = lida;
      return " ";
    })
    .replace(/(?<![\p{L}])(hoje|anteontem|ontem)(?![\p{L}])/iu, (_, q) => {
      const n = { hoje: 0, ontem: -1, anteontem: -2 }[String(q).toLowerCase()] ?? 0;
      data = somarDias(hoje, n);
      return " ";
    });
  return { data, resto };
}

function limparDescricao(texto: string): string {
  const limpo = texto
    .replace(/(?<![\p{L}])(?:no|na|com|pelo|via|em)?\s*(?:cart[aã]o de )?(?:nubank|(?:cr[eé]dito|cart[aã]o)(?:\s*[34](?![\d.,]))?|d[eé]bito|pix|dinheiro)(?![\p{L}])/giu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:!-]+|[\s,.;:!-]+$/g, "")
    .replace(/^(?:(?:no|na|nos|nas|em|de|do|da|dos|das|com|pra|pro|pras|pros|para|ao|à|a|o|um|uma)\s+)+/iu, "")
    .replace(/(?:\s+(?:no|na|em|de|do|da|com|pra|pro|por|e|a|o))+$/iu, "")
    .trim();
  return limpo ? limpo.charAt(0).toUpperCase() + limpo.slice(1) : "";
}

/** null quando a mensagem não é um lançamento (é pergunta ou conversa). */
export function lerLancamento(mensagem: string, hoje: string): Leitura | null {
  const frase = mensagem.replace(/\s+/g, " ").trim();
  const verbo = VERBO.exec(frase);
  if (!verbo || PERGUNTA.test(frase) || !/\d/.test(frase)) return null;
  if (PARCELADO.test(frase)) return { ok: false, motivo: "parcelado" };

  const palavra = verbo[1].toLowerCase();
  // "a gente gastou" é nosso; "gastou 50" sozinho não diz quem foi.
  if (palavra.endsWith("u") && !/^a gente/i.test(verbo[0])) return null;
  const dosDois = palavra.endsWith("mos") || /^(a gente|n[oó]s)/i.test(verbo[0]) || /(?<![\p{L}])(casal|n[oó]s dois)(?![\p{L}])/iu.test(frase);
  const tipo = /^(receb|ganh)/.test(palavra) ? "INCOME" : "EXPENSE";

  const { data, resto } = lerData(frase.slice(verbo[0].length), hoje);
  // "gastei -50" pode ser estorno ou erro de digitação: pergunta em vez de tirar o sinal.
  if (NEGATIVO.test(resto)) return { ok: false, motivo: "valor" };
  const lidos = [...resto.matchAll(NUMERO)].map((m) => {
    const base = lerValor(m[2]);
    const valor = base === null ? null : (m[3] ? base * 1000 + Number(m[4] || 0) : base) + Number(m[6] || 0) / 100;
    return { valor, texto: m[0], inicio: m.index, comMoeda: Boolean(m[1] || m[3] || m[5]) };
  });
  // O 3 de "no crédito 3" é o nome do cartão, não outro valor.
  const achados = lidos.filter((a) => a.comMoeda || !/^[34]$/.test(a.texto.trim()) || !CARTAO_ANTES.test(resto.slice(Math.max(0, a.inicio - 12), a.inicio)));
  const comMoeda = achados.filter((a) => a.comMoeda);
  const candidatos = comMoeda.length ? comMoeda : achados;
  // Com um valor marcado ("R$", "reais"), número solto só passa se for quantidade
  // ("2 pizzas por R$ 89,90"). Em "50 reais no mercado e 30 na farmácia" são dois gastos.
  const sobrouValor = comMoeda.length > 0 && achados.some((a) => !a.comMoeda && DEPOIS_DE_VALOR.test(resto.slice(a.inicio + a.texto.length)));
  const [achado] = candidatos;
  const claro =
    candidatos.length === 1 &&
    !sobrouValor &&
    achado.valor !== null &&
    achado.valor > 0 &&
    // "comprei 2 pizzas" não é R$ 2,00.
    (achado.comMoeda || !palavra.startsWith("compr") || DEPOIS_DE_VALOR.test(resto.slice(achado.inicio + achado.texto.length)));
  if (!claro) return { ok: false, motivo: "valor" };

  const sobra = `${resto.slice(0, achado.inicio)} ${resto.slice(achado.inicio + achado.texto.length)}`;
  const descricao = limparDescricao(sobra) || (tipo === "INCOME" ? "Entrada" : "Gasto");
  return {
    ok: true,
    lancamento: {
      tipo,
      valor: Math.round(achado.valor! * 100) / 100,
      descricao: descricao.slice(0, 120),
      categoria: extractCategory(sobra),
      dosDois,
      daCasa: dosDois || (tipo === "EXPENSE" && isShared(sobra)),
      metodo: extractPaymentMethod(sobra),
      data,
    },
  };
}

const GENERICAS = new Set(["conta", "contas", "fatura", "boleto", "das", "dos"]);
const palavrasDe = (s: string) =>
  (s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]{3,}/g) ?? ([] as string[])).filter((p) => !GENERICAS.has(p));

/**
 * Conta em aberto que a frase pode estar pagando, para o gasto não somar duas vezes.
 * O nome inteiro ("luz") é certeza. Parte do nome com o mesmo valor ("mercado" e
 * "Mercado Livre") é só suspeita: quem chama pergunta antes de decidir.
 */
export function contaRepetida<T extends { name: string; amount: number }>(
  mensagem: string,
  valor: number,
  abertas: T[]
): { conta: T; certeza: boolean } | undefined {
  const ditas = new Set(palavrasDe(mensagem));
  const certa = abertas.find((b) => {
    const nome = palavrasDe(b.name);
    return nome.length > 0 && nome.every((p) => ditas.has(p));
  });
  if (certa) return { conta: certa, certeza: true };
  const talvez = abertas.find((b) => Math.abs(b.amount - valor) < 0.01 && palavrasDe(b.name).some((p) => ditas.has(p)));
  return talvez && { conta: talvez, certeza: false };
}

const OUTRO_GASTO = /outro\s+gasto[\s.!)]*$/i;
const SEPARADOR = /[\s,.;:()-]/;
/** Onde a frase acaba quando se tira a pontuação do fim. Anda uma vez só, por maior que seja a mensagem. */
function semSeparador(texto: string): string {
  let fim = texto.length;
  while (fim > 0 && SEPARADOR.test(texto[fim - 1])) fim--;
  return texto.slice(0, fim);
}

/** "gastei 80 no mercado, outro gasto": a resposta de quem já disse que não é a conta. */
export function separarOutroGasto(mensagem: string): { mensagem: string; outroGasto: boolean } {
  const inicio = mensagem.search(OUTRO_GASTO);
  if (inicio < 1 || !SEPARADOR.test(mensagem[inicio - 1])) return { mensagem, outroGasto: false };
  const antes = semSeparador(mensagem.slice(0, inicio));
  const ligacao = /[\s,.;:()-](?:é|eh|e)$/i.exec(antes.slice(-3));
  return { mensagem: ligacao ? semSeparador(antes.slice(0, -ligacao[0].length)) : antes, outroGasto: true };
}
