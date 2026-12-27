import { logger } from '../../lib/logger.js';
/**
 * Pluggy sync engine: pulls accounts, transactions and credit card faturas
 * from Pluggy into the IAsConta data model.
 *
 * Mapping rules (validated against the current app behavior):
 *  - Bank account DEBIT  -> Transaction EXPENSE
 *  - Bank account CREDIT -> Transaction INCOME
 *  - Credit card purchase -> Transaction EXPENSE with isCreditCard=true,
 *    paymentMethod = bank name, and installments mapped from creditCardMetadata.
 *    amount stores the TOTAL purchase value (app convention: monthly parcel =
 *    amount / totalInstallments).
 *  - Credit card bill (fatura) -> Bill row (source PLUGGY, externalId = bill id),
 *    isPaid=true when the bill's payments cover its totalAmount.
 *  - Credit card transactions linked to a bill get billId set -> the dashboard
 *    summary excludes them (the Bill row counts the expense once). Transactions
 *    with no bill yet (PENDING, open bill) count as regular expenses.
 *  - Dedupe by externalId (Pluggy transaction/bill id).
 */
import { prisma } from "../../lib/prisma.js";
import { autoCategorize } from "../../parsers/categories.js";
import {
  createPluggyClient,
  resolveCredentials,
  isCreditCardAccount,
  isBankAccount,
  installmentGroupKey,
  pluggyCategoryToLocal,
  type PluggyCredentials,
  type PluggyAccount,
  type PluggyTransaction,
  type PluggyBill,
} from "./pluggy.js";


/** Resolves the Pluggy credentials for a user (own settings -> global env). */
export async function resolveCredentialsForUser(
  userId: string
): Promise<PluggyCredentials | null> {
  const settings = await prisma.userSettings.findUnique({ where: { userId } });
  const userCreds =
    settings?.pluggyClientId && settings?.pluggyClientSecret
      ? { clientId: settings.pluggyClientId, clientSecret: settings.pluggyClientSecret }
      : null;
  return resolveCredentials(userCreds);
}

export interface SyncResult {
  itemId: string;
  status: string;
  accounts: number;
  transactionsCreated: number;
  transactionsUpdated: number;
  // Transações que o Pluggy ainda reporta mas que o usuário EXCLUIU na UI
  // (soft-delete isHidden=true): puladas na reimportação para respeitar a
  // exclusão. Logadas e retornadas no resultado do sync.
  skippedHidden: number;
  billsCreated: number;
  billsUpdated: number;
  errors: string[];
}

/** Bank aliases seen in Meu Pluggy account names → clean display name. */
const BANK_ALIASES: Array<[RegExp, string]> = [
  [/NU\s*PAGAMENTOS|NUBANK|NU\b/i, "NUBANK"],
  [/CAIXA\s*ECONOMICA|CAIXA\b/i, "CAIXA"],
  [/BANCO\s*DO\s*BRASIL|\bBB\b/i, "BANCO DO BRASIL"],
  [/ITAU/i, "ITAU"],
  [/BRADESCO/i, "BRADESCO"],
  [/SANTANDER/i, "SANTANDER"],
  [/INTER\b|BANCO\s*INTER/i, "INTER"],
  [/SICREDI/i, "SICREDI"],
  [/SICOOB/i, "SICOOB"],
  [/MERCADO\s*PAGO|MERCADOPAGO/i, "MERCADO PAGO"],
  [/PAGSEGURO|PAGBANK/i, "PAGBANK"],
  [/C6\s*BANK|C6\b/i, "C6"],
  [/NEON/i, "NEON"],
  [/SOFISA/i, "SOFISA"],
  [/ORIGINAL/i, "ORIGINAL"],
  [/BANCO\s*PAN|\bPAN\b/i, "PAN"],
  [/BANRISUL/i, "BANRISUL"],
  [/BRADESCO/i, "BRADESCO"],
];

function bankNameFromAccountName(raw: string): string | null {
  if (!raw) return null;
  for (const [re, name] of BANK_ALIASES) {
    if (re.test(raw)) return name;
  }
  return null;
}

/**
 * Resolve the real bank behind a Pluggy item. For MeuPluggy (Open Finance
 * proxy) items the connector name is just "MeuPluggy" — the actual institution
 * is in connector.institutionUrl (e.g. "caixa.gov.br" → "Caixa"). Falls back
 * to BANK_ALIASES against the connector name itself.
 */
function getBankName(
  connector?: { name?: string | null; institutionUrl?: string | null } | null,
  accounts?: Array<{ name?: string | null }>
): string | null {
  const url = connector?.institutionUrl || "";
  const host = url.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  // Match by domain so "banco.caixa.gov.br" and "www.caixa.gov.br" both hit.
  for (const [pattern, label] of [
    ["caixa", "Caixa"],
    ["nubank", "Nubank"],
    ["bb.com.br", "Banco do Brasil"],
    ["bancodobrasil", "Banco do Brasil"],
    ["itau", "Itaú"],
    ["bradesco", "Bradesco"],
    ["santander", "Santander"],
    ["inter", "Inter"],
    ["c6bank", "C6 Bank"],
    ["banrisul", "Banrisul"],
    ["sicoob", "Sicoob"],
    ["sicredi", "Sicredi"],
    ["pan", "PAN"],
    ["original", "Original"],
    ["btg", "BTG Pactual"],
    ["will", "Will Bank"],
    ["picpay", "PicPay"],
    ["mercadopago|mercadolivre", "Mercado Pago"],
    ["neon|pagmenos", "Neon"],
    ["next|meubanco", "Next"],
  ] as Array<[string, string]>) {
    if (new RegExp(pattern, "i").test(host)) return label;
  }
  // No institutionUrl (or unrecognized host — MeuPluggy's own connector URL
  // points at meu.pluggy.ai, not the bank): derive from the item's account
  // names ("CAIXA VISA INFINITE CREDITO" → CAIXA), then the connector name.
  const fromAccounts = accounts
    ?.map((a) => bankNameFromAccountName(a.name || ""))
    .find((n) => !!n);
  return (
    fromAccounts ||
    bankNameFromAccountName(connector?.name || "")
  );
}

/**
 * Shifts a "YYYY-MM" month key by deltaMonths. Returns the key untouched when
 * it's absent/malformed or the delta is zero.
 */
