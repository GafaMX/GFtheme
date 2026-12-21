import { expect, it } from "vitest";
import { storeCreditLineItems } from "./storeCreditLineItems";

it("mantiene totalPrice como total informativo para dos unidades", () => {
  const line = {
    name: "Agua",
    unitPrice: 20,
    quantity: 2,
    product_type: "product",
    product_id: 1,
    height: 1,
    length: 1,
    weight: 1,
    width: 1,
  };
  expect(storeCreditLineItems([line], 25)).toEqual([
    { ...line, unitPrice: 12.50, totalPrice: 25 },
  ]);
  expect(storeCreditLineItems([line], 25.01)).toEqual([
    { ...line, quantity: 1, unitPrice: 12.50, totalPrice: 12.50 },
    { ...line, quantity: 1, unitPrice: 12.51, totalPrice: 12.51 },
  ]);
});
