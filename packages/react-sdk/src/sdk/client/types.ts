export type Brand = {
  id: number;
  name: string;
  slug: string;
  /** `pic` publico de la marca (logo del estudio). */
  logoUrl?: string;
  /** `America/Cancun`, `America/Mexico_City`… */
  timeZone?: string;
  /** Link a terminos y condiciones (admin de la marca). */
  termsConditionsLink?: string | null;
  gafapayBrandId?: number | null;
  gafapayClientId?: string | null;
  /** La API lo expone en el payload publico de marca; el fancy v1 lo usa igual. */
  gafapayClientSecret?: string | null;
  /** Prefijo/código de la marca (Q/GTQ, €/EUR, $/MXN). */
  currency?: CheckoutCurrency;
  storeCreditCurrency?: CheckoutCurrency | null;
};

export type Location = {
  id: number;
  name: string;
  slug: string;
  brandSlug?: string;
  brand?: Brand;
  /** Cuantos dias hacia adelante publica horarios esta sede (calendar_days). */
  calendarDays?: number;
};

export type Service = {
  id: number;
  name: string;
  description?: string;
  durationMinutes?: number;
};

export type StaffMember = {
  id: number;
  name: string;
  lastname?: string;
  /** Título / apodo del coach. Si viene, el calendario lo muestra en lugar del nombre. */
  job?: string | null;
  apodo?: string | null;
  bio?: string;
  photoUrl?: string;
};

export type Meeting = {
  id: number;
  name: string;
  brandSlug?: string;
  startsAt: string;
  /** Zona horaria de la sede. La API la manda por reunion. */
  timezone?: string;
  start?: string;
  start_date?: string;
  startTime?: string;
  timeLabel?: string;
  endsAt?: string;
  durationMinutes?: number;
  description?: string;
  service?: Service;
  serviceId?: string | number;
  serviceName?: string;
  staff?: StaffMember;
  staffId?: string | number;
  staffName?: string;
  location?: Location;
  locationSlug?: string;
  available?: number;
  capacity?: number;
  isReserved?: boolean;
  passed?: boolean;
  /**
   * Si la clase usa mapa de salón. Viene del listado (`maps_id`, `has_map`,
   * `room.maps_id`…). `undefined` = el listado no lo dijo; el modal sencillo
   * no se abre “fancy” hasta que el contexto confirme el mapa.
   */
  hasSeatMap?: boolean;
  /**
   * Si el listado o el create-form-template dicen que esta clase acepta
   * lista de espera. `undefined` = no lo dijeron; no habilita waitlist.
   */
  waitlistAvailable?: boolean;
  /** Calendar opt-in for brands whose listing omits waitlist eligibility. */
  legacyWaitlist?: boolean;
  availability?:
    | "available"
    | "waitlist"
    | "sold-out"
    | {
    capacity?: number;
    reserved?: number;
    waitlist?: number;
      };
};

export type GafaMeeting = Meeting;

export type CatalogItem = {
  id: number;
  name: string;
  description?: string;
  price?: number;
  /** Precio final tras descuento de catalogo (si aplica). */
  priceFinal?: number;
  priceLabel?: string;
  compareAtPriceLabel?: string;
  currency?: string;
  ctaLabel?: string;
  type?: "combo" | "membership" | "product" | "service" | "staff";
  expirationDays?: number;
  hasDiscount?: boolean;
  credits?: number;
  /** Membresia / paquete suscribible (pago recurrente). */
  subscribable?: boolean;
  /**
   * Máximo de unidades que el usuario puede tener en total
   * (`reservations_max` de gafa.fit). El catálogo no dice cuántas ya
   * compró: el carrito capea en este número. 0 en el backend bloquea el
   * paquete; no es “sin tope”.
   */
  reservationsMax?: number | null;
  /**
   * JSON original del item tal como lo entrega gafa.fit. El fancy v1 manda el
   * objeto COMPLETO en `cart`/`combo` (con credits, expiration_days, etc.);
   * `/reservate` puede tronar si le faltan claves.
   */
  raw?: Record<string, unknown>;
};

