import React, { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { parseSdkConfig, type GafaSdkConfigInput, type GafaSdkConfig } from "./config";
import { createGafaClient } from "./client/gafaClient";
import type { CartLineType, CheckoutPayload, GafaClient, ReservationCheckoutPayload } from "./client/types";
import { createLegacyGafaFitAdapter } from "./client/legacyGafaFitAdapter";
import { createHttpGafaClient } from "./client/httpGafaClient";
import { createCaptchaProvider } from "./captcha/CaptchaProvider";
import { startCartGuard } from "./cart/cartGuard";
import { subscribeToAuthChanges, configureTokenStorage, readStoredToken } from "./client/tokenStorage";
import { ThemeProvider } from "./theme/theme";
import { AuthWidget, type AuthWidgetProps } from "./widgets/AuthWidget";
import { CalendarWidget, type CalendarWidgetProps } from "./widgets/CalendarWidget";
import { CatalogWidget, type CatalogWidgetProps } from "./widgets/CatalogWidget";
import { ProfileWidget, type ProfileWidgetProps } from "./widgets/ProfileWidget";
import { AccountModal, type AccountModalProps } from "./widgets/AccountModal";
import { CheckoutModal, type CheckoutModalProps } from "./widgets/CheckoutModal";
import { ReservationLauncher, type ReservationLauncherProps } from "./widgets/ReservationLauncher";
import { PurchaseButtonWidget, type PurchaseButtonWidgetProps } from "./widgets/PurchaseButtonWidget";
import { HeaderControls, type HeaderControlsProps } from "./widgets/HeaderControls";
import { bootstrapPurchaseButtons } from "./cart/purchaseButtons";
import { useCartStore } from "./cart/cartStore";
import { prefetchCheckoutCatalog } from "./cart/checkoutCatalog";
import { setGafaPayFrontUrl } from "./payments/gafaPay";
import { ImagesProvider } from "./images/ImagesProvider";
import { mountBrowserBanner } from "./inAppBrowser/BrowserBanner";
import { ensureFancySibling } from "./concierge/adapter";
import {
  ConciergeHost,
  createConciergeController,
  resolveConciergeConfig,
  type ConciergeHandle,
  type ConciergeMountOptions,
} from "./concierge/mount";
import { createSdkTracker, type SdkTracker } from "./analytics/tracker";
import { instrumentClient } from "./analytics/instrumentClient";
import { bootstrapLegacyWidgets } from "./bootstrap/legacyBootstrap";
import { resolveShowWeekMeetingNotes } from "./widgets/weekMeetingNotes";
import { parseClassRatings } from "./ratings/classRatings";
import {
  aliasV2Shortcodes,
  clearSdkRoot,
  markExplicitRoot,
  markSdkRoot,
  nodeContainsMount,
  type SdkMountOptions,
} from "./lifecycle";
import "./theme/theme.css";
import "./widgets/widgets.css";
import "./concierge/concierge.css";

export type GafaSdk = {
  config: GafaSdkConfig;
  client: GafaClient;
  on(eventName: GafaSdkEventName | string, listener: GafaSdkEventListener): () => void;
  emit(eventName: GafaSdkEventName | string, detail?: unknown): void;
  mountCalendar(target: string | Element, props?: CalendarWidgetProps): MountedWidget;
  mountAuth(target: string | Element, props?: AuthWidgetProps): MountedWidget;
  mountCatalog(target: string | Element, props?: CatalogWidgetProps): MountedWidget;
  mountProfile(target: string | Element, props?: ProfileWidgetProps): MountedWidget;
  mountPurchaseButton(target: Element, props?: PurchaseButtonWidgetProps): MountedWidget;
  /**
   * Iconos de header (Mi cuenta + carrito). Es lo que va en el
   * `[data-gf-theme="login-register"]` de los sitios viejos: el login entero
   * se abre en popup, no se pinta el formulario en la barra.
   */
  mountHeaderControls(target: string | Element, props?: HeaderControlsMountProps): MountedWidget;
  /** Abre la cuenta (login o perfil) en un popup sobre la pagina actual. */
  openAccount(props?: AccountModalOptions): { close(): void };
  /** Abre el checkout (carrito + pago) sobre la pagina actual. */
  openCheckout(props?: CheckoutOptions): CheckoutOpenHandle;
  /**
   * Abre la reserva de UNA clase por id, igual que un clic en el calendario:
   * login si hace falta, detalle con mapa y creditos, y checkout si no hay con
   * que pagarla.
   */
  openReservation(props: ReservationOptions): CheckoutOpenHandle;
  /** Variante promise-friendly para integraciones externas como Concierge. */
  openReservationCheckout(props: ReservationOptions): Promise<CheckoutOpenHandle>;
  /**
   * Activa los botones de compra en HTML plano ([data-gf-buy] con
   * data-gf-combo-id / data-gf-membership-id / data-gf-product-id).
   */
  enablePurchaseButtons(root?: Document | Element): () => void;
  /** Monta Concierge como capability nativa: command bar + chat, aislado por socio. */
  mountConcierge(options: ConciergeMountOptions): ConciergeHandle;
  concierge: {
    mount(options: ConciergeMountOptions): ConciergeHandle;
  };
  /** Eventos de uso hacia el SDK Hub. Nunca tira si el Hub está caído. */
  track: SdkTracker["track"];
  heartbeat(widgets: string[]): void;
  setBrowserBannerDisabled(disabled: boolean): void;
  deferCheckoutDeepLink(open: () => void): boolean;
  /**
   * Listo para `mount` / `openCheckout`. El IIFE también expone
   * `window.GafaSdkReady` (misma promesa) desde que carga el script.
   */
  ready: Promise<GafaSdk>;
  /**
   * Monta los shortcodes dentro de `root`. Idempotente: un nodo ya montado
   * no se vuelve a crear. Un fallo limpia ese nodo y no lo deja “inicializado”.
   */
  mount(root?: string | Element | Document, options?: SdkMountOptions): { widgets: string[] };
  /**
   * Desmonta lo que cuelga de `root` (el nodo o sus hijos). Idempotente.
   * No tira el SDK entero: para eso sigue `unmountAll()`.
   */
  destroy(root?: string | Element | Document): void;
  unmountAll(): void;
};

export type { ConciergeHandle, ConciergeMountOptions };

export type AccountModalOptions = Omit<AccountModalProps, "client" | "captcha" | "open" | "onClose">;
export type CheckoutOptions = Omit<CheckoutModalProps, "client" | "onClose">;
export type ReservationOptions = Omit<ReservationLauncherProps, "client" | "captcha" | "onClose"> & {
  onClose?: () => void;
};
export type HeaderControlsMountProps = Pick<HeaderControlsProps, "showCart"> & AccountModalOptions;

export type MountedWidget = {
  root: Root;
  element: Element;
  unmount(): void;
};

export type RuntimeOptions = {
  client?: GafaClient;
  useMockClient?: boolean;
};

export type { SdkMountOptions };

export type GafaSdkEventName =
  | "buq:sdk:ready"
  | "buq:sdk:mounted"
  | "buq:sdk:unmounted"
  | "buq:sdk:destroyed"
  | "buq:checkout:opening"
  | "buq:checkout:opened"
  | "buq:checkout:closed"
  | "buq:checkout:error";

export type GafaSdkEvent<TDetail = unknown> = {
  type: GafaSdkEventName | string;
  detail: TDetail;
};

export type GafaSdkEventListener<TDetail = unknown> = (event: GafaSdkEvent<TDetail>) => void;

export type CheckoutOpenContext = {
  kind: "checkout" | "reservation";
  brandSlug?: string;
  locationSlug?: string;
  locationId?: string | number;
  meetingId?: string | number;
  preselect?: CheckoutOptions["preselect"];
};

export type CheckoutOpenHandle = {
  type: CheckoutOpenContext["kind"];
  context: CheckoutOpenContext;
  close(): void;
};

/** Un solo fancy a la vez: dos instancias del SDK (React StrictMode, cambio
 *  de tema) no deben apilar overlays oscuros. */
let activeCheckout: { close(): void } | null = null;
let activeAccount: { close(): void } | null = null;
let activeReservation: { close(): void } | null = null;
let purchaseButtonsStop: (() => void) | null = null;

function createEventBus() {
  const listeners = new Map<string, Set<GafaSdkEventListener>>();

  return {
    on(eventName: string, listener: GafaSdkEventListener) {
      const bucket = listeners.get(eventName) ?? new Set<GafaSdkEventListener>();
      bucket.add(listener);
      listeners.set(eventName, bucket);

      return () => {
        bucket.delete(listener);
        if (bucket.size === 0) listeners.delete(eventName);
      };
    },
    emit(eventName: string, detail?: unknown) {
      const event = { type: eventName, detail };
      listeners.get(eventName)?.forEach((listener) => listener(event));

      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        if (typeof window.CustomEvent === "function") {
          window.dispatchEvent(new window.CustomEvent(eventName, { detail }));
          return;
        }

        const domEvent = document.createEvent("CustomEvent");
        domEvent.initCustomEvent(eventName, false, false, detail);
        window.dispatchEvent(domEvent);
      }
    },
  };
}

