import dayjs from 'dayjs';
import { logger } from '../../lib/logger.js';
import { Router, Request, Response } from "express";
import { z } from "zod";
import { PrismaClient, Prisma } from "@prisma/client";
import { authMiddleware } from "../middleware/auth.js";
import { botAuthMiddleware } from "../middleware/botAuth.js";
import { donoDosDados } from "../../lib/casal.js";
import multer from "multer";

const router = Router();
const prisma = new PrismaClient();
const upload = multer({ storage: multer.memoryStorage() });

const createTransactionSchema = z.object({
  amount: z.number(),
  type: z.enum(["EXPENSE", "INCOME"]),
  description: z.string().min(1),
  categoryId: z.string().uuid().optional().nullable(),
  date: z.string().datetime(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  isShared: z.boolean().optional(),
  // NOTE: source is limited to manual/bot/import origins on purpose — PLUGGY
  // and the Pluggy-owned identity fields (externalId, billId, pluggyAccountId,
  // isCreditCard) are server-controlled: only the Pluggy sync service may set
  // them. A caller-controlled externalId would let a client hijack the
  // dedupe key and make sync skip the real imported transaction.
  source: z.enum(["MANUAL", "BOT", "NUBANK_CSV", "CAIXA_PDF"]).optional(),
  paymentMethod: z.string().optional().nullable(),
  totalInstallments: z.number().int().optional(),
  currentInstallment: z.number().int().optional(),
  installmentGroupId: z.string().optional(),
  isFixed: z.boolean().optional(),
  // "Contar em outro mês": mesma validação do PUT.
  referenceMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional(),
});

const updateTransactionSchema = z.object({
  // Decisão explícita do usuário: entrar ou não nos totais do dashboard.
  // null = volta para a regra automática.
  countsInTotals: z.boolean().nullable().optional(),
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  amount: z.number().optional(),
  type: z.enum(["EXPENSE", "INCOME"]).optional(),
  description: z.string().min(1).optional(),
  categoryId: z.string().uuid().optional().nullable(),
  date: z.string().datetime().optional(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  isShared: z.boolean().optional(),
  source: z.enum(["MANUAL", "BOT", "NUBANK_CSV", "CAIXA_PDF"]).optional(),
  paymentMethod: z.string().optional().nullable(),
  totalInstallments: z.number().int().optional(),
  currentInstallment: z.number().int().optional(),
  isFixed: z.boolean().optional(),
});

const botTransactionSchema = z.object({
  type: z.enum(["expense", "income", "EXPENSE", "INCOME"]),
  amount: z.number(),
  description: z.string().min(1).optional(),
  category: z.string().optional().nullable(),
  person: z.enum(["husband", "wife", "couple", "HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  isShared: z.boolean().optional(),
  dueDate: z.string().optional().nullable(),
  platform: z.string().optional(),
  rawMessage: z.string().optional(),
  senderInfo: z.any().optional(),
  userId: z.string().optional(),
  paymentMethod: z.string().optional().nullable(),
  totalInstallments: z.number().int().optional(),
  currentInstallment: z.number().int().optional(),
  installmentGroupId: z.string().optional(),
});

router.use(authMiddleware);


// GET /api/transactions/card-cycle?month=YYYY-MM — compras por cartão na fatura
// do mês informado. O mês da fatura vem direto do Pluggy (billForecastMonth em
// cada transação); transações antigas sem esse campo caem no mês-civil.
router.get("/card-cycle", async (req: Request, res: Response) => {
  const user = req.user!;
  const month = String(req.query.month || "");
  if (!/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: "month inválido" });
    return;
  }
  const [y, m] = month.split("-").map(Number);

  try {
    // Cartões de crédito: agrupa por paymentMethod (nome do cartão), unindo
    // contas sincronizadas (Pluggy) e lançamentos manuais. Assim cada cartão
    // aparece UMA vez na UI, independente de ter transações Pluggy, manuais ou
    // ambas.
    const pmRows = await prisma.transaction.findMany({
      where: { userId: user.id, isCreditCard: true, isHidden: false, isInternalTransfer: false },
      select: { pluggyAccountId: true, paymentMethod: true },
      distinct: ["paymentMethod"],
    });
    type Group = { paymentMethod: string };
    const groups: Group[] = pmRows
      .map((r) => ({ paymentMethod: r.paymentMethod || "Cartão" }))
      .filter((v, i, arr) => arr.findIndex((x) => x.paymentMethod === v.paymentMethod) === i);

    // Filtra pela FATURA informada pelo Pluggy (billForecastMonth = "YYYY-MM"),
    // igual ao card de cartão do Dashboard. Não há mais dia de fechamento
    // configurável pelo usuário: o Pluggy já retorna em qual mês a compra entra
    // na fatura. Fallback: compras manuais/legado sem billForecastMonth caem no
    // mês civil (date).
    const monthKey = month; // "YYYY-MM" vindo da query
    const [y0, m0] = month.split("-").map(Number);
    const startOfMonth = new Date(Date.UTC(y0, m0 - 1, 1, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(y0, m0, 1, 0, 0, 0));

    const result = [];

    for (const g of groups) {
      const pm = g.paymentMethod;
      const txs = await prisma.transaction.findMany({
        where: {
          userId: user.id,
          isCreditCard: true,
          isHidden: false,
          paymentMethod: pm,
          OR: [
            { billForecastMonth: monthKey },
            { billForecastMonth: null, date: { gte: startOfMonth, lt: endOfMonth } },
          ],
        },
        orderBy: { date: "desc" },
        include: { category: { select: { name: true } } },
      });

      const paymentMethod = pm || txs[0]?.paymentMethod || "Cartão";
      // Compra que o casal tirou da soma aparece na lista, mas não entra no total.
      const total = txs.reduce((s, t) => s + (countingInfo(t).isCounted ? Math.abs(t.amount) : 0), 0);
      result.push({
        id: paymentMethod,
        pluggyAccountId: txs[0]?.pluggyAccountId ?? null,
        paymentMethod,
        invoiceDay: null,
        // Mês da fatura informado pelo Pluggy (billForecastMonth = "YYYY-MM").
        // Substitui o ciclo de dia de fechamento (removido).
        invoiceMonth: month,
        start: null,
        end: null,
        total: Math.round(total * 100) / 100,
        count: txs.length,
        txs: txs.map((t) => ({
          id: t.id,
          date: t.date,
          description: t.description,
          amount: Math.abs(t.amount),
          paymentMethod: t.paymentMethod,
          categoryName: t.category?.name || null,
          person: t.person,
          type: t.type,
          countsInTotals: t.countsInTotals,
          ...countingInfo(t),
        })),
      });
    }

    result.sort((a, b) => (b.total || 0) - (a.total || 0));
    res.json(result);
  } catch (err) {
    logger.error("[transactions] card-cycle:", err);
    res.status(500).json({ error: "Erro interno" });
  }
});

/**
 * Explica se a transação entra ou não nos totais do dashboard — mesma regra do
 * isCountableTx, com o override do usuário e o motivo legível exibido na tela.
 */
function countingInfo(tx: {
  source?: string | null;
  isCreditCard?: boolean | null;
  countsInTotals?: boolean | null;
  isInternalTransfer?: boolean | null;
}): { isCounted: boolean; countingReason: string } {
  if (tx.countsInTotals === true) {
    return { isCounted: true, countingReason: "Validado por você" };
  }
  if (tx.countsInTotals === false) {
    return { isCounted: false, countingReason: "Desmarcado por você" };
  }
  if (tx.isInternalTransfer) {
    return { isCounted: false, countingReason: "Transferência entre contas" };
  }
  if (tx.source === "PLUGGY" && !tx.isCreditCard) {
    return { isCounted: false, countingReason: "Importado do banco (Pluggy)" };
  }
  if (tx.source === "BOT") {
    return { isCounted: true, countingReason: "Lançado pelo bot" };
  }
  return { isCounted: true, countingReason: "Lançamento manual" };
}

router.get("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { month, categoryId, person, type, source, isShared, paymentMethod, hidden } = req.query;

    const where: Record<string, unknown> = { userId: user.id };

    // ?hidden=true lista APENAS as ocultas (aba "Ocultas" da UI). Sem o
    // parâmetro (ou hidden=false), ocultas ficam de fora — exclusão do
    // usuário não pode ressuscitar na listagem normal nem nos totais.
    where.isHidden = hidden === "true";
    // Transferências entre contas próprias (Nubank ↔ Caixa) não são gastos
    // nem receitas — saem da listagem normal da aba Transações (o foco é a
    // fatura do cartão de crédito). A aba "Ocultas" continua mostrando as
    // transações ocultas pelo usuário; as internas são outro conceito.
    if (hidden !== "true") where.isInternalTransfer = false;

    if (month) {
      const startOfMonth = new Date(`${month}-01T00:00:00.000Z`);
      const endOfMonth = new Date(startOfMonth);
      endOfMonth.setUTCMonth(endOfMonth.getUTCMonth() + 1);
      delete where.date;
      // Compras de cartão seguem o mês da FATURA (billForecastMonth informado
      // pelo Pluggy), igual ao dashboard e ao card-cycle — ex.: compra de
      // 18/08 com fatura 2026-09 aparece na lista de setembro. Lançamentos
      // manuais/legado (sem billForecastMonth) ficam no mês civil da data.
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        {
          OR: [
            // Cartão: fatura informada pelo Pluggy
            { isCreditCard: true, billForecastMonth: month },
            // Débito/crédito em conta com competência explícita (ex.:
            // prestação de julho debitada em agosto) — vence o mês da data.
            { referenceMonth: month },
            // Demais lançamentos: mês civil da data
            {
              billForecastMonth: null,
              referenceMonth: null,
              date: { gte: startOfMonth, lt: endOfMonth },
            },
          ],
        },
      ];
    }

    if (categoryId) where.categoryId = categoryId as string;
    if (person) where.person = person as string;
    if (type) where.type = type as string;
    if (source) (where as any).source = Array.isArray(source) ? source[0] : source;
    if (paymentMethod) where.paymentMethod = paymentMethod as string;

    // REGRA (definida pelo usuário): a aba Transações foca em FATURAS DE CARTÃO
    // DE CRÉDITO. PIX enviado/recebido, TED e pagamentos em débito que vêm do
    // Pluggy (Open Finance) NÃO aparecem automaticamente — só entram se o
    // usuário criar a transação manualmente (source != PLUGGY). Assim o total
    // de despesas reflete apenas compras de cartão + lançamentos manuais.
    if (hidden !== "true") {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        {
          OR: [
            { source: { not: "PLUGGY" } },
            {
              AND: [
                { source: "PLUGGY" },
                {
                  OR: [
                    { isCreditCard: true },
                    { description: { contains: "pagamento de fatura", mode: "insensitive" } },
                    { description: { contains: "pagamento efetuado", mode: "insensitive" } },
                    { description: { contains: "pagamento cartao", mode: "insensitive" } },
                  ],
                },
              ],
            },
          ],
        },
      ];
    }
    if (isShared !== undefined) where.isShared = isShared === "true";

    const transactions = await prisma.transaction.findMany({
      where: where as any,
      include: { category: true },
      orderBy: { date: "desc" },
    });

    res.json(transactions.map((tx) => ({ ...tx, ...countingInfo(tx) })));
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});


