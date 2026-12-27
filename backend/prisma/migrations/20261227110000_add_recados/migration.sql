-- Recados entre os dois na tela Conversa. Tabela nova, nada existente muda.
CREATE TABLE "Recado" (
  "id" TEXT NOT NULL,
  "autorId" TEXT NOT NULL,
  "paraId" TEXT NOT NULL,
  "texto" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Recado_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Recado_autorId_paraId_createdAt_idx" ON "Recado"("autorId", "paraId", "createdAt");

ALTER TABLE "Recado" ADD CONSTRAINT "Recado_paraId_fkey"
  FOREIGN KEY ("paraId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Recado" ADD CONSTRAINT "Recado_autorId_fkey"
  FOREIGN KEY ("autorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
