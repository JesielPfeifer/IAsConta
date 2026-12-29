/**
 * Dois logins, os mesmos dados. Precisa de um Postgres descartável:
 *   TEST_DATABASE_URL=postgresql://... npm test
 * Sem a variável, este arquivo é pulado.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.JWT_SECRET ||= "segredo-de-teste";
process.env.BOT_API_KEY ||= "bot-de-teste";

let servidor: Server;
let base = "";

before(async () => {
  if (!url) return;
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/transactions/bot", (await import("../src/api/routes/transactions.js")).botRouter);
  for (const [caminho, arquivo] of [
    ["/api/auth", "auth"], ["/api/users", "users"], ["/api/casal", "casal"], ["/api/transactions", "transactions"],
    ["/api/bills", "bills"], ["/api/goals", "goals"], ["/api/settings", "settings"], ["/api/setup", "setup"],
    ["/api/dashboard", "dashboard"], ["/api/chat", "chat"], ["/api/recados", "recados"],
  ]) app.use(caminho, (await import(`../src/api/routes/${arquivo}.js`)).default);
  servidor = app.listen(0);
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});

after(async () => {
  if (!url) return;
  servidor.close();
  setTimeout(() => process.exit(), 200).unref();
});

class Pessoa {
  cookie = "";
  constructor(public nome: string) {}
  async pede(metodo: string, caminho: string, corpo?: unknown) {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { "Content-Type": "application/json", cookie: this.cookie },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const novo = r.headers.getSetCookie().find((c) => c.startsWith("token="));
    if (novo) this.cookie = novo.split(";")[0];
    return { status: r.status, corpo: (await r.json()) as any };
  }
  async cadastra() {
    const email = `${this.nome.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2)}@exemplo.com`;
    const r = await this.pede("POST", "/api/auth/register", { email, password: "senha123", name: `${this.nome} Teste` });
    assert.equal(r.status, 201);
    return this;
  }
  gasta(valor: number, description: string) {
    return this.pede("POST", "/api/transactions", { amount: valor, type: "EXPENSE", description, date: new Date().toISOString(), person: "COUPLE" });
  }
  async gastos(): Promise<string[]> {
    const { corpo } = await this.pede("GET", "/api/transactions");
    return (Array.isArray(corpo) ? corpo : corpo.transactions).map((t: any) => t.description).sort();
  }
}

const pessoa = (nome: string) => new Pessoa(nome).cadastra();

async function casal() {
  const caio = await pessoa("Caio");
  const marina = await pessoa("Marina");
  const { corpo } = await caio.pede("POST", "/api/casal/convite");
  return { caio, marina, codigo: corpo.codigo as string };
}

const opcoes = { skip: url ? false : "sem TEST_DATABASE_URL" };

test("aceitar o convite junta os dados, e separar devolve os de cada um", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  await caio.gasta(100, "Do Caio");
  await marina.gasta(30, "Antigo da Marina");
  assert.deepEqual(await marina.gastos(), ["Antigo da Marina"]);

  assert.equal((await marina.pede("POST", "/api/casal/convite/aceitar", { codigo })).status, 200);
  await marina.gasta(50, "Da Marina junto");
  assert.deepEqual(await marina.gastos(), ["Da Marina junto", "Do Caio"]);
  assert.deepEqual(await caio.gastos(), ["Da Marina junto", "Do Caio"]);

  const resumoCaio = (await caio.pede("GET", "/api/dashboard/summary")).corpo;
  const resumoMarina = (await marina.pede("GET", "/api/dashboard/summary")).corpo;
  assert.deepEqual(resumoMarina, resumoCaio);
  assert.equal(resumoCaio.totalExpense, 150);

  const eu = (await marina.pede("GET", "/api/users/me")).corpo;
  assert.equal(eu.name, "Marina Teste");
  assert.equal(eu.person, "WIFE");
  assert.deepEqual(eu.casal, { papel: "convidado", outro: "Caio Teste" });
  assert.deepEqual((await caio.pede("GET", "/api/users/me")).corpo.casal, { papel: "dono", outro: "Marina Teste" });

  assert.equal((await caio.pede("DELETE", "/api/casal")).status, 200);
  assert.deepEqual(await marina.gastos(), ["Antigo da Marina"]);
  assert.deepEqual(await caio.gastos(), ["Da Marina junto", "Do Caio"]);
});

test("o gasto escrito na conversa sai no nome de quem escreveu", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  await marina.pede("POST", "/api/chat", { message: "gastei 40 na farmácia" });
  await caio.pede("POST", "/api/chat", { message: "gastei 60 no posto" });
  const { corpo } = await caio.pede("GET", "/api/transactions");
  const lista = Array.isArray(corpo) ? corpo : corpo.transactions;
  assert.equal(lista.find((t: any) => t.amount === 40).person, "WIFE");
  assert.equal(lista.find((t: any) => t.amount === 60).person, "HUSBAND");
});

test("o convite serve uma vez, só para outra pessoa, e pode ser cancelado", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  const terceiro = await pessoa("Bruno");
  const visita = new Pessoa("Visita");

  const visto = await visita.pede("POST", "/api/casal/convite/ver", { codigo });
  assert.deepEqual(visto.corpo, { de: "Caio", tu: "" });
  assert.equal((await caio.pede("POST", "/api/casal/convite/aceitar", { codigo })).status, 400);

  const [a, b] = await Promise.all([marina, terceiro].map((p) => p.pede("POST", "/api/casal/convite/aceitar", { codigo })));
  assert.equal([a.status, b.status].filter((s) => s === 200).length, 1, `${a.status} ${b.status}`);
  assert.equal((await visita.pede("POST", "/api/casal/convite/ver", { codigo })).status, 404);
  assert.equal((await caio.pede("POST", "/api/casal/convite")).status, 409);

  const outro = await casal();
  await outro.caio.pede("DELETE", "/api/casal/convite");
  assert.equal((await outro.marina.pede("POST", "/api/casal/convite/aceitar", { codigo: outro.codigo })).status, 404);
  const primeiro = (await outro.caio.pede("POST", "/api/casal/convite")).corpo.codigo;
  await outro.caio.pede("POST", "/api/casal/convite");
  assert.equal((await outro.marina.pede("POST", "/api/casal/convite/aceitar", { codigo: primeiro })).status, 404);
});

test("quem veio pelo convite não vê nem troca as chaves", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  await caio.pede("PUT", "/api/settings", { groqApiKey: "chave-secreta", telegramToken: "token-secreto", pluggyClientId: "id-secreto" });
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });

  const vista = await marina.pede("GET", "/api/settings");
  assert.doesNotMatch(JSON.stringify(vista.corpo), /secret[ao]/);
  assert.equal(vista.corpo.groqApiKeySet, true);
  const salva = await marina.pede("PUT", "/api/settings", { groqApiKey: "trocada", telegramToken: "", wifeName: "Mari" });
  assert.doesNotMatch(JSON.stringify(salva.corpo), /secret[ao]/);

  const dono = (await caio.pede("GET", "/api/settings")).corpo;
  assert.equal(dono.groqApiKey, "chave-secreta");
  assert.equal(dono.telegramToken, "token-secreto");
  assert.equal(dono.wifeName, "Mari");
  assert.equal((await marina.pede("GET", "/api/setup/status")).corpo.complete, true);
});

test("quem não está no casal continua sem ver nada", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  const bruno = await pessoa("Bruno");
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  await caio.gasta(10, "Só do casal");
  assert.deepEqual(await bruno.gastos(), []);
  assert.equal((await bruno.pede("DELETE", "/api/casal")).status, 409);
  assert.equal((await new Pessoa("Sem login").pede("GET", "/api/casal")).status, 401);
});

test("recado chega na outra pessoa, e gasto escrito ali vira lançamento", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  const bruno = await pessoa("Bruno");
  assert.equal((await caio.pede("POST", "/api/recados", { texto: "oi" })).status, 409);
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });

  assert.equal((await marina.pede("POST", "/api/recados", { texto: "Esse mercado já é o do Natal?" })).status, 201);
  assert.equal((await caio.pede("POST", "/api/recados", { texto: "gastei 35 na padaria" })).corpo.created, true);
  assert.equal((await caio.pede("POST", "/api/recados", { texto: "É sim, com panetone e tudo" })).corpo.recado.meu, true);
  assert.equal((await caio.pede("POST", "/api/recados", { texto: "   " })).status, 400);

  const doCaio = (await caio.pede("GET", "/api/recados")).corpo;
  assert.deepEqual(doCaio.map((r: any) => [r.texto, r.meu]), [["Esse mercado já é o do Natal?", false], ["É sim, com panetone e tudo", true]]);
  assert.deepEqual((await marina.pede("GET", "/api/recados")).corpo.map((r: any) => r.meu), [true, false]);
  assert.deepEqual((await bruno.pede("GET", "/api/recados")).corpo, []);
  assert.deepEqual(await marina.gastos(), ["Padaria"]);

  assert.equal((await caio.pede("DELETE", `/api/recados/${doCaio[0].id}`)).status, 404);
  assert.equal((await marina.pede("DELETE", `/api/recados/${doCaio[0].id}`)).status, 200);
  await marina.pede("DELETE", "/api/casal");
  assert.deepEqual((await marina.pede("GET", "/api/recados")).corpo, []);
});

test("o que já foi anotado continua de quem anotou, e separar limpa o lado", opcoes, async () => {
  const ana = await pessoa("Ana");
  const beto = await pessoa("Beto");
  await ana.pede("POST", "/api/chat", { message: "gastei 70 na farmácia" });
  const { codigo } = (await ana.pede("POST", "/api/casal/convite")).corpo;
  assert.equal((await beto.pede("POST", "/api/casal/convite/aceitar", { codigo })).status, 200);
  const deAna = (await ana.pede("GET", "/api/users/me")).corpo.person;
  const { corpo } = await beto.pede("GET", "/api/transactions");
  assert.equal((Array.isArray(corpo) ? corpo : corpo.transactions)[0].person, deAna);
  assert.notEqual((await beto.pede("GET", "/api/users/me")).corpo.person, deAna);
  await beto.pede("DELETE", "/api/casal");
  for (const p of [ana, beto]) assert.equal((await p.pede("GET", "/api/users/me")).corpo.person, null);

  // Com os nomes já postos em Configuração, vale o lado de cada nome.
  await ana.pede("PUT", "/api/settings", { husbandName: "Beto", wifeName: "Ana" });
  const outro = (await ana.pede("POST", "/api/casal/convite")).corpo.codigo;
  assert.deepEqual((await beto.pede("POST", "/api/casal/convite/ver", { codigo: outro })).corpo, { de: "Ana", tu: "Beto" });
  await beto.pede("POST", "/api/casal/convite/aceitar", { codigo: outro });
  assert.equal((await beto.pede("GET", "/api/users/me")).corpo.person, "HUSBAND");
});

test("aceites cruzados não formam corrente nem derrubam o servidor", opcoes, async () => {
  for (let i = 0; i < 5; i++) {
    const [x, y, z] = await Promise.all(["Xavier", "Ivo", "Zeca"].map((n) => pessoa(n)));
    const [deX, deZ] = await Promise.all([x, z].map(async (p) => (await p.pede("POST", "/api/casal/convite")).corpo.codigo));
    const [a, b] = await Promise.all([
      y.pede("POST", "/api/casal/convite/aceitar", { codigo: deX }),
      x.pede("POST", "/api/casal/convite/aceitar", { codigo: deZ }),
    ]);
    assert.ok([a, b].every((r) => [200, 404, 409].includes(r.status)), `${a.status} ${b.status}`);
    assert.ok([a, b].filter((r) => r.status === 200).length <= 1, `${a.status} ${b.status}`);
  }
});

test("recado antigo não aparece pra um par novo", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  await marina.pede("POST", "/api/recados", { texto: "Só pra ti" });
  await marina.pede("DELETE", "/api/casal");
  const bruno = await pessoa("Bruno");
  const convite = async (de: Pessoa, para: Pessoa) => {
    const novo = (await de.pede("POST", "/api/casal/convite")).corpo.codigo;
    assert.equal((await para.pede("POST", "/api/casal/convite/aceitar", { codigo: novo })).status, 200);
  };
  await convite(caio, bruno);
  assert.deepEqual((await bruno.pede("GET", "/api/recados")).corpo, []);
  assert.deepEqual((await caio.pede("GET", "/api/recados")).corpo, []);
  await caio.pede("DELETE", "/api/casal");
  // Os mesmos dois de novo, agora com ela chamando: a conversa deles volta.
  await convite(marina, caio);
  assert.equal((await caio.pede("GET", "/api/recados")).corpo[0].texto, "Só pra ti");
});

test("separar no mesmo instante não derruba um par novo, e a ligação antiga por e-mail sai junto", opcoes, async () => {
  const { prisma } = await import("../src/lib/prisma.js");
  const { caio, marina, codigo } = await casal();
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  const [idCaio, idMarina] = await Promise.all([caio, marina].map(async (p) => (await p.pede("GET", "/api/users/me")).corpo.id));
  // Como ficava quem usou o convite antigo.
  await prisma.user.update({ where: { id: idCaio }, data: { partnerId: idMarina } });
  await prisma.user.update({ where: { id: idMarina }, data: { partnerId: idCaio } });

  const respostas = await Promise.all([caio, marina].map((p) => p.pede("DELETE", "/api/casal")));
  assert.ok(respostas.some((r) => r.status === 200) && respostas.every((r) => [200, 409].includes(r.status)));
  for (const p of [caio, marina]) {
    assert.equal((await p.pede("GET", "/api/users/me")).corpo.partner, null);
    assert.equal((await p.pede("GET", "/api/users/couple")).status, 400);
  }
});

test("o casal do convite aparece em /couple, e o WhatsApp de quem veio pelo convite usa os nomes da casa", opcoes, async () => {
  const { prisma } = await import("../src/lib/prisma.js");
  const { caio, marina, codigo } = await casal();
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  assert.equal((await marina.pede("GET", "/api/users/couple")).corpo.partner.name, "Caio Teste");
  assert.equal((await caio.pede("GET", "/api/users/couple")).corpo.partner.name, "Marina Teste");

  const idMarina = (await marina.pede("GET", "/api/users/me")).corpo.id;
  const instancia = await prisma.whatsAppUser.create({ data: { userId: idMarina, instanceName: `t-${Date.now()}`, phone: `55${Date.now()}`, isActive: true } });
  process.env.API_URL = base;
  const { processMessage } = await import("../src/bot/nlp/parser.js");
  await processMessage("gastei 40 na farmácia", "whatsapp", { senderId: "a@s", senderName: "Marina" }, idMarina);
  await processMessage("gastei 41 na farmácia", "whatsapp", { senderId: "b@s", senderName: "~", isFromMe: true }, idMarina);
  const { corpo } = await caio.pede("GET", "/api/transactions");
  const lista = Array.isArray(corpo) ? corpo : corpo.transactions;
  for (const valor of [40, 41]) assert.equal(lista.find((t: any) => t.amount === valor)?.person, "WIFE", String(valor));
  await prisma.whatsAppUser.delete({ where: { id: instancia.id } });
});

test("gasto que não deu pra anotar vai como recado, e quem escreveu fica sabendo", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  await marina.pede("POST", "/api/casal/convite/aceitar", { codigo });
  const { corpo } = await marina.pede("POST", "/api/recados", { texto: "gastei -50 no mercado" });
  assert.equal(corpo.created, false);
  assert.match(corpo.reply, /não anotei nada/);
  assert.equal((await caio.pede("GET", "/api/recados")).corpo.at(-1).texto, "gastei -50 no mercado");
  assert.equal((await marina.pede("POST", "/api/recados", { texto: "Bom dia" })).corpo.reply, undefined);
});

test("pergunta pelo nome responde com o gasto da pessoa certa, com os nomes que cada casa usa", opcoes, async () => {
  const { caio, marina, codigo } = await casal();
  assert.equal((await marina.pede("POST", "/api/casal/convite/aceitar", { codigo })).status, 200);
  await caio.pede("PUT", "/api/settings", { husbandName: "Caio", wifeName: "Marina" });
  await caio.pede("POST", "/api/chat", { message: "gastei 100 no mercado" });
  await marina.pede("POST", "/api/chat", { message: "gastei 40 na farmácia" });

  const resposta = async (message: string) => String((await caio.pede("POST", "/api/chat", { message })).corpo.reply);
  assert.match(await resposta("gastos da marina"), /Marina.*R\$ 40,00/);
  assert.match(await resposta("gastos do caio"), /Caio.*R\$ 100,00/);
  assert.match(await resposta("gastos da marina e do caio"), /Caio.*100,00.*Marina.*40,00/);
  assert.doesNotMatch(await resposta("quanto a marina ganha?"), /Marina|40,00/);
  assert.match(await resposta("salario do caio e da marina"), /Caio: .*Marina: .*Total/);
});

test("nome é palavra inteira, com ou sem acento", async () => {
  const { citaNome } = await import("../src/lib/casal.js");
  assert.equal(citaNome("quanto a flavia ganha", "Flávia Souza"), true);
  assert.equal(citaNome("PIX ENVIADO FLÁVIA SOUZA", "Flavia"), true);
  assert.equal(citaNome("comprei uma mariana no viveiro", "Maria"), false);
  assert.equal(citaNome("gastos da Lu", "Lu"), true);
  assert.equal(citaNome("gastos do mês", ""), false);
  assert.equal(citaNome("gastos do mês", null), false);
});
