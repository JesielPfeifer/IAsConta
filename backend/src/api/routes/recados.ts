import { Router, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import { authMiddleware } from "../middleware/auth.js";
import { anotar } from "./chat.js";

/** Recados entre os dois. Ficam só no banco: nenhum texto daqui vai para a IA. */
const router = Router();
router.use(authMiddleware);

const recadoSchema = z.object({ texto: z.string().trim().min(1).max(1000) });
const MAXIMO = 300;

type Linha = { id: string; texto: string; createdAt: Date; autorId: string };
const paraTela = (req: Request) => ({ autorId, ...r }: Linha) => ({ ...r, meu: autorId === req.login!.id });

/** O outro login do casal, se houver. */
async function parDe(loginId: string): Promise<string | null> {
  const eu = await prisma.user.findUnique({
    where: { id: loginId },
    select: { householdOwnerId: true, householdGuest: { select: { id: true } } },
  });
  return eu?.householdOwnerId ?? eu?.householdGuest?.id ?? null;
}

const CAMPOS = { id: true, texto: true, createdAt: true, autorId: true } as const;

router.get("/", async (req: Request, res: Response) => {
  try {
    const eu = req.login!.id;
    const par = await parDe(eu);
    if (!par) {
      res.json([]);
      return;
    }
    // Só o que foi escrito entre estes dois: um par novo não lê a conversa do anterior.
    const recados = await prisma.recado.findMany({
      where: { OR: [{ autorId: eu, paraId: par }, { autorId: par, paraId: eu }] },
      orderBy: { createdAt: "desc" },
      take: MAXIMO,
      select: CAMPOS,
    });
    res.json(recados.reverse().map(paraTela(req)));
  } catch (err) {
    logger.error("[recados] get:", err);
    res.status(500).json({ error: "Erro interno" });
  }
});

/** "gastei 50 no mercado" vira lançamento; qualquer outra coisa vai para a outra pessoa. */
router.post("/", async (req: Request, res: Response) => {
  try {
    const { texto } = recadoSchema.parse(req.body);
    const par = await parDe(req.login!.id);
    if (!par) {
      res.status(409).json({ error: "Pra mandar recado, chama a outra pessoa em Configuração." });
      return;
    }
    const anotado = await anotar(req.user!, req.login!, texto);
    if (anotado?.created) {
      res.status(201).json(anotado);
      return;
    }
    const recado = await prisma.recado.create({
      data: { autorId: req.login!.id, paraId: par, texto },
      select: CAMPOS,
    });
    // Parecia gasto e não deu pra anotar: o recado vai igual, e quem escreveu fica sabendo.
    res.status(201).json({ created: false, recado: paraTela(req)(recado), reply: anotado?.reply });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: "O recado precisa ter de 1 a 1000 letras." });
      return;
    }
    logger.error("[recados] post:", err);
    res.status(500).json({ error: "Erro interno" });
  }
});

/** Só quem escreveu apaga. */
router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const { count } = await prisma.recado.deleteMany({
      where: { id: req.params.id as string, autorId: req.login!.id },
    });
    if (count === 0) {
      res.status(404).json({ error: "Recado não encontrado" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    logger.error("[recados] delete:", err);
    res.status(500).json({ error: "Erro interno" });
  }
});

export default router;
