import type { GafaPayLineItem } from "./gafaPay";

/** Cada precio unitario tiene centavos enteros y la suma coincide con el CTA. */
export function storeCreditLineItems(lines: GafaPayLineItem[], chargeTotal: number): GafaPayLineItem[] {
  const lineCents = lines.map((line) => Math.round(line.unitPrice * line.quantity * 100));
  let reduction = lineCents.reduce((sum, cents) => sum + cents, 0) - Math.round(chargeTotal * 100);
  return lines.flatMap((line, index) => {
    const cents = Math.max(0, lineCents[index] - reduction);
    reduction = Math.max(0, reduction - lineCents[index]);
    const each = Math.floor(cents / line.quantity);
    const remainder = cents % line.quantity;
    const regular = { ...line, unitPrice: each / 100, totalPrice: each / 100, quantity: line.quantity - remainder };
    if (!remainder) return [regular];
    return [regular, { ...line, unitPrice: (each + 1) / 100, totalPrice: (each + 1) / 100, quantity: remainder }];
  });
}