// Liga/desliga a transação nos totais (chip "Nos totais" da tela): body
// { counts: true | false | null } — null volta para a regra automática.
router.post("/:id/counting", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const parsed = z.object({ counts: z.boolean().nullable() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Body inválido: informe counts (true, false ou null)." });
      return;
    }
    const body = parsed.data;

    const existing = await prisma.transaction.findFirst({
      where: { id: id as string, userId: user.id },
    });
    if (!existing) {
      res.status(404).json({ error: "Transação não encontrada" });
      return;
    }

    const updated = await prisma.transaction.update({
      where: { id: id as string },
      // Vale só para a linha escolhida: cada parcela é um lançamento próprio e
      // pode ter tratamento diferente nos totais.
      data: {
        countsInTotals: body.counts,
        // Decisão do usuário sobre linha importada = edição manual: o sync
        // não sobrescreve mais esta linha no re-sincronismo.
        ...(existing.source === "PLUGGY" ? { manuallyEdited: true } : {}),
      },
    });

    res.json({ ...updated, ...countingInfo(updated) });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});


// PIX/DOC recebidos via Pluggy que ainda NÃO viraram entrada manual. O frontend
// mostra um banner perguntando se o usuário quer adicionar como receita.
const PIX_RECEIVED_RE = /(?:pix recebido|doc recebido|transferencia recebida|recebimento ted|ted )/i;

