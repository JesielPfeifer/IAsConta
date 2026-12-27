-- Recados entre os dois na tela Conversa. Tabela nova, nada existente muda.
CREATE TABLE "Recado" (
  "id" TEXT NOT NULL,
  "donoId" TEXT NOT NULL,
  "autorId" TEXT NOT NULL,
  "texto" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Recado_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Recado_donoId_createdAt_idx" ON "Recado"("donoId", "createdAt");

ALTER TABLE "Recado" ADD CONSTRAINT "Recado_donoId_fkey"
  FOREIGN KEY ("donoId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Recado" ADD CONSTRAINT "Recado_autorId_fkey"
  FOREIGN KEY ("autorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