export type UserProfile = {
  id: number;
  name: string;
  email: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string | null;
  gender?: string | null;
  phone?: string | null;
  address?: string | null;
  externalNumber?: string | null;
  internalNumber?: string | null;
  postalCode?: string | null;
  municipality?: string | null;
  city?: string | null;
  creditsLabel?: string;
  photoUrl?: string;
  /** Credito en tienda (wallet), formateado como lo manda el API. */
  storeCreditTotal?: string;
  memberSince?: string;
  /**
   * Valores guardados de los campos especiales de la marca, indexados por
   * grupo y campo. Vacio si el API no los devuelve en `/me`.
   */
  customFields?: CustomFieldValues;
  /**
   * Numero de tarjeta de torniquete (`GET /api/me` → `turnstile_card_no`).
   * Lo genera el backend (7-8 digitos) solo para marcas en TURNSTILE_BRANDS.
   * `null` / ausente = esta marca no usa torniquete; no calcularlo aqui.
   */
  turnstileCardNo?: string | null;
};

export type UserCredit = {
  /**
   * Identificador unico del paquete comprado (`purchase_items_id`).
   * Varias compras del mismo tipo interno (`CDMXnew`) tienen el mismo
   * `creditTypeId` pero ids distintos: el perfil debe pintarlas por separado.
   */
  id: number;
  /** `credits.id` interno del estudio. Sirve para cruzar reservas, no para agrupar la UI. */
  creditTypeId?: number;
  name: string;
  total: number;
  expiresAt?: string;
};

export type UserMembership = {
  id: number;
  name: string;
  /** `memberships.id` del catálogo. El `id` de arriba es el registro del usuario. */
  membershipId?: number;
  startedAt?: string;
  expiresAt?: string;
  /** Marca de la membresía; el cambio de tarjeta va por marca. */
  brandSlug?: string;
  /**
   * gafa.fit `auto_renews`: la membresía se cobra sola en cada periodo.
   * Solo con `true` el perfil ofrece «Cambiar tarjeta».
   */
  autoRenews?: boolean;
  /**
   * gafa.fit `next_payment`: el siguiente cobro de la suscripción. Solo si viene completo
   * (fecha + monto + moneda) el perfil muestra «Próximo cobro». No se deduce de `expiresAt`
   * ni del precio del catálogo.
   */
  nextPayment?: MembershipNextPayment;
  /** gafa.fit `card`: la tarjeta con la que se cobra la suscripción. Sin `last4` no se muestra. */
  card?: MembershipCardInfo;
  /**
   * gafa.fit `renewal_status` (Atlas #137). Si no viene, el perfil no ofrece cancelar la renovación.
   * `cancelled`: la renovación ya se canceló y la membresía sigue activa hasta `expiresAt`.
   */
  renewalStatus?: MembershipRenewalStatus;
  /** gafa.fit `can_cancel_renewal`. Solo `true` junto con `renewalStatus: "active"` muestra el botón. */
  canCancelRenewal?: boolean;
};

export type MembershipRenewalStatus = "active" | "cancelled" | "none" | "unknown";

/** Respuesta de `POST /api/me/brand/{brand}/memberships/{id}/cancel-renewal` (idempotente). */
export type CancelMembershipRenewalResult = {
  renewalStatus: MembershipRenewalStatus;
  canCancelRenewal: boolean;
  autoRenews: boolean;
  nextPayment: MembershipNextPayment | null;
  /** Fecha calendario `YYYY-MM-DD` (a diferencia del GET, que manda Carbon ISO-8601 UTC). */
  expirationDate?: string;
};

export type MembershipNextPayment = {
  /** `YYYY-MM-DD` (o fecha-hora ISO) del siguiente cobro. */
  date: string;
  /** Monto en unidades de la moneda (1299 = 1,299.00), no en centavos. */
  amount: number;
  /** Código ISO 4217, p. ej. `MXN`. */
  currency: string;
};

export type MembershipCardInfo = {
  brand?: string;
  /** Últimos 4 dígitos. */
  last4: string;
};

/**
 * Formulario de cambio de tarjeta de una membresía (SetupIntent de Stripe).
 * Guardar la tarjeta no cobra nada.
 */
export type MembershipCardChangeForm = {
  publishableKey: string;
  /** Cuenta conectada de Stripe de la marca, si aplica. */
  stripeAccount?: string;
  clientSecret: string;
  setupIntentId: string;
};

/** La tarjeta que queda para los próximos cobros de la membresía. */
export type MembershipCardChangeResult = {
  cardBrand?: string;
  last4?: string;
};

