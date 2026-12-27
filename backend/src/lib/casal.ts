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

/**
 * De que lado fica quem é dono dos dados. A mesma regra da tela (lib/pessoas.tsx):
 * o que já foi anotado foi anotado assim, então o convidado ocupa sempre o outro
 * lado e ninguém herda o gasto do outro.
 */
export function ladoDoDono(dono: { name: string; settings?: { husbandName: string | null; wifeName: string | null } | null }): "HUSBAND" | "WIFE" {
  const igual = (a: string, b: string) => Boolean(a && b) && a.localeCompare(b, "pt-BR", { sensitivity: "base" }) === 0;
  const eu = primeiroNome(dono.name);
  return igual(primeiroNome(dono.settings?.wifeName), eu) && !igual(primeiroNome(dono.settings?.husbandName), eu) ? "WIFE" : "HUSBAND";
}

export const primeiroNome = (nome?: string | null) => (nome || "").trim().split(/\s+/)[0] || "";

const palavras = (s: string): string[] => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || [];

/** true quando o texto fala da pessoa pelo primeiro nome, com ou sem acento. */
export function citaNome(texto: string, nome?: string | null): boolean {
  const [alvo] = palavras(primeiroNome(nome));
  return Boolean(alvo && alvo.length > 1 && palavras(texto).includes(alvo));
}
