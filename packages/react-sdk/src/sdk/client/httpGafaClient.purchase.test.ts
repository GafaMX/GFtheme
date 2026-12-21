import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpGafaClient } from "./httpGafaClient";
import { clearStoredToken, writeStoredToken } from "./tokenStorage";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function client() {
  return createHttpGafaClient({ apiBaseUrl: "https://buq.partners", companyId: 1 });
}

describe("initialPurchase", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function purchaseWith(paymentData: unknown) {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase_id: 88, checkout_token: "chk_1" }));
    vi.stubGlobal("fetch", fetchMock);

    await client().initialPurchase?.({
      brandSlug: "fitspin",
      locationSlug: "polanco",
      userId: 4412,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 3,
      paymentData,
      checkoutToken: "chk_1",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return new URLSearchParams(String(init.body));
  }

  it("manda payment_data anidado como array PHP: con JSON gafa.fit deja 'Checkout no resuelto'", async () => {
    const body = await purchaseWith({
      stripeToken: "tok_visa",
      card: { id: "card_1", brand: "visa" },
    });

    expect(body.get("payment_data[stripeToken]")).toBe("tok_visa");
    expect(body.get("payment_data[card][id]")).toBe("card_1");
    expect(body.get("payment_data[card][brand]")).toBe("visa");
    expect(body.get("payment_data[card]")).toBeNull();
  });

  it("mantiene los escalares de payment_data tal cual", async () => {
    const body = await purchaseWith({ token: "tok_simple" });

    expect(body.get("payment_data[token]")).toBe("tok_simple");
  });

  it("si GafaPay contesta con texto, va plano como en el fancy v1", async () => {
    const body = await purchaseWith("Se completó el pago.");

    expect(body.get("payment_data")).toBe("Se completó el pago.");
    expect(body.get("payment_data[token]")).toBeNull();
  });

  it("manda las líneas como arrays PHP", async () => {
    const body = await purchaseWith({ token: "tok_simple" });

    expect(body.get("combos_id[0]")).toBe("971");
    expect(body.get("combos_amounts[0]")).toBe("1");
    expect(body.get("checkout_token")).toBe("chk_1");
  });

  /* jQuery ($.param) manda `clave=` vacía cuando el valor es null; si la
     clave falta, Laravel convierte "Undefined array key" en excepción y el
     500 llega con el cargo ya hecho. */
  it("manda TODAS las claves del fancy v1, vacías si no aplican", async () => {
    const body = await purchaseWith("NDk0…recibo");

    expect(body.get("payment_data")).toBe("NDk0…recibo");
    expect(body.get("_token")).toBe("");
    expect(body.get("meeting_data")).toBe("");
    expect(body.get("invited_data")).toBe("");
    expect(body.get("signature")).toBe("");
    expect(body.get("subscriptionId")).toBe("");
    expect(body.get("selected_credit")).toBe("");
    expect(body.get("discountCode")).toBe("");
    expect(body.get("giftCode")).toBe("");
    // Booleanos como los serializa jQuery en v1.
    expect(body.get("subscribe")).toBe("false");
    expect(body.get("set_payment")).toBe("false");
    expect(body.get("test")).toBe("false");
    // Sin meeting: la clave viaja vacía, no ausente.
    expect(body.get("meetings_id")).toBe("");
    expect(body.get("reservations_id")).toBe("");
  });

  it("manda reservations_id cuando la reserva ya existe (v1 getFancyForBuyProduct)", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase_id: 88 }));
    vi.stubGlobal("fetch", fetchMock);

    await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      reservationId: 3509997,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "recibo",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("reservations_id")).toBe("3509997");
    expect(body.get("meetings_id")).toBe("");
  });

  it("manda cart/combo con product_type Eloquent, como el fancy v1", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase_id: 88 }));
    vi.stubGlobal("fetch", fetchMock);

    await client().initialPurchase?.({
      brandSlug: "fitspin",
      locationSlug: "polanco",
      userId: 4412,
      lines: [{ id: 971, type: "combo", amount: 1, name: "1 clase", price: 330, companiesId: 80 }],
      paymentTypeId: 6,
      paymentData: { id: "ch_123" },
      discountCode: "buqmx",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));

    expect(body.get("discountCode")).toBe("buqmx");
    expect(body.get("cart[0][id]")).toBe("971");
    expect(body.get("cart[0][type]")).toBe("combo");
    expect(body.get("cart[0][amount]")).toBe("1");
    expect(body.get("cart[0][name]")).toBe("1 clase");
    expect(body.get("cart[0][price_final]")).toBe("330");
    expect(body.get("cart[0][product_type]")).toBe("App\\Models\\Combos\\Combos");
    expect(body.get("cart[0][companies_id]")).toBe("80");
    expect(body.get("combo[0][id]")).toBe("971");
    expect(body.get("combo[0][product_type]")).toBe("App\\Models\\Combos\\Combos");
    expect(body.get("memberships_id[0]")).toBeNull();
  });

  it("manda giftCode al convertir la compra en GiftCard", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase_id: 88 }));
    vi.stubGlobal("fetch", fetchMock);

    await client().initialPurchase?.({
      brandSlug: "fitspin",
      locationSlug: "polanco",
      userId: 4412,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: { id: "ch_123" },
      giftCode: "K7M2P9QX",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("giftCode")).toBe("K7M2P9QX");
  });
});

