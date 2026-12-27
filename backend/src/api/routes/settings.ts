import { logger } from '../../lib/logger.js';
import { Router, Request, Response } from "express";
import { prisma } from "../../lib/prisma.js";
import { clearSettingsCache } from "../services/settings.js";
import { authMiddleware } from "../middleware/auth.js";

const router = Router();

router.use(authMiddleware);

const SETTINGS_KEYS = [
  "groqApiKey",
  "wifeName",
  "husbandName",
  "whatsappGroupId",
  "evolutionApiKey",
  "evolutionApiUrl",
  "discordToken",
  "telegramToken",
  "geminiApiKey",
  "pluggyClientId",
] as const;

// The Pluggy secret is WRITE-only: the UI can save it, but it is never
// returned by GET/PUT responses (only a {key}Set presence flag).
const WRITE_KEYS = [...SETTINGS_KEYS, "pluggyClientSecret"] as const;

// Secrets are NEVER returned by the API — the frontend only needs to know
// whether one is set (it never reads the value back).
const SECRET_KEYS = ["pluggyClientSecret"] as const;

/** Removes secret values from a settings payload, replacing them with a
 *  `{key}Set` boolean flag so clients can tell whether one is configured. */
function sanitizeSettings(
  settings: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...settings };
  for (const key of SECRET_KEYS) {
    const value = out[key];
    delete out[key];
    out[`${key}Set`] = Boolean(value);
  }
  return out;
}

/** Quem entrou pelo convite mexe nos nomes e no grupo; as chaves são de quem criou a conta. */
const GUEST_KEYS = ["wifeName", "husbandName", "whatsappGroupId"] as const;

const ehConvidado = (req: Request) => Boolean(req.login?.householdOwnerId);

function paraQuemPediu(req: Request, settings: Record<string, unknown>): Record<string, unknown> {
  const out = sanitizeSettings(settings);
  if (!ehConvidado(req)) return out;
  for (const key of SETTINGS_KEYS) {
    if ((GUEST_KEYS as readonly string[]).includes(key)) continue;
    out[`${key}Set`] = Boolean(out[key]);
    out[key] = "";
  }
  return out;
}

router.get("/", async (req: Request, res: Response) => {
  try {
    const settings = await prisma.userSettings.findUnique({
      where: { userId: req.user!.id },
    });
    
    // Normalize: replace null with empty string for all string fields
    const normalized: Record<string, unknown> = { userId: req.user!.id };
    if (settings) {
      for (const [key, value] of Object.entries(settings)) {
        normalized[key] = value ?? '';
      }
    }
    
    res.json(paraQuemPediu(req, normalized));
  } catch (err) {
    logger.error("[settings] get error:", err);
    res.status(500).json({ error: "Erro ao buscar configuracoes" });
  }
});

router.put("/", async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const data: Record<string, string | null> = {};

    for (const key of ehConvidado(req) ? GUEST_KEYS : WRITE_KEYS) {
      if (typeof req.body[key] === "string") {
        data[key] = req.body[key] || null;
      }
    }

    const settings = await prisma.userSettings.upsert({
      where: { userId },
      update: data as any,
      create: { userId, ...(data as any) },
    });

    clearSettingsCache();

    // Never echo the secret back to the client
    res.json(paraQuemPediu(req, settings as unknown as Record<string, unknown>));
  } catch (err) {
    logger.error("[settings] put error:", err);
    res.status(500).json({ error: "Erro ao salvar configuracoes" });
  }
});

export default router;
