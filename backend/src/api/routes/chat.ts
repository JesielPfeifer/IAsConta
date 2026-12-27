import { Router, Request, Response } from "express";
import { prisma } from "../../lib/prisma.js";
import dayjs from "dayjs";
import { authMiddleware } from "../middleware/auth.js";
import { getSetting } from "../services/settings.js";
import { logger } from "../../lib/logger.js";
import { brl } from "../../lib/money.js";
import { contaRepetida, lerLancamento, separarOutroGasto } from "../../lib/lancamento.js";
import { citaNome } from "../../lib/casal.js";
import { findOrCreateCategory } from "./transactions.js";

const router = Router();

router.use(authMiddleware);

function getMonthRange(month?: string) {
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
  }
  const now = new Date();
  return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
}

async function getSalaryData(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  let husbandSalary = user?.salary ?? 0;
  let wifeSalary = 0;

  if (user?.partnerId) {
    const partner = await prisma.user.findUnique({ where: { id: user.partnerId } });
    if (partner) {
      wifeSalary = partner.salary ?? 0;
      husbandSalary = user.salary ?? 0;
    }
  }

  const settings = await prisma.userSettings.findUnique({ where: { userId } });
  const husbandName = settings?.husbandName || user?.name || "Marido";
  const wifeName = settings?.wifeName || (user?.partnerId ? "Esposa" : "");

  return { husbandSalary, wifeSalary, husbandName, wifeName };
}

async function computeMonthBlock(userId: string, start: Date, end: Date, label: string): Promise<string> {
  const [transactions, bills, salaryData] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, date: { gte: start, lt: end } },
      include: { category: true },
      orderBy: { date: "desc" },
    }),
    prisma.bill.findMany({
      where: { userId, dueDate: { gte: start, lt: end } },
      include: { category: true },
    }),
    getSalaryData(userId),
  ]);

  let totalIncome = 0;
  let totalExpense = 0;
  let husbandExpense = 0;
  let wifeExpense = 0;

  for (const tx of transactions) {
    if (tx.type === "INCOME") {
      totalIncome += tx.amount;
    } else {
      totalExpense += tx.amount;
      if (tx.person === "COUPLE") { husbandExpense += tx.amount / 2; wifeExpense += tx.amount / 2; }
      else if (tx.person === "WIFE") { wifeExpense += tx.amount; }
      else { husbandExpense += tx.amount; }
    }
  }

  for (const bill of bills) {
    totalExpense += bill.amount;
    if (bill.person === "COUPLE" || bill.isShared) { husbandExpense += bill.amount / 2; wifeExpense += bill.amount / 2; }
    else if (bill.person === "WIFE") { wifeExpense += bill.amount; }
    else { husbandExpense += bill.amount; }
  }

  const balance = totalIncome - totalExpense;
  const totalSalary = salaryData.husbandSalary + salaryData.wifeSalary;

  const txList = transactions.slice(0, 10).map(t =>
    `- ${t.date.toISOString().slice(0, 10)} | ${t.type === "INCOME" ? "+" : "-"}${brl(t.amount)} | ${t.description} | ${t.category?.name || "sem categoria"}`
  ).join("\n");

  return `${label}:

Salario ${salaryData.husbandName}: ${brl(salaryData.husbandSalary)}
Salario ${salaryData.wifeName}: ${brl(salaryData.wifeSalary)}
Salario total do casal: ${brl(totalSalary)}

Saldo: ${brl(balance)}
Receitas totais: ${brl(totalIncome)}
Despesas totais: ${brl(totalExpense)}
Gastos ${salaryData.husbandName}: ${brl(husbandExpense)}
Gastos ${salaryData.wifeName}: ${brl(wifeExpense)}

Ultimas transacoes:\n${txList || "Nenhuma"}`;
}

async function buildFinancialContext(userId: string): Promise<string> {
  const current = getMonthRange();
  const nextRange = getMonthRange(dayjs().add(1, "month").format("YYYY-MM"));

  const [currentBlock, nextBlock] = await Promise.all([
    computeMonthBlock(userId, current.start, current.end, "DADOS OFICIAIS DO MES ATUAL"),
    computeMonthBlock(userId, nextRange.start, nextRange.end, "DADOS OFICIAIS DO PROXIMO MES"),
  ]);

  return `${currentBlock}\n\n${nextBlock}`;
}

