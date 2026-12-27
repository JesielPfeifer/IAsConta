import { Router, Request, Response } from "express";
import { z } from "zod";
import { PrismaClient } from "@prisma/client";
import { authMiddleware } from "../middleware/auth.js";
import { botAuthMiddleware } from "../middleware/botAuth.js";
import { donoDosDados } from "../../lib/casal.js";

const router = Router();
const prisma = new PrismaClient();

const createBillSchema = z.object({
  name: z.string().min(1),
  amount: z.number(),
  dueDate: z.string().datetime(),
  isRecurring: z.boolean().optional(),
  isShared: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  totalInstallments: z.number().int().min(1).optional(),
  currentInstallment: z.number().int().min(1).optional(),
  // Cartão da fatura prevista ("Fatura X — prevista MÊS"): permite o sync
  // remover a prevista quando a fatura oficial do mesmo mês chegar.
  paymentMethod: z.string().min(1).optional().nullable(),
});

const updateBillSchema = z.object({
  name: z.string().min(1).optional(),
  amount: z.number().optional(),
  dueDate: z.string().datetime().optional(),
  isRecurring: z.boolean().optional(),
  isShared: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  totalInstallments: z.number().int().min(1).optional(),
  currentInstallment: z.number().int().min(1).optional(),
});

router.use(authMiddleware);