export type UserReservation = {
  id: number;
  serviceName: string;
  startsAt: string;
  /** Zona horaria de la sede. Sin esto la clase se pinta en la hora del navegador. */
  timezone?: string;
  locationName?: string;
  staffName?: string;
  /** `meetings.id` de la clase. Vincula la reserva con el calendario y las calificaciones. */
  meetingId?: number;
  /** Coach (o suplente) de esa meeting. */
  staffId?: number;
  brandSlug: string;
  isWaitlist: boolean;
  isOverbooking: boolean;
  /**
   * Id del TIPO de credito con el que se pago (null = se pago con membresia).
   * Sirve para resolver contra los creditos del usuario el nombre del paquete,
   * que es lo unico que el socio reconoce.
   */
  creditId?: number | null;
  /**
   * Nombre del TIPO de credito tal cual lo manda el API (`credit.name`, ej.
   * "CDMXnew"). Es una etiqueta de gestion interna del estudio: NO mostrarla al
   * socio. Ver docs/creditos-vs-paquetes.md.
   */
  creditTypeName?: string | null;
  waitlistPosition?: string;
  /** Lugar/spot en el mapa (ej. "14"). */
  seatLabel?: string;
  /** Hash para generar el QR de acceso a la clase. */
  qrHash?: string;
  cancelled?: boolean;
  canCancel?: boolean;
  cancelableUntil?: string;
  refundableUntil?: string;
  cancellationWithoutCredit?: boolean;
};

export type ClassRating = {
  reservationId: number;
  meetingId?: number;
  staffId?: number;
  classStars?: number | null;
  staffStars?: number | null;
  comment?: string | null;
  submittedAt?: string;
};

export type SubmitClassRatingPayload = {
  brandSlug: string;
  reservationId: number;
  meetingId?: number;
  meetingName?: string;
  staffId?: number;
  staffName?: string;
  classStars?: number | null;
  staffStars?: number | null;
  comment?: string;
};

export type UserPurchase = {
  id: number;
  name: string;
  total: number;
  currencyPrefix?: string;
  createdAt?: string;
  locationName?: string;
  status?: string;
  paymentType?: string;
  itemType?: string;
  itemId?: number;
  items?: Array<{
    id?: number;
    name?: string;
    type?: string;
    productType?: string;
    membershipId?: number;
  }>;
};

/** KPIs de actividad del usuario (`GET /api/me/totals`). */
export type UserActivityTotals = {
  reservedCount: number;
  attendedCount: number;
  noShowCount: number;
  cancelledCount: number;
  attendedMinutes: number;
  favoriteStaff: string[];
  favoriteSchedules: string[];
};

export type UpdateProfilePayload = {
  firstName?: string;
  lastName?: string;
  email?: string;
  birthDate?: string;
  gender?: string;
  phone?: string;
  address?: string;
  externalNumber?: string;
  internalNumber?: string;
  postalCode?: string;
  municipality?: string;
  city?: string;
  password?: string;
  passwordConfirmation?: string;
  /** Campos especiales de la marca, indexados por grupo y campo. */
  customFields?: CustomFieldValues;
};

export type GafaUser = UserProfile;

export type GafaClientOptions = {
  apiBaseUrl: string;
  companyId: number;
  publicClientId?: string | number;
  clientSecret?: string;
};

export type AuthCredentials = {
  email: string;
  password: string;
};

export type RegisterPayload = {
  email: string;
  password: string;
  passwordConfirmation: string;
  firstName: string;
  lastName?: string;
  birthDate?: string;
  gender?: "male" | "female";
  captchaToken: string;
  /** Valores de los campos especiales, indexados por id de grupo y de campo. */
  customFields?: CustomFieldValues;
};

/**
 * Campos extra que cada marca configura desde gafa.fit (telefono, como nos
 * conociste, etc.). El registro no se puede completar sin los que son
 * obligatorios, asi que el SDK tiene que pintarlos aunque no los conozca de
 * antemano.
 */
export type CustomFieldGroup = {
  id: number;
  name: string;
  description?: string | null;
  fields: CustomField[];
};

export type CustomField = {
  id: number;
  name: string;
  type: string;
  required: boolean;
  helpText?: string | null;
  defaultValue?: string | null;
  options: Array<{ id: number; name: string }>;
};

export type CustomFieldValues = Record<string, Record<string, string>>;

export type PasswordResetRequestPayload = {
  email: string;
  returnUrl: string;
};