function afterOverlayPaint(callback: () => void) {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => callback());
    return;
  }

  queueMicrotask(callback);
}

function checkoutFromCart(): CheckoutOptions {
  const { lines } = useCartStore.getState();
  const first = lines[0];
  return {
    skipCatalog: lines.length > 0,
    brandSlug: first?.brandSlug,
    locationSlug: lines.find((line) => line.locationSlug)?.locationSlug,
  };
}

function silenceLegacyFancy() {
  if (typeof document === "undefined") return;
  document.querySelectorAll<HTMLElement>('[data-gf-theme="fancy"]').forEach((node) => {
    node.classList.remove("active", "show");
  });
}

export function createGafaSdk(input: GafaSdkConfigInput, options: RuntimeOptions = {}): GafaSdk {
  const config = parseSdkConfig(input);
  const events = createEventBus();
  configureTokenStorage(config.apiBaseUrl);
  setGafaPayFrontUrl(config.gafaPayFrontUrl);
  const tracker = createSdkTracker({
    hubUrl: config.hubUrl,
    companyId: config.companyId,
    brandId: config.brandId,
    enabled: config.analyticsEnabled,
  });
  const rawClient = options.client ?? createClient(config, options);
  const client = instrumentClient(rawClient, tracker);
  const captcha = createCaptchaProvider(config.captchaProvider, config.captchaPublicKey);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: 1
      }
    }
  });
  // Login/logout invalidan toda la cache: perfil, creditos y reservas cambian
  // con la sesion, y pueden haberse cacheado antes de autenticar.
  let analyticsToken = readStoredToken();
  const unsubAuth = subscribeToAuthChanges(() => {
    const token = readStoredToken();
    if (token !== analyticsToken) {
      analyticsToken = token;
      if (tracker.getUser().id !== null) tracker.setUserId(null);
    }
    void queryClient.invalidateQueries();
  });
  // Saca del carrito (también el guardado) lo que Buq no deja comprar.
  const cartGuard = typeof window !== "undefined" ? startCartGuard({ client }) : null;
  const unsubGuardAuth = subscribeToAuthChanges(() => cartGuard?.recheck());
  const mounts = new Set<MountedWidget>();
  const mountsByElement = new WeakMap<Element, MountedWidget>();
  const conciergeHosts = new Set<HTMLElement>();
  let deferredCheckoutLink: (() => void) | undefined;
  let pendingHostedCheckout: CheckoutOpenHandle | undefined;

  function resumeCheckoutDeepLink() {
    const open = deferredCheckoutLink;
    deferredCheckoutLink = undefined;
    open?.();
  }

  let checkedBrowserBanner = false;
  let unmountBrowserBanner: (() => void) | undefined;
  prefetchCheckoutCatalog(queryClient, client);
  const unsubCartWarm = useCartStore.subscribe(() => {
    prefetchCheckoutCatalog(queryClient, client);
  });

  function mount(target: string | Element, node: ReactNode): MountedWidget {
    const element = resolveTarget(target);
    const existing = mountsByElement.get(element);
    if (existing) return existing;

    let root: Root | undefined;
    try {
      root = createRoot(element, {
        onUncaughtError(error, info) {
          console.error(error, info.componentStack);
          element.ownerDocument.defaultView?.dispatchEvent(new Event("gafa-sdk:mount-error"));
        },
      });
      const mounted: MountedWidget = {
        root,
        element,
        unmount() {
          try {
            root?.unmount();
          } catch {
            /* root ya no está en el DOM */
          }
          mounts.delete(mounted);
          mountsByElement.delete(element);
          if (element instanceof HTMLElement) clearSdkRoot(element);
          if (!mounts.size) {
            unmountBrowserBanner?.();
            unmountBrowserBanner = undefined;
            checkedBrowserBanner = false;
          }
        }
      };

      root.render(
        <React.StrictMode>
          <QueryClientProvider client={queryClient}>
            <ImagesProvider images={config.images} apiBaseUrl={config.apiBaseUrl}>
              <ThemeProvider
                theme={config.theme}
                storageScope={`${config.companyId}:${config.publicClientId ?? "x"}`}
              >
                {node}
              </ThemeProvider>
            </ImagesProvider>
          </QueryClientProvider>
        </React.StrictMode>
      );

      mounts.add(mounted);
      mountsByElement.set(element, mounted);
      if (element instanceof HTMLElement) markSdkRoot(element);
      if (!checkedBrowserBanner && element.isConnected) {
        checkedBrowserBanner = true;
        unmountBrowserBanner = mountBrowserBanner(element, config);
      }
      return mounted;
    } catch (error) {
      try {
        root?.unmount();
      } catch {
        /* createRoot a medias */
      }
      mountsByElement.delete(element);
      if (element instanceof HTMLElement) clearSdkRoot(element);
      element.ownerDocument.defaultView?.dispatchEvent(new Event("gafa-sdk:mount-error"));
      throw error;
    }
  }

  function resolveMountRoot(target?: string | Element | Document): Document | Element {
    if (target == null) {
      if (typeof document === "undefined") throw new Error("Gafa SDK mount: no hay document.");
      return document;
    }
    if (typeof target !== "string") return target;
    const found = document.querySelector(target);
    if (!found) throw new Error(`Gafa SDK target not found: ${target}`);
    return found;
  }

  function destroyScope(target?: string | Element | Document): void {
    const scope = resolveMountRoot(target);
    Array.from(mounts).forEach((mounted) => {
      if (nodeContainsMount(scope, mounted.element)) mounted.unmount();
    });
    Array.from(conciergeHosts).forEach((host) => {
      if (nodeContainsMount(scope, host)) {
        host.remove();
        conciergeHosts.delete(host);
      }
    });
    const marked = `[data-gafa-sdk-root], [data-gafa-sdk-explicit]`;
    if (scope instanceof HTMLElement) {
      clearSdkRoot(scope);
      scope.querySelectorAll<HTMLElement>(marked).forEach((node) => clearSdkRoot(node));
    } else if (scope instanceof Document) {
      scope.querySelectorAll<HTMLElement>(marked).forEach((node) => clearSdkRoot(node));
    }
    events.emit("buq:sdk:destroyed", { root: scope });
  }

  const sdk: GafaSdk = {
    deferCheckoutDeepLink(open) {
      if (!activeCheckout && !activeReservation && !pendingHostedCheckout) return false;
      deferredCheckoutLink = open;
      return true;
    },
    setBrowserBannerDisabled(disabled) {
      if (Boolean(config.disableOpenInBrowserBanner) === disabled) return;
      config.disableOpenInBrowserBanner = disabled;
      unmountBrowserBanner?.();
      unmountBrowserBanner = undefined;
      const element = Array.from(mounts).find((mount) => mount.element.isConnected)?.element;
      checkedBrowserBanner = Boolean(element);
      if (!disabled && element) unmountBrowserBanner = mountBrowserBanner(element, config);
    },
    config,
    client,
    on(eventName, listener) {
      return events.on(eventName, listener);
    },
    emit(eventName, detail) {
      events.emit(eventName, detail);
    },
    mountCalendar(target, props = {}) {
      tracker.track({ event: "widget.mounted", widget: "meetings-calendar" });
      tracker.track({ event: "calendar.viewed", widget: "meetings-calendar" });
      const mounted = mount(
        target,
        <CalendarWidget
          client={client}
          captcha={captcha}
          crossSell={props.crossSell ?? config.crossSell}
          {...props}
          language={props.language ?? config.language}
          showWeekMeetingNotes={
            props.showWeekMeetingNotes ??
            resolveShowWeekMeetingNotes({
              showWeekMeetingNotes: config.showWeekMeetingNotes,
              companyId: config.companyId,
            })
          }
        />,
      );
      events.emit("buq:sdk:mounted", { widget: "calendar" });
      return mounted;
    },
    mountAuth(target, props = {}) {
      tracker.track({ event: "widget.mounted", widget: "auth" });
      const mounted = mount(target, <AuthWidget client={client} captcha={captcha} {...props} />);
      events.emit("buq:sdk:mounted", { widget: "auth" });
      return mounted;
    },
    mountCatalog(target, props = {}) {
      tracker.track({ event: "widget.mounted", widget: "catalog" });
      const mounted = mount(
        target,
        <CatalogWidget
          client={client}
          {...props}
          legacyMembershipEnrollment={props.legacyMembershipEnrollment ?? config.legacyMembershipEnrollment}
        />,
      );
      events.emit("buq:sdk:mounted", { widget: "catalog" });
      return mounted;
    },
    mountProfile(target, props = {}) {
      tracker.track({ event: "widget.mounted", widget: "profile" });
      const { onExplorePackages, classRatings, ...rest } = props;
      const mounted = mount(
        target,
        <ProfileWidget
          client={client}
          hubUrl={config.hubUrl}
          companyId={config.companyId}
          classRatings={classRatings ?? parseClassRatings(config.classRatings)}
          onExplorePackages={
            onExplorePackages ??
            (() =>
              sdk.openCheckout({
                brandSlug: rest.brandSlug,
                skipCatalog: false,
              }))
          }
          {...rest}
        />,
      );
      events.emit("buq:sdk:mounted", { widget: "profile" });
      return mounted;
    },
    mountPurchaseButton(target, props = {}) {
      const { comboId, membershipId, productId, locationId, ...rest } = props;
      const preselect = comboId
        ? { type: "combo" as const, id: Number(comboId) }
        : membershipId
          ? { type: "membership" as const, id: Number(membershipId) }
          : productId
            ? { type: "product" as const, id: Number(productId) }
            : null;
      return mount(
        target,
        <PurchaseButtonWidget
          client={client}
          hostElement={target}
          comboId={comboId}
          membershipId={membershipId}
          productId={productId}
          locationId={locationId}
          {...rest}
          onOpenCheckout={() =>
            sdk.openCheckout({
              brandSlug: rest.brandSlug,
              locationId: locationId != null ? Number(locationId) : undefined,
              preselect,
              skipCatalog: Boolean(preselect),
            })
          }
        />,
      );
    },
    mountHeaderControls(target, props = {}) {
      let account: { close(): void } | null = null;
      let checkout: { close(): void } | null = null;
      const { showCart, ...accountProps } = props;

      return mount(
        target,
        <HeaderControls
          client={client}
          showCart={showCart}
          onOpenAccount={() => {
            account?.close();
            account = sdk.openAccount(accountProps);
          }}
          onOpenCart={() => {
            checkout?.close();
            checkout = sdk.openCheckout(checkoutFromCart());
          }}
        />,
      );
    },
    openAccount(props = {}) {
      const host = document.createElement("div");
      document.body.appendChild(host);

      const close = () => {
        if (activeAccount === handle) activeAccount = null;
        // El cierre viene de un handler de React: desmontar la raiz en el mismo
        // tick tira "synchronously unmount a root while React was rendering".
        queueMicrotask(() => {
          mounted.unmount();
          host.remove();
        });
      };

      activeAccount?.close();
      const handle = { close };
      activeAccount = handle;

      const { onExplorePackages, classRatings, ...rest } = props;
      const mounted = mount(
        host,
        <AccountModal
          client={client}
          captcha={captcha}
          open
          onClose={close}
          hubUrl={config.hubUrl}
          companyId={config.companyId}
          classRatings={classRatings ?? parseClassRatings(config.classRatings)}
          onExplorePackages={
            onExplorePackages ??
            (() =>
              sdk.openCheckout({
                brandSlug: rest.brandSlug,
                skipCatalog: false,
              }))
          }
          {...rest}
        />,
      );

      return handle;
    },
    openCheckout(props = {}) {
      const context: CheckoutOpenContext = {
        kind: "checkout",
        brandSlug: props.brandSlug,
        locationSlug: props.locationSlug,
        locationId: props.locationId,
        preselect: props.preselect,
      };
      events.emit("buq:checkout:opening", context);
      tracker.track({ event: "checkout.opened", widget: "checkout" });
      silenceLegacyFancy();
      prefetchCheckoutCatalog(queryClient, client, props.brandSlug);
      const host = document.createElement("div");
      document.body.appendChild(host);

      const close = () => {
        if (activeCheckout === handle) activeCheckout = null;
        // Igual que openAccount: desmontar en el mismo tick del handler de
        // React revienta con "synchronously unmount a root while rendering".
        queueMicrotask(() => {
          mounted.unmount();
          host.remove();
          events.emit("buq:checkout:closed", context);
          if (!activeCheckout && !activeReservation && !pendingHostedCheckout) resumeCheckoutDeepLink();
        });
      };

      activeCheckout?.close();
      const handle: CheckoutOpenHandle = { type: "checkout", context, close };
      activeCheckout = handle;

      const checkoutClient: GafaClient = { ...client };
      if (client.initialPurchase) {
        const initialPurchase = client.initialPurchase.bind(client);
        checkoutClient.initialPurchase = async (payload) => {
          pendingHostedCheckout = handle;
          const result = await initialPurchase(payload);
          if (result.purchaseId == null && pendingHostedCheckout === handle) pendingHostedCheckout = undefined;
          return result;
        };
      }
      if (client.pollInitialPurchaseStatus) {
        const poll = client.pollInitialPurchaseStatus.bind(client);
        checkoutClient.pollInitialPurchaseStatus = async (payload) => {
          const result = await poll(payload);
          if (result.code === -1 && pendingHostedCheckout === handle) pendingHostedCheckout = undefined;
          return result;
        };
      }
      const mounted = mount(
        host,
        <CheckoutModal
          client={checkoutClient}
          {...props}
          onCompleted={(result) => {
            if (pendingHostedCheckout === handle) pendingHostedCheckout = undefined;
            props.onCompleted?.(result);
            if (deferredCheckoutLink && activeCheckout === handle && !activeReservation) {
              queueMicrotask(resumeCheckoutDeepLink);
            }
          }}
          captcha={props.captcha ?? captcha}
          onClose={close}
          gafaPayFrontUrl={props.gafaPayFrontUrl ?? config.gafaPayFrontUrl}
          showMembershipOptions={props.showMembershipOptions ?? config.showMembershipOptions}
          crossSell={props.crossSell ?? config.crossSell}
          membershipEnrollment={props.membershipEnrollment ?? config.membershipEnrollment}
          language={props.language ?? config.language}
          mockPay={props.mockPay ?? config.mockPay}
        />,
      );

      afterOverlayPaint(() => events.emit("buq:checkout:opened", { context, handle }));
      return handle;
    },
    openReservation({ onClose, ...props }) {
      const context: CheckoutOpenContext = {
        kind: "reservation",
        brandSlug: props.brandSlug,
        locationSlug: props.locationSlug,
        locationId: props.locationId,
        meetingId: props.meetingId,
      };
      events.emit("buq:checkout:opening", context);
      tracker.track({
        event: "calendar.meeting_opened",
        widget: "calendar",
        props: { meeting_id: props.meetingId },
      });
      silenceLegacyFancy();
      const host = document.createElement("div");
      document.body.appendChild(host);

      const close = () => {
        if (activeReservation === handle) activeReservation = null;
        // Igual que openCheckout: desmontar en el mismo tick del handler de
        // React revienta con "synchronously unmount a root while rendering".
        queueMicrotask(() => {
          mounted.unmount();
          host.remove();
          events.emit("buq:checkout:closed", context);
          if (!activeCheckout && !activeReservation && !pendingHostedCheckout) resumeCheckoutDeepLink();
        });
        onClose?.();
      };

      activeReservation?.close();
      const handle: CheckoutOpenHandle = { type: "reservation", context, close };
      activeReservation = handle;

      const mounted = mount(
        host,
        <ReservationLauncher
          client={client}
          captcha={captcha}
          {...props}
          language={props.language ?? config.language}
          crossSell={props.crossSell ?? config.crossSell}
          onClose={close}
        />,
      );

      afterOverlayPaint(() => events.emit("buq:checkout:opened", { context, handle }));
      return handle;
    },
    openReservationCheckout(props) {
      return new Promise((resolve, reject) => {
        try {
          const handle = sdk.openReservation(props);
          afterOverlayPaint(() => resolve(handle));
        } catch (error) {
          const context: CheckoutOpenContext = {
            kind: "reservation",
            brandSlug: props.brandSlug,
            locationSlug: props.locationSlug,
            locationId: props.locationId,
            meetingId: props.meetingId,
          };
          events.emit("buq:checkout:error", { context, error });
          reject(error);
        }
      });
    },
    mountConcierge(options) {
      return sdk.concierge.mount(options);
    },
    concierge: {
      mount(options) {
        const config = resolveConciergeConfig(options);
        const parent = options.container ? resolveTarget(options.container) : document.body;
        const host = document.createElement("div");
        host.setAttribute("data-gafa-concierge", config.id);
        parent.appendChild(host);
        conciergeHosts.add(host);
        ensureFancySibling();

        const controller = createConciergeController();
        const mounted = mount(
          host,
          <ConciergeHost
            config={config}
            sdk={sdk}
            controller={controller}
            webview={options.webview}
            navigate={options.navigate}
            resolveHardPath={options.resolveHardPath}
            ask={options.ask}
            apiBaseUrl={options.apiBaseUrl}
            collapsedByDefault={options.collapsedByDefault}
            extraAction={options.extraAction}
            hydrateFromClient={options.hydrateFromClient}
          />,
        );
        events.emit("buq:sdk:mounted", { widget: "concierge", partnerId: config.id });

        const handle: ConciergeHandle = {
          open() {
            controller.open();
          },
          close() {
            controller.close();
          },
          destroy() {
            handle.close();
            mounted.unmount();
            host.remove();
            conciergeHosts.delete(host);
            events.emit("buq:sdk:unmounted", { widget: "concierge", partnerId: config.id });
          },
        };
        return handle;
      },
    },
    enablePurchaseButtons(root) {
      purchaseButtonsStop?.();

      const stop = bootstrapPurchaseButtons({
        root,
        onPurchase: (intent) => {
          tracker.track({
            event: "purchase_button.clicked",
            widget: "purchase-button",
            props: { type: intent.type, id: intent.id },
          });
          sdk.openCheckout({
            brandSlug: intent.brandSlug,
            locationSlug: intent.locationSlug,
            locationId: intent.locationId,
            preselect: { type: intent.type, id: intent.id },
            skipCatalog: true,
          });
        },
        onReserve: (intent) => {
          sdk.openReservation({
            meetingId: intent.meetingId,
            brandSlug: intent.brandSlug,
            locationSlug: intent.locationSlug,
            locationId: intent.locationId,
          });
        },
        onOpenCart: () => sdk.openCheckout(checkoutFromCart()),
        onOpenAccount: () => {
          sdk.openAccount();
        },
      });

      purchaseButtonsStop = stop;
      return () => {
        stop();
        if (purchaseButtonsStop === stop) purchaseButtonsStop = null;
      };
    },
    track: tracker.track,
    heartbeat(widgets) {
      tracker.heartbeat(widgets);
    },
    get ready() {
      return Promise.resolve(sdk);
    },
    mount(root, options = {}) {
      const scope = resolveMountRoot(root);
      aliasV2Shortcodes(scope);
      const exclusive = options.exclusive !== false && scope instanceof HTMLElement;
      try {
        if (exclusive) markExplicitRoot(scope);
        const result = bootstrapLegacyWidgets(sdk, scope, { mode: "explicit" });
        events.emit("buq:sdk:mounted", { widgets: result.widgets, root: scope });
        return { widgets: result.widgets };
      } catch (error) {
        if (exclusive) clearSdkRoot(scope);
        throw error;
      }
    },
    destroy(root) {
      destroyScope(root);
    },
    unmountAll() {
      purchaseButtonsStop?.();
      purchaseButtonsStop = null;
      unsubCartWarm();
      unsubGuardAuth();
      unsubAuth();
      cartGuard?.stop();
      deferredCheckoutLink = undefined;
      pendingHostedCheckout = undefined;
      activeCheckout = null;
      activeAccount = null;
      activeReservation = null;
      Array.from(mounts).forEach((mounted) => mounted.unmount());
      conciergeHosts.forEach((host) => host.remove());
      conciergeHosts.clear();
      if (typeof document !== "undefined") {
        document.querySelectorAll<HTMLElement>(`[data-gafa-sdk-root], [data-gafa-sdk-explicit]`).forEach((node) =>
          clearSdkRoot(node),
        );
      }
      queryClient.clear();
      if (!options.client) rawClient.dispose?.();
      tracker.dispose();
    }
  };

  // `client.openCheckout` / `client.openReservationCheckout` eran el unico
  // puente al fancy legacy y tiraban error sin el script viejo en la pagina.
  // Las integraciones que ya los llaman ahora abren los modales nativos.
  sdk.client = bridgeLegacyCheckout(client, sdk);

  return sdk;
}