router.get("/pix-received", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { month } = req.query;
    let start: Date;
    let end: Date;
    if (month && /^\d{4}-\d{2}$/.test(month as string)) {
      const [y, m] = (month as string).split("-").map(Number);
      start = new Date(y, m - 1, 1);
      end = new Date(y, m, 1);
    } else {
      const now = new Date();
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    }
    const rows = await prisma.transaction.findMany({
      where: {
        userId: user.id,
        type: "INCOME",
        source: "PLUGGY",
        isInternalTransfer: false,
        isHidden: false,
        // Convertidas para receita manual (ou editadas pelo usuário) não são
        // mais candidatas: o popup não pode oferecer de novo o mesmo PIX.
        manuallyEdited: false,
        date: { gte: start, lt: end },
      },
      orderBy: { date: "desc" },
    });
    const candidates = rows.filter((t) => PIX_RECEIVED_RE.test(t.description));
    res.json(candidates);
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

// Converte um PIX recebido do Pluggy em uma entrada manual (source=MANUAL),
// para que passe a contar como receita de fato.
router.post("/pix-received/:id/add", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    // Somente transações PLUGGY, de entrada, tipo PIX recebido e ainda não
    // convertidas podem virar receita manual — repetições não geram duplicatas.
    const tx = await prisma.transaction.findFirst({
      where: {
        id: req.params.id,
        userId: user.id,
        source: "PLUGGY",
        type: "INCOME",
        isHidden: false,
        isInternalTransfer: false,
        manuallyEdited: false,
      } as any,
    });
    if (!tx || !PIX_RECEIVED_RE.test(tx.description)) {
      // Idempotente: repetição (duplo clique, aba aberta em duas telas)
      // encontra a transação já convertida e responde 409 em vez de duplicar.
      const already = await prisma.transaction.findFirst({
        where: { id: req.params.id as string, userId: user.id },
        select: { id: true },
      });
      if (already) {
        res.status(409).json({ error: "PIX já adicionado como receita" });
        return;
      }
      res.status(404).json({ error: "Transação não encontrada" });
      return;
    }
    // Transação atômica: marca a original como convertida (manuallyEdited
    // preserva a linha no re-sync e a tira dos candidatos) e cria a receita
    // MANUAL no mesmo passo. O updateMany condicional garante que só UMA
    // requisição vence a corrida — a perdedora conta 0 e não cria nada.
    const created = await prisma.$transaction(async (txn) => {
      const marcado = await txn.transaction.updateMany({
        where: { id: tx.id, userId: user.id, manuallyEdited: false },
        data: { manuallyEdited: true },
      });
      if (marcado.count === 0) return null;
      return txn.transaction.create({
        data: {
          amount: tx.amount,
          type: "INCOME",
          description: tx.description,
          date: tx.date,
          source: "MANUAL",
          paymentMethod: tx.paymentMethod,
          person: tx.person,
          isShared: tx.isShared,
          categoryId: tx.categoryId,
          userId: user.id,
        },
      });
    });
    if (!created) {
      res.status(409).json({ error: "PIX já adicionado como receita" });
      return;
    }
    res.status(201).json(created);
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.get("/hidden", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    // Lista explícita das ocultas (mesma forma da listagem normal, mas
    // isHidden=true). A aba "Ocultas" usa esta rota para revisar/restaurar.
    const transactions = await prisma.transaction.findMany({
      where: { userId: user.id, isHidden: true },
      include: { category: true },
      orderBy: { hiddenAt: "desc" },
    });
    res.json(transactions);
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/hidden/:id/restore", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const existing = await prisma.transaction.findFirst({
      where: { id: id as string, userId: user.id, isHidden: true },
    });

    if (!existing) {
      res.status(404).json({ error: "Transação oculta não encontrada" });
      return;
    }

    // Restaurar = voltar à lista normal. Se a transação ainda existir no
    // Pluggy, o sync volta a atualizá-la normalmente (dedupe por externalId).
    await prisma.transaction.update({
      where: { id: existing.id },
      data: { isHidden: false, hiddenAt: null },
    });

    res.json({ message: "Transação restaurada" });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const data = createTransactionSchema.parse(req.body);

    const transaction = await prisma.transaction.create({
      data: {
        ...data,
        date: new Date(data.date),
        userId: user.id,
      },
      include: { category: true },
    });

    res.status(201).json(transaction);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.put("/:id", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const data = updateTransactionSchema.parse(req.body);

    const existing = await prisma.transaction.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      res.status(404).json({ error: "Transação não encontrada" });
      return;
    }

    const updateData: Record<string, unknown> = { ...data };
    if (data.referenceMonth !== undefined) {
      // Competência ("YYYY-MM") definida pelo usuário: mês a que a despesa se
      // refere quando o débito caiu em outro mês (ex.: prestação de julho
      // debitada em 05/08). null limpa (volta a competir pela data).
      updateData.referenceMonth = data.referenceMonth;
    }
    // Competência ("YYYY-MM") definida pelo usuário: mês a que a despesa se
    // refere quando o débito caiu em outro mês (ex.: prestação de julho
    // debitada em 05/08). Null limpa (volta a competir pela data).
    // Importada do Pluggy + editada pelo usuário → o sync não sobrescreve mais
    // esta linha no re-sincronismo (preserva correções de valor/data/etc.).
    if (existing.source === "PLUGGY") {
      updateData.manuallyEdited = true;
    }

    const transaction = await prisma.transaction.update({
      where: { id: id as string },
      data: updateData as any,
      include: { category: true },
    });

    // If this is part of an installment series, update siblings too
    if (existing.totalInstallments > 1) {
      // Use installmentGroupId if available, fallback to description+date matching
      const siblingWhere: Record<string, unknown> = {
        userId: user.id,
        totalInstallments: existing.totalInstallments,
        id: { not: id as string },
      };
      
      if (existing.installmentGroupId) {
        siblingWhere.installmentGroupId = existing.installmentGroupId;
      } else {
        // Legacy: match by description + date range, offset by currentInstallment
        const idx = (existing.currentInstallment ?? 1) - 1;
        const monthStart = new Date(existing.date.getFullYear(), existing.date.getMonth() - idx, 1);
        const monthEnd = new Date(existing.date.getFullYear(), existing.date.getMonth() + (existing.totalInstallments - idx), 1);
        siblingWhere.description = existing.description;
        siblingWhere.date = { gte: monthStart, lt: monthEnd };
      }
      
      // Propagate changed fields to all siblings
      const siblingData: Record<string, unknown> = {};
      if (data.description) siblingData.description = data.description;
      if (data.amount) siblingData.amount = data.amount;
      if (data.categoryId !== undefined) siblingData.categoryId = data.categoryId;
      if (data.person !== undefined) siblingData.person = data.person;
      if (data.paymentMethod !== undefined) siblingData.paymentMethod = data.paymentMethod;
      if (data.isShared !== undefined) siblingData.isShared = data.isShared;
      if (data.type) siblingData.type = data.type;
      
      if (Object.keys(siblingData).length > 0) {
        await prisma.transaction.updateMany({
          where: siblingWhere as any,
          data: siblingData as any,
        });
      }
    }

    res.json(transaction);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

/**
 * Escopo de "ocultar em grupo" para uma transação: quando ela pertence a uma
 * série de parcelas, TODAS as parcelas da série são ocultadas junto (mesma
 * semântica da exclusão física de parceladas). Caso contrário, apenas a linha.
 */
function buildHiddenScopeWhere(
  existing: {
    id?: string;
    installmentGroupId: string | null;
    totalInstallments: number;
    pluggyAccountId?: string | null;
    description?: string | null;
    amount?: number | null;
  },
  userId: string
): Record<string, unknown> {
  if (existing.installmentGroupId) {
    // A série real usa installmentGroupId (hash Pluggy); as PROJEÇÕES de
    // parcelas futuras criadas pelo sync usam identidade própria
    // ("desc-<conta>-<base64>", ver pluggy-sync.ts). Oculta as duas — sem
    // isso as projeções ficariam visíveis e entrariam na previsão depois de
    // o usuário ocultar a transação importada.
    const scope: Record<string, unknown> = {
      userId,
      source: "PLUGGY",
      OR: [{ installmentGroupId: existing.installmentGroupId }],
    };
    if (existing.pluggyAccountId && existing.amount != null) {
      const descKey = (existing.description || "")
        .replace(/\s+\d+\/\d+\s*$/, "")
        .trim()
        .toLowerCase();
      const amountCents = Math.round(existing.amount * 100);
      // Chave nova (descKey|amountCents) usada pelas projeções atuais do sync
      const groupPrefixNew = `desc-${existing.pluggyAccountId}-${Buffer.from(`${descKey}|${amountCents}`).toString("base64url")}`;
      // Chave antiga (só descKey) das projeções legadas, anteriores ao grupo por valor
      const groupPrefixOld = `desc-${existing.pluggyAccountId}-${Buffer.from(descKey).toString("base64url")}`;
      (scope.OR as Array<Record<string, unknown>>).push(
        { installmentGroupId: groupPrefixNew },
        { installmentGroupId: groupPrefixOld }
      );
    }
    return scope;
  }
  return { userId, id: existing.id };
}

router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const existing = await prisma.transaction.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      // Idempotente: se a transação já não existe, considera removida. Evita
      // 404 em exclusões em lote/parceladas, onde a exclusão em cascata de uma
      // parcela já removeu as irmãs selecionadas.
      res.json({ message: "Transação já removida" });
      return;
    }

    // Transações importadas do Pluggy (e projeções de parcelas geradas pelo
    // sync) NÃO são apagadas fisicamente: viram "ocultas" (soft-delete). O
    // externalId continua no banco, então o próximo sync encontra a linha e
    // PULA a reimportação — a exclusão do usuário sobrevive ao re-sincronismo.
    if (existing.source === "PLUGGY") {
      await prisma.transaction.updateMany({
        data: { isHidden: true, hiddenAt: new Date() },
        where: buildHiddenScopeWhere(existing, user.id),
      });
      res.json({ message: "Transação removida" });
      return;
    }

    // If part of installment series, delete siblings too
    if (existing.totalInstallments > 1) {
      if (existing.installmentGroupId) {
        await prisma.transaction.deleteMany({
          where: { userId: user.id, installmentGroupId: existing.installmentGroupId },
        });
      } else {
        const idx = (existing.currentInstallment ?? 1) - 1;
        const monthStart = new Date(existing.date.getFullYear(), existing.date.getMonth() - idx, 1);
        const monthEnd = new Date(
          existing.date.getFullYear(),
          existing.date.getMonth() + (existing.totalInstallments - idx),
          1
        );
        await prisma.transaction.deleteMany({
          where: {
            userId: user.id,
            totalInstallments: existing.totalInstallments,
            description: existing.description,
            date: { gte: monthStart, lt: monthEnd },
          },
        });
      }
    } else {
      await prisma.transaction.delete({ where: { id: id as string } });
    }

    res.json({ message: "Transação removida" });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/import", upload.single("file"), async (req: Request, res: Response) => {
  try {
    const _user = req.user!;
    const file = req.file;

    if (!file) {
      res.status(400).json({ error: "Arquivo não enviado" });
      return;
    }

    res.json({ message: "Arquivo recebido, processamento pendente", received: true, filename: file.originalname });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

function normalizeString(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export async function findOrCreateCategory(
  name: string,
  userId: string
): Promise<string> {
  const original = name.trim();
  const normalized = normalizeString(name);

  const allCategories = await prisma.category.findMany({
    where: { userId },
  });

  const existing = allCategories.find(
    (c) => normalizeString(c.name) === normalized
  );
  if (existing) return existing.id;

  const created = await prisma.category.create({
    data: {
      name: original.charAt(0).toUpperCase() + original.slice(1).toLowerCase(),
      userId,
    },
  });
  return created.id;
}

const BOT_DEFAULT_EMAIL = process.env.BOT_DEFAULT_EMAIL || "";

const botRouter = Router();
botRouter.use(botAuthMiddleware);

async function getBotUserId(req: Request): Promise<string> {
  // Verify userId from body against active WhatsAppUser
  if (req.body?.userId) {
    const linked = await prisma.whatsAppUser.findFirst({
      where: { userId: req.body.userId, isActive: true },
    });
    if (linked) return donoDosDados(linked.userId);
  }
  
  // Find first user with linked WhatsApp (deterministic ordering)
  const wa = await prisma.whatsAppUser.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (wa) return donoDosDados(wa.userId);
  
  // Fallback: first user
  const first = await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  return first?.id || '';
}

botRouter.post("/", async (req: Request, res: Response) => {
  try {
    const data = botTransactionSchema.parse(req.body);

    const userId = await getBotUserId(req);
    if (!userId) {
      res.status(400).json({ error: "No user found. Link a WhatsApp number first." });
      return;
    }

    const type = data.type.toUpperCase() as "EXPENSE" | "INCOME";

    let categoryId: string | null = null;
    if (data.category && data.category !== "outros") {
      try {
        categoryId = await findOrCreateCategory(data.category, userId);
      } catch {
        categoryId = null;
      }
    }

    let person: Prisma.TransactionCreateInput["person"] = null;
    if (data.person) {
      const p = data.person.toUpperCase();
      if (p === "HUSBAND" || p === "WIFE" || p === "COUPLE") {
        person = p as "HUSBAND" | "WIFE" | "COUPLE";
      }
    }
    if (data.isShared && !person) {
      person = "COUPLE";
    }

    const date = data.dueDate
      ? new Date(data.dueDate)
      : new Date();

    const transaction = await prisma.transaction.create({
      data: {
        amount: data.amount,
        type: type === "EXPENSE" ? "EXPENSE" : "INCOME",
        description: data.description || data.rawMessage || "Sem descrição",
        categoryId,
        date,
        person,
        isShared: data.isShared ?? false,
        userId,
        source: "BOT",
        paymentMethod: data.paymentMethod || null,
        totalInstallments: data.totalInstallments || 1,
        currentInstallment: data.currentInstallment || 1,
        installmentGroupId: data.installmentGroupId || null,
      },
      include: { category: true },
    });

    res.status(201).json(transaction);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

// Bot-authenticated PUT for updating transactions (isFixed, parcelas e competência)
botRouter.put("/:id", async (req: Request, res: Response) => {
  try {
    const userId = await getBotUserId(req);
    if (!userId) {
      res.status(400).json({ error: "No user found" });
      return;
    }

    const { id } = req.params;
    const existing = await prisma.transaction.findFirst({
      where: { id: id as string, userId },
    });
    if (!existing) {
      res.status(404).json({ error: "Transação não encontrada" });
      return;
    }

    const updateData: Record<string, unknown> = {};
    if (req.body.isFixed !== undefined) updateData.isFixed = req.body.isFixed;
    if (req.body.totalInstallments !== undefined) updateData.totalInstallments = req.body.totalInstallments;
    if (req.body.currentInstallment !== undefined) updateData.currentInstallment = req.body.currentInstallment;
    if (req.body.installmentGroupId !== undefined) updateData.installmentGroupId = req.body.installmentGroupId;
    // Competência ("YYYY-MM" ou null): o fluxo do bot pergunta ao usuário se a
    // conta é do mês atual ou do mês que vem e grava a resposta aqui.
    if (req.body.referenceMonth !== undefined) {
      const rm = req.body.referenceMonth;
      if (rm === null || (typeof rm === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(rm))) {
        updateData.referenceMonth = rm;
      } else {
        res.status(400).json({ error: 'referenceMonth inválido (use "YYYY-MM" ou null)' });
        return;
      }
    }

    const transaction = await prisma.transaction.update({
      where: { id: id as string },
      data: updateData as any,
    });

    res.json(transaction);
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

export { botRouter };

// Revisão de salário: TED de salário veio com valor diferente da Rendas Fixas.
// action=update → atualiza a FixedIncome de salário do mês vigente e limpa a flag.
// action=dismiss → apenas limpa a flag (mantém a renda fixa atual).
router.post("/:id/salary-review", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const body = req.body as { action?: string; amount?: number };
    const action = body.action;
    const amount = body.amount;
    if (!action || !["update", "dismiss"].includes(action)) {
      res.status(400).json({ error: "action inválida" });
      return;
    }
    const tx = await prisma.transaction.findFirst({
      where: { id: req.params.id, userId: user.id, salaryReviewPending: true } as any,
    });
    if (!tx) {
      res.status(404).json({ error: "Transação de revisão não encontrada" });
      return;
    }
    if (action === "update") {
      const valor = Math.abs(amount ?? tx.amount);
      // A revisão aponta para a ÚNICA FixedIncome que gerou a divergência
      // (gravada pelo sync em salaryFixedIncomeId). Fallback para linhas
      // antigas: renda salarial ativa mais próxima do valor recebido. Nunca
      // atualiza todas as rendas com nome de salário — com um salário por
      // cônjuge, isso sobrescreveria a renda da outra pessoa.
      const alvo =
        tx.salaryFixedIncomeId != null
          ? await prisma.fixedIncome.findFirst({
              where: { id: tx.salaryFixedIncomeId, userId: user.id },
            })
          : null;
      const candidatas = alvo
        ? [alvo]
        : await prisma.fixedIncome.findMany({
            where: {
              userId: user.id,
              active: true,
              OR: [
                { name: { contains: "salario", mode: "insensitive" } },
                { name: { contains: "salário", mode: "insensitive" } },
              ],
            },
          });
      if (candidatas.length > 0) {
        const escolhida = candidatas.reduce((melhor, f) =>
          Math.abs(f.amount - valor) < Math.abs(melhor.amount - valor) ? f : melhor
        );
        await prisma.fixedIncome.update({
          where: { id: escolhida.id },
          data: { amount: valor },
        });
      }
    }
    await prisma.transaction.update({
      where: { id: tx.id },
      data: { salaryReviewPending: false },
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


export default router;