router.get("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;

    const bills = await prisma.bill.findMany({
      where: { userId: user.id },
      include: { category: true },
      orderBy: { dueDate: "asc" },
    });

    res.json(bills);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const data = createBillSchema.parse(req.body);

    const bill = await prisma.bill.create({
      data: {
        name: data.name,
        amount: data.amount,
        dueDate: new Date(data.dueDate),
        isRecurring: data.isRecurring ?? false,
        isShared: data.isShared ?? false,
        isPaid: data.isPaid ?? false,
        paymentMethod: data.paymentMethod ?? null,
        userId: user.id,
      },
    });

    res.status(201).json(bill);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.put("/:id", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const data = updateBillSchema.parse(req.body);

    const existing = await prisma.bill.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      res.status(404).json({ error: "Conta não encontrada" });
      return;
    }

    const updateData: Record<string, unknown> = { ...data };
    if (data.dueDate) {
      updateData.dueDate = new Date(data.dueDate);
    }
    // Importada do Pluggy + editada pelo usuário → o sync não sobrescreve mais
    // esta fatura no re-sincronismo (preserva valor/vencimento/status).
    if (existing.source === "PLUGGY") {
      updateData.manuallyEdited = true;
    }

    const bill = await prisma.bill.update({
      where: { id: id as string },
      data: updateData as any,
    });

    res.json(bill);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

// POST /api/bills/recurring — projeta as próximas ocorrências de uma conta
// recorrente (ex.: financiamento do carro debitado dia 5) em "Contas a pagar".
// Body: { name, amount, dayOfMonth, monthsAhead, person?, categoryId?,
//         referenceMonthStart? ("YYYY-MM" — competência da 1ª parcela),
//         currentInstallment?, totalInstallments? }
// Idempotente: não duplica (name + dueDate iguais).
router.post("/recurring", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const b = req.body as {
      name?: string; amount?: number; dayOfMonth?: number;
      monthsAhead?: number; person?: string | null; categoryId?: string | null;
      referenceMonthStart?: string | null;
      currentInstallment?: number; totalInstallments?: number;
    };
    const name = String(b.name || "").trim();
    const amount = Number(b.amount);
    const day = Number(b.dayOfMonth);
    const monthsAhead = Math.min(Math.max(Number(b.monthsAhead) || 12, 1), 60);
    if (!name || !Number.isFinite(amount) || amount <= 0 || !(day >= 1 && day <= 31)) {
      res.status(400).json({ error: "name, amount (>0) e dayOfMonth (1..31) são obrigatórios" });
      return;
    }

    // Competência inicial: explícita ou mês seguinte ao corrente
    let ry: number, rm: number;
    if (b.referenceMonthStart && /^\d{4}-\d{2}$/.test(b.referenceMonthStart)) {
      [ry, rm] = b.referenceMonthStart.split("-").map(Number);
    } else {
      const now = new Date();
      const nxt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      ry = nxt.getUTCFullYear(); rm = nxt.getUTCMonth() + 1;
    }

    const createdIds: string[] = [];
    for (let k = 0; k < monthsAhead; k++) {
      const mIdx = (rm - 1) + k;
      const y = ry + Math.floor(mIdx / 12);
      const mo = (mIdx % 12) + 1;
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const d = Math.min(day, lastDay);
      const dueDate = new Date(Date.UTC(y, mo - 1, d, 12));

      const dup = await prisma.bill.findFirst({
        where: { userId: user.id, name, dueDate },
      });
      if (dup) continue;

      const curInst = (b.currentInstallment ?? 1) + k;
      const bill = await prisma.bill.create({
        data: {
          name,
          amount,
          dueDate,
          isRecurring: true,
          isPaid: false,
          person: (b.person as any) ?? null,
          categoryId: b.categoryId ?? null,
          userId: user.id,
          ...(b.totalInstallments && b.totalInstallments > 1
            ? { currentInstallment: curInst, totalInstallments: b.totalInstallments }
            : {}),
        },
      });
      createdIds.push(bill.id);
    }
    res.status(201).json({ ok: true, created: createdIds.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const existing = await prisma.bill.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      res.status(404).json({ error: "Conta não encontrada" });
      return;
    }

    await prisma.bill.delete({ where: { id: id as string } });

    res.json({ message: "Conta removida" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

const BOT_DEFAULT_EMAIL = process.env.BOT_DEFAULT_EMAIL || "";

const botBillSchema = z.object({
  description: z.string().min(1),
  amount: z.number().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  isShared: z.boolean().optional(),
  person: z.string().optional().nullable(),
  platform: z.string().optional(),
  rawMessage: z.string().optional(),
  senderInfo: z.any().optional(),
  totalInstallments: z.number().int().min(1).optional(),
  currentInstallment: z.number().int().min(1).optional(),
});

async function getBotUserId(req: Request): Promise<string> {
  if (req.body?.userId) {
    const linked = await prisma.whatsAppUser.findFirst({
      where: { userId: req.body.userId, isActive: true },
    });
    if (linked) return donoDosDados(linked.userId);
  }
  const wa = await prisma.whatsAppUser.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (wa) return donoDosDados(wa.userId);
  const first = await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  return first?.id || '';
}

const botRouter = Router();
botRouter.use(botAuthMiddleware);

botRouter.post("/", async (req: Request, res: Response) => {
  try {
    const data = botBillSchema.parse(req.body);

    const userId = await getBotUserId(req);
    if (!userId) {
      res.status(400).json({ error: "No user found. Link a WhatsApp number first." });
      return;
    }

    const dueDate = data.dueDate
      ? new Date(data.dueDate)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    let person: any = null;
    if (data.person) {
      const p = data.person.toUpperCase();
      if (p === "HUSBAND" || p === "WIFE" || p === "COUPLE") {
        person = p;
      }
    }

    let categoryId: string | null = null;
    if (data.category && data.category !== "outros") {
      const existing = await prisma.category.findFirst({
        where: { userId, name: { equals: data.category, mode: "insensitive" } },
      });
      if (existing) {
        categoryId = existing.id;
      } else {
        const created = await prisma.category.create({
          data: { name: data.category.charAt(0).toUpperCase() + data.category.slice(1), userId },
        });
        categoryId = created.id;
      }
    }

    const bill = await prisma.bill.create({
      data: {
        name: data.description,
        amount: data.amount ?? 0,
        dueDate,
        isRecurring: false,
        isShared: data.isShared ?? false,
        isPaid: false,
        person,
        categoryId,
        totalInstallments: data.totalInstallments ?? 1,
        currentInstallment: data.currentInstallment ?? 1,
        userId,
      },
    });

    res.status(201).json(bill);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

export { botRouter };
export default router;