/**
 * Adapta el contrato viejo del cliente (payload del fancy de gafa.fit) a los
 * modales nativos de v2. Se envuelve, no se muta: los widgets siguen usando el
 * cliente de datos tal cual.
 */
function bridgeLegacyCheckout(client: GafaClient, sdk: GafaSdk): GafaClient {
  return {
    ...client,
    async openCheckout(payload: CheckoutPayload) {
      const meetingId = readLegacyId(payload.payload, "meetings_id");

      if (meetingId != null) {
        sdk.openReservation({
          meetingId,
          brandSlug: payload.brandSlug,
          ...readLegacyLocation(payload.locationId),
        });
        return;
      }

      const preselect = readLegacyPreselect(payload.payload);
      sdk.openCheckout({
        brandSlug: payload.brandSlug,
        ...readLegacyLocation(payload.locationId),
        preselect,
        skipCatalog: Boolean(preselect),
      });
    },
    async openReservationCheckout(payload: ReservationCheckoutPayload) {
      sdk.openReservation({
        meetingId: payload.meetingId,
        brandSlug: payload.brandSlug,
        locationSlug: payload.locationSlug,
      });
    },
  };
}

const LEGACY_PRESELECT_KEYS: Array<[CartLineType, string]> = [
  ["combo", "combos_id"],
  ["membership", "memberships_id"],
  ["product", "products_id"],
];