export function shiftMonthKey(
  monthKey: string | null | undefined,
  deltaMonths: number
): string | null {
  if (!monthKey) return null;
  const m = /^(\d{4})-(\d{2})/.exec(monthKey);
  if (!m || deltaMonths === 0) return monthKey;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const shifted = new Date(Date.UTC(y, mo - 1 + deltaMonths, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Dia de fechamento por cartão.
 *
 * O Pluggy não expõe o fechamento (`creditData.balanceCloseDate` vem nulo nos
 * dois cartões) e `balanceDueDate` é o VENCIMENTO — usar o vencimento como
 * fechamento joga compras do meio do mês na fatura errada. Enquanto o banco
 * não publica o fechamento via Open Finance, o dia fica mapeado aqui:
 *   CAIXA  → fecha dia 14 (vence dia 25)
 *   NUBANK → fecha dia 19 (vence dia 26)
 * Fallback: 19.
 */
const CARD_CLOSING_DAY: Record<string, number> = {
  CAIXA: 14,
  NUBANK: 19,
};

export function cardClosingDay(
  cardName: string | null | undefined,
  creditData?: { balanceCloseDate?: string | null } | null
): number {
  if (creditData?.balanceCloseDate) {
    const d = new Date(creditData.balanceCloseDate);
    if (!Number.isNaN(d.getTime())) return d.getUTCDate();
  }
  const key = (cardName || "").toUpperCase().trim();
  for (const name of Object.keys(CARD_CLOSING_DAY)) {
    if (key.includes(name)) return CARD_CLOSING_DAY[name];
  }
  return 19;
}

/**
 * Deriva o mês da fatura quando o Pluggy NÃO envia `billForecastDate`.
 *
 * Regra do ciclo: compra ANTES do dia de fechamento cai na fatura que fecha
 * no mês; no dia do fechamento ou depois, na do mês seguinte. Sem isso a compra fica com
 * `billForecastMonth` nulo, não entra em nenhuma previsão de fatura e o total
 * do mês no dashboard não fecha com a fatura do banco.
 */
export function inferBillForecastMonth(
  dateISO: string | null | undefined,
  closingDay: number
): string | null {
  if (!dateISO) return null;
  const d = new Date(dateISO);
  if (Number.isNaN(d.getTime())) return null;
  const close = closingDay >= 1 && closingDay <= 31 ? closingDay : 19;
  const base =
    d.getUTCDate() >= close
      ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
      : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Detects the constant offset between Pluggy's per-transaction
 * billForecastDate tag and the REAL invoice month of one card account.
 *
 * Some institutions (e.g. CAIXA via MeuPluggy) tag purchases with the month
 * BEFORE the invoice that actually charges them: a purchase made 16/07–14/08
 * that appears on the invoice due 25/08 arrives tagged "2026-07" instead of
 * "2026-08". Installment rows carry creditCardMetadata.billId, which points at
 * the Pluggy bill (= our local Bill.externalId) — comparing that bill's due
 * date month against the transaction's tag yields the offset directly.
 *
 * Returns the most frequent non-negative difference (0 = tags are already the
 * real invoice month). Ties resolve conservatively to the smaller offset so an
 * ambiguous bank keeps today's behavior instead of being shifted on a guess.
 */
async function detectForecastOffset(
  transactions: Array<{
    creditCardMetadata?: {
      billId?: string | null;
      billForecastDate?: string | null;
    } | null;
  }>,
  localBillDueByExternalId: Map<string, Date>
): Promise<number> {
  const diffCounts = new Map<number, number>();
  for (const tx of transactions) {
    const meta = tx.creditCardMetadata;
    if (!meta?.billId || !meta.billForecastDate) continue;
    const dueDate = localBillDueByExternalId.get(meta.billId);
    if (!dueDate) continue;
    const tagY = Number(meta.billForecastDate.slice(0, 4));
    const tagM = Number(meta.billForecastDate.slice(5, 7));
    const diff = (dueDate.getUTCFullYear() - tagY) * 12 + (dueDate.getUTCMonth() + 1 - tagM);
    if (diff <= 0) continue; // negative/zero diffs are never a shift candidate
    diffCounts.set(diff, (diffCounts.get(diff) || 0) + 1);
  }
  if (diffCounts.size === 0) return 0;
  return [...diffCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/**
 * Normalize a name for comparison: lowercase, no accents, no punctuation.
 */
function normName(s: string | null | undefined): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Resolve which person owns a Pluggy account based on the Open Finance
 * holder name (account.owner). Compares against the couple's names — no
 * hardcoded names. Returns "HUSBAND" | "WIFE" | null.
 */
function resolveOwnerPerson(
  accountOwner: string | null | undefined,
  user: { name: string },
  spouse: { name: string } | null | undefined
): "HUSBAND" | "WIFE" | null {
  const owner = normName(accountOwner);
  if (!owner) return null;
  if (normName(user.name) && owner.includes(normName(user.name))) return "HUSBAND";
  if (spouse?.name && owner.includes(normName(spouse.name))) return "WIFE";
  return null;
}

/** Resolve the amount to store, in the account's currency (BRL).
 * Pluggy reports a foreign-currency purchase as `amount` in `currencyCode`
 * (e.g. USD) and `amountInAccountCurrency` as the value already converted to
 * the account currency. Prefer the converted value so a $10.41 USD purchase is
 * stored as ~R$ 55,38 instead of R$ 10,41. Falls back to `amount` when the
 * converted field is absent. */
function resolveAmount(tx: PluggyTransaction): number {
  if (typeof tx.amountInAccountCurrency === "number" && !Number.isNaN(tx.amountInAccountCurrency)) {
    return Math.abs(tx.amountInAccountCurrency);
  }
  return Math.abs(tx.amount);
}

function normalizePaymentMethod(account: PluggyAccount, connectorName?: string | null): string {
  // Meu Pluggy proxy: account.name carries the REAL bank name (e.g. "CAIXA",
  // "CAIXA VISA INFINITE CREDITO", "NUBANK"). Strip card product suffixes so
  // all purchases of the same bank share one payment method (e.g. "CAIXA").
  if (connectorName && connectorName.toLowerCase().includes("meupluggy")) {
    const raw = account.name || "";

    // 1) Known bank alias (handles "Nu Pagamentos S.A. - Instituição de
    //    Pagamento" → NUBANK, "platinum" → NUBANK via account-level fallback
    //    is done by the caller; here aliases win for the raw name).
    const alias = bankNameFromAccountName(raw);
    if (alias) return alias.replace(/\s+/g, "_");

    const cleaned = raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/\b(VISA|MASTERCARD|MASTER|ELO|HIPERCARD|AMEX|AMERICAN\s*EXPRESS|CREDITO|CREDIT|CARD|INTERNACIONAL|INTERNATIONAL|INFINITE|INFINITY|BLACK|PLATINUM|GOLD|SIGNATURE|CLASSIC|UNICLASS|PERSONALITE|PERSONALIZED|NACIONAL\s*INTERNACIONAL|NACIONAL|ESTILO|OURO|STANDARD|BASIC|BASICO)\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const name = cleaned.replace(/\s+/g, "_");
    // Sobrou só o prefixo do produto ("CARTAO_EMPRESARIAL"): continua genérico
    // — devolve CARTAO para o chamador resolver o banco (itemBankName) em vez
    // de exibir o rótulo cru no título da fatura.
    if (name && !name.startsWith("CARTAO")) return name;
    return "CARTAO";
  }
  if (connectorName) {
    const cleaned = connectorName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(banco|bank|sa|s\/a|ltda|instituto|instituicao|pluggy|do|da|de)\b/gi, "")
      .trim()
      .replace(/\s+/g, "_");
    const name = cleaned.toUpperCase();
    if (name) return name;
    // Fallback: use the full connector name normalized (e.g. "PLUGGY_BANK")
    const full = connectorName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/\s+/g, "_");
    if (full) return full;
  }
  return "CARTAO";
}

/** Payment method of a credit-card account: normalizePaymentMethod() with the
 * item's bank as fallback when the card account name is generic — the exact
 * same rule used by the transaction import, so Bills can match the official
 * fatura to the projected one. */
function cardPaymentMethod(
  account: PluggyAccount,
  connectorName?: string | null,
  itemBankName?: string | null
): string {
  let paymentMethod = normalizePaymentMethod(account, connectorName);
  if (paymentMethod === "CARTAO" && itemBankName) {
    paymentMethod = itemBankName.replace(/\s+/g, "_");
  }
  return paymentMethod;
}

/** True when a bank-account transaction looks like a payment (boleto, PIX,
 * transfer, invoice settlement...). Generic — the amount check against the
 * user's faturas happens separately, so no bank/name is hardcoded. */
function isCreditCardBillPayment(description: string): boolean {
  const d = description
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    /\b(pag|pgto|pagto|pagamento|pix|transfer|boleto|fatura|invoice)\b/.test(d) ||
    /(fatura|invoice).*(cartao|card|credito|visa|master|elo)/.test(d) ||
    /(cartao|card).*(fatura|invoice)/.test(d)
  );
}

/**
 * Bank-account transaction that pays a credit card fatura ("PAGTO.BOLETO",
 * "Pagamento efetuado|CARTOES...", "Pagamento de fatura"...). Detected by a
 * generic payment keyword + the amount matching ONE of the user's faturas
 * whose due date is within 15 days of the payment. The due-date window
 * prevents an unrelated PIX/boleto with the same amount as some fatura from
 * being wrongly excluded, and a unique amount match prevents one payment from
 * being attributed to the wrong fatura when several faturas share a value.
 * Without a local Bill row (card not connected), nothing matches — the
 * payment is imported normally instead of disappearing from the ledger.
 */
async function isCreditCardBillPaymentByAmount(
  tx: PluggyTransaction,
  bills: Array<{ amount: number; dueDate: Date }>,
  opts: { allowCredit?: boolean } = {}
): Promise<boolean> {
  // On bank accounts a fatura payment is a DEBIT (money out). On the credit
  // card account the same payment arrives as CREDIT (the card is credited
  // when the fatura is paid) — allowCredit covers that case. An INCOME row
  // on a bank account ("PIX RECEBIDO") is never a bill payment.
  if (tx.type !== "DEBIT" && !(opts.allowCredit && tx.type === "CREDIT")) {
    return false;
  }
  if (!isCreditCardBillPayment(tx.description)) return false;
  const amount = Math.abs(tx.amount);
  const paymentDate = new Date(tx.date);
  // Matches a fatura value within R$ 0,01 (payment = fatura exact value) and
  // paid near its due date (boleto/fatura payments settle around the due day).
  const candidates = bills.filter((b) => Math.abs(b.amount - amount) < 0.01);
  if (candidates.length !== 1) return false;
  const dueDiffDays =
    Math.abs(candidates[0].dueDate.getTime() - paymentDate.getTime()) / 86400000;
  return dueDiffDays <= 15;
}

/**
 * Credit card "previous invoice balance" marker row (feeTypeAdditionalInfo
 * "SALDO INICIAL", description like "TOTAL DA FATURA ANTERIOR"). Not a
 * purchase — importing it would inflate the month totals.
 */
function isInvoiceBalanceMarker(tx: PluggyTransaction): boolean {
  const meta = tx.creditCardMetadata || {};
  if (typeof meta.feeTypeAdditionalInfo === "string" &&
      meta.feeTypeAdditionalInfo.toUpperCase().includes("SALDO INICIAL")) {
    return true;
  }
  const d = (tx.description || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return d.includes("total da fatura");
}

function getOrCreateCategoryName(
  pluggyCategory: string | null | undefined,
  description: string
): string | null {
  // 1) Try the app's local keyword categorizer (PT-BR categories)
  const local = autoCategorize(description);
  if (local) return local;
  // 2) Try mapping the Pluggy category (EN names) to local categories
  const mapped = pluggyCategoryToLocal(pluggyCategory);
  if (mapped) return mapped;
  return null;
}

export async function syncItem(itemId: string, userId: string): Promise<SyncResult> {
  const result: SyncResult = {
    itemId,
    status: "UNKNOWN",
    accounts: 0,
    transactionsCreated: 0,
    transactionsUpdated: 0,
    skippedHidden: 0,
    billsCreated: 0,
    billsUpdated: 0,
    errors: [],
  };

  const connection = await prisma.bankConnection.findFirst({
    where: { itemId, userId },
  });

  if (!connection) {
    throw new Error(`Conexão Pluggy não encontrada para item ${itemId}`);
  }

  const creds = await resolveCredentialsForUser(userId);
  if (!creds) {
    const err = "Pluggy não configurado para este usuário";
    result.errors.push(err);
    await prisma.bankConnection.update({
      where: { id: connection.id },
      data: { status: "ERROR", errorMessage: err, lastSyncAt: new Date() },
    });
    return result;
  }
  const client = createPluggyClient(creds);

  // Couple names — used to link transactions to the account owner
  // (HUSBAND/WIFE) based on the Open Finance holder name (account.owner).
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { spouse: { select: { name: true } } },
  });
  const spouse = user?.spouse || null;

  // 1. Item status from Pluggy
  let pluggyItem;
  try {
    pluggyItem = await client.getItem(itemId);
    result.status = pluggyItem.status;
  } catch (err) {
    result.errors.push(`Falha ao buscar item: ${(err as Error).message}`);
    await prisma.bankConnection.update({
      where: { id: connection.id },
      data: { status: "ERROR", errorMessage: (err as Error).message, lastSyncAt: new Date() },
    });
    return result;
  }

  if (pluggyItem.status !== "UPDATED" && pluggyItem.status !== "PARTIAL_SUCCESS") {
    const errMsg = pluggyItem.error?.message || pluggyItem.statusDetail || pluggyItem.status;
    result.errors.push(`Item não sincronizado: ${errMsg}`);
    await prisma.bankConnection.update({
      where: { id: connection.id },
      data: {
        status: pluggyItem.status,
        errorMessage: errMsg,
        lastSyncAt: new Date(),
        // Accounts aren't fetched yet on this path — resolve from connector.
        bankLabel: getBankName(pluggyItem.connector) || connection.bankLabel,
      },
    });
    return result;
  }

  // 2. Accounts
  const accounts = await client.listAccounts(itemId);
  result.accounts = accounts.length;

  // 2.0 Snapshot diário do saldo das contas bancárias: o dashboard usa para
  // medir o saldo de abertura/fechamento do mês e quanto do saldo acumulado
  // foi usado nas contas (o Pluggy entrega o saldo por conta, não por
  // transação).
  {
    const now = new Date();
    const balanceDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    for (const account of accounts) {
      if (!isBankAccount(account)) continue;
      if (typeof account.balance !== "number") continue;
      try {
        await prisma.accountBalance.upsert({
          where: {
            pluggyAccountId_date: {
              pluggyAccountId: account.id,
              date: balanceDate,
            },
          },
          create: {
            userId,
            pluggyAccountId: account.id,
            balance: account.balance,
            date: balanceDate,
          },
          update: { balance: account.balance },
        });
      } catch (err) {
        result.errors.push(`Saldo conta ${account.id}: ${(err as Error).message}`);
      }
    }
  }

  // Persist the item->account association: the DELETE cleanup uses it to
  // remove ONLY the rows of this item (a userId-wide lookup would wipe
  // every connection's data when one connection is removed).
  await prisma.bankConnection.update({
    where: { id: connection.id },
    data: { accountIds: accounts.map((a) => a.id) },
  });

  // Bank of the item: from the first BANK account with a recognizable name
  // (e.g. "Nu Pagamentos S.A." → NUBANK). Used as fallback for credit cards
  // whose account.name is generic ("platinum", "gold"...).
  const itemBankName =
    accounts
      .map((a) => bankNameFromAccountName(a.name || ""))
      .find((n) => !!n) || null;

  // 2.1 Bill pre-pass: upsert ALL credit-card faturas BEFORE processing any
  // account. Bank-account payment matching (isCreditCardBillPaymentByAmount)
  // reads the user's local bills — if a BANK account is processed first and
  // the card bills don't exist yet, a real fatura payment would be imported
  // and double-counted until a later sync removes it.
  for (const account of accounts) {
    if (!isCreditCardAccount(account)) continue;
    try {
      const bills = await client.listBills(account.id);
      for (const bill of bills) {
        await upsertBill(bill, account, userId, result, pluggyItem.connector?.name, itemBankName);
      }
    } catch (err) {
      result.errors.push(
        `Fatura pré-pass conta ${account.id}: ${(err as Error).message}`
      );
    }
  }

  for (const account of accounts) {
    try {
      // Owner of this account (from Open Finance holder name) — links the
      // account's transactions to the husband/wife directly.
      const ownerPerson = user ? resolveOwnerPerson(account.owner, user, spouse) : null;
      if (isBankAccount(account)) {
        await syncBankAccount(client, account, userId, result, pluggyItem.connector?.name, ownerPerson);
      } else if (isCreditCardAccount(account)) {
        await syncCreditCard(client, account, userId, result, pluggyItem.connector?.name, itemBankName, ownerPerson);
      }
      // Other account types (investment, loan) are ignored for now
    } catch (err) {
      result.errors.push(`Conta ${account.id} (${account.subtype}): ${(err as Error).message}`);
    }
  }

  await prisma.bankConnection.update({
    where: { id: connection.id },
    data: {
      // Partial failures must not mark the connection as fully healthy:
      // keep the error detail visible in the UI until a clean sync.
      status:
        result.errors.length > 0 ? "PARTIAL_SUCCESS" : pluggyItem.status,
      errorMessage:
        result.errors.length > 0 ? result.errors.join("; ") : null,
      lastSyncAt: new Date(),
      connectorName: pluggyItem.connector?.name || connection.connectorName,
      bankLabel:
        getBankName(pluggyItem.connector, accounts) || connection.bankLabel,
    },
  });

  return result;
}

// ---------------------------------------------------------------
// Bank accounts (checking/savings) -> plain transactions
// ---------------------------------------------------------------

/**
 * Detecta se uma transação recém-sincronizada é transferência interna
 * (mesmo usuário, entre contas próprias) olhando o banco por um par
 * exato (mesmo valor ±3 dias, type oposto, conta Pluggy diferente, ambas
 * "transfer-like"). Marca isInternalTransfer=true para não inflar totais.
 */
const TRANSFER_HINT_RE =
  /(?:pix|transfer|ted|doc|envio|recebimento|deb\s*pix|entre contas|chave)/i;

export async function detectInternalTransfer(
  userId: string,
  accountId: string,
  type: string,
  amount: number,
  date: Date,
  description: string
): Promise<boolean> {
  if (!TRANSFER_HINT_RE.test(description)) return false;
  const candidates = await prisma.transaction.findMany({
    where: internalTransferPairWhere(userId, accountId, type, amount, date) as any,
    select: { description: true },
  });
  // A perna oposta também precisa ser "transfer-like": casar só pelo VALOR
  // (ex.: uma compra no cartão de valor igual dias depois) não é
  // transferência interna — marcar ocultaria uma compra real das listas.
  return candidates.some((c) => TRANSFER_HINT_RE.test(c.description || ""));
}


/**
 * Detecta se uma transação é uma TED de salário cujo valor NÃO bate com a
 * Rendas Fixas (salário) configurada pelo usuário. Retorna o id da ÚNICA
 * FixedIncome que gerou a divergência (ou null quando):
 *  - a descrição não indica recebimento de salário/TED
 *  - não há FixedIncome de salário ativa
 *  - alguma das rendas salariais bate EXATAMENTE com o valor recebido
 * Quando nenhuma bate, escolhe a renda MAIS PRÓXIMA do valor — é ela que a
 * revisão (salary-review) vai atualizar, sem tocar nas demais (o casal pode
 * ter um salário por pessoa).
 */
const SALARY_RE = /(?:salario|salário|ted salario|recebimento ted|folha|pagamento de salario)/i;

export async function detectSalaryMismatch(
  userId: string,
  amount: number,
  description: string
): Promise<string | null> {
  if (!SALARY_RE.test(description)) return null;
  const fixed = await prisma.fixedIncome.findMany({
    where: {
      userId,
      active: true,
      OR: [
        { name: { contains: "salario", mode: "insensitive" } },
        { name: { contains: "salário", mode: "insensitive" } },
      ],
    },
  });
  if (fixed.length === 0) return null;
  // Se UMA das rendas corresponde ao valor recebido, não há divergência (o
  // some() antigo marcava revisão até quando o outro salário do casal batia).
  const exata = fixed.find((f) => Math.abs(f.amount - amount) < 0.01);
  if (exata) return null;
  const maisProxima = fixed.reduce((melhor, f) =>
    Math.abs(f.amount - amount) < Math.abs(melhor.amount - amount) ? f : melhor
  );
  return maisProxima.id;
}

/** Candidata a perna OPOSTA de uma transferência interna: mesmo valor ±3 dias,
 * tipo oposto, conta Pluggy diferente e origem do sync. Usada para detectar
 * o par e para (re)classificar a perna oposta quando ela já está no banco. */
function internalTransferPairWhere(
  userId: string,
  accountId: string,
  type: string,
  amount: number,
  date: Date
): Record<string, unknown> {
  const days = 3;
  const since = new Date(date.getTime() - days * 86400000);
  const until = new Date(date.getTime() + days * 86400000);
  return {
    userId,
    type: type === "EXPENSE" ? "INCOME" : "EXPENSE",
    pluggyAccountId: { not: accountId },
    amount: { equals: amount },
    date: { gte: since, lte: until },
    source: "PLUGGY",
    isHidden: false,
  };
}

/** Nomes do titular + parceiro(a) (o "casal"): transferências com esses
 * nomes são movimentações internas da casa — não contam como receita de
 * quem recebe nem despesa de quem envia. */
async function getHouseholdNames(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, partnerId: true, householdGuest: { select: { name: true } } },
  });
  const names: string[] = [];
  if (user?.name) names.push(user.name);
  if (user?.householdGuest?.name) names.push(user.householdGuest.name);
  if (user?.partnerId) {
    const partner = await prisma.user.findUnique({
      where: { id: user.partnerId },
      select: { name: true },
    });
    if (partner?.name) names.push(partner.name);
  }
  return names;
}

