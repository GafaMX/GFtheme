import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, ColorSchemeToggle } from "./sdk/theme/theme";
import { AccountModal } from "./sdk/widgets/AccountModal";
import { CheckoutModal } from "./sdk/widgets/CheckoutModal";
import { HeaderControls } from "./sdk/widgets/HeaderControls";
import { useCartStore } from "./sdk/cart/cartStore";
import type { GafaClient } from "./sdk/client/types";
import { fitspinWordmarkDataUri } from "./demo/fitspinWordmark";
import { TheBaseMatriculaPreview } from "./previewTheBase";
import "./sdk/theme/theme.css";
import "./sdk/widgets/widgets.css";
import "./demo/demo.css";

const inDays = (days: number, hour = 7) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, days % 2 ? 5 : 0, 0, 0);
  return date.toISOString();
};

const isEmptyMode = new URLSearchParams(window.location.search).get("empty") === "1";
const isGuestMode = new URLSearchParams(window.location.search).get("guest") === "1";
const isStoreCreditCheckout = new URLSearchParams(window.location.search).get("checkout") === "credit";

// Mutables a proposito: cancelar/salir de lista de espera modifica estos
// arrays de verdad, para que el preview se comporte como el SDK real en vez
// de re-leer siempre el mismo fixture congelado.
const futureReservations = [
  {
    id: 1,
    serviceName: "Bici PM",
    startsAt: inDays(0, 20),
    locationName: "Lomas",
    staffName: "ISA",
    brandSlug: "fitspin",
    isWaitlist: false,
    isOverbooking: false,
    creditId: 509,
    creditTypeName: "CDMXnew",
    seatLabel: "21",
    qrHash: "demo-hash-1",
    canCancel: true,
    cancelled: false,
  },
  {
    id: 2,
    serviceName: "Fuerza",
    startsAt: inDays(3, 6),
    locationName: "Cancún",
    staffName: "RAD REGINA ALBOR",
    brandSlug: "fitspin",
    isWaitlist: false,
    isOverbooking: true,
    creditId: null,
    creditTypeName: null,
    seatLabel: "22",
    qrHash: "demo-hash-2",
    canCancel: true,
    cancelled: false,
  },
  {
    id: 3,
    serviceName: "Sculpt",
    startsAt: inDays(5, 8),
    locationName: "Lomas",
    staffName: "NAT",
    brandSlug: "fitspin",
    isWaitlist: true,
    isOverbooking: false,
    waitlistPosition: "2",
    canCancel: true,
    cancelled: false,
  },
  {
    id: 4,
    serviceName: "Bici AM",
    startsAt: inDays(6, 6),
    locationName: "Lomas",
    staffName: "Pollo",
    brandSlug: "fitspin",
    isWaitlist: false,
    isOverbooking: false,
    cancelled: true,
  },
];

const pastReservations = Array.from({ length: 16 }, (_, i) => ({
  id: 20 + i,
  serviceName: i % 3 === 0 ? "Fuerza" : "Bici AM",
  startsAt: inDays(-(i + 1), 7),
  locationName: i % 2 ? "Cancún" : "Lomas",
  staffName: i % 2 ? "ISA" : "Pau J",
  brandSlug: "fitspin",
  meetingId: 800 + i,
  staffId: i % 2 ? 4 : 7,
  isWaitlist: false,
  isOverbooking: false,
  creditId: 2,
  creditTypeName: "CDMXnew",
  cancelled: i < 3,
}));

const previewRatings = new Map<number, { reservationId: number; classStars?: number | null; staffStars?: number | null; comment?: string | null }>([
  [24, { reservationId: 24, classStars: 5, staffStars: 4, comment: "Ritmo perfecto" }],
]);
const isRatingsPreview =
  Boolean((window as { __GAFA_RATINGS_PREVIEW__?: boolean }).__GAFA_RATINGS_PREVIEW__) ||
  new URLSearchParams(window.location.search).has("ratings");
const ratingsMode = new URLSearchParams(window.location.search).get("ratings");
const previewClassRatings =
  ratingsMode === "0"
    ? null
    : isRatingsPreview || ratingsMode
      ? {
          enabled: true as const,
          rateClass: true,
          rateCoach: true,
          promptAfterClass: ratingsMode !== "historial",
        }
      : null;
/** Reserva mock cuyo POST simula que el Hub aún no puede guardar. */
const RATINGS_ERROR_RESERVATION_ID = 25;
const failAllRatingPosts = ratingsMode === "error";

