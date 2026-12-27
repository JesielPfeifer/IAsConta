import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma.js";

interface Usuario {
  id: string;
  email: string;
  name: string;
  salary: number | null;
  partnerId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      /**
       * Dono dos dados. Para quem aceitou o convite do casal é o usuário que
       * convidou, então `userId: req.user.id` já lê e grava nos dados dos dois.
       */
      user?: Usuario;
      /** Quem de fato fez login. Use para nome, senha, convite e afins. */
      login?: Usuario & { householdOwnerId: string | null; person: "HUSBAND" | "WIFE" | "COUPLE" | null };
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET as string;
if (!JWT_SECRET) throw new Error("JWT_SECRET env var is required");

/** Cookie httpOnly da sessão web. */
export const SESSION_COOKIE = "token";
/** Sessão de 30 minutos, deslizante: renova a cada requisição autenticada. */
export const SESSION_TTL = "30m";
export const SESSION_TTL_MS = 30 * 60 * 1000;

function sessionCookieOptions(req: Request) {
  const proto = (req.headers["x-forwarded-proto"] as string | undefined) || req.protocol;
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: proto === "https",
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

const USUARIO = { id: true, email: true, name: true, salary: true, partnerId: true } as const;

export async function authMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const bearer = header && header.startsWith("Bearer ") ? header.slice(7) : null;
  const cookieToken = readCookie(req, SESSION_COOKIE);
  const token = bearer || cookieToken;

  if (!token) {
    res.status(401).json({ error: "Token não fornecido" });
    return;
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET) as {
      id: string;
      email: string;
      name: string;
      salary: number | null;
      partnerId: string | null;
    };

    // Recarrega o estado ATUAL do usuário: o token não pode eternizar claims
    // antigos (ex.: quem acabou de separar as contas não pode seguir vendo as do outro).
    const fresh = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { ...USUARIO, householdOwnerId: true, person: true, householdOwner: { select: USUARIO } },
    });
    if (!fresh) {
      if (cookieToken && !bearer) clearSessionCookie(res);
      res.status(401).json({ error: "Sessão inválida" });
      return;
    }
    const { householdOwner, ...login } = fresh;
    req.login = login;
    req.user = householdOwner ?? login;

    // Sessão web (cookie httpOnly) é deslizante; Bearer (bots/scripts) não toca o cookie.
    if (!bearer) {
      const { id, email, name, salary, partnerId } = login;
      setSessionCookie(req, res, jwt.sign({ id, email, name, salary, partnerId }, JWT_SECRET, { expiresIn: SESSION_TTL }));
    }
    next();
  } catch {
    res.status(401).json({ error: "Token inválido ou expirado" });
  }
}