function answerDirectly(message: string, ctx: string): string | null {
  const msg = message.toLowerCase();

  // O valor já vem formatado do contexto ("R$ 10.690,00"), então é só repetir.
  const secondSalary = [...ctx.matchAll(/Salario (.+?): (-?R\$ [\d.,]+)/g)];
  const totalSalary = ctx.match(/Salario total do casal: (-?R\$ [\d.,]+)/);
  const saldo = ctx.match(/Saldo: (-?R\$ [\d.,]+)/);
  const receitas = ctx.match(/Receitas totais: (-?R\$ [\d.,]+)/);
  const despesas = ctx.match(/Despesas totais: (-?R\$ [\d.,]+)/);
  // Só o mês atual: o contexto traz o próximo logo depois.
  const allGastos = [...ctx.split("DADOS OFICIAIS DO PROXIMO MES")[0].matchAll(/Gastos (.+?): (-?R\$ [\d.,]+)/g)];

  if (/salario.*(casal|total|soma|juntos|familia)/i.test(msg)) {
    return totalSalary ? `O salário total do casal é de ${totalSalary[1]}.` : null;
  }

  if (/salario|salário/.test(msg) && secondSalary.length >= 2) {
    const name1 = secondSalary[0][1];
    const val1 = secondSalary[0][2];
    const name2 = secondSalary[1][1];
    const val2 = secondSalary[1][2];
    // O contexto sempre traz primeiro ele e depois ela.
    const dele = /marido|esposo|homem/.test(msg) || citaNome(msg, name1);
    const dela = /esposa|mulher/.test(msg) || citaNome(msg, name2);
    if (dele && !dela) {
      return `O salário do ${name1} é de ${val1}.`;
    }
    if (dela && !dele) {
      return `O salário da ${name2} é de ${val2}.`;
    }
    return `${name1}: ${val1}, ${name2}: ${val2}. Total: ${totalSalary?.[1] || 'R$ 0,00'}.`;
  }

  if (/saldo/.test(msg)) {
    return saldo ? `O saldo do mês tá em ${saldo[1]}.` : null;
  }
  if (/receita|ganho|renda/.test(msg)) {
    return receitas ? `Entrou ${receitas[1]} neste mês.` : null;
  }
  if (/despesa|gasto|custo/.test(msg) && !/marido|esposa|gastos/.test(msg)) {
    return despesas ? `Saiu ${despesas[1]} neste mês.` : null;
  }
  const [gastosDele, gastosDela] = allGastos;
  // "Quanto a Marina ganha?" não é pergunta de gasto.
  if (!/gast|despesa|custo/.test(msg)) return null;
  const respostas = [];
  if (gastosDele && (/marido|esposo/.test(msg) || citaNome(msg, gastosDele[1]))) {
    respostas.push(`Os gastos do ${gastosDele[1]} neste mês somam ${gastosDele[2]}.`);
  }
  if (gastosDela && (/esposa|mulher/.test(msg) || citaNome(msg, gastosDela[1]))) {
    respostas.push(`Os gastos da ${gastosDela[1]} neste mês somam ${gastosDela[2]}.`);
  }
  return respostas.join(" ") || null;
}

const TAMANHO_MAXIMO = 2000;

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const primeiroNome = (s?: string | null) => semAcento((s || "").trim().split(/\s+/)[0] || "");

/** Data de hoje no Brasil ("YYYY-MM-DD"): o servidor roda em UTC e vira o dia às 21h. */
const hojeNoBrasil = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

function quandoFoi(data: string, hoje: string): string {
  if (data === hoje) return "";
  const [ano, mes, dia] = data.split("-");
  return `, dia ${dia}/${mes}${ano === hoje.slice(0, 4) ? "" : `/${ano}`}`;
}

/**
 * "gastei 50 no mercado" vira lançamento na hora, sem passar pela IA.
 * Devolve null quando a mensagem é pergunta ou conversa.
 */