const client = {
  getProfile: async () => {
    if (isGuestMode) throw new Error("Sin sesión");
    return {
      id: 1,
      name: "Gabriel Arrechea",
      email: "gabriel+fitspin@buq.mx",
      firstName: "Gabriel",
      lastName: "Arrechea",
      storeCreditTotal: isEmptyMode ? "0" : "350",
      memberSince: inDays(-370),
      phone: "5511223344",
      customFields: { 47: { 21272: "5522334455" } },
    };
  },
  listBrands: async () => [{ id: 1, name: "Fitspin", slug: "fitspin" }],
  listLocations: async () => [{ id: 122, name: "Lomas", slug: "lomas", brandSlug: "fitspin" }],
  listCombos: async () => [
    { id: 1, name: "SCULPT", type: "combo" as const, price: 275, priceFinal: 275, priceLabel: "$275", expirationDays: 30 },
    { id: 2, name: "5 Clases Pop Up Reforma", type: "combo" as const, price: 2500, priceFinal: 2500, priceLabel: "$2,500", expirationDays: 60 },
    { id: 3, name: "1 clase", type: "combo" as const, price: 280.5, priceFinal: 280.5, priceLabel: "$280.50", expirationDays: 30 },
    { id: 4, name: "10 clases", type: "combo" as const, price: 2400, priceFinal: 2400, priceLabel: "$2,400", expirationDays: 90 },
  ],
  listMemberships: async () => [
    { id: 9, name: "Ilimitada mensual", type: "membership" as const, price: 1899, priceFinal: 1899, priceLabel: "$1,899", expirationDays: 30 },
    { id: 10, name: "Trimestral", type: "membership" as const, price: 4999, priceFinal: 4999, priceLabel: "$4,999", expirationDays: 90 },
  ],
  listProducts: async () => [
    { id: 9, name: "Agua", type: "product" as const, price: 40, priceFinal: 40, priceLabel: "$40" },
    { id: 50, name: "Botella", type: "product" as const, price: 350, priceFinal: 350, priceLabel: "$350" },
  ],
  listRegistrationFields: async () => [
    {
      id: 47,
      name: "Información adicional",
      description: "Lo que la marca pide además de los datos de siempre.",
      fields: [
        { id: 21272, name: "Teléfono de emergencia", type: "number", required: true, options: [] },
        { id: 21274, name: "CUMPLEAÑOS", type: "date", required: true, options: [] },
        {
          id: 21273,
          name: "¿Cómo nos conociste?",
          type: "text",
          required: false,
          helpText: "Nos ayuda a saber dónde invertir.",
          options: [
            { id: 1, name: "Instagram" },
            { id: 2, name: "Un amigo" },
            { id: 3, name: "Pasé por el estudio" },
          ],
        },
      ],
    },
  ],
  listUserCredits: async () =>
    isEmptyMode
      ? []
      : [
          { id: 101, creditTypeId: 509, name: "1 clase", total: 1, expiresAt: inDays(28) },
          { id: 102, creditTypeId: 509, name: "1 clase", total: 1, expiresAt: inDays(29) },
          { id: 103, creditTypeId: 509, name: "1 clase", total: 1, expiresAt: inDays(30) },
          { id: 104, creditTypeId: 509, name: "5 Clases", total: 1, expiresAt: inDays(52) },
        ],
  listUserMemberships: async () => (isEmptyMode ? [] : [{ id: 9, name: "Ilimitada mensual", expiresAt: inDays(18) }]),
  // Mutable de verdad (no un fixture que se re-lee igual siempre): cancelar
  // en el preview debe verse, si no parece que el boton "no hace nada" aunque
  // el diálogo si haya cerrado.
  listUserReservations: async (_slug: string, scope: string) => {
    if (isEmptyMode) return [];
    // Copia nueva en cada llamada: si se devuelve la MISMA referencia del
    // array mutado, React Query no la distingue de la anterior y los
    // useMemo de "proximas"/"canceladas" en ProfileWidget quedan
    // obsoletos aunque el objeto ya cambio por dentro.
    return scope === "future" ? futureReservations.map((r) => ({ ...r })) : pastReservations.map((r) => ({ ...r }));
  },
  listUserPurchases: async () =>
    isEmptyMode
      ? []
      : [
          {
            id: 1,
            name: "Paquete 10 clases",
            total: 2400,
            currencyPrefix: "$",
            createdAt: inDays(-20),
            status: "Pagada",
            paymentType: "Tarjeta",
            locationName: "Lomas",
          },
          {
            id: 2,
            name: "Ilimitada mensual",
            total: 1899,
            currencyPrefix: "$",
            createdAt: inDays(-52),
            status: "Pagada",
            paymentType: "Tarjeta",
          },
        ],
  getUserActivityTotals: async () =>
    isEmptyMode
      ? {
          reservedCount: 0,
          attendedCount: 0,
          noShowCount: 0,
          cancelledCount: 0,
          attendedMinutes: 0,
          favoriteStaff: [],
          favoriteSchedules: [],
        }
      : {
          reservedCount: 42,
          attendedCount: 38,
          noShowCount: 2,
          cancelledCount: 4,
          attendedMinutes: 1710,
          favoriteStaff: ["ISA", "Pau J"],
          favoriteSchedules: ["6:00 a.m.", "8:15 p.m."],
        },
  cancelReservation: async (_brandSlug: string, id: number) => {
    const reservation = futureReservations.find((r) => r.id === id);
    if (reservation) reservation.cancelled = true;
  },
  cancelWaitlist: async (_brandSlug: string, id: number) => {
    const index = futureReservations.findIndex((r) => r.id === id);
    if (index !== -1) futureReservations.splice(index, 1);
  },
  updateProfile: async () => ({ id: 1, name: "Gabriel Arrechea", email: "gabriel+fitspin@buq.mx" }),
  getReservationRating: async (_slug: string, id: number) => previewRatings.get(Number(id)) ?? null,
  submitReservationRating: async (payload: {
    reservationId: number;
    classStars?: number | null;
    staffStars?: number | null;
    comment?: string;
  }) => {
    if (failAllRatingPosts || Number(payload.reservationId) === RATINGS_ERROR_RESERVATION_ID) {
      throw new Error("El estudio aún no puede guardar calificaciones.");
    }
    const saved = {
      reservationId: payload.reservationId,
      classStars: payload.classStars,
      staffStars: payload.staffStars,
      comment: payload.comment ?? null,
    };
    previewRatings.set(payload.reservationId, saved);
    return saved;
  },
  logout: async () => undefined,
  register: async () => undefined,
  login: async () => ({ access_token: "preview" }),
  getCheckoutConfig: async () => ({
    brandSlug: "fitspin",
    locationSlug: "lomas",
    currency: { prefix: "$", suffix: "MXN", code: "MXN", locale: "es-MX" },
    paymentMethods: [{ id: 3, name: "Tarjeta", slug: "stripe" }],
    giftCardsEnabled: true,
    discountCodesEnabled: true,
    canRedeemStoreCredit: isStoreCreditCheckout,
    storeCreditBalance: isStoreCreditCheckout ? 1500 : 0,
    combos: [],
    memberships: [],
    products: [
      { id: 50, name: "Botella", type: "product" as const, price: 350, priceFinal: 350, priceLabel: "$350" },
    ],
    gafapayClientId: "1",
    gafapayClientSecret: "x",
    companiesId: 1,
    locationId: 122,
    urls: {
      reservation: "https://example.test/reservate",
      initialPurchase: "https://example.test/purchase",
      initialPurchaseStatus: "https://example.test/status",
      checkDiscountCode: "https://example.test/check-discount",
    },
  }),
  checkDiscountCode: async ({ code }: { code: string }) => {
    const normalized = code.trim().toUpperCase();
    if (normalized === "GRATIS" || normalized === "FREE") {
      return {
        valid: true,
        code,
        discountType: "percent",
        discountNumber: 100,
        label: "Pedido cubierto",
      };
    }
    return { valid: code.length > 2, code, discountAmount: 50, label: "Promo demo" };
  },
  reservatePurchase: async () => ({ purchaseId: 88 }),
  previewPurchase: async () => undefined,
} as unknown as GafaClient;