export type PasswordResetPayload = {
  email: string;
  password: string;
  passwordConfirmation: string;
  token: string;
};

export type CheckoutPayload = {
  brandSlug: string;
  locationId?: string | number;
  userId?: string | number;
  targetSelector?: string;
  payload: Record<string, unknown>;
};

export type ReservationCheckoutPayload = {
  meetingId: string | number;
  brandSlug: string;
  locationSlug: string;
  userId?: string | number;
  targetSelector?: string;
};

/** Metodo de pago activo en front (pivot.front === 1) para la marca/sede. */
export type FrontPaymentMethod = {
  id: number;
  name: string;
  slug: string;
  gafapayId?: number | null;
  order?: number;
};

export type CheckoutCurrency = {
  prefix: string;
  suffix: string;
  code: string;
  locale?: string;
};

/**
 * Config de checkout nativo sacada del create-form-template + brand:
 * metodos front, URLs de compra/descuento/gift, terminos y los productos
 * VALIDOS para la clase (combosSelection / membershipSelection).
 */
export type CheckoutConfig = {
  brandSlug: string;
  locationSlug: string;
  meetingId?: number;
  currency: CheckoutCurrency;
  /** Explicit studio currency, or null when the legacy formatter supplied a fallback. */
  storeCreditCurrency?: CheckoutCurrency | null;
  paymentMethods: FrontPaymentMethod[];
  termsConditionsLink?: string | null;
  giftCardsEnabled: boolean;
  discountCodesEnabled: boolean;
  canRedeemStoreCredit: boolean;
  /** Saldo del bloque `user` de create-form-template. */
  storeCreditBalance?: number;
  /** Minimum card charge in the studio currency, expressed in major units. */
  minimumCardCharge?: number;
  /** Solo lo que la clase acepta; en checkout sin clase, el catalogo completo. */
  combos: CatalogItem[];
  memberships: CatalogItem[];
  products: CatalogItem[];
  /** Credenciales del script de GafaPayFront (data-gafapay-config). */
  gafapayClientId?: string | null;
  gafapayClientSecret?: string | null;
  /** Datos que GafaPayFront necesita en generalData. */
  companiesId?: number;
  locationId?: number;
  userProfileId?: number;
  usersId?: number;
  /** CSRF del create-form-template; v1 lo manda como `_token`. */
  csrfToken?: string;
  urls: {
    /**
     * `urlReservation` del fancy: POST `/reservation/reservate`.
     * Con Stripe/PayPal, BuySystemStep manda el carrito aquí (paymentByCard /
     * paymentByToken). `initial-purchase` es solo el checkout alojado (Recurrente).
     */
    reservation: string;
    initialPurchase: string;
    initialPurchaseStatus: string;
    checkDiscountCode?: string;
    checkGiftCode?: string;
    generateGiftCode?: string;
  };
};

export type DiscountCodeResult = {
  valid: boolean;
  code: string;
  label?: string;
  message?: string;
  /** `percent` | `price` — contrato del fancy v1 / gafa.fit. */
  discountType?: string;
  discountNumber?: number;
  /** Monto a restar del total (si el API o el mock lo mandan ya calculado). */
  discountAmount?: number;
  raw?: unknown;
};

export type GiftCodeResult = {
  /**
   * `true` si el código YA existe como gift card.
   * En checkout v1 eso significa ocupado: Convertir en GiftCard necesita uno libre.
   */
  valid: boolean;
  code: string;
  label?: string;
  balance?: number;
  message?: string;
  httpStatus?: number;
  raw?: unknown;
};

export type CartLineType = "combo" | "membership" | "product";

