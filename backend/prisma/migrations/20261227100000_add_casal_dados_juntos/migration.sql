-- Dois logins, os mesmos dados. Quem aceita o convite passa a usar os dados
-- de quem convidou ("householdOwnerId"); as linhas próprias ficam intactas e
-- voltam a aparecer se o casal se separar no app. Só colunas novas e nulas:
-- nenhum usuário existente muda de comportamento.
ALTER TABLE "User"
  ADD COLUMN "householdOwnerId" TEXT,
  ADD COLUMN "person" "Person",
  ADD COLUMN "inviteCodeHash" TEXT,
  ADD COLUMN "inviteExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_householdOwnerId_key" ON "User"("householdOwnerId");
CREATE UNIQUE INDEX "User_inviteCodeHash_key" ON "User"("inviteCodeHash");

ALTER TABLE "User" ADD CONSTRAINT "User_householdOwnerId_fkey"
  FOREIGN KEY ("householdOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