function readLegacyPreselect(payload: Record<string, unknown>): { type: CartLineType; id: number } | null {
  for (const [type, key] of LEGACY_PRESELECT_KEYS) {
    const id = readLegacyId(payload, key);
    if (id != null) return { type, id };
  }
  return null;
}

function readLegacyId(payload: Record<string, unknown> | undefined, key: string): number | null {
  const raw = payload?.[key];
  if (raw == null) return null;
  const id = Number(raw);
  return Number.isFinite(id) ? id : null;
}

/** El contrato viejo manda un solo campo que puede ser id numerico o slug. */
function readLegacyLocation(location?: string | number): { locationId?: number; locationSlug?: string } {
  if (location == null || location === "") return {};
  const id = Number(location);
  return Number.isFinite(id) ? { locationId: id } : { locationSlug: String(location) };
}

function createClient(config: GafaSdkConfig, options: RuntimeOptions): GafaClient {
  if (options.useMockClient) {
    return createGafaClient(config);
  }

  // El cliente HTTP nuevo cubre catalogo/calendario/login/registro/password en directo
  // contra la API de gafa.fit. Solo openCheckout/openReservationCheckout (el "fancy") siguen
  // sin reconstruir: si el script legacy window.GafaFitSDK esta presente, se usa como
  // fallback unicamente para esos dos.
  const legacy =
    typeof window !== "undefined" && window.GafaFitSDK
      ? createLegacyGafaFitAdapter(config, window.GafaFitSDK)
      : undefined;

  return createHttpGafaClient(config, legacy);
}

function resolveTarget(target: string | Element): Element {
  if (typeof target !== "string") {
    return target;
  }

  const element = document.querySelector(target);

  if (!element) {
    throw new Error(`Gafa SDK target not found: ${target}`);
  }

  return element;
}