export type InitialPurchasePayload = {
  brandSlug: string;
  locationSlug: string;
  userId: number;
  meetingId?: number;
  /**
   * Reserva ya creada (thank you / compra extra). v1 lo manda como
   * `reservations_id` en `getFancyForBuyProduct`. No se combina con
   * `meetingId`: eso volvería a reservar la clase.
   */
  reservationId?: number;
  /**
   * Lineas del carrito. El fancy v1 manda cada item completo en `cart` /
   * `combo` / `membership` / `product` (id, amount, name, price_final,
   * product_type Eloquent). Sin eso gafa.fit puede responder 500 después de
   * que Stripe ya cobró.
   */
  lines: Array<{
    id: number;
    type: CartLineType;
    amount: number;
    name?: string;
    price?: number;
    companiesId?: number;
    /** JSON original del item (v1 manda el combo entero en el cart). */
    raw?: Record<string, unknown>;
  }>;
  paymentTypeId: number;
  /** Lo que GafaPay entrega en `message`: objeto o texto, sin envolver. */
  paymentData?: unknown;
  /** Id de suscripción de GafaPay (Recurrente); v1 lo manda top-level. */
  subscriptionId?: string | number | null;
  /** CSRF del create-form-template (`_token` en v1). */
  csrfToken?: string | null;
  discountCode?: string | null;
  giftCode?: string | null;
  usedStoreCredit?: number;
  /**
   * SOLO para el checkout alojado (Recurrente), donde el token lo emite la
   * pasarela al abrirse. Mandarlo en un cobro normal hace que gafa.fit registre
   * la compra como "Checkout de Recurrente" y la deje en "Checkout no resuelto":
   * cobro hecho, sin créditos ni reserva.
   */
  checkoutToken?: string | null;
  selectedCredit?: string;
  seatObjectId?: number;
  /** Varios lugares (invitados). Si viene, gana sobre `seatObjectId`. */
  seatObjectIds?: number[];
  /** Nombre/mail opcionales por índice de lugar (el 0 es el anfitrión). */
  invitedData?: Record<string, { name: string; email: string }>;
  subscribe?: boolean;
  setPayment?: boolean;
  /**
   * Mismo POST que el fancy v1 al abrir el paso de pago (`test: true`).
   * Buq corre canBuy / membresía duplicada y corta antes de crear la compra.
   */
  dryRun?: boolean;
};

export type InitialPurchaseResult = {
  purchaseId?: number | null;
  checkoutToken?: string | null;
  total?: number;
  /** Lo que `reservate` devuelve en `reservation[0].id` (compra + clase). */
  reservationId?: number;
  /** Si el servidor metió la clase en waitlist (`reservation[0].is_waitlist`). */
  isWaitlist?: boolean;
  raw?: unknown;
};

export type InitialPurchaseStatus = {
  /** 1 = ok, 0 = pending, -1 = error (contrato fancy). */
  code: number;
  message?: string;
  reservationId?: number;
  raw?: unknown;
};

/**
 * Como ubicar una clase suelta. Marca y sede son opcionales: sin ellas se
 * busca en las sedes publicadas de la compañia, que es lo que un sitio de un
 * solo estudio espera al pasar nada mas el id.
 */
export type MeetingLookup = {
  meetingId: string | number;
  brandSlug?: string;
  locationSlug?: string;
  locationId?: string | number;
};

export type MeetingFilters = {
  brandId?: string | number;
  locationId?: string | number;
  serviceId?: string | number;
  staffId?: string | number;
  roomId?: string | number;
  from?: string;
  to?: string;
  startDate?: string;
  endDate?: string;
};

/** Un objeto del mapa de salon (bici, tapete, coach, etc.). */
export type SeatMapObject = {
  /** maps_objects_id: es lo que se manda al reservar. */
  id: number;
  row: number;
  column: number;
  width: number;
  height: number;
  /** Numero visible del lugar ("1", "37"). Vacio para objetos decorativos. */
  label: string;
  /** "public" = reservable; "coach" y otros son decorativos. */
  type: string;
  isBlocked: boolean;
  isOccupied: boolean;
  /** Imagenes que la marca sube por tipo de spot: vacio / ocupado / elegido. */
  image?: string | null;
  imageDisabled?: string | null;
  imageSelected?: string | null;
};

export type SeatMap = {
  id: number;
  name: string;
  rows: number;
  columns: number;
  capacity: number;
  objects: SeatMapObject[];
};

/**
 * Una forma de pagar la reserva que el usuario YA tiene: un paquete con
 * creditos o una membresia. `id` es el valor exacto que el backend espera en
 * `selected_credit` (formato del fancy legacy).
 */
export type ReservationPaymentOption = {
  id: string;
  kind: "credit" | "membership";
  /** Nombre del paquete comprado o de la membresia (lo que le importa al usuario). */
  name: string;
  /** Tipo de credito interno (ej. "CDMXnew"), informativo. */
  creditName?: string;
  /** Creditos restantes ANTES de esta reserva (solo kind=credit). */
  remaining?: number;
  expiresAt?: string;
};