/** El preview no carga reCAPTCHA de Google: el default del SDK ya cubre prod. */
const previewCaptcha = { execute: async () => "preview-captcha" };

function Preview() {
  const params = new URLSearchParams(window.location.search);
  const checkoutMode = params.get("checkout");
  const isBaseTheme = params.get("theme") === "base";
  const previewColors = isBaseTheme
    ? {
        brand: "#F3D15E",
        accent: "#F3D15E",
        background: "#171C35",
        surface: "#1E2444",
        surfaceRaised: "#252C50",
        text: "#FFFFFF",
        mutedText: "#AEB4CB",
        border: "#394165",
        inputBackground: "#171C35",
        inputText: "#FFFFFF",
        inputBorder: "#394165",
      }
    : { brand: "#f2b705", accent: "#111827" };
  const previewScheme =
    params.get("light") === "1" ? "light" : params.get("dark") === "1" || isBaseTheme ? "dark" : "light";
  const [open, setOpen] = useState(params.get("closed") !== "1" && !checkoutMode);
  const [checkoutOpen, setCheckoutOpen] = useState(Boolean(checkoutMode));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });

  useEffect(() => {
    if (isEmptyMode) return;
    useCartStore.setState({
      lines: [
        {
          key: "fitspin:combo:971",
          id: 971,
          type: "combo",
          name: "1 clase",
          price: 280.5,
          priceLabel: "$280.50",
          amount: 1,
          brandSlug: "fitspin",
          expirationLabel: "Expira en 30 días",
        },
        {
          key: "fitspin:combo:972",
          id: 972,
          type: "combo",
          name: "1 Clase Cancún",
          price: 280.5,
          priceLabel: "$280.50",
          amount: 1,
          brandSlug: "fitspin",
          expirationLabel: "Expira en 30 días",
        },
        {
          key: "fitspin:combo:973",
          id: 973,
          type: "combo",
          name: "10 clases",
          price: 782,
          priceLabel: "$782",
          amount: 1,
          brandSlug: "fitspin",
          expirationLabel: "Expira en 90 días",
        },
      ],
      reservation: null,
    });
  }, []);

  return (
    <ThemeProvider
      theme={{
        colors: previewColors,
        colorScheme: previewScheme,
        allowUserColorScheme: false,
        logoMaxWidth: 220,
        logoMaxHeight: 110,
        logoUrl: fitspinWordmarkDataUri("#111827"),
        logoUrlDark: fitspinWordmarkDataUri("#fffaf4", "#d1d5db"),
      }}
    >
      <QueryClientProvider client={queryClient}>
        <div className="demo-root" data-ratings-preview={isRatingsPreview ? "true" : undefined}>
          {isRatingsPreview ? (
            <div className="matricula-test-banner" role="status">
              DEMO MOCK — no pega a producción. En el historial toca “Calificar” para abrir el popup. La tarjeta calificada muestra la nota de clase y la del coach.
              El POST de la reserva 25 (Bici AM) simula el error. Variantes: ?ratings=prompt · ?ratings=historial · ?ratings=error
            </div>
          ) : null}
          <header className="demo-header">
            <div className="demo-header__inner">
              <span className="demo-logo">Fitspin</span>
              <ColorSchemeToggle />
              <HeaderControls
                client={client}
                onOpenAccount={() => setOpen(true)}
                onOpenCart={() => undefined}
              />
            </div>
          </header>
          <main className="demo-main" style={{ minHeight: "70vh" }} />
          <AccountModal
            client={client}
            captcha={previewCaptcha}
            open={open}
            onClose={() => setOpen(false)}
            title="Fitspin"
            classRatings={previewClassRatings}
            initialTab={isRatingsPreview ? "classes" : undefined}
            initialClassScope={isRatingsPreview ? "history" : undefined}
            onExplorePackages={() => window.alert("Ir a paquetes (demo)")}
          />
          {checkoutOpen ? (
            <CheckoutModal
              client={client}
              captcha={previewCaptcha}
              brandSlug="fitspin"
              locationSlug="lomas"
              locationName="Lomas"
              skipCatalog={checkoutMode === "pay" || isStoreCreditCheckout}
              mockPay={isStoreCreditCheckout || undefined}
              onClose={() => setCheckoutOpen(false)}
            />
          ) : null}
        </div>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

const isMatriculaPreview =
  Boolean((window as { __GAFA_MATRICULA_PREVIEW__?: boolean }).__GAFA_MATRICULA_PREVIEW__) ||
  new URLSearchParams(window.location.search).get("matricula") === "1" ||
  new URLSearchParams(window.location.search).get("brand") === "the-base";

createRoot(document.getElementById("app")!).render(
  isMatriculaPreview && !isStoreCreditCheckout ? <TheBaseMatriculaPreview /> : <Preview />,
);