function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** true quando a descrição (transfer-like) menciona o nome do titular ou do
 * parceiro(a) — ex.: "Transferência Recebida|NOME DO TITULAR". */
function descriptionMentionsHousehold(description: string, names: string[]): boolean {
  if (!TRANSFER_HINT_RE.test(description)) return false;
  const d = normalizeName(description);
  return names.some((n) => {
    const norm = normalizeName(n);
    if (!norm) return false;
    if (d.includes(norm)) return true;
    const tokens = norm.split(" ").filter((t) => t.length >= 4);
    if (tokens.length === 0) return false;
    return tokens.every((t) => d.includes(t));
  });
}

async function syncBankAccount(
  client: ReturnType<typeof createPluggyClient>,
  account: PluggyAccount,
  userId: string,
  result: SyncResult,
  connectorName?: string,
  ownerPerson?: "HUSBAND" | "WIFE" | null
): Promise<void> {
  const transactions = await client.listTransactions(account.id);
  const paymentMethod = normalizePaymentMethod(account, connectorName);

  // Faturas do usuário — usadas para detectar pagamento de fatura via boleto
  // (PAGTO.BOLETO com valor igual ao da fatura) e não duplicar o gasto.
  const userBills = await prisma.bill.findMany({
    where: { userId, source: "PLUGGY" },
    select: { amount: true, dueDate: true },
  });

  const householdNames = await getHouseholdNames(userId);

  for (const tx of transactions) {
    // PENDING purchases (open credit-card cycle / unconfirmed debit) are
    // imported too — dedupe by externalId prevents duplicates once POSTED.

    // Invoice-balance marker ("TOTAL DA FATURA ANTERIOR") — not a real
    // transaction; importing it would inflate month totals.
    if (isInvoiceBalanceMarker(tx)) continue;

    // Skip credit card bill payments: the fatura is already represented as a
    // Bill row (source PLUGGY) and counts the expense once. Importing the
    // payment here too would double-count it. Legacy rows imported before
    // this filter existed are deleted.
    if (await isCreditCardBillPaymentByAmount(tx, userBills)) {
      const legacy = await prisma.transaction.findUnique({
        where: { userId_externalId: { userId, externalId: tx.id } },
      });
      if (legacy) {
        await prisma.transaction.delete({ where: { id: legacy.id } });
        logger.info(`[pluggy-sync] removido pagamento de fatura legado: ${tx.description} (${tx.id})`);
      }
      continue;
    }

    const existing = await prisma.transaction.findUnique({
      where: { userId_externalId: { userId, externalId: tx.id } },
    });

    const type: "EXPENSE" | "INCOME" = tx.type === "DEBIT" ? "EXPENSE" : "INCOME";
    const categoryName = getOrCreateCategoryName(tx.category, tx.description);
    const categoryId = categoryName
      ? await findOrCreateCategory(categoryName, userId)
      : null;

    const amount = resolveAmount(tx);
    const transferDate = new Date(tx.date);
    const isInternalTransfer =
      descriptionMentionsHousehold(tx.description, householdNames) ||
      (await detectInternalTransfer(
        userId,
        account.id,
        type,
        amount,
        transferDate,
        tx.description
      ));
    // Revisão de salário: id da ÚNICA FixedIncome que diverge (null = ok).
    const salaryMismatch = await detectSalaryMismatch(
      userId,
      amount,
      tx.description
    );
    // Quando a perna OPOSTA da transferência interna já está no banco
    // (importada antes desta), classifica também ela — senão uma perna fica
    // isInternalTransfer=false e continua aparecendo nos totais até o próximo
    // sync da outra conta.
    if (isInternalTransfer) {
      const legs = await prisma.transaction.findMany({
        where: internalTransferPairWhere(
          userId,
          account.id,
          type,
          amount,
          transferDate
        ) as any,
        select: { id: true, description: true },
      });
      const legIds = legs
        .filter((l) => TRANSFER_HINT_RE.test(l.description || ""))
        .map((l) => l.id);
      if (legIds.length > 0) {
        await prisma.transaction.updateMany({
          where: { id: { in: legIds } },
          data: { isInternalTransfer: true },
        });
      }
    }

    const data = {
      amount,
      type,
      description: tx.description,
      date: transferDate,
      source: "PLUGGY" as const,
      paymentMethod,
      // Account owner (Open Finance holder name) → link to husband/wife.
      person: ownerPerson || null,
      isShared: false,
      isFixed: false,
      categoryId,
      pluggyAccountId: account.id,
      externalId: tx.id,
      userId,
      isInternalTransfer,
      salaryReviewPending: !!salaryMismatch,
      salaryFixedIncomeId: salaryMismatch,
    };

    if (existing) {
      // Oculta (exclusão do usuário sobrevive ao re-sync): PULAR a
      // reimportação — nem recriar, nem atualizar. O externalId continua no
      // banco justamente para o dedupe chegar aqui e respeitar a exclusão.
      if (existing.isHidden) {
        result.skippedHidden++;
        continue;
      }
      // Update mutable fields (description/amount may change on re-sync).
      // Rows the user edited manually keep their values — only genuinely new
      // Pluggy data (e.g. PENDING → POSTED) creates/updates untouched rows.
      if (existing.manuallyEdited) continue;
      const changed =
        existing.amount !== data.amount ||
        existing.description !== data.description ||
        existing.date.getTime() !== data.date.getTime() ||
        existing.type !== type ||
        existing.person !== data.person ||
        // Classificações recalculadas também persistem: transferência interna
        // e revisão de salário podem mudar entre syncs (o par oposto chega
        // depois, o usuário atualiza a renda fixa, etc.).
        existing.isInternalTransfer !== data.isInternalTransfer ||
        existing.salaryReviewPending !== data.salaryReviewPending ||
        existing.salaryFixedIncomeId !== data.salaryFixedIncomeId;
      if (changed) {
        await prisma.transaction.update({
          where: { id: existing.id },
          data: {
            amount: data.amount,
            description: data.description,
            date: data.date,
            type,
            person: data.person,
            isInternalTransfer: data.isInternalTransfer,
            salaryReviewPending: data.salaryReviewPending,
            salaryFixedIncomeId: data.salaryFixedIncomeId,
          },
        });
        result.transactionsUpdated++;
      }
      continue;
    }

    await prisma.transaction.create({ data });
    result.transactionsCreated++;
  }
}