describe("reservatePurchase", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTea a /reservate, no a initial-purchase", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase: { id: 88 } }));
    vi.stubGlobal("fetch", fetchMock);

    await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "NDk0MTE4X3x8X2NoXzNVNXJZ",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://buq.partners/api/brand/fitspin/location/fitspin-polanco/reservation/reservate",
    );
    expect(url).not.toContain("initial-purchase");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("payment_data")).toBe("NDk0MTE4X3x8X2NoXzNVNXJZ");
    expect(body.get("users_id")).toBe("370466");
    expect(body.get("payment_types_id")).toBe("6");
  });

  it("lee purchase.id y reservation[0].id como el fancy v1", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          purchase: { id: 494780 },
          reservation: [{ id: 9001, meeting_position: 12 }],
        }),
      ),
    );

    const result = await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      meetingId: 849768,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "recibo",
    });

    expect(result?.purchaseId).toBe(494780);
    expect(result?.reservationId).toBe(9001);
  });

  it("marca isWaitlist cuando reservate mete la clase a la lista", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          purchase: { id: 10 },
          reservation: [{ id: 22, is_waitlist: true }],
        }),
      ),
    );

    const result = await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      meetingId: 849768,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "recibo",
    });

    expect(result?.isWaitlist).toBe(true);
    expect(result?.reservationId).toBe(22);
  });

  it("manda map_objectsSelected cuando hay lugar elegido", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase: { id: 88 }, reservation: [{ id: 1 }] }));
    vi.stubGlobal("fetch", fetchMock);

    await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      meetingId: 849768,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "recibo",
      seatObjectId: 42,
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBe("42");
    expect(body.get("meetings_id")).toBe("849768");
  });

  it("manda varios lugares e invited_data en /reservate", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase: { id: 88 }, reservation: [{ id: 1 }] }));
    vi.stubGlobal("fetch", fetchMock);

    await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      meetingId: 849768,
      lines: [{ id: 971, type: "combo", amount: 3 }],
      paymentTypeId: 6,
      paymentData: "recibo",
      seatObjectIds: [10, 11, 12],
      invitedData: { "1": { name: "Ana", email: "ana@x.com" } },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBe("10");
    expect(body.get("map_objectsSelected[1][id]")).toBe("11");
    expect(body.get("map_objectsSelected[2][id]")).toBe("12");
    expect(body.get("invited_data[1][name]")).toBe("Ana");
    expect(body.get("invited_data[1][email]")).toBe("ana@x.com");
    expect(body.get("combos_amounts[0]")).toBe("3");
  });

  it("no inventa map_objectsSelected si no hay lugar", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase: { id: 88 } }));
    vi.stubGlobal("fetch", fetchMock);

    await client().reservatePurchase?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      userId: 370466,
      meetingId: 849768,
      lines: [{ id: 971, type: "combo", amount: 1 }],
      paymentTypeId: 6,
      paymentData: "recibo",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBeNull();
  });

  it("falla si Buq responde 200 sin compra ni reserva", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({})));

    await expect(
      client().reservatePurchase?.({
        brandSlug: "fitspin",
        locationSlug: "fitspin-polanco",
        userId: 370466,
        lines: [{ id: 971, type: "combo", amount: 1 }],
        paymentTypeId: 6,
        paymentData: "recibo",
      }),
    ).rejects.toThrow(/no confirmó la compra/i);
  });
});

