import test from "node:test";
import assert from "node:assert/strict";
import { contaRepetida, lerLancamento, lerValor, separarOutroGasto } from "../src/lib/lancamento.js";
import { extractCategory, parseWithRegex } from "../src/bot/nlp/regex.js";
import { parseNubankCSV } from "../src/parsers/nubank-csv.js";

const HOJE = "2026-12-26";
const ler = (frase: string) => {
  const r = lerLancamento(frase, HOJE);
  assert.ok(r?.ok, `não leu: ${frase}`);
  return r.lancamento;
};

test("lê o valor em todos os formatos usados no Brasil", () => {
  const casos: [string, number][] = [
    ["gastei 50 no mercado", 50],
    ["Gastei R$ 1.250,90 no conserto do carro", 1250.9],
    ["paguei 1250 reais no aluguel", 1250],
    ["paguei 1250,5 de aluguel", 1250.5],
    ["gastei 12.50 na padaria", 12.5],
    ["recebi 2 mil de freela", 2000],
    ["recebi 2 mil e 500 de freela", 2500],
    ["recebi 1,5 mil de freela", 1500],
    ["gastei 50 reais e 90 centavos na farmácia", 50.9],
    ["comprei 2 pizzas por R$ 89,90", 89.9],
    ["gastei 10.690,00 na reforma.", 10690],
    ["comprei um iphone 15 por R$ 3.000,00", 3000],
    ["paguei 30 pila no estacionamento", 30],
  ];
  for (const [frase, valor] of casos) assert.equal(ler(frase).valor, valor, frase);
  assert.equal(lerValor("1,234"), null);
  assert.equal(lerValor("1.23.4"), null);
});

test("pergunta quando o valor não está claro, em vez de chutar", () => {
  for (const frase of ["comprei 2 pizzas", "gastei 50 no mercado e 30 na farmácia", "gastei 50 reais no mercado e 30 na farmácia", "gastei R$ 50 no mercado, 30", "gastei 1,234 no mercado", "gastei 0 no mercado"])
    assert.deepEqual(lerLancamento(frase, HOJE), { ok: false, motivo: "valor" }, frase);
});

test("compra parcelada não vira um lançamento só", () => {
  for (const frase of ["comprei uma geladeira 3000 em 10x", "comprei tv 2.000 parcelado em 5", "paguei 300 em 3 vezes"])
    assert.deepEqual(lerLancamento(frase, HOJE), { ok: false, motivo: "parcelado" }, frase);
});

test("pergunta e conversa não viram lançamento", () => {
  for (const frase of ["quanto gastei no mercado", "gastei quanto em 2026", "gastei 500 a mais?", "saldo", "gastei demais", "gastou 50 no mercado", "gastos de 2026"])
    assert.equal(lerLancamento(frase, HOJE), null, frase);
});

test("descrição, categoria, pessoa e método", () => {
  const mercado = ler("gastei 50 no mercado");
  assert.equal(mercado.descricao, "Mercado");
  assert.equal(mercado.categoria, "Mercado");
  assert.equal(mercado.tipo, "EXPENSE");
  assert.equal(mercado.dosDois, false);
  assert.equal(mercado.daCasa, true);
  assert.equal(ler("gastamos 50 no cinema").dosDois, true);
  assert.equal(ler("a gente gastou 50 no cinema").dosDois, true);
  assert.equal(ler("comprei ração pro cachorro 120").descricao, "Ração pro cachorro");
  assert.equal(ler("gastei 180 no posto no crédito").descricao, "Posto");
  assert.equal(ler("gastei 180 no posto no crédito").metodo, "NUBANK");
  const freela = ler("recebi 300 da Paula");
  assert.equal(freela.tipo, "INCOME");
  assert.equal(freela.descricao, "Paula");
  assert.equal(ler("gastei 50").descricao, "Gasto");
});

test("a data nunca cai no futuro", () => {
  assert.equal(ler("gastei 50 no mercado").data, HOJE);
  assert.equal(ler("gastei 50 no mercado ontem").data, "2026-12-25");
  assert.equal(ler("gastei 50 no mercado dia 12").data, "2026-12-12");
  assert.equal(ler("gastei 50 no mercado dia 28").data, "2026-11-28");
  assert.equal(ler("gastei 50 no mercado 05/12").data, "2026-12-05");
  assert.equal(ler("gastei 50 no mercado 30/12").data, "2025-12-30");
  assert.equal(ler("gastei 50 no mercado dia 12").valor, 50);
});