// ---------------------------------------------------------------
// Credit card accounts -> faturas (Bills) + purchases (Transactions)
// ---------------------------------------------------------------
/**
 * Ajustes de financiamento/renegociação que o banco lista fora das compras
 * (bloco "Pagamentos e Financiamentos" da fatura): encerramento de dívida,
 * estornos de juros etc. Não são compras — não devem virar transação.
 * Comparação sem acentos (Pluggy pode mandar "í" composto ou decomposto).
 */
function isFinancingAdjustment(description: string | null | undefined): boolean {
  const n = (description || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return n.includes("encerramento de divida") || n.includes("estorno de juros");
}

async function syncCreditCard(
  client: ReturnType<typeof createPluggyClient>,
  account: PluggyAccount,
  userId: string,
  result: SyncResult,
  connectorName?: string,
  itemBankName?: string | null,
  ownerPerson?: "HUSBAND" | "WIFE" | null
): Promise<void> {
  // --- Faturas (bills) ---
  // Upserted by the bill pre-pass in syncItem() so bank-account payment
  // matching always sees them. Nothing to do here.

  // --- Transactions (purchases) ---
  const transactions = await client.listTransactions(account.id);
  // Método normalizado do cartão (fallback pelo banco do item quando o nome
  // da conta é genérico), igual ao usado nas transações.
  const paymentMethod = cardPaymentMethod(account, connectorName, itemBankName);

  // Faturas do usuário — pagamento da fatura via boleto aparece TAMBÉM na
  // conta do cartão ("PAGTO.BOLETO", "PGTO.BOLETO REGISTRADO" com valor da
  // fatura). Ignorar para não duplicar o gasto (fatura já conta 1x).
  const userBills = await prisma.bill.findMany({
    where: { userId, source: "PLUGGY" },
    select: {
      id: true,
      externalId: true,
      amount: true,
      dueDate: true,
      pluggyAccountId: true,
      manuallyEdited: true,
    },
  });
  // Pluggy transaction meta.billId is the PLUGGY bill id; the local Bill row
  // has its own uuid with externalId = pluggy id. Map one to the other so
  // transactions are actually linked to the local fatura (prevents the
  // fatura + its purchases from double-counting in summaries).
  const billByExternalId = new Map(
    userBills.filter((b) => b.externalId).map((b) => [b.externalId as string, b.id])
  );
  // Same mapping, but keeping the invoice's due date — used to measure how far
  // this institution's billForecastDate tags drift from the real invoice month.
  const billDueByExternalId = new Map(
    userBills
      .filter((b) => b.externalId)
      .map((b) => [b.externalId as string, b.dueDate])
  );

  // Some institutions (CAIXA via MeuPluggy) tag purchases with the month BEFORE
  // the invoice that charges them. Detect the constant per-account offset and
  // normalize every tag to the real invoice month below.
  const forecastOffset = await detectForecastOffset(transactions, billDueByExternalId);
  if (forecastOffset > 0) {
    logger.info(
      `[pluggy-sync] conta ${account.id}: billForecastDate deslocado em +${forecastOffset} mês(es) — normalizando para o mês real da fatura`
    );
  }

  for (const tx of transactions) {
    // PENDING purchases are imported too (dedupe by externalId prevents
    // duplicates once POSTED); only the invoice-balance marker is skipped.
    if (isInvoiceBalanceMarker(tx)) continue;

    // Ajustes de financiamento ("Encerramento de dívida", estornos de juros)
    // fazem parte do bloco de pagamentos/renegociação da fatura, não das
    // compras — pular na importação e remover fantasmas de imports antigos
    // (preservando linhas editadas pelo usuário).
    if (isFinancingAdjustment(tx.description)) {
      const ghost = await prisma.transaction.findUnique({
        where: { userId_externalId: { userId, externalId: tx.id } },
      });
      if (ghost && !ghost.manuallyEdited) {
        await prisma.transaction.delete({ where: { id: ghost.id } });
        logger.info(
          `[pluggy-sync] ajuste de financiamento não é compra; removida linha importada: ${tx.description} (${tx.id})`
        );
      }
      continue;
    }

    // CREDIT rows on the card account are bill payments (skipped below when
    // they match a known fatura) or REFUNDS/estornos. Refunds must NOT be
    // stored as positive expenses (they would inflate the card total), so
    // unmatched CREDIT rows are skipped — the fatura's own total already
    // nets refunds.
    if (tx.type === "CREDIT") {
      if (await isCreditCardBillPaymentByAmount(tx, userBills, { allowCredit: true })) {
        const legacy = await prisma.transaction.findUnique({
          where: { userId_externalId: { userId, externalId: tx.id } },
        });
        if (legacy) {
          await prisma.transaction.delete({ where: { id: legacy.id } });
          logger.info(`[pluggy-sync] removido pagamento de fatura legado: ${tx.description} (${tx.id})`);
        }
      } else {
        // Crédito não-pagamento (estorno/ajuste): nunca deve existir como
        // despesa. Remove linhas fantasma de imports antigos que gravavam
        // créditos como EXPENSE positiva (inflavam a fatura). Linhas editadas
        // pelo usuário são preservadas.
        const ghost = await prisma.transaction.findUnique({
          where: { userId_externalId: { userId, externalId: tx.id } },
        });
        if (ghost && !ghost.manuallyEdited && ghost.type === "EXPENSE") {
          await prisma.transaction.delete({ where: { id: ghost.id } });
          logger.info(`[pluggy-sync] removido crédito legado importado como despesa: ${tx.description} (${tx.id})`);
        }
      }
      continue;
    }

    const existing = await prisma.transaction.findUnique({
      where: { userId_externalId: { userId, externalId: tx.id } },
    });

    const meta = tx.creditCardMetadata || {};
    const totalInstallments = meta.totalInstallments || 1;
    const currentInstallment = meta.installmentNumber || 1;
    // App convention: amount = parcela do mês (o que é cobrado na fatura do
    // mês); totalAmount = valor TOTAL da compra (soma das parcelas). Pluggy
    // manda tx.amount = parcela e creditCardMetadata.totalAmount = total
    // (opcional). Quando totalAmount não vem, o total é reconstruído como
    // parcela × nº de parcelas — nunca armazenamos o total no lugar da
    // parcela, senão o total do cartão no dashboard seria N× maior.
    const amount = resolveAmount(tx);
    const totalAmount =
      meta.totalAmount != null
        ? Math.abs(meta.totalAmount)
        : totalInstallments > 1
          ? amount * totalInstallments
          : null;

    const categoryName = getOrCreateCategoryName(tx.category, tx.description);
    const categoryId = categoryName
      ? await findOrCreateCategory(categoryName, userId)
      : null;

    // Dia de fechamento do cartão. O Pluggy NÃO informa o fechamento
    // (creditData.balanceCloseDate vem nulo nos dois cartões) e o
    // balanceDueDate é o VENCIMENTO — que não é o fechamento: na CAIXA a
    // fatura fecha dia 14 e vence dia 25; no Nubank fecha dia 16 e vence dia
    // 26. Por isso o fechamento vem do mapa por cartão (fallback 16).
    const closingDay = cardClosingDay(paymentMethod, account.creditData);

    const data = {
      amount,
      totalAmount,
      type: "EXPENSE" as const,
      description: tx.description,
      date: new Date(tx.date),
      source: "PLUGGY" as const,
      paymentMethod,
      // Account owner (Open Finance holder name) → link to husband/wife.
      person: ownerPerson || null,
      isShared: false,
      isFixed: false,
      isCreditCard: true,
      billId: meta.billId ? (billByExternalId.get(meta.billId) ?? null) : null,
      // Pluggy already tells us which invoice month this purchase is charged
      // in (billForecastDate "YYYY-MM") — use it directly instead of inferring
      // a closing cycle, normalized by the institution's offset when its tags
      // point to the month before the real invoice. Null when absent (legacy).
      billForecastMonth:
        shiftMonthKey(meta.billForecastDate, forecastOffset) ??
        inferBillForecastMonth(tx.date, closingDay),
      pluggyAccountId: account.id,
      totalInstallments,
      currentInstallment,
      installmentGroupId:
        totalInstallments > 1 ? installmentGroupKey(tx, account.id) : null,
      categoryId,
      externalId: tx.id,
      userId,
    };

    // -------------------------------------------------------------
    // Projeção de parcelas futuras: alguns bancos (CAIXA via MeuPluggy)
    // só publicam a parcela CORRENTE — as seguintes aparecem só no mês em
    // que vencem, subestimando faturas futuras. Bancos como Nubank já mandam
    // todas. Detecta o caso (nenhuma parcela futura real deste grupo) e cria
    // linhas projetadas com billForecastMonth adiantado; quando o banco
    // publicar a parcela real, ela entra com externalId próprio (as proj_
    // são limpas abaixo para não duplicar).
    // -------------------------------------------------------------
    // Grupo estável por descrição normalizada: a CAIXA gera hash DIFERENTE por
    // parcela (installmentGroupKey), o que quebraria o agrupamento. Mesma compra
    // parcelada => mesma chave aqui.
    const descKey = (tx.description || "").replace(/\s+\d+\/\d+\s*$/, "").trim().toLowerCase();
    // Chave inclui o VALOR: duas compras no mesmo estabelecimento com montantes
        // diferentes sao grupos SEPARADOS —
        // sem isso a projecao so avanca a parcela mais alta e perde a serie da outra.
        const groupKey = `${descKey}|${Math.round(resolveAmount(tx) * 100)}`;
        const groupPrefix = `desc-${account.id}-${Buffer.from(groupKey).toString("base64url")}`;
    const futureReal = await prisma.transaction.count({
      where: {
        userId,
        paymentMethod,
        installmentGroupId: groupPrefix,
        currentInstallment: { gt: currentInstallment },
        NOT: { externalId: { startsWith: "proj_" } },
      },
    });
    // Identidade canônica das parcelas REAIS da série (installmentGroupKey:
    // hash pluggy-* gravado no sync). O agregado abaixo precisa dela — buscar
    // só o groupPrefix (desc-*) nunca acha as reais e cada tx viraria
    // "a mais avançada" (recriando a projeção inteira a cada sync).
    const realGroupId = totalInstallments > 1 ? installmentGroupKey(tx, account.id) : null;
    const isTopKnown =
      currentInstallment >=
      ((await prisma.transaction.aggregate({
        where: {
          userId,
          paymentMethod,
          OR: [
            { installmentGroupId: groupPrefix },
            ...(realGroupId ? [{ installmentGroupId: realGroupId }] : []),
          ],
          externalId: { not: { startsWith: "proj_" } },
        },
        _max: { currentInstallment: true },
      }))._max.currentInstallment ?? 0);
    // Projeta quando esta tx é a mais avançada conhecida do grupo. O gate
    // futureReal === 0 foi REMOVIDO de propósito: mesmo que o banco publique
    // uma parcela real fora de ordem, a série deve cobrir TODOS os meses até a
    // última parcela (continuidade mensal — sem buracos entre início e fim).
    if (
      isTopKnown &&
      meta.billForecastDate &&
      totalInstallments > 1 &&
      currentInstallment < totalInstallments
    ) {
      // Descrição normalizada (sem sufixo "N/M") — usada para limpar projeções
      // antigas E para nomear as novas. Declarada aqui porque o deleteMany
      // abaixo depende dela.
      const descNorm = (tx.description || "").replace(/\s+\d+\/\d+\s*$/, "").trim();
      // limpa projeções antigas deste grupo (recalcula do zero).
      // OR por instalmentGroupId (grupo novo, com valor) E por prefixo proj_<tx.id>_:
      // projeções criadas antes da inclusão do valor na chave ficaram com o grupo
      // antigo e colidiriam no externalId único — o prefixo garante a limpeza.
      // OR por descrição normalizada: o banco publica a parcela real com um
      // externalId NOVO (id da parcela), não o da compra original — o prefixo
      // proj_<tx.id>_ não alcança projeções antigas prefixadas com o id original.
      // Sem isso a (prev.) duplica a fatura (dois mercados observados 2026-09).
      // O match por descrição exige o MESMO currentInstallment: séries REAIS
      // diferentes podem compartilhar a descrição (uma mesma loja com duas
      // compras 10x simultâneas de valores distintos, ambas em aberto). Sem o
      // filtro de parcela, a real de uma série apagaria a projeção FUTURA da
      // outra (a última parcela real de uma série apagou a projeção pendente da
      // série irmã no mês seguinte). Só a projeção da MESMA parcela é redundante.
      await prisma.transaction.deleteMany({
        where: {
          userId,
          isHidden: false,
          OR: [
            { installmentGroupId: groupPrefix },
            { externalId: { startsWith: `proj_${tx.id}_` } },
            {
              externalId: { startsWith: "proj_" },
              description: { startsWith: descNorm },
              currentInstallment,
              // Só projeções DESTA conta e DESTA série: séries irmãs podem
              // compartilhar descrição e a mesma parcela com valores
              // diferentes — sem conta+valor a parcela real de uma apagaria
              // a projeção da outra.
              pluggyAccountId: account.id,
              amount: resolveAmount(tx),
            },
          ],
          manuallyEdited: false,
        },
      });
      const baseMonth = shiftMonthKey(meta.billForecastDate, forecastOffset)!;
      const [by, bm] = baseMonth.split("-").map(Number);
      const dayOfPurchase = new Date(tx.date).getUTCDate();
      for (let k = 1; k <= totalInstallments - currentInstallment; k++) {
          const mIdxPre = (bm - 1) + k;
          const fyPre = by + Math.floor(mIdxPre / 12);
          const fmPre = (mIdxPre % 12) + 1;
          // Só interessa parcelas futuras: faturas passadas já foram pagas/realizadas
          const fcPre = `${fyPre}-${String(fmPre).padStart(2, "0")}`;
          if (fcPre < new Date().toISOString().slice(0, 7)) continue;
          // Idempotência: se o número de parcela já existe na série (real OU
          // projeção), pula — a série continua coberta por aquele registro.
          // Busca por descrição+valor+conta: bancos que PRÉ-GERAM parcelas
          // futuras (alguns bancos) já têm a real com installmentGroupId próprio
          // (pluggy-*), que não casa com o groupPrefix (desc-*) — sem essa
          // busca por descrição, essas parcelas ganhariam uma (prev.) duplicada.
          const jaExisteParcela = await prisma.transaction.count({
            where: {
              userId,
              pluggyAccountId: account.id,
              amount: resolveAmount(tx),
              totalInstallments,
              currentInstallment: currentInstallment + k,
              description: { startsWith: descNorm },
            },
          });
          if (jaExisteParcela > 0) continue;
        const mIdx = (bm - 1) + k;
        const fy = by + Math.floor(mIdx / 12);
        const fm = (mIdx % 12) + 1;
        const fc = `${fy}-${String(fm).padStart(2, "0")}`;
        const lastDay = new Date(Date.UTC(fy, fm, 0)).getUTCDate();
        const projExternalId = `proj_${tx.id}_${currentInstallment + k}`;
        // Guard definitivo contra P2002 (unique userId+externalId): projeções
        // ocultas (isHidden) ou editadas (manuallyEdited) escapam do deleteMany
        // acima, e o jaExisteParcela por descrição/valor pode não casar (ex.:
        // descrição editada ou case diferente). Se o externalId já existe, a
        // parcela já está representada no banco — pula sem quebrar o sync.
        const projJaExiste = await prisma.transaction.count({
          where: { userId, externalId: projExternalId },
        });
        if (projJaExiste > 0) continue;
        await prisma.transaction.create({
          data: {
            description: `${descNorm} ${currentInstallment + k}/${totalInstallments} (prev.)`,
            amount: resolveAmount(tx),
            type: "EXPENSE",
            date: new Date(Date.UTC(fy, fm - 1, Math.min(lastDay, dayOfPurchase), 12)),
            person: ownerPerson || null,
            isCreditCard: true,
            paymentMethod,
            totalInstallments,
            currentInstallment: currentInstallment + k,
            installmentGroupId: groupPrefix,
            billForecastMonth: fc,
            pluggyAccountId: account.id,
            source: "PLUGGY",
            externalId: projExternalId,
            categoryId,
            userId,
          },
        });
        result.transactionsCreated++;
      }
    }
    if (existing) {
      // Oculta (exclusão do usuário sobrevive ao re-sync): PULAR — nem
      // atualizar, nem reimportar. Mesma regra da conta corrente.
      if (existing.isHidden) {
        result.skippedHidden++;
        continue;
      }
      // Update sync-driven fields (keep the user's category edits). Rows the
      // user edited manually keep their values — no overwrite on re-sync.
      if (existing.manuallyEdited) continue;
      // Keep the user's category edits; update only sync-driven fields
      // (person is sync-driven too: the account owner decides husband/wife).
      const changed =
        existing.amount !== data.amount ||
        existing.totalAmount !== data.totalAmount ||
        existing.description !== data.description ||
        existing.date.getTime() !== data.date.getTime() ||
        existing.billId !== data.billId ||
        // Método normalizado é recalculado a cada sync (o fallback pelo banco
        // do item pode mudar): sem persistir, o card-cycle agrupa por um
        // método stale e a prevista não é suprimida pela fatura oficial.
        existing.paymentMethod !== data.paymentMethod ||
        existing.person !== data.person ||
        existing.billForecastMonth !== data.billForecastMonth ||
        existing.installmentGroupId !== data.installmentGroupId ||
        existing.currentInstallment !== data.currentInstallment ||
        existing.totalInstallments !== data.totalInstallments;
      if (changed) {
        await prisma.transaction.update({
          where: { id: existing.id },
          data: {
            amount: data.amount,
            totalAmount: data.totalAmount,
            description: data.description,
            date: data.date,
            billId: data.billId,
            paymentMethod: data.paymentMethod,
            person: data.person,
            billForecastMonth: data.billForecastMonth,
            currentInstallment: data.currentInstallment,
            totalInstallments: data.totalInstallments,
            installmentGroupId: data.installmentGroupId ?? existing.installmentGroupId,
          },
        });
        result.transactionsUpdated++;
      }
      continue;
    }

    await prisma.transaction.create({ data });
    result.transactionsCreated++;

  }

  // -------------------------------------------------------------
  // Reconciliação com a fatura oficial (bill do banco): as transações
  // que o banco publica podem divergir do valor REAL da fatura (ex.: o
  // marcador de saldo de juros importado com valor agregado que não
  // confere com o bill — visto 2026-09). Quando o bill oficial do mês
  // existe, ajusta a tx marcadora de saldo (SALDO CREDITO ROTATIVO /
  // saldo de fatura) para fazer a soma bater com o bill.
  // -------------------------------------------------------------
  try {
    // Só faturas bancárias NÃO editadas manualmente e DESTA conta: a edição
    // manual (que o sync preserva) não é a referência "oficial", e faturas
    // de outro cartão não podem participar da reconciliação desta conta.
    const bankBills = userBills.filter(
      (b) =>
        b.externalId &&
        Math.abs(b.amount) > 0 &&
        b.dueDate &&
        !b.manuallyEdited &&
        b.pluggyAccountId === account.id
    );
    for (const bill of bankBills) {
      // Mês da fatura oficial = mês do vencimento (billForecastMonth usa
      // o mesmo mês da fatura após o offset).
      const due = new Date(bill.dueDate);
      const billMonthKey = `${due.getUTCFullYear()}-${String(
        due.getUTCMonth() + 1
      ).padStart(2, "0")}`;
      if (billMonthKey < new Date().toISOString().slice(0, 7)) continue;
      const txsMonth = await prisma.transaction.findMany({
        where: {
          userId,
          isCreditCard: true,
          isHidden: false,
          paymentMethod,
          billForecastMonth: billMonthKey,
          pluggyAccountId: account.id,
        },
        select: {
          id: true,
          description: true,
          amount: true,
          externalId: true,
          manuallyEdited: true,
        },
      });
      if (!txsMonth.length) continue;
      const sumTxs = txsMonth.reduce((s, t) => s + Math.abs(t.amount), 0);
      const diff = Math.abs(bill.amount) - sumTxs;
      if (Math.abs(diff) < 0.5) continue; // centavos de arredondamento: ok
      // Acha a tx marcadora de saldo da fatura (último recurso: a maior tx).
      const saldoIdx = txsMonth.findIndex(
        (t) =>
          !t.manuallyEdited &&
          /SALDO CREDITO ROTATIVO|SALDO DE FATURA|JUROS ROTATIVO|ENCARGOS/i.test(
            t.description
          )
      );
      if (saldoIdx === -1) continue; // sem marcador: não inventa ajuste
      const saldo = txsMonth[saldoIdx];
      const novoSaldo = Math.max(0, Math.abs(saldo.amount) + diff);
      if (Math.abs(novoSaldo - Math.abs(saldo.amount)) < 0.01) continue;
      await prisma.transaction.update({
        where: { id: saldo.id },
        data: { amount: novoSaldo },
      });
      logger.info(
        `[pluggy-sync] ${paymentMethod} ${billMonthKey}: saldo ajustado ${saldo.amount} → ${novoSaldo} (fatura oficial R$${Math.abs(bill.amount)}, soma txs R$${sumTxs})`
      );
    }
  } catch (recErr) {
    logger.warn(`[pluggy-sync] reconciliação da fatura falhou: ${recErr}`);
  }
}

async function upsertBill(
  bill: PluggyBill,
  account: PluggyAccount,
  userId: string,
  result: SyncResult,
  connectorName?: string | null,
  itemBankName?: string | null
): Promise<void> {
  const existing = await prisma.bill.findUnique({
    where: { userId_externalId: { userId, externalId: bill.id } },
  });

  const paymentsTotal = (bill.payments || []).reduce((s, p) => s + p.amount, 0);
  const financeTotal = (bill.financeCharges || []).reduce((s, f) => s + f.amount, 0);
  // A bill is settled when the NEXT cycle's payments cover it; Pluggy bills
  // themselves carry payments when already paid. If totalAmount <= 0 -> paid.
  const isPaid = bill.totalAmount <= 0 || paymentsTotal >= bill.totalAmount + financeTotal;

  const due = new Date(bill.dueDate);
  // Mesmo método normalizado das transações — o front usa para esconder a
  // fatura prevista quando a oficial do mês já existe.
  const paymentMethod = cardPaymentMethod(account, connectorName, itemBankName);
  // Título da fatura: em itens do MeuPluggy o `account.name` carrega o produto
  // do cartão ("platinum", "gold", "black"...) em vez do banco. Usa o nome
  // resolvido do banco (o mesmo do paymentMethod) para o título não exibir o
  // rótulo do produto.
  const cardName =
    paymentMethod !== "CARTAO"
      ? paymentMethod.replace(/_/g, " ")
      : account.marketingName || account.name || "Cartão de Crédito";
  const name = `Fatura ${cardName} — ${due.toLocaleDateString("pt-BR", {
    month: "short",
    year: "numeric",
  })}`;

  const data = {
    name,
    amount: Math.abs(bill.totalAmount),
    dueDate: due,
    isRecurring: false,
    isShared: false,
    isPaid,
    source: "PLUGGY" as const,
    externalId: bill.id,
    pluggyAccountId: account.id,
    paymentMethod,
    userId,
  };

  // A fatura OFICIAL deste mês chegou: remove a "fatura prevista" registrada
  // manualmente em Contas a pagar (botão "Registrar como conta a pagar").
  // Sem isso, prevista + oficial contam a mesma despesa e o dashboard infla.
  const monthStart = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 1));
  await prisma.bill.deleteMany({
    where: {
      userId,
      source: "MANUAL",
      name: { contains: "prevista", mode: "insensitive" },
      dueDate: { gte: monthStart, lt: monthEnd },
      OR: [
        { paymentMethod },
        {
          paymentMethod: null,
          name: { startsWith: `Fatura ${cardName} —`, mode: "insensitive" },
        },
      ],
    },
  });

  if (existing) {
    // Fatura editada manualmente: preserva valor/vencimento/status/nome —
    // mas o paymentMethod é metadado do sistema (não editável pelo usuário)
    // e continua sendo mantido; sem isso, faturas editadas antigas ficam com
    // o campo null e a "fatura prevista" nunca é suprimida por elas.
    if (existing.manuallyEdited) {
      if (existing.paymentMethod !== paymentMethod) {
        await prisma.bill.update({
          where: { id: existing.id },
          data: { paymentMethod },
        });
        result.billsUpdated++;
      }
      return;
    }
    const changed =
      existing.amount !== data.amount ||
      existing.dueDate.getTime() !== data.dueDate.getTime() ||
      existing.isPaid !== data.isPaid ||
      existing.name !== data.name ||
      existing.paymentMethod !== data.paymentMethod;
    if (changed) {
      await prisma.bill.update({
        where: { id: existing.id },
        data: {
          amount: data.amount,
          dueDate: data.dueDate,
          isPaid: data.isPaid,
          name: data.name,
          paymentMethod: data.paymentMethod,
        },
      });
      result.billsUpdated++;
    }
    return;
  }

  await prisma.bill.create({ data });
  result.billsCreated++;
}