describe("createReservation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("manda el lugar como map_objectsSelected[0][id]", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ reservation: [{ id: 3509997, meeting_position: 42 }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await client().createReservation?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-reforma",
      meetingId: 849768,
      userProfileId: 171227,
      seatObjectId: 42,
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBe("42");
    expect(body.get("meetings_id")).toBe("849768");
    expect(result?.reservationId).toBe(3509997);
  });

  it("omite el lugar si no hay asiento (waitlist)", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ reservation: [{ id: 22, is_waitlist: true }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await client().createReservation?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-reforma",
      meetingId: 849768,
      userProfileId: 171227,
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBeNull();
  });

  it("manda varios lugares e invited_data", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ reservation: [{ id: 1, meeting_position: 10 }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await client().createReservation?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-reforma",
      meetingId: 849768,
      userProfileId: 171227,
      seatObjectIds: [10, 11],
      invitedData: { "1": { name: "Ana", email: "ana@x.com" } },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("map_objectsSelected[0][id]")).toBe("10");
    expect(body.get("map_objectsSelected[1][id]")).toBe("11");
    expect(body.get("invited_data[1][name]")).toBe("Ana");
  });
});

describe("pollInitialPurchaseStatus", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function poll(payload: Record<string, unknown>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(payload)),
    );
    return client().pollInitialPurchaseStatus?.({
      brandSlug: "fitspin",
      locationSlug: "fitspin-polanco",
      checkoutToken: "chk_1",
      pendingPurchaseId: 88,
    });
  }

  it("lee el detalle del fallo de `error`, que es como responde gafa.fit", async () => {
    const status = await poll({ code: -1, error: "Hubo un error en la creación del pago" });

    expect(status?.code).toBe(-1);
    expect(status?.message).toBe("Hubo un error en la creación del pago");
  });

  it("devuelve la reserva cuando ya resolvió", async () => {
    const status = await poll({ code: 1, reservation_id: 77 });

    expect(status?.code).toBe(1);
    expect(status?.reservationId).toBe(77);
  });
});

