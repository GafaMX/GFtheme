import { captureHostSentryError } from "../client/apiError";
import type { InitialPurchaseResult, UserPurchase } from "../client/types";
import type { GafaPaySuccess } from "../payments/gafaPay";
import type { CartLine } from "./cartStore";
import { gafaFitProductType } from "./gafaFitCart";
import { roundMoney } from "./storeCredit";

export type CreditPurchaseAttempt = {
  reference: string;
  priorPurchases: ReadonlySet<number> | null;
  startedAt: number | null;
  stages: Map<string, { result?: InitialPurchaseResult; submitted?: boolean; reported?: boolean }>;
  enrollmentPayment?: GafaPaySuccess;
};

export class CreditRegistrationIssue extends Error {
  constructor(
    readonly reference: string,
    readonly charged: boolean,
    readonly historyUnverified: boolean,
  ) {
    super("Store credit registration unresolved");
  }
}

type HistoryCheck =
  | { status: "matched"; purchase: UserPurchase }
  | { status: "absent" | "unverified" };

export function checkCreditPurchaseHistory(
  history: UserPurchase[],
  attempt: CreditPurchaseAttempt,
  lines: CartLine[],
  total: number,
): HistoryCheck {
  const { priorPurchases, startedAt, stages } = attempt;
  if (!priorPurchases || startedAt === null) return { status: "unverified" };
  const confirmedIds = new Set([...stages.values()].map((stage) => stage.result?.purchaseId));
  let match: UserPurchase | undefined;
  for (const purchase of history) {
    if (!Number.isFinite(purchase.id)) return { status: "unverified" };
    if (priorPurchases.has(purchase.id) || confirmedIds.has(purchase.id)) continue;

    const items = purchase.items?.length
      ? purchase.items.map((item) => ({
          id: item.membershipId ?? item.id,
          type: item.membershipId ? "membership" : item.type ?? item.productType,
          name: item.name,
        }))
      : [{ id: purchase.itemId, type: purchase.itemType, name: purchase.name === "Compra" ? undefined : purchase.name }];
    const overlaps = items.some(({ id, name }) => lines.some((line) => id === line.id || name === line.name));
    if (!overlaps && items.every(({ id, name }) => id != null || name)) continue;

    const matchedLines = items.map(({ id, type, name }) => {
      const matches = lines.filter((line) => {
        if (type && type !== line.type && type !== gafaFitProductType(line.type)) return false;
        if (id == null) return name === line.name;
        return id === line.id && (Boolean(type) || !name || name === line.name || name === line.raw?.name ||
          (line.role === "enrollment" && line.name.startsWith(`${name} · `)));
      });
      return matches.length === 1 ? matches[0] : undefined;
    });
    const sameItems = items.length === lines.length && !matchedLines.includes(undefined) &&
      new Set(matchedLines).size === lines.length;
    const created = Date.parse(purchase.createdAt?.replace(" ", "T") ?? "");
    const paid = /^(paid|pagada|pagado|completada|completed|complete|success)$/i.test(purchase.status ?? "");
    if (match || !sameItems || !(created >= startedAt - 1000 && created <= Date.now() + 1000) ||
        purchase.total == null || !Number.isFinite(Number(purchase.total)) ||
        roundMoney(Number(purchase.total)) !== total || !paid) {
      return { status: "unverified" };
    }
    match = purchase;
  }
  return match ? { status: "matched", purchase: match } : { status: "absent" };
}

export function reportChargedNotRegistered(detail: {
  reference: string;
  brandSlug: string;
  locationSlug: string;
  stage: string;
}) {
  const error = new Error("Card charged but store credit purchase was not registered");
  error.name = "GafaCheckoutChargedNotRegistered";
  if (captureHostSentryError(error, detail)) return;
  console.error("[gafa-sdk] Checkout charged but not registered", detail);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gafa:checkout-charged-not-registered", { detail }));
  }
}