// ---------------------------------------------------------------
// Categories
// ---------------------------------------------------------------
async function findOrCreateCategory(name: string, userId: string): Promise<string | null> {
  try {
    const existing = await prisma.category.findFirst({
      where: { name, OR: [{ userId }, { isDefault: true }] },
    });
    if (existing) return existing.id;
    const created = await prisma.category.create({
      data: { name, userId, isDefault: false },
    });
    return created.id;
  } catch {
    // Race: another sync may have created it
    const again = await prisma.category.findFirst({
      where: { name, OR: [{ userId }, { isDefault: true }] },
    });
    return again?.id ?? null;
  }
}

/** Syncs ALL connections of a user. Returns per-item results. */
export async function syncAllForUser(userId: string): Promise<SyncResult[]> {
  const connections = await prisma.bankConnection.findMany({
    where: { userId, itemId: { not: null } },
  });
  const results: SyncResult[] = [];
  for (const conn of connections) {
    try {
      results.push(await syncItem(conn.itemId as string, userId));
    } catch (err) {
      results.push({
        itemId: conn.itemId as string,
        status: "ERROR",
        accounts: 0,
        transactionsCreated: 0,
        transactionsUpdated: 0,
        skippedHidden: 0,
        billsCreated: 0,
        billsUpdated: 0,
        errors: [(err as Error).message],
      });
    }
  }
  return results;
}

/** Process a Pluggy webhook event: trigger a re-sync of the affected item. */
export async function handlePluggyWebhook(body: Record<string, unknown>): Promise<string | null> {
  // Pluggy sends "event" (e.g. "item/updated"); some legacy payloads used
  // "eventName". Accept both.
  const eventName = (body.event as string) || (body.eventName as string) || undefined;
  const itemId = (body.itemId as string) || (body.data as any)?.item?.id;

  if (!itemId) return null;

  // Only sync on events that bring new data
  const syncEvents = [
    "item/updated",
    "transactions/created",
    "transactions/updated",
    "transactions/deleted",
    "bill/created",
    "bill/updated",
  ];
  if (eventName && !syncEvents.includes(eventName)) return null;

  const connection = await prisma.bankConnection.findFirst({ where: { itemId } });
  if (!connection) return null;

  try {
    const result = await syncItem(itemId, connection.userId);
    return `${eventName || "webhook"}: ${result.transactionsCreated} criadas, ${result.transactionsUpdated} atualizadas, ${result.skippedHidden} ocultas puladas, ${result.billsCreated} faturas criadas`;
  } catch (err) {
    logger.error(`[pluggy-webhook] sync falhou para item ${itemId}:`, err);
    return null;
  }
}