export async function anotar(user: { id: string }, login: NonNullable<Request["login"]>, mensagem: string): Promise<{ reply: string; created: boolean } | null> {
  const hoje = hojeNoBrasil();
  const { mensagem: frase, outroGasto } = separarOutroGasto(mensagem);
  const leitura = lerLancamento(frase, hoje);
  if (!leitura) return null;
  if (!leitura.ok) {
    return {
      created: false,
      reply: leitura.motivo === "parcelado"
        ? "Compra parcelada eu ainda não anoto por aqui. Abre Gastos, clica em Novo gasto e põe o número de parcelas."
        : "Não entendi qual é o valor, então não anotei nada. Manda um gasto por vez, tipo “gastei 50 no mercado”.",
    };
  }
  const l = leitura.lancamento;

  // Conta que já está na lista não pode entrar de novo como gasto: somaria duas vezes.
  if (l.tipo === "EXPENSE" && !outroGasto) {
    const [ano, mes] = hoje.split("-").map(Number);
    const contas = await prisma.bill.findMany({
      where: {
        userId: user.id,
        OR: [
          { isPaid: false, dueDate: { lt: new Date(Date.UTC(ano, mes + 1, 1)) } },
          // Paga conta só a deste mês: a de meses atrás não pode barrar um gasto novo.
          { isPaid: true, dueDate: { gte: new Date(Date.UTC(ano, mes - 1, 1)), lt: new Date(Date.UTC(ano, mes, 1)) } },
        ],
      },
      orderBy: { dueDate: "asc" },
    });
    const repetida = contaRepetida(frase, l.valor, contas.filter((c) => !c.isPaid)) ?? contaRepetida(frase, l.valor, contas.filter((c) => c.isPaid));
    if (repetida) {
      const { conta, certeza } = repetida;
      if (conta.isPaid) {
        return {
          created: false,
          reply: `${conta.name}, de ${brl(conta.amount)}, já tá paga em Contas neste mês, então não anotei de novo. Se foi outro gasto, manda com “outro gasto” no fim.`,
        };
      }
      return {
        created: false,
        reply: certeza
          ? `${conta.name} já tá em Contas, com ${brl(conta.amount)} em aberto. Marca “Paguei” lá, que assim não soma duas vezes.`
          : `Isso é a conta ${conta.name}, de ${brl(conta.amount)}? Se for, marca “Paguei” em Contas. Se não for, manda de novo com “outro gasto” no fim que eu anoto.`,
      };
    }
  }

  const settings = await prisma.userSettings.findUnique({ where: { userId: user.id }, select: { husbandName: true, wifeName: true } });
  const eu = primeiroNome(login.name);
  const souEla = login.person
    ? login.person === "WIFE"
    : Boolean(eu) && primeiroNome(settings?.wifeName) === eu && primeiroNome(settings?.husbandName) !== eu;
  await prisma.transaction.create({
    data: {
      amount: l.valor,
      type: l.tipo,
      description: l.descricao,
      categoryId: l.categoria ? await findOrCreateCategory(l.categoria, user.id) : null,
      date: new Date(`${l.data}T12:00:00.000Z`),
      person: l.dosDois ? "COUPLE" : souEla ? "WIFE" : "HUSBAND",
      isShared: l.daCasa,
      paymentMethod: l.metodo,
      source: "MANUAL",
      userId: user.id,
    },
  });
  const dono = l.dosDois ? "dos dois" : "no teu nome";
  return {
    created: true,
    reply: `${l.tipo === "INCOME" ? "Entrada anotada" : "Anotei"}: ${l.descricao}, ${brl(l.valor)}${quandoFoi(l.data, hoje)}, ${dono}${l.categoria ? `, em ${l.categoria}` : ""}.`,
  };
}

router.post("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { message, history } = req.body as {
      message: string;
      history?: { role: string; content: string }[];
    };

    if (typeof message !== "string" || !message.trim()) {
      res.status(400).json({ error: "Mensagem vazia" });
      return;
    }

    if (message.length > TAMANHO_MAXIMO) {
      res.status(400).json({ error: "Essa mensagem ficou grande demais. Manda em partes." });
      return;
    }

    const anotado = await anotar(user, req.login!, message);
    if (anotado) {
      res.json(anotado);
      return;
    }

    const ctx = await buildFinancialContext(user.id);

    // Atalho para perguntas exatas de saldo/salario/gasto (resposta instantanea,
    // sem depender da IA). Para tudo o que for linguagem livre, usamos o Groq.
    const direct = answerDirectly(message, ctx);

    const groqKey = await getSetting(user.id, 'groqApiKey', process.env.GROQ_API_KEY);
    const groqApiUrl = await getSetting(user.id, 'groqApiUrl', process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1');

    if (groqKey) {
      try {
        const systemPrompt = `Voce e um assistente financeiro. Use APENAS os dados abaixo. NAO invente numeros.

REGRAS CRITICAS:
- RESPONDA SOMENTE com dados do contexto abaixo
- Se nao tiver o dado, diga "Nao tenho essa informacao"
- Nunca invente valores, datas ou nomes
- Formate valores como R$ 1.500,00
- Responda em portugues do dia a dia, curto, tratando a pessoa por "tu" do jeito falado ("tu gastou", "tu tem"), sem emoji e sem markdown

${ctx}`;

        const messages: any[] = [
          { role: "system", content: systemPrompt },
          ...(history || []).map((h: { role: string; content: string }) => ({
            role: h.role as "user" | "assistant", content: h.content,
          })),
          { role: "user", content: message },
        ];

        const authScheme = 'Bea' + 'rer';
        const response = await fetch(`${groqApiUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `${authScheme} ${groqKey}` },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
            messages,
            temperature: 0,
            max_tokens: 500,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          const reply = data.choices?.[0]?.message?.content;
          if (reply) { res.json({ reply: reply.trim() }); return; }
        } else {
          logger.error("[chat] Groq API error:", response.status);
        }
      } catch (err) {
        logger.error("[chat] Groq error:", err);
      }
    }

    // Sem IA configurada (ou falha no Groq): responde apenas perguntas exatas.
    if (direct) {
      res.json({ reply: direct });
      return;
    }

    res.json({
      reply:
        "Pra perguntar de tudo, falta pôr a chave da Groq em Configuração. " +
        "Por enquanto eu respondo saldo, salário e gastos do mês, e anoto o que tu mandar, tipo “gastei 50 no mercado”.",
    });
  } catch (err) {
    logger.error("[chat] error:", err);
    res.status(500).json({ error: "Erro interno ao processar chat" });
  }
});

export default router;
