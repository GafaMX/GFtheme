# `data-gf-options` — catálogo

Fuente de verdad: Zod del SDK (`packages/react-sdk/src/sdk/config.ts` y Concierge). Este doc es el índice para humanos y para el Hub.

Merge: **defaults SDK → Hub → este JSON → query**. Contrato: [`v2-hub/remote-config.md`](v2-hub/remote-config.md).

Query de prueba (no uses en producción): `?buq-env=` y `?hub-url=`. Nada más.

---

## HTML mínimo de producción

```html
<script src="https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js"></script>
<script data-gf-options type="application/json">
  {
    "COMPANY_ID": 171,
    "API_CLIENT": "203",
    "API_SECRET": "…"
  }
</script>
```

`API_SECRET` **nunca** se guarda en el Hub. El resto (THEME, CONCIERGE, …) puede vivir allá.

---

## Claves

| Clave HTML | En el SDK | Obligatoria | Hub | Qué es |
| --- | --- | --- | --- | --- |
| `COMPANY_ID` | `companyId` | sí | no hace falta (es la fila) | Compañía gafa.fit. Sirve para pedir el partial. |
| `API_CLIENT` | `publicClientId` | sí para login/pago | no | OAuth client id. |
| `API_SECRET` | `clientSecret` | sí para login/pago | **prohibido** | OAuth secret. Viaja en el browser (contrato de gafa.fit). |
| `GAFA_FIT_URL` | `apiBaseUrl` | no | sí | API. Default del entorno. |
| `BRAND_ID` | `brandId` | no | sí | Marca por defecto. |
| `THEME` | `theme` | no | sí | Paleta, logo, lock. Detalle abajo y en [`v2-agente.md`](v2-agente.md#5-theme--colores-logo-lock). |
| `CONCIERGE` / `concierge` | `concierge` | no | sí | `true` \| `{}` \| partial \| objeto completo. Ver abajo. |
| `SHOW_MEMBERSHIP_OPTIONS` | `showMembershipOptions` | no | sí | `true` muestra el link de membresía. |
| `SHOW_WEEK_MEETING_NOTES` | `showWeekMeetingNotes` | no | sí | En la vista **semanal**, pinta la nota extra de la clase (`gafa-meeting-extra__tip`) como texto bajo el nombre y quita la `i`. Default off. Casa Onze (`COMPANY_ID` 146) lo trae encendido. Vista de día no cambia. |
| `CLASS_RATINGS` | `classRatings` | no | sí | Calificar clase y/o coach (1–5 estrellas + comentario) en Perfil › historial. Default **off**. `{ "enabled": true, "rateClass": true, "rateCoach": true, "promptAfterClass": false }`. El SDK las manda al Hub (`hub.buq.partners`), no a gafa.fit — contrato: [`v2-ratings-api.md`](v2-ratings-api.md). |
| `BUQ_ENV` | `environment` | no | sí | `production` · `staging` · `development`. Query `?buq-env=` gana. |
| `GAFAPAY_FRONT_URL` | `gafaPayFrontUrl` | no | sí | Pisa el script de Stripe/PayPal. |
| `HUB_URL` | `hubUrl` | no | sí | Analytics + remote config. Default `https://hub.buq.partners`. Query `?hub-url=` gana. |
| `ANALYTICS` | `analyticsEnabled` | no | sí | `false` apaga heartbeats. |
| `CAPTCHA_PUBLIC_KEY` | `captchaPublicKey` | no | sí | Default: par compartido de Buq. Sola (sin secret en la página) se ignora. |
| `CAPTCHA_SECRET_KEY` | `captchaSecretKey` | no | **prohibido** | Default compartido. gafa.fit la pide desde el browser. Hay que mandar las **dos** para pisar el default. |
| `TOKENMOVIL` | `tokenMovil` | no | sí | Campo de registro (`tokenmovil` en la API). |
| `disableOpenInBrowserBanner` | `disableOpenInBrowserBanner` | no | no | Pon `true` en el JSON del HTML o agrega `data-buq-disable-open-in-browser-banner` al script para un embed exclusivo de la app. Si la app comparte la página pública del estudio, inyecta `window.__GAFA_DISABLE_OPEN_IN_BROWSER_BANNER__ = true` en el WebView. |
| `IMAGES` | `images` | no | sí | `{ "provider": "cloudflare" \| "none" }`. |
| `language` | `language` | no | sí | `es` / `en` / `fr`. Se usa, entre otros textos, en el aviso para abrir en el navegador. |
| `CROSS_SELL` | `crossSell` | no | sí | Ofertas en el footer de “Tu pedido” (pago) y en thank you. Títulos libres + hasta 3 IDs de gafa.fit. |
| `MEMBERSHIP_ENROLLMENT` | `membershipEnrollment` | no | sí | Fee de alta en la **primera** compra de membresía. Default **off**. El texto lo pone `label` (default **Inscripción**). The Base Pozuelo (compañía **204**) debe usar `"label": "Matrícula"`. Combo **3491**, membresías 1272/1271/1204. Inventario: [`v2-sdk-inventory.md`](v2-sdk-inventory.md). Receta: [`v2-pozuelo-inscripcion.md`](v2-pozuelo-inscripcion.md). |

Alias del script: `[data-gafa-options]`.

Campos camelCase del `parseSdkConfig` (`companyId`, `theme`, …) también entran si alguien monta el SDK desde JS.

---

## Secretos (nunca al Hub)

El Worker strippea estas claves en GET y PUT:

- `API_SECRET`
- `clientSecret`
- `CAPTCHA_SECRET_KEY`
- `captchaSecretKey`

Si el admin las pega, se tiran. El embed no las pide al Hub.

---

## `THEME`

Partial. Lo que no pongas se deriva (`packages/react-sdk/src/sdk/theme/`).

| Campo | Default | Notas |
| --- | --- | --- |
| `preset` | — | `default` \| `boutique` \| `fitness-dark` \| `wellness-light`. Lo que pongas después le gana. |
| `colorScheme` | hereda / light | `light` \| `dark` \| `system` \| `host`. |
| `allowUserColorScheme` | true salvo lock | `false` fija el scheme. |
| `logoUrl` | — | Wordmark. |
| `colors.brand` | `#111827` | Primario. |
| `colors.accent` | `#f97316` | Si se omite, = brand. |
| `colors.background` `surface` `surfaceRaised` `text` `mutedText` `border` | derivados | |
| `colors.success` `warning` `danger` | derivados | Hex propio si quieres el tono exacto. |
| `typography.fontFamily` / `headingFontFamily` | hereda el sitio | |
| `radius.sm\|md\|lg\|pill` | `10px` `16px` `24px` `999px` | Strings con unidad. |
| `assets.heroBackgroundUrl` / `loginBackgroundUrl` | — | |

`""` o espacios en un color → default. Nunca transparente.

Los campos que sí existen son exactamente los de arriba (`legacyThemeSchema` en `packages/react-sdk/src/sdk/config.ts` + `theme/palette.ts`). `v2-agente.md` §5 menciona además `logoUrlDark`, `logoMaxWidth`, `logoMaxHeight`, `colors.primary`, `colors.inputBackground|inputText|inputBorder`: **hoy el SDK no los lee**. Pásan por el `passthrough` de Zod y no pintan nada. Por eso el formulario del Hub no los ofrece.

---

## `CONCIERGE`

Enciende la barra flotante. Con la config alcanza: si nadie puso `<section data-gf-theme="concierge">`, el SDK cuelga el suyo del `body`, así que prenderlo en el Hub lo pinta en todo el sitio. El nodo sigue sirviendo para mandar dónde va; `<body data-gf-concierge="off">` excluye una página.

| Valor | Resultado |
| --- | --- |
| `true` o `{}` | Defaults live (`createLiveConciergeConfig`). Catálogo de toda la compañía. |
| `{ "contact": { "whatsapp": "521…" } }` | Defaults + ese override. |
| objeto completo | Como hoy. Compat. |

Prioridad al resolver la config del widget:

1. `data-gafa-concierge-fixture` / `data-gf-concierge-fixture` (solo demos)
2. `<script data-gafa-concierge-config>`
3. `CONCIERGE` ya mergeado (Hub + HTML)

Campos que suele tocar un socio (el resto lo arma el default live):

| Campo | Default live | Notas |
| --- | --- | --- |
| `id` | `company-<COMPANY_ID>` | Slug `^[a-z0-9][a-z0-9-]{1,62}$`. |
| `displayName` | `tu estudio` → nombre de la marca al hidratar | |
| `locale` | `es-MX` | |
| `timezone` | `America/Mexico_City` | |
| `contact.whatsapp` | omitido | Dígitos con lada, sin `+`. Vacío = sin botón. |
| `copy.*` | saludo/título con el displayName | |
| `capabilities.*` | todo on; WhatsApp solo si hay número | |
| `theme.mode` / `accent` / `foreground` | de `THEME` o light / `#f97316` / `#111111` | |
| `catalog` | `{ version: "live", products: [], live: true }` | |
| `experience.openingActions` / `groups` | Reservar, Comprar, Cuenta, Horarios | |

Detalle y ejemplo largo: [`v2-agente.md`](v2-agente.md) §11.

---

## `CROSS_SELL`

Hasta **tres** productos en el **footer** del carrito (paso de pago) y en la página de gracias. En el Hub se eligen por nombre (el ID se guarda solo). Los títulos son texto libre: donación, proteína, un paquete extra, lo que el estudio quiera. Si hay varios, la lista scrollea para no aplastar el total.

```json
"CROSS_SELL": {
  "enabled": true,
  "payTitle": "¿Quieres agregar algo más?",
  "thanksTitle": "¿Algo más para después de tu clase?",
  "itemType": "combo",
  "itemId": 971,
  "itemType2": "combo",
  "itemId2": 972,
  "itemType3": "combo",
  "itemId3": 2878
}
```

También acepta `items: [{ "type": "combo", "id": 971 }, …]`. Si un ID ya está en el carrito o no existe, se omite. Al agregar uno, los demás se quedan.

Si la compra va con una clase, el extra viaja en el mismo `/reservate` (`meetings_id`). Si la reserva ya existe (thank you), la compra extra manda `reservations_id`, como el fancy v1.

---

## Atributos que no van en este JSON

Filtros del calendario, `data-gf-buy`, `data-gf-reserve`, etc. van **en el nodo**, no en options. Ver [`v2-agente.md`](v2-agente.md) §7–§9.
