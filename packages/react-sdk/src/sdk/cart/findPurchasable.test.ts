import { describe, expect, it, vi } from "vitest";
import type { CatalogItem, GafaClient } from "../client/types";
import { findPurchasableItem, isFreeHiddenItem, matchInPools, sameCatalogId } from "./findPurchasable";

const combo = (id: number, name: string): CatalogItem => ({
  id,
  name,
  type: "combo",
  price: 100,
  priceFinal: 100,
});

const membership = (id: number, name: string): CatalogItem => ({
  id,
  name,
  type: "membership",
  price: 200,
  priceFinal: 200,
});

describe("sameCatalogId", () => {
  it("iguala number y string", () => {
    expect(sameCatalogId(971, "971")).toBe(true);
    expect(sameCatalogId("1622", 1622)).toBe(true);
    expect(sameCatalogId(971, 1622)).toBe(false);
  });
});

describe("matchInPools", () => {
  it("encuentra el combo aunque el HTML lo haya marcado como membresia", () => {
    const item = matchInPools(
      { type: "membership", id: 971 },
      { combos: [combo(971, "1 CLASE")], memberships: [membership(358, "CDMX")] },
    );
    expect(item?.name).toBe("1 CLASE");
  });
});

describe("findPurchasableItem", () => {
  it("busca en la segunda marca si el paquete no vive en la primera", async () => {
    const client = {
      listBrands: async () => [
        { id: 1, name: "Cancun", slug: "fitspin-cancun" },
        { id: 2, name: "Fitspin", slug: "fitspin" },
      ],
      listCombos: async (brandSlug: string) =>
        brandSlug === "fitspin" ? [combo(971, "1 CLASE Lomas")] : [combo(1622, "1 CLASE Cancun")],
      listMemberships: async () => [],
      listProducts: async () => [],
    } as unknown as GafaClient;

    const match = await findPurchasableItem(client, { type: "combo", id: 971 });
    expect(match?.brandSlug).toBe("fitspin");
    expect(match?.item.name).toBe("1 CLASE Lomas");
  });

  it("resuelve un producto de tienda por listProducts", async () => {
    const client = {
      listBrands: async () => [{ id: 1, name: "Fitspin", slug: "fitspin" }],
      listCombos: async () => [],
      listMemberships: async () => [],
      listProducts: async () => [{ id: 9, name: "Agua", type: "product", price: 40, priceFinal: 40 }],
    } as unknown as GafaClient;

    const match = await findPurchasableItem(client, { type: "product", id: 9 });
    expect(match?.type).toBe("product");
    expect(match?.item.name).toBe("Agua");
  });

  it("link directo: pide includeHidden al cliente; el flujo normal no lo pide", async () => {
    const listCombos = vi.fn(async () => [combo(971, "Privado")]);
    const client = {
      listBrands: async () => [{ id: 1, name: "Fitspin", slug: "fitspin" }],
      listCombos,
      listMemberships: vi.fn(async () => []),
      listProducts: vi.fn(async () => []),
    } as unknown as GafaClient;

    await findPurchasableItem(client, { type: "combo", id: 971 });
    expect(listCombos).toHaveBeenLastCalledWith("fitspin", undefined);

    await findPurchasableItem(client, { type: "combo", id: 971 }, undefined, { includeHidden: true });
    expect(listCombos).toHaveBeenLastCalledWith("fitspin", { includeHidden: true });
    expect(client.listMemberships).toHaveBeenLastCalledWith("fitspin", { includeHidden: true });
    expect(client.listProducts).toHaveBeenLastCalledWith("fitspin", { includeHidden: true });
  });

  it("strictType: ?paquete=1143 no vende la membresía 1143", async () => {
    const client = {
      listBrands: async () => [{ id: 1, name: "MIS", slug: "msweat" }],
      listCombos: async () => [],
      listMemberships: async () => [membership(1143, "Founders")],
      listProducts: async () => [],
    } as unknown as GafaClient;

    expect(await findPurchasableItem(client, { type: "combo", id: 1143 })).not.toBeNull();
    expect(
      await findPurchasableItem(client, { type: "combo", id: 1143 }, undefined, { strictType: true }),
    ).toBeNull();
    expect(
      (await findPurchasableItem(client, { type: "membership", id: 1143 }, undefined, { strictType: true }))?.type,
    ).toBe("membership");
  });

  describe("oculto de $0 (ids secuenciales: un link no lo regala)", () => {
    const hidden = (id: number, extra: Partial<CatalogItem>): CatalogItem => ({
      id,
      name: `Oculto ${id}`,
      type: "combo",
      raw: { id, hide_in_front: 1 },
      ...extra,
    });
    const clientWith = (items: CatalogItem[]) =>
      ({
        listBrands: async () => [{ id: 1, name: "MIS", slug: "msweat" }],
        listCombos: async () => items,
        listMemberships: async () => [],
        listProducts: async () => [],
      }) as unknown as GafaClient;

    it("isFreeHiddenItem: oculto con precio 0, negativo o sin precio", () => {
      expect(isFreeHiddenItem(hidden(1, { price: 0, priceFinal: 0 }))).toBe(true);
      expect(isFreeHiddenItem(hidden(2, { price: 500, priceFinal: 0 }))).toBe(true);
      expect(isFreeHiddenItem(hidden(3, {}))).toBe(true);
      expect(isFreeHiddenItem(hidden(4, { price: -5, priceFinal: -5 }))).toBe(true);
      expect(isFreeHiddenItem(hidden(5, { price: 500, priceFinal: 500 }))).toBe(false);
      // Un gratis NO oculto (promo pública) no es asunto de esta regla.
      expect(isFreeHiddenItem({ id: 6, name: "Prueba", type: "combo", price: 0, priceFinal: 0 })).toBe(false);
    });

    it("link directo: un oculto de $0 es un miss; uno de pago se vende", async () => {
      const client = clientWith([
        hidden(4001, { price: 0, priceFinal: 0 }),
        hidden(4002, { price: 900, priceFinal: 900 }),
      ]);
      const opts = { includeHidden: true, strictType: true };
      expect(await findPurchasableItem(client, { type: "combo", id: 4001 }, undefined, opts)).toBeNull();
      expect((await findPurchasableItem(client, { type: "combo", id: 4002 }, undefined, opts))?.item.id).toBe(4002);
    });

    it("sin includeHidden el flujo normal no cambia", async () => {
      const client = clientWith([hidden(4001, { price: 0, priceFinal: 0 })]);
      expect((await findPurchasableItem(client, { type: "combo", id: 4001 }))?.item.id).toBe(4001);
    });
  });
});