describe("previewPurchase", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearStoredToken();
  });

  it.each([
    [12.505, "12.51"],
    [12.5, "12.50"],
    [0, null],
    [-1, null],
    [undefined, null],
  ])("envía crédito %s solo si el monto redondeado es positivo", async (usedStoreCredit, serialized) => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ purchase: { id: 88, total: "262.49" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const payload = {
      brandSlug: "fitspin",
      locationSlug: "polanco",
      userId: 4412,
      lines: [{ id: 971, type: "combo" as const, amount: 1 }],
      paymentTypeId: 3,
      usedStoreCredit,
    };
    await expect(client().previewPurchase?.(payload)).resolves.toEqual({ total: 262.49 });
    await expect(client().reservatePurchase?.(payload)).resolves.toMatchObject({ purchaseId: 88, total: 262.49 });
    const [preview, purchase] = fetchMock.mock.calls.map(([, init]) => new URLSearchParams(String(init?.body)));
    expect(preview.get("test")).toBe("true");
    expect(preview.get("used_store_credit")).toBe(serialized);
    expect(purchase.get("used_store_credit")).toBe(serialized);
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("Idempotency-Key")).toBeNull();
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).has("Idempotency-Key")).toBe(false);
    expect(purchase.has("request_reference")).toBe(false);
  });

  it("manda test=true y trata purchase null como éxito (aún no hay cargo)", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ purchase: null, reservation: null }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      client().previewPurchase?.({
        brandSlug: "fitspin",
        locationSlug: "polanco",
        userId: 4412,
        lines: [{ id: 971, type: "combo", amount: 1 }],
        paymentTypeId: 3,
        paymentData: { stripeToken: "tok_no_debe_ir" },
        checkoutToken: "chk_no",
      }),
    ).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/reservation/reservate");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("test")).toBe("true");
    expect(body.get("payment_data")).toBeNull();
    expect(body.get("payment_data[stripeToken]")).toBeNull();
    expect(body.get("checkout_token")).toBeNull();
    expect(body.get("combos_id[0]")).toBe("971");
  });

  it("propaga el 422 de paquete bloqueado o membresía repetida", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponseStatus(
          {
            message: "The given data was invalid.",
            errors: {
              user: ["Lo sentimos, no puedes adquirir esta membresía porque ya cuentas con una igual activa."],
            },
          },
          422,
        ),
      ),
    );

    await expect(
      client().previewPurchase?.({
        brandSlug: "fitspin",
        locationSlug: "polanco",
        userId: 4412,
        lines: [{ id: 358, type: "membership", amount: 1 }],
        paymentTypeId: 3,
      }),
    ).rejects.toThrow(/ya cuentas con una igual activa/);
  });
});

