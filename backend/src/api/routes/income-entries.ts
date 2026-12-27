import { Router, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { authMiddleware } from "../middleware/auth.js";
import { botAuthMiddleware } from "../middleware/botAuth.js";

const router = Router();

const createIncomeSchema = z.object({
  name: z.string().min(1),
  amount: z.number(),
  dueDate: z.string().datetime(),
  isRecurring: z.boolean().optional(),
  isShared: z.boolean().optional(),
  isReceived: z.boolean().optional(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  totalInstallments: z.number().int().min(1).optional(),
  currentInstallment: z.number().int().min(1).optional(),
});

const updateIncomeSchema = z.object({
  name: z.string().min(1).optional(),
  amount: z.number().optional(),
  dueDate: z.string().datetime().optional(),
  isRecurring: z.boolean().optional(),
  isShared: z.boolean().optional(),
  isReceived: z.boolean().optional(),
  person: z.enum(["HUSBAND", "WIFE", "COUPLE"]).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  totalInstallments: z.number().int().min(1).optional(),
  currentInstallment: z.number().int().min(1).optional(),
});

router.use(authMiddleware);

router.get("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;

    const entries = await prisma.incomeEntry.findMany({
      where: { userId: user.id },
      include: { category: true },
      orderBy: { dueDate: "asc" },
    });

    res.json(entries);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

router.post("/", async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const data = createIncomeSchema.parse(req.body);

    const entry = await prisma.incomeEntry.create({
      data: {
        name: data.name,
        amount: data.amount,
        dueDate: new Date(data.dueDate),
        isRecurring: data.isRecurring ?? false,
        isShared: data.isShared ?? false,
        isReceived: data.isReceived ?? false,
        person: (data.person as any) ?? null,
        categoryId: data.categoryId ?? null,
        userId: user.id,
      },
    });

    res.status(201).json(entry);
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
    const data = updateIncomeSchema.parse(req.body);

    const existing = await prisma.incomeEntry.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      res.status(404).json({ error: "Receita não encontrada" });
      return;
    }

    const updateData: Record<string, unknown> = { ...data };
    if (data.dueDate) {
      updateData.dueDate = new Date(data.dueDate);
    }

    const entry = await prisma.incomeEntry.update({
      where: { id: id as string },
      data: updateData as any,
    });

    res.json(entry);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "Dados inválidos", details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

// POST /api/income-entries/recurring — projeta as próximas ocorrências de uma
// receita recorrente (ex.: salário, aluguel, mensalidade de cliente) em
// "Contas a receber".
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

      const dup = await prisma.incomeEntry.findFirst({
        where: { userId: user.id, name, dueDate },
      });
      if (dup) continue;

      const curInst = (b.currentInstallment ?? 1) + k;
      const entry = await prisma.incomeEntry.create({
        data: {
          name,
          amount,
          dueDate,
          isRecurring: true,
          isReceived: false,
          person: (b.person as any) ?? null,
          categoryId: b.categoryId ?? null,
          userId: user.id,
          ...(b.totalInstallments && b.totalInstallments > 1
            ? { currentInstallment: curInst, totalInstallments: b.totalInstallments }
            : {}),
        },
      });
      createdIds.push(entry.id);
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

    const existing = await prisma.incomeEntry.findFirst({
      where: { id: id as string, userId: user.id },
    });

    if (!existing) {
      res.status(404).json({ error: "Receita não encontrada" });
      return;
    }

    await prisma.incomeEntry.delete({ where: { id: id as string } });

    res.json({ message: "Receita removida" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno" });
  }
});

export default router;