test("reconhece conta que já está na lista sem confundir nome parecido", () => {
  const contas = [{ name: "Luz", amount: 300 }, { name: "Mercado Livre", amount: 59.9 }, { name: "Prestação da casa", amount: 1290 }];
  const achar = (frase: string, valor: number) => {
    const r = contaRepetida(frase, valor, contas);
    return r && (r.certeza ? r.conta.name : `${r.conta.name}?`);
  };
  assert.equal(achar("gastei 300 na conta de luz", 300), "Luz");
  assert.equal(achar("paguei a luz 280", 280), "Luz");
  assert.equal(achar("paguei 80 no mercado", 80), undefined);
  assert.equal(achar("paguei 59,90 no mercado livre", 59.9), "Mercado Livre");
  assert.equal(achar("paguei 59,90 no mercado", 59.9), "Mercado Livre?");
  assert.equal(achar("paguei 1290 da prestação", 1290), "Prestação da casa?");
  assert.equal(achar("gastei 40 na casa de festas", 40), undefined);
});

test("aceita \"outro gasto\" no fim como resposta, sem sujar a descrição", () => {
  assert.deepEqual(separarOutroGasto("gastei 80 no mercado, outro gasto"), { mensagem: "gastei 80 no mercado", outroGasto: true });
  assert.deepEqual(separarOutroGasto("gastei 80 no mercado (é outro gasto)."), { mensagem: "gastei 80 no mercado", outroGasto: true });
  assert.deepEqual(separarOutroGasto("gastei 80 no mercado"), { mensagem: "gastei 80 no mercado", outroGasto: false });
});

test("o número do cartão não vira um segundo valor", () => {
  const ler = (frase: string) => {
    const r = lerLancamento(frase, "2026-12-26");
    return r?.ok ? [r.lancamento.valor, r.lancamento.descricao, r.lancamento.metodo] : r?.motivo;
  };
  assert.deepEqual(ler("gastei R$ 50 no mercado no crédito 3"), [50, "Mercado", "CREDITO_3"]);
  assert.deepEqual(ler("gastei 50 reais na farmácia com cartão 4"), [50, "Farmácia", "CREDITO_4"]);
  assert.deepEqual(ler("gastei 80 no mercado no cartao 3"), [80, "Mercado", "CREDITO_3"]);
  assert.equal(ler("gastei R$ 50 no mercado e 30 na farmácia"), "valor");
  assert.equal(ler("gastei R$ 50 no mercado e 3 na farmácia"), "valor");
});

test("mensagem enorme não trava a leitura de \"outro gasto\"", () => {
  const virgulas = "gastei 50" + ",".repeat(400_000);
  const antes = performance.now();
  assert.equal(separarOutroGasto(virgulas).outroGasto, false);
  assert.deepEqual(separarOutroGasto(`${virgulas} outro gasto`), { mensagem: "gastei 50", outroGasto: true });
  assert.ok(performance.now() - antes < 500);
  assert.equal(separarOutroGasto("outro gasto").outroGasto, false);
});

test("o bot do WhatsApp lê milhar sem ponto e não confunde posto com pós", () => {
  assert.equal(parseWithRegex("gastei 1250 reais no aluguel")?.amount, 1250);
  assert.equal(parseWithRegex("gastei 50.90 reais na feira")?.amount, 50.9);
  assert.equal(parseWithRegex("gastei 1.250,90 reais na feira")?.amount, 1250.9);
  assert.equal(extractCategory("no posto"), "Gasolina");
  assert.equal(extractCategory("hipermercado"), "Mercado");
  assert.equal(extractCategory("papelaria"), null);
});

test("fatura do Nubank: ponto no centavo não vira milhar", () => {
  const { transactions, errors } = parseNubankCSV("date,title,amount\n2026-12-01,Mercado,120.50\n2026-12-02,Estorno,-30.5\n2026-12-03,Aluguel,\"1.950,00\"\n2026-12-04,Pão,8\n");
  assert.deepEqual(errors, []);
  assert.deepEqual(transactions.map((t) => t.amount), [120.5, -30.5, 1950, 8]);
});

test("valor negativo não vira gasto positivo", () => {
  for (const frase of ["gastei -50 no mercado", "recebi -50 de ajuste", "paguei -R$ 80 de luz", "gastei R$ -50 na feira"]) {
    assert.deepEqual(lerLancamento(frase, HOJE), { ok: false, motivo: "valor" }, frase);
  }
  assert.equal(ler("gastei 50 no pão-de-queijo").valor, 50);
});
