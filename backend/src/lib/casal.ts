import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";

/**
 * Dois logins, os mesmos dados.
 *
 * Toda linha do banco pertence a um `userId`. Quem aceita o convite guarda em
 * `householdOwnerId` o usuário dono dos dados, e daí em diante lê e grava no
 * nome dele. Ninguém troca linha de dono: separar é só limpar o campo.
 */
export const CONVITE_DIAS = 7;

/** Usuário dono dos dados que `userId` enxerga (ele mesmo, se não estiver em um casal). */
export async function donoDosDados(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { householdOwnerId: true } });
  return u?.householdOwnerId ?? userId;
}

export const hashDoConvite = (codigo: string) => createHash("sha256").update(codigo).digest("hex");

/** O código só existe no link; no banco fica o hash. */
export function novoConvite() {
  const codigo = randomBytes(24).toString("base64url");
  return { codigo, hash: hashDoConvite(codigo), expiraEm: new Date(Date.now() + CONVITE_DIAS * 86_400_000) };
}

export const primeiroNome = (nome?: string | null) => (nome || "").trim().split(/\s+/)[0] || "";
