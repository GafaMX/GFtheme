import type { GafaSdk } from "../runtime";
import { bootstrapableWidgets, mountRegisteredWidget } from "../widgets/registry";
import {
  clearSdkRoot,
  markSdkRoot,
  shouldSkipWidgetMount,
} from "../lifecycle";
import { hasPasswordResetLink } from "../auth/passwordResetLink";
import { openCheckoutDeepLink } from "../cart/checkoutDeepLink";

export { readFilterFlag } from "./legacyFilterFlag";

export type LegacyBootstrapResult = {
  mounted: number;
  widgets: string[];
};

export type LegacyBootstrapOptions = {
  /** `auto` es el IIFE de la página. `explicit` es `sdk.mount(root)`. */
  mode?: "auto" | "explicit";
};

const CONCIERGE_NODE = '[data-gf-theme="concierge"], [data-gafa-v2="concierge"]';
/** Una página concreta se excluye con `<body data-gf-concierge="off">`. */
const CONCIERGE_OFF = '[data-gf-concierge="off"]';

function conciergeIsOn(runtime: GafaSdk): boolean {
  const value = runtime.config.concierge;
  return value != null && value !== false;
}

/**
 * La barra flota sobre la página: no ocupa un lugar en el layout, así que no
 * hace falta que el sitio reserve un hueco. Si la config la enciende (Hub u
 * options) y nadie puso el nodo, se cuelga sola del body — instalar el script
 * y prenderla en el Hub alcanza.
 */
function autoMountConcierge(runtime: GafaSdk, doc: Document): boolean {
  if (!conciergeIsOn(runtime)) return false;
  if (!doc.body || doc.querySelector(CONCIERGE_NODE) || doc.querySelector(CONCIERGE_OFF)) return false;
  const host = doc.createElement("div");
  host.setAttribute("data-gf-theme", "concierge");
  host.setAttribute("data-gf-concierge-auto", "true");
  doc.body.appendChild(host);
  return mountRegisteredWidget(runtime, "concierge", host);
}

function widgetNodes(root: ParentNode, shortcode: string): HTMLElement[] {
  const matches = [...root.querySelectorAll<HTMLElement>(`[data-gf-theme="${shortcode}"]`)];
  if (root instanceof HTMLElement && root.getAttribute("data-gf-theme") === shortcode) {
    matches.unshift(root);
  }
  return matches;
}

export function bootstrapLegacyWidgets(
  runtime: GafaSdk,
  root: ParentNode = document,
  options: LegacyBootstrapOptions = {},
): LegacyBootstrapResult {
  const widgets: string[] = [];
  const mode = options.mode ?? "auto";

  // Los [data-gf-theme="purchase-button"] y [data-gf-buy] escuchan por
  // delegacion: una sola vez, aunque el socio vuelva a llamar bootstrap.
  runtime.enablePurchaseButtons(root instanceof Element ? root : undefined);

  bootstrapableWidgets().forEach((widget) => {
    widgetNodes(root, widget.shortcode).forEach((element) => {
      if (shouldSkipWidgetMount(element, mode)) return;
      try {
        if (!mountRegisteredWidget(runtime, widget.shortcode, element)) return;
        markSdkRoot(element);
        widgets.push(widget.shortcode);
      } catch (error) {
        runtime.destroy(element);
        clearSdkRoot(element);
        console.warn(
          `[gafa-sdk] No montó ${widget.shortcode}:`,
          error instanceof Error ? error.message : error,
        );
      }
    });
  });

  // Solo al arrancar la página completa: un bootstrap de un fragmento no debe
  // colgar una segunda barra.
  if (root instanceof Document && autoMountConcierge(runtime, root)) {
    widgets.push("concierge");
  }

  // El mail de "restablecer contraseña" llega con token + email (a veces mal
  // armado, ver passwordResetLink) a la home, que en los sitios viejos solo
  // tiene el boton de cuenta en el header.
  if (hasPasswordResetLink()) {
    runtime.openAccount();
  } else if (root instanceof Document) {
    // Link directo `?paquete=` (solo al arrancar la página completa).
    openCheckoutDeepLink(runtime);
  }

  return { mounted: widgets.length, widgets };
}