/**
 * Todo lo necesario para reservar un meeting de forma nativa. Sale del
 * create-form-template del servidor (el mismo que alimenta al fancy legacy),
 * parseado a datos: mapa del salon con ocupados, creditos validos y perfil.
 */
export type ReservationContext = {
  meetingId: number;
  brandSlug: string;
  locationSlug: string;
  userProfileId: number;
  /** null cuando la clase no usa mapa (p.ej. Bunker). */
  seatMap: SeatMap | null;
  /** Paquetes con credito y membresias que aplican a ESTE meeting. */
  paymentOptions: ReservationPaymentOption[];
  /** true si el meeting esta lleno y el servidor ofrece lista de espera. */
  waitlistAvailable: boolean;
  /** Tope de lugares en una reserva (`brands.simultaneous_reservations`). */
  simultaneousReservations: number;
};

export type CreateReservationPayload = {
  brandSlug: string;
  locationSlug: string;
  meetingId: string | number;
  userProfileId: number;
  /** maps_objects_id del lugar elegido; omitir cuando no hay mapa. */
  seatObjectId?: number;
  /** Varios lugares (invitados). Si viene, gana sobre `seatObjectId`. */
  seatObjectIds?: number[];
  invitedData?: Record<string, { name: string; email: string }>;
  /** Con que pagar cuando hay varias opciones (ReservationPaymentOption.id). */
  selectedCredit?: string;
};

export type CreateReservationResult = {
  reservationId: number;
  isWaitlist: boolean;
  seatLabel?: string;
};

export type CheckoutWarningNotice = {
  kind?: string;
  message?: string;
  log?: string;
  companyId?: number;
  userId?: number;
  customerName?: string;
  customerEmail?: string;
  membershipId?: number;
  membershipName?: string;
  comboId?: number;
  enrollmentAmount?: number;
  enrollmentAmountLabel?: string;
  error?: string;
  occurredAt?: string;
};

export type CatalogListOptions = {
  /**
   * Incluye lo que el socio marcó `hide_in_front`. Solo para resolver un link
   * directo (`?paquete=`): los catálogos normales nunca lo pasan, así que lo
   * oculto sigue sin listarse.
   */
  includeHidden?: boolean;
};