function jsonResponseStatus(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("catálogo con reglas de compra", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearStoredToken();
  });

  it("expone reservations_max del combo (solo una vez = 1)", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponseStatus({
        data: [
          {
            id: 1,
            name: "Clase muestra",
            price: 0,
            price_final: 0,
            reservations_max: 1,
            reservations_min: 1,
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const combos = await client().listCombos("fitspin");
    expect(combos[0]?.reservationsMax).toBe(1);
    expect(combos[0]?.raw?.reservations_max).toBe(1);
  });

  it("hide_in_front no se lista, salvo que un link directo pida includeHidden", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponseStatus({
        data: [
          { id: 1, name: "Público", price: 100, price_final: 100, hide_in_front: 0 },
          { id: 2, name: "Privado", price: 100, price_final: 100, hide_in_front: 1 },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect((await client().listCombos("fitspin")).map((item) => item.id)).toEqual([1]);
    expect((await client().listMemberships("fitspin")).map((item) => item.id)).toEqual([1]);
    expect((await client().listCombos("fitspin", { includeHidden: true })).map((item) => item.id)).toEqual([1, 2]);
    expect(
      (await client().listMemberships("fitspin", { includeHidden: true })).map((item) => item.id),
    ).toEqual([1, 2]);
    expect((await client().listProducts?.("fitspin", { includeHidden: true }))?.map((item) => item.id)).toEqual([1, 2]);
    expect((await client().listProducts?.("fitspin"))?.map((item) => item.id)).toEqual([1]);
  });

  it("subscribable del API: solo 1/'1'/true quedan recurrentes; 0/'0'/false/null no", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponseStatus({
        data: [
          { id: 1, name: "Ilimitada", price: 100, price_final: 100, subscribable: 1 },
          { id: 2, name: "True", price: 100, price_final: 100, subscribable: true },
          { id: 3, name: "String1", price: 100, price_final: 100, subscribable: "1" },
          { id: 4, name: "Buen Fin", price: 100, price_final: 100, subscribable: 0 },
          { id: 5, name: "Off", price: 100, price_final: 100, subscribable: false },
          { id: 6, name: "String0", price: 100, price_final: 100, subscribable: "0" },
          { id: 7, name: "Sin flag", price: 100, price_final: 100 },
          { id: 8, name: "Null", price: 100, price_final: 100, subscribable: null },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const memberships = await client().listMemberships("fitspin");
    expect(memberships.map((item) => [item.id, item.subscribable, item.raw?.subscribable])).toEqual([
      [1, true, 1],
      [2, true, true],
      [3, true, "1"],
      [4, false, 0],
      [5, false, false],
      [6, false, "0"],
      [7, false, undefined],
      [8, false, null],
    ]);
  });

  it("sin sesión pide el catálogo público", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponseStatus({ data: [{ id: 1, name: "Primera vez", price: 100, price_final: 100 }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await client().listCombos("fitspin");
    await client().listMemberships("fitspin");

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes("/combos/userPosibilities"))).toBe(false);
    expect(urls.some((url) => url.includes("/membership/userPosibilities"))).toBe(false);
    expect(urls.some((url) => url.includes("/brand/fitspin/combos?"))).toBe(true);
    expect(urls.some((url) => url.includes("/brand/fitspin/membership?"))).toBe(true);
  });

  it("con sesión pide userPosibilities", async () => {
    writeStoredToken("tok-test");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("userPosibilities")) {
        return jsonResponseStatus({ data: [{ id: 2, name: "Visible", price: 10, price_final: 10 }] });
      }
      return jsonResponseStatus({ data: [{ id: 9, name: "No deberia", price: 10, price_final: 10 }] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const combos = await client().listCombos("fitspin");
    const memberships = await client().listMemberships("fitspin");

    expect(combos[0]?.name).toBe("Visible");
    expect(memberships[0]?.name).toBe("Visible");
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes("/combos/userPosibilities"))).toBe(true);
    expect(urls.some((url) => url.includes("/membership/userPosibilities"))).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok-test");
  });

  it("si el token ya no vale, cae al catálogo público", async () => {
    writeStoredToken("tok-viejo");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("userPosibilities")) return jsonResponseStatus({ message: "Unauthenticated." }, 401);
      return jsonResponseStatus({ data: [{ id: 3, name: "Publico", price: 10, price_final: 10 }] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const combos = await client().listCombos("fitspin");
    expect(combos[0]?.name).toBe("Publico");
  });

  it("recorre las páginas de combos (current_page/last_page en la raíz)", async () => {
    const pages: Record<string, number[]> = {
      "1": [18, 17],
      "2": [16, 15],
      "3": [14],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const page = url.searchParams.get("page") ?? "1";
      const ids = pages[page] ?? [];
      return jsonResponseStatus({
        data: ids.map((id) => ({ id, name: `Combo ${id}`, price: 1, price_final: 1 })),
        current_page: Number(page),
        last_page: 3,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const combos = await client().listCombos("viivra");
    expect(combos.map((combo) => combo.id)).toEqual([18, 17, 16, 15, 14]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url] of fetchMock.mock.calls) {
      expect(String(url)).toContain("per_page=100");
    }
  });

  it("recorre membresías y productos con meta anidada", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page") ?? "1");
      const path = url.pathname;
      if (path.includes("/membership")) {
        const id = page === 1 ? 101 : 102;
        return jsonResponseStatus({
          data: [{ id, name: `Membresía ${id}`, price: 1, price_final: 1 }],
          meta: { current_page: page, last_page: 2 },
        });
      }
      if (path.includes("/product")) {
        const id = page === 1 ? 201 : 202;
        return jsonResponseStatus({
          data: [{ id, name: `Producto ${id}`, price: 1, price_final: 1 }],
          meta: { current_page: page, last_page: 2 },
        });
      }
      return jsonResponseStatus({ data: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const memberships = await client().listMemberships("viivra");
    const products = await client().listProducts("viivra");
    expect(memberships.map((item) => item.id)).toEqual([101, 102]);
    expect(products.map((item) => item.id)).toEqual([201, 202]);
  });

  it("si la respuesta es un array plano, hace un solo GET", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponseStatus([{ id: 7, name: "Combo único", price: 1, price_final: 1 }]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const combos = await client().listCombos("viivra");
    expect(combos).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
