import type { CartLineType, CatalogItem, CatalogListOptions, GafaClient } from "../client/types";

export type PreselectRef = {
  type: CartLineType;
  id: number;
};

export type PurchasableMatch = {
  item: CatalogItem;
  type: CartLineType;
  brandSlug: string;
};

export function sameCatalogId(a: number | string | undefined | null, b: number | string | undefined | null): boolean {
  if (a == null || b == null) return false;
  const left = Number(a);
  const right = Number(b);
  return Number.isFinite(left) && left === right;
}

function lineTypeOf(item: CatalogItem): CartLineType {
  if (item.type === "membership") return "membership";
  if (item.type === "product") return "product";
  return "combo";
}

/**
 * Busca el ID primero en el tipo que declaró el botón y, si no está, en todo
 * el catálogo. En sitios multi-sede el HTML a veces marca membresía como
 * paquete (o al revés) y el fancy se abría vacío.
 */
export function matchInPools(
  preselect: PreselectRef,
  pools: { combos: CatalogItem[]; memberships: CatalogItem[]; products?: CatalogItem[] },
  /** Link directo: `?paquete=` nunca vende una membresía con ese número. */
  strictType = false,
): CatalogItem | undefined {
  const preferred =
    preselect.type === "membership"
      ? pools.memberships
      : preselect.type === "product"
        ? (pools.products ?? [])
        : pools.combos;
  const hit = preferred.find((item) => sameCatalogId(item.id, preselect.id));
  if (hit || strictType) return hit;
  return [...pools.combos, ...pools.memberships, ...(pools.products ?? [])].find((item) =>
    sameCatalogId(item.id, preselect.id),
  );
}

/**
 * Lo `hide_in_front` solo se vende por link si cuesta algo. Los ids son
 * secuenciales: un link no puede confirmar gratis un paquete interno de $0
 * (o sin precio) que el socio dejó oculto.
 */
export function isFreeHiddenItem(item: CatalogItem): boolean {
  if (!(item.raw as { hide_in_front?: unknown } | undefined)?.hide_in_front) return false;
  const price = item.priceFinal ?? item.price;
  return typeof price !== "number" || !Number.isFinite(price) || price <= 0;
}

export type FindPurchasableOptions = CatalogListOptions & {
  /** Solo el tipo pedido, sin caer al resto del catálogo. */
  strictType?: boolean;
};

/**
 * Resuelve un botón COMPRAR contra el catálogo real de gafa.fit.
 *
 * Fitspin (y socios parecidos) tienen más de una marca: el paquete de Lomas
 * no vive en `fitspin-cancun`. Si solo se mira la primera marca/sede, el
 * fancy abre sin producto.
 */
export async function findPurchasableItem(
  client: GafaClient,
  preselect: PreselectRef,
  preferredBrandSlug?: string,
  /** `includeHidden`: un link directo (`?paquete=`) puede comprar lo `hide_in_front`. */
  options?: FindPurchasableOptions,
): Promise<PurchasableMatch | null> {
  const listOptions: CatalogListOptions | undefined = options?.includeHidden
    ? { includeHidden: true }
    : undefined;
  const brands = await client.listBrands();
  const ordered = preferredBrandSlug
    ? [
        ...brands.filter((brand) => brand.slug === preferredBrandSlug),
        ...brands.filter((brand) => brand.slug !== preferredBrandSlug),
      ]
    : brands;

  for (const brand of ordered) {
    const [combos, memberships, products] = await Promise.all([
      client.listCombos(brand.slug, listOptions),
      client.listMemberships(brand.slug, listOptions),
      client.listProducts ? client.listProducts(brand.slug, listOptions) : Promise.resolve([] as CatalogItem[]),
    ]);
    const sellable = (items: CatalogItem[]) => items.filter((item) => !isFreeHiddenItem(item));
    const item = matchInPools(
      preselect,
      options?.includeHidden
        ? { combos: sellable(combos), memberships: sellable(memberships), products: sellable(products) }
        : { combos, memberships, products },
      options?.strictType,
    );
    if (!item) continue;
    return { item, type: lineTypeOf(item), brandSlug: brand.slug };
  }

  return null;
}