export type GafaClient = {
  reportCheckoutWarning?(message: string, notice?: CheckoutWarningNotice): void;
  listBrands(): Promise<Brand[]>;
  listLocations(brandSlug?: string): Promise<Location[]>;
  listServices(brandSlug?: string): Promise<Service[]>;
  listStaff(brandSlug?: string): Promise<StaffMember[]>;
  listMeetings(filters?: MeetingFilters): Promise<Meeting[]>;
  /** Una clase por id, para abrir su reserva sin pasar por el calendario. */
  getMeeting?(payload: MeetingLookup): Promise<Meeting | null>;
  listCombos(brandSlug: string, options?: CatalogListOptions): Promise<CatalogItem[]>;
  listMemberships(brandSlug: string, options?: CatalogListOptions): Promise<CatalogItem[]>;
  /** Tienda (agua, proteína, etc.). Opcional: si el endpoint no existe, []. */
  listProducts?(brandSlug: string, options?: CatalogListOptions): Promise<CatalogItem[]>;
  getProfile(): Promise<UserProfile | null>;
  listRegistrationFields(brandSlug: string): Promise<CustomFieldGroup[]>;
  listUserCredits(brandSlug: string): Promise<UserCredit[]>;
  listUserMemberships(brandSlug: string): Promise<UserMembership[]>;
  /**
   * «Cambiar tarjeta» de una membresía con cobro automático, siempre del
   * socio con sesión (token del usuario, nunca email + credenciales de marca).
   * Contrato: `docs/v2-cambiar-tarjeta-api.md`.
   */
  startMembershipCardChange?(payload: { brandSlug: string; membershipId: number }): Promise<MembershipCardChangeForm>;
  confirmMembershipCardChange?(payload: {
    brandSlug: string;
    membershipId: number;
    setupIntentId: string;
  }): Promise<MembershipCardChangeResult>;
  /**
   * «Cancelar renovación automática»: detiene los cobros futuros y conserva la membresía
   * hasta su vencimiento. No genera reembolso. Opcional: solo si el cliente HTTP lo implementa.
   */
  cancelMembershipRenewal?(payload: { brandSlug: string; membershipId: number }): Promise<CancelMembershipRenewalResult>;
  listUserReservations(brandSlug: string, when?: "future" | "past"): Promise<UserReservation[]>;
  /**
   * Calificación de una reserva. Vive en el Hub (`hub.buq.partners`), no en gafa.fit.
   * Contrato: `docs/v2-ratings-api.md`. GET vacío = todavía no califica.
   */
  getReservationRating?(brandSlug: string, reservationId: string | number): Promise<ClassRating | null>;
  submitReservationRating?(payload: SubmitClassRatingPayload): Promise<ClassRating>;
  listUserPurchases(brandSlug: string): Promise<UserPurchase[]>;
  cancelReservation(brandSlug: string, reservationId: string | number): Promise<void>;
  cancelWaitlist?(brandSlug: string, waitlistId: string | number): Promise<void>;
  getUserActivityTotals?(): Promise<UserActivityTotals>;
  updateProfile?(payload: UpdateProfilePayload): Promise<UserProfile>;
  /** Datos para el flujo de reserva nativo (mapa de salon, creditos validos). */
  getReservationContext?(payload: ReservationCheckoutPayload): Promise<ReservationContext>;
  /** Crea la reserva directamente (usa credito valido; asigna lugar si se manda). */
  createReservation?(payload: CreateReservationPayload): Promise<CreateReservationResult>;
  /** Config de checkout nativo (metodos front, terminos, URLs descuento/gift). */
  getCheckoutConfig?(payload: {
    brandSlug: string;
    locationSlug: string;
    meetingId?: string | number;
    /** Pide el fancy de tienda (v1 `default_store_tab`) para traer productsSelection. */
    defaultStoreTab?: string;
  }): Promise<CheckoutConfig>;
  checkDiscountCode?(payload: {
    brandSlug: string;
    locationSlug: string;
    code: string;
    /** `users_profiles.id`. El fancy lo pone en la ruta; el meeting NO. */
    userProfileId?: string | number;
    /** `urlCheckDiscountCode` del create-form-template (`_|_` = código). */
    urlTemplate?: string;
    meetingId?: string | number;
    lines: Array<{ id: number; type: CartLineType }>;
  }): Promise<DiscountCodeResult>;
  checkGiftCode?(payload: {
    brandSlug: string;
    locationSlug: string;
    code: string;
    /** `urlCheckGiftCode` del create-form-template (`_|_` = código). */
    urlTemplate?: string;
  }): Promise<GiftCodeResult>;
  /**
   * GET `urlGenerateCode`. El fancy lo usa para "Convertir en GiftCard";
   * si el código sale largo, el checkout lo sustituye por uno corto.
   */
  generateGiftCode?(payload: {
    brandSlug: string;
    locationSlug: string;
    urlTemplate?: string;
  }): Promise<string>;
  /**
   * Compra directa (Stripe/PayPal/Conekta): el mismo POST que
   * `BuySystemStep.sendForm` del fancy v1 a `urlReservation` (`/reservate`).
   * En el back dispara `paymentByCard` o `paymentByToken` del Stripe viejo.
   */
  reservatePurchase?(payload: InitialPurchasePayload): Promise<InitialPurchaseResult>;
  /**
   * Preflight de `/reservate` con `test=true`, antes de GafaPay.
   * 200 (purchase null) = se puede cobrar. 422 = regla de bloqueo; no hay cargo.
   */
  previewPurchase?(payload: InitialPurchasePayload): Promise<{ total?: number } | void>;
  /** Solo Recurrente / checkout alojado: crea la compra pendiente. */
  initialPurchase?(payload: InitialPurchasePayload): Promise<InitialPurchaseResult>;
  pollInitialPurchaseStatus?(payload: {
    brandSlug: string;
    locationSlug: string;
    checkoutToken: string;
    pendingPurchaseId: number;
  }): Promise<InitialPurchaseStatus>;
  login(credentials: AuthCredentials): Promise<{ access_token: string }>;
  logout(): void;
  register(payload: RegisterPayload): Promise<{ url?: string }>;
  requestPasswordReset(payload: PasswordResetRequestPayload): Promise<void>;
  resetPassword(payload: PasswordResetPayload): Promise<void>;
  openCheckout(payload: CheckoutPayload): Promise<void>;
  openReservationCheckout(payload: ReservationCheckoutPayload): Promise<void>;
};
