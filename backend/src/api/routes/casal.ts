import { Router, Request, Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import { hashDoConvite, novoConvite, primeiroNome } from "../../lib/casal.js";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimitMiddleware } from "../middleware/security.js";

const router = Router();

const codigoSchema = z.object({ codigo: z.string().min(20).max(100) });
const aceitarSchema = codigoSchema.extend({ person: z.enum(["HUSBAND", "WIFE"]) });

class Recusa extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function responderErro(res: Response, err: unknown) {
  if (err instanceof Recusa) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof z.ZodError) {
    res.status(400).json({ error: "Dados inválidos" });
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    // Dois aceites ao mesmo tempo: o índice único deixa passar só um.
    res.status(409).json({ error: "Esse convite já foi usado." });
  } else {
    logger.error("[casal] erro:", err);
    res.status(500).json({ error: "Erro interno" });
  }
}

const CONVITE_INVALIDO = "Esse convite não vale mais. Pede um link novo.";

async function buscarConvite(codigo: string) {
  const dono = await prisma.user.findUnique({
    where: { inviteCodeHash: hashDoConvite(codigo) },
    select: {
      id: true, name: true, inviteExpiresAt: true, householdOwnerId: true,
      householdGuest: { select: { id: true } },
      settings: { select: { husbandName: true, wifeName: true } },
    },
  });
  if (!dono || !dono.inviteExpiresAt || dono.inviteExpiresAt <= new Date() || dono.householdOwnerId || dono.householdGuest) {
    throw new Recusa(404, CONVITE_INVALIDO);
  }
  return dono;
}

// Quem recebeu o link ainda não entrou: responde só o primeiro nome de quem convidou.
router.post("/convite/ver", rateLimitMiddleware, async (req: Request, res: Response) => {
  try {
    const { codigo } = codigoSchema.parse(req.body);
    const dono = await buscarConvite(codigo);
    res.json({
      de: primeiroNome(dono.name),
      ele: primeiroNome(dono.settings?.husbandName),
      ela: primeiroNome(dono.settings?.wifeName),
    });
  } catch (err) {
    responderErro(res, err);
  }
});

router.use(authMiddleware);

router.get("/", async (req: Request, res: Response) => {
  try {
    const eu = await prisma.user.findUniqueOrThrow({
      where: { id: req.login!.id },
      select: {
        inviteExpiresAt: true,
        householdOwner: { select: { name: true, email: true } },
        householdGuest: { select: { name: true, email: true } },
      },
    });
    const outro = eu.householdOwner ?? eu.householdGuest;
    res.json({
      papel: eu.householdOwner ? "convidado" : eu.householdGuest ? "dono" : "sozinho",
      outro,
      conviteAte: !outro && eu.inviteExpiresAt && eu.inviteExpiresAt > new Date() ? eu.inviteExpiresAt : null,
    });
  } catch (err) {
    responderErro(res, err);
  }
});

/** Cria o link. Um convite novo derruba o anterior. */
router.post("/convite", async (req: Request, res: Response) => {
  try {
    const eu = await prisma.user.findUniqueOrThrow({
      where: { id: req.login!.id },
      select: { id: true, householdOwnerId: true, householdGuest: { select: { id: true } } },
    });
    if (eu.householdOwnerId || eu.householdGuest) throw new Recusa(409, "Vocês dois já tão ligados.");
    const { codigo, hash, expiraEm } = novoConvite();
    await prisma.user.update({ where: { id: eu.id }, data: { inviteCodeHash: hash, inviteExpiresAt: expiraEm } });
    res.status(201).json({ codigo, expiraEm });
  } catch (err) {
    responderErro(res, err);
  }
});

router.delete("/convite", async (req: Request, res: Response) => {
  try {
    await prisma.user.update({ where: { id: req.login!.id }, data: { inviteCodeHash: null, inviteExpiresAt: null } });
    res.json({ ok: true });
  } catch (err) {
    responderErro(res, err);
  }
});

router.post("/convite/aceitar", async (req: Request, res: Response) => {
  try {
    const { codigo, person } = aceitarSchema.parse(req.body);
    const login = req.login!;
    const dono = await buscarConvite(codigo);
    if (dono.id === login.id) throw new Recusa(400, "Esse link é pra outra pessoa abrir, com o login dela.");

    await prisma.$transaction(async (tx) => {
      const eu = await tx.user.findUniqueOrThrow({
        where: { id: login.id },
        select: { householdOwnerId: true, householdGuest: { select: { id: true } } },
      });
      if (eu.householdOwnerId || eu.householdGuest) throw new Recusa(409, "Tu já divide as contas com alguém. Separa antes de aceitar outro convite.");

      // Consome o convite: se outro aceite chegou antes, nenhuma linha casa.
      const usado = await tx.user.updateMany({
        where: { id: dono.id, inviteCodeHash: hashDoConvite(codigo), inviteExpiresAt: { gt: new Date() }, householdOwnerId: null },
        data: { inviteCodeHash: null, inviteExpiresAt: null, person: person === "WIFE" ? "HUSBAND" : "WIFE" },
      });
      if (usado.count !== 1) throw new Recusa(404, CONVITE_INVALIDO);
      await tx.user.update({
        where: { id: login.id },
        data: { householdOwnerId: dono.id, person, inviteCodeHash: null, inviteExpiresAt: null },
      });

      // Preenche só os nomes que faltavam em Configuração.
      const nomes = {
        husbandName: dono.settings?.husbandName || primeiroNome(person === "HUSBAND" ? login.name : dono.name),
        wifeName: dono.settings?.wifeName || primeiroNome(person === "WIFE" ? login.name : dono.name),
      };
      await tx.userSettings.upsert({ where: { userId: dono.id }, update: nomes, create: { userId: dono.id, ...nomes } });
    });
    res.json({ ok: true });
  } catch (err) {
    responderErro(res, err);
  }
});

/** Cada um volta a ver só os próprios dados. Nada é apagado. */
router.delete("/", async (req: Request, res: Response) => {
  try {
    const id = req.login!.id;
    const { count } = await prisma.user.updateMany({
      where: { OR: [{ id, householdOwnerId: { not: null } }, { householdOwnerId: id }] },
      data: { householdOwnerId: null },
    });
    if (count === 0) throw new Recusa(409, "Tu não tá dividindo as contas com ninguém.");
    res.json({ ok: true });
  } catch (err) {
    responderErro(res, err);
  }
});

export default router;
