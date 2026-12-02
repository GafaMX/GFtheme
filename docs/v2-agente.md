# SDK v2 — guía para agentes (Buq-Webs y WordPress)

Documento único para **instalar y configurar** el SDK visual de Buq en
cualquier sitio. Si eres un agente (Cursor, Replit, WP), lee esto entero
antes de tocar HTML o CSS.

El SDK **no se copia**. Se carga con un `<script>`. Pinta calendario, login,
cuenta, reserva, carrito y checkout. Concierge solo si el socio lo activa
(§11). Los datos salen de gafa.fit. Los colores salen de `THEME`. No tiene
backend propio.

**Contratos cortos:** colores → [`v2-theme-colors.md`](v2-theme-colors.md) ·
catálogo de options → [`v2-options.md`](v2-options.md) · remote config →
[`v2-hub/remote-config.md`](v2-hub/remote-config.md) · botones HTML →
[`botones-de-compra.md`](botones-de-compra.md) · reservar por id →
[`reservar-una-clase-desde-js.md`](reservar-una-clase-desde-js.md) ·
publicar bundle → [`v2-lanzamiento.md`](v2-lanzamiento.md).

---

## 0. Reglas que no se negocian

1. **URL del script (siempre la misma):**
   `https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js`
2. **No cambies ese `src`.** No uses `@v2`, `@v2/main`, tags `rc.*`,
   `cdn-live-2` ni un SHA.
3. **No copies** `packages/react-sdk/src` al sitio (ni a Replit `lib/`).
4. **No pulses Republish / Stop+Run en Buq-Webs** para un cambio del SDK.
   Eso reinicia **todas** las marcas. El JS ya viene de jsDelivr.
5. **No pelees el CSS del SDK.** Nada de `MutationObserver`, selectores
   internos (`.gafa-sdk.gafa-sdk…`), estilos post-mount ni reordenar
   stylesheets. Si un color no pinta, falta `THEME.colors`. Si `Entrar` /
   `Mi cuenta` no coinciden con el CTA del header, usa `THEME.headerControls`
   (§5.1), no CSS externo.
6. **No muestres tipos de crédito internos** (`CDMXnew`, etc.). Al socio se
   le enseña el **paquete** o la **membresía**. Ver [`creditos-vs-paquetes.md`](creditos-vs-paquetes.md).
7. **No pidas otro `src` al socio.** Un publish actualiza el loader; hard
   refresh basta.
8. **Concierge está apagado por default.** No monta solo por cargar el script.
   Hace falta el nodo `data-gf-theme="concierge"` (o `data-gafa-v2`) **y**
   una config `CONCIERGE`. Ver §11. No inventes un chat paralelo.
   **Cross-sell** sigue reservado: hoy no pinta.
9. **`v2/main` y `cdn-live` salen juntas. Siempre.** Un merge a `v2/main`
   avanza `cdn-live` en el mismo paso. Un publish a `cdn-live` también
   aterriza en `v2/main`. No dejes una rama adelante de la otra.
   Receta: [`v2-lanzamiento.md`](v2-lanzamiento.md).

---

## 1. Anatomía de una página

Tres piezas. En este orden:

```html
<script src="https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js"></script>

<script data-gf-options type="application/json">
  {
    "GAFA_FIT_URL": "https://buq.partners",
    "COMPANY_ID": 171,
    "API_CLIENT": "203",
    "API_SECRET": "…",
    "THEME": {
      "colorScheme": "dark",
      "allowUserColorScheme": false,
      "colors": { "brand": "#F3D15E", "background": "#171C35" }
    }
  }
</script>

<section data-gf-theme="login-register"></section>
<section data-gf-theme="meetings-calendar" filter-bq-location></section>
```

| Pieza | Qué hace |
| --- | --- |
| `<script src=…gafa-sdk.js>` | Loader. Trae el IIFE (`gafa-sdk.bundle.<stamp>.js`). Una vez por página. |
| `[data-gf-options]` | Compañía, llaves, `THEME`. Alias: `[data-gafa-options]`. |
| `[data-gf-theme="…"]` | Un widget. Alias: `[data-gafa-v2="…"]` si el theme v1 sigue en la página. |

Al cargar, el bundle:

1. Deja `window.GafaSdkReady` (promesa) **desde que corre el script**.
2. Lee las options (y el Hub, fail-open).
3. Si el auto-scan está encendido (default), monta cada shortcode que tenga `mount`.
4. Activa botones `[data-gf-buy]`, `[data-gf-reserve]`, `[data-gf-cart]`, `[data-gf-account]`.
5. Deja `window.GafaThemeSDK` (y `window.GafaSdk`) y dispara `buq:sdk:ready`.

SPA / cambio de marca: apaga el auto-scan y usa `mount` / `destroy` por página (§2 y §10). El auto-scan del documento no debe pelear con un montaje a mano.

Si llega `?token=` + `?email=` (mail de reset), abre la cuenta solo.

---

## 2. Instalar en Buq-Webs

Buq-Webs (Replit) sirve **todas** las marcas en `https://web.buq.mx/<marca>`.
Un secreto para toda la app:

```
VITE_GAFA_SDK_V2_URL=https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js
```

**No lo cambies.** El HTML de cada marca (builder / `index-*.html`) debe:

1. Cargar **ese** script (o el que ya inyecta el layout).
2. Tener **un** `[data-gf-options]` con `COMPANY_ID`, `API_CLIENT`, `API_SECRET`
   y `THEME` de **esa** marca.
3. Poner los contenedores `data-gf-theme` donde va cada bloque.
4. Quitar CSS de overlays, observers y `localStorage` de theme si existían.

### Mapa típico de un sitio

| Página / zona | Shortcode o atributo |
| --- | --- |
| Header (todas) | `login-register` — Mi cuenta + carrito |
| Clases / home | `meetings-calendar` + filtros |
| Paquetes | `combo-list` **o** botones `data-gf-buy` + `data-gf-combo-id` |
| Membresías | `membership-list` **o** `data-gf-membership-id` |
| Tienda | `data-gf-buy` + `data-gf-product-id` |
| “Reservar esta clase” en una landing | `data-gf-reserve` + `data-gf-meeting-id` |
| Perfil | lo abre el header; `profile-info` solo si quieres la página entera |
| Concierge (barra + chat) | No se pega a mano: con `CONCIERGE` encendido flota solo. Ver §11 |

Checkout, login popup y detalle de reserva **no se pegan a mano**: el SDK
los abre en `document.body`.

### Checklist Buq-Webs

- [ ] El `src` es `@cdn-live/.../gafa-sdk.js`
- [ ] Un solo `[data-gf-options]` por página
- [ ] `COMPANY_ID` / `API_CLIENT` / `API_SECRET` de **esta** marca (no los de Fitspin)
- [ ] `THEME` completo si la marca tiene paleta propia (The Base, ATLIC)
- [ ] Fitspin **sin** lock (ver §5)
- [ ] Cero CSS contra `.gafa-checkout-overlay` / `.gafa-account-overlay`
- [ ] Hard refresh. **No** Republish
- [ ] Concierge: nodo **solo** en la página pedida, nunca en el layout global

### SPA (cambio de página o de marca)

El IIFE escanea el `document` entero. En un router eso duplica roots y deja
nodos “inicializados” a medias. Apágalo **antes** del script:

```html
<html data-gf-autoscan="off">
```

o `window.GAFA_SDK_AUTOSCAN = false`.

```js
const sdk = await window.GafaSdkReady; // o sdk.ready
sdk.mount(pageRoot);                  // idempotente
sdk.destroy(pageRoot);                // al salir; la instancia sigue viva
```

`destroy` no es `unmountAll()`: desmonta lo de ese root. Si cambian
`COMPANY_ID` / `API_CLIENT`, un boot nuevo tira la instancia anterior.
Vuelve a `await window.GafaSdkReady`. Un fallo no deja `data-gafa-sdk-root`
en el nodo.

---

## 3. Instalar en WordPress / Elementor

Mismo contrato. El shortcode PHP del theme v1, si existe, termina siendo
los mismos `data-gf-*`.

1. **Header / HTML widget, una vez:** el `<script src>` de `@cdn-live`.
2. **Mismo header:** `<script data-gf-options type="application/json">…</script>`.
3. **Por sección:** un HTML widget vacío con `data-gf-theme="…"`.
4. Si la página **aún carga** `main.min.js` (v1): usa `data-gafa-v2="meetings-calendar"`
   en los nodos v2. No montes v1 y v2 en el **mismo** nodo.
5. Elementor pinta `button` / `img` / `input`. El SDK ya se defiende. **No**
   bajes `!important` ni triples `.gafa-sdk`. Si el logo se estira, es
   `THEME.logoMaxWidth` / `logoMaxHeight`, no CSS del kit.

Atributos del calendario (`filter-bq-location`, etc.) van **en el mismo
elemento** del shortcode, no en un wrapper del kit.

```html
<section
  data-gf-theme="meetings-calendar"
  filter-bq-location
  filter-bq-location-default="San José Insurgentes"
  data-bq-calendar-view="week"
></section>
```

---

## 4. `data-gf-options` — todo lo que se puede meter

JSON. Claves legacy (mayúsculas). No pongas secretos en el chat; sí en el HTML
del socio (así lo exige gafa.fit hoy, igual que v1).

| Clave | Obligatoria | Qué es |
| --- | --- | --- |
| `COMPANY_ID` | sí | Id de compañía en gafa.fit |
| `API_CLIENT` | sí para login/pago | OAuth client id |
| `API_SECRET` | sí para login/pago | OAuth secret (viaja en el browser; contrato heredado) |
| `GAFA_FIT_URL` | no | API. Default `https://buq.partners/` |
| `BRAND_ID` | no | Marca por defecto |
| `THEME` | no | Paleta, logo, lock. Ver §5 |
| `SHOW_MEMBERSHIP_OPTIONS` | no | `true` muestra el link “Opciones de la membresía”. Default oculto. Guardar tarjeta + renovar siguen ON |
| `SHOW_WEEK_MEETING_NOTES` | no | En la vista semanal, muestra la nota extra de la clase bajo el nombre (sin la `i`). Default off. Casa Onze (compañía 146) lo trae encendido. |
| `BUQ_ENV` | no | `production` · `staging` · `development` |
| `GAFAPAY_FRONT_URL` | no | Pisa el script de Stripe/PayPal |
| `HUB_URL` | no | Analytics. Default `https://hub.buq.partners` |
| `ANALYTICS` | no | `false` apaga heartbeats |
| `CAPTCHA_PUBLIC_KEY` / `CAPTCHA_SECRET_KEY` | no | Default: par compartido de Buq |
| `TOKENMOVIL` | no | SSO app |
| `IMAGES` | no | `{ "provider": "cloudflare" \| "none" }` |
| `CONCIERGE` | no | `true` \| `{}` \| partial \| objeto completo. **Sin esto el Concierge no existe**, aunque pongas el HTML. Alias: `concierge`. Ver §11. El Hub puede mandar este override; el nodo sigue siendo por página. |

Query string de prueba (no uses en producción):

- `?buq-env=staging` pisa el backend
- `?hub-url=http://127.0.0.1:8787` pisa el Hub

Merge: defaults del SDK → partial del Hub (`GET /v1/config`) → este JSON →
query. El `API_SECRET` nunca se pide al Hub. Catálogo: [`v2-options.md`](v2-options.md).

`language` existe en el schema (`es`/`en`) pero **hoy no cambia copy**. No
lo prometas.

---

## 5. `THEME` — colores, logo, lock

Fuente de verdad visual del SDK. Detalle: [`v2-theme-colors.md`](v2-theme-colors.md).

### Marca con paleta fija (The Base, ATLIC)

```json
"THEME": {
  "colorScheme": "dark",
  "allowUserColorScheme": false,
  "logoUrl": "https://…/wordmark.png",
  "logoUrlDark": "https://…/wordmark-claro.png",
  "logoMaxWidth": 220,
  "logoMaxHeight": 110,
  "colors": {
    "brand": "#F3D15E",
    "accent": "#F3D15E",
    "background": "#171C35",
    "surface": "#1E2444",
    "surfaceRaised": "#252C50",
    "text": "#FFFFFF",
    "mutedText": "#AEB4CB",
    "border": "#394165",
    "inputBackground": "#171C35",
    "inputText": "#FFFFFF",
    "inputBorder": "#394165"
  }
}
```

Con lock, se ignora `html.fitspin-dark`, `document.documentElement.dataset.theme`,
`prefers-color-scheme` y `--sdk-*`.

### Fitspin (sigue al sitio)

```json
"THEME": {
  "colorScheme": "light",
  "logoUrl": "https://…/wordmark-negro.png",
  "logoUrlDark": "https://…/wordmark-blanco.png"
}
```

**No** pongas `allowUserColorScheme: false` ni `colorScheme: "dark"` en Fitspin.
El host pinta `--sdk-*` / `html.fitspin-dark`.

### Tokens

| `colors.*` | CSS | Default si se omite |
| --- | --- | --- |
| `brand` | `--gafa-color-primary` + alias `--gafa-color-brand` | paleta del scheme |
| `brandText` | `--gafa-color-primary-text` + alias `--gafa-color-brand-text` | auto: blanco o negro sobre `brand` |
| `accent` | `--gafa-color-accent` | = brand |
| `background` `surface` `surfaceRaised` | `--gafa-color-*` | derivados del scheme |
| `text` `mutedText` `border` | `--gafa-color-*` | derivados |
| `inputBackground` `inputText` `inputBorder` | `--gafa-color-input-*` | = surface / text / border |
| `success` `warning` `danger` | `--gafa-color-*` | se derivan (si mandas hex, colorean el tono) |

`colors.primary` (nombre viejo) = `brand` si este no viene.
`""` o espacios → default. Nunca transparente.

Opcional, no mezclar en un ticket solo de color:

- `typography.fontFamily` / `headingFontFamily` (default: hereda el sitio)
- `radius.sm|md|lg|pill`
- `assets.heroBackgroundUrl` / `loginBackgroundUrl`
- `headerControls` — botón `Entrar` / `Mi cuenta`. Ver §5.1

### 5.1 `THEME.headerControls` — botón Entrar / Mi cuenta

Contrato oficial del control `[data-gf-theme="login-register"]` (también
`runtime.mountHeaderControls()`). **Reemplaza** CSS externo, selectores
`.gafa-header-account` y observers post-mount.

Sin `headerControls` el botón queda exactamente como hoy (primary + pastilla).
El carrito circular **no** usa estos tokens. El icono, el puntito de sesión y
el popup se conservan. `Entrar` → `Mi cuenta` al iniciar sesión, mismo chrome.

| Propiedad | CSS | Default si se omite |
| --- | --- | --- |
| `fontFamily` | `--gafa-header-account-font-family` | hereda el sitio |
| `fontSize` | `--gafa-header-account-font-size` | `0.84rem` |
| `fontWeight` | `--gafa-header-account-font-weight` | `700` |
| `letterSpacing` | `--gafa-header-account-letter-spacing` | `normal` |
| `textTransform` | `--gafa-header-account-text-transform` | `none` |
| `lineHeight` | `--gafa-header-account-line-height` | `inherit` |
| `height` | `--gafa-header-account-height` | `36px` (`38px` icono en mobile) |
| `padding` | `--gafa-header-account-padding` | `0 0.9rem` (`0` en mobile) |
| `background` | `--gafa-header-account-background` | `--gafa-color-primary` |
| `color` | `--gafa-header-account-color` | `--gafa-color-primary-text` |
| `border` | `--gafa-header-account-border` | `none` |
| `borderRadius` | `--gafa-header-account-border-radius` | `--gafa-radius-pill` |

`""` o espacios → default. `height: 48` = `48px`. Light y dark usan los mismos
valores explícitos (no se recortan por scheme). En mobile el label se oculta;
si mandas `height` / `padding`, esos ganan al círculo 38×38.

Para que `Entrar` coincida con un CTA `Reservar` del header:

```json
{
  "THEME": {
    "typography": {
      "fontFamily": "Inter, sans-serif"
    },
    "headerControls": {
      "fontSize": "11px",
      "fontWeight": 500,
      "letterSpacing": "0.22em",
      "textTransform": "uppercase",
      "height": "48px",
      "padding": "0 28px",
      "background": "#8D6363",
      "color": "#FFFFFF",
      "border": "0",
      "borderRadius": "999px"
    }
  }
}
```

### Qué no pinta THEME

- Iframe de Stripe / GafaPay (el Card Element es de ellos).
- Tipografía ni layout, salvo que los declares (`typography`, `headerControls`).
- El sitio alrededor del SDK (hero del host, footer, Elementor).

---

## 6. Widgets (`data-gf-theme`)

<a id="widget-list"></a>
<a id="widget-perfil"></a>

Un shortcode = un contenedor. El registry está en
`packages/react-sdk/src/sdk/widgets/registry.ts`.

| Shortcode | Estado | Qué monta |
| --- | --- | --- |
| `meetings-calendar` | stable | Calendario + reserva |
| `combo-list` | stable | Paquetes. Clic → checkout |
| `membership-list` | stable | Membresías. Clic → checkout |
| `staff-list` | stable | Coaches |
| `service-list` | stable | Servicios |
| `login` | stable | Login inline |
| `register` | stable | Registro inline |
| `password-recovery` | stable | Reset inline |
| `login-register` | stable | Header: cuenta + carrito (popup, no form en la barra) |
| `login-register-pages` | stable | Auth a página completa |
| `profile-info` | stable | Perfil (reservas, créditos, compras) |
| `purchase-button` | stable | Botón / ancla de compra |
| `fancy` | stable | Host legacy. V2 **no lo necesita** |
| `concierge` | **opt-in** | Barra + chat. **Off** salvo que `CONCIERGE` la encienda; sin nodo se cuelga del `body`. Ver §11 |
| `cross-sell` | **preview** | Reservado. Hoy **no pinta nada** |

`data-gafa-v2="meetings-calendar"` es el mismo shortcode.

---

## 7. Calendario — filtros y vista

<a id="widget-calendario"></a>

Van en el `<section data-gf-theme="meetings-calendar">`.

| Atributo | Default | Efecto |
| --- | --- | --- |
| `filter-bq-location` | off | Muestra el select de sede |
| `filter-bq-brand` | off | Select de marca (multi-marca) |
| `filter-bq-service` | **on** | Select de servicio. `="false"` lo apaga |
| `filter-bq-staff` | **on** | Select de coach. `="false"` lo apaga |
| `filter-bq-room` | off | Reservado (sala). Hoy no pinta UI |
| `filter-bq-location-default` | — | Sede inicial: id gafa.fit o nombre (v1) |
| `filter-bq-brand-default` | — | Marca inicial (id) |
| `filter-bq-service-default` | — | Servicio inicial (id) |
| `filter-bq-staff-default` | — | Coach inicial (id) |
| `data-bq-calendar-view="day"\|"week"` | `day` | Vista inicial. Con el selector activo, el calendario abre en Día por debajo de 600 px. |
| `data-bq-calendar-visualization="vertical"\|"horizontal"` | — | Alias legacy: vertical=día, horizontal=semana |
| `data-bq-allow-view-change="false"` | true | Oculta el selector Día/Semana y fija la vista inicial en todos los tamaños. |
| `data-gf-limit` | — | Tope de clases (número) |
| `data-bq-show-description` | — | Se acepta; la nota de clase se pinta si la API la manda |
| `data-bq-show-week-notes="true"` | off | Vista semanal: texto extra bajo el nombre, sin la `i`. Casa Onze no lo necesita (compañía 146). |

La URL también arranca la sede y el servicio, **en todas las marcas**:

- Sede: `?location=235` (id) o el query v1 `?filter_location=San+Jose+Insurgentes` (nombre). También `location_id` / `locationId`.
- Servicio: `?service=123` (o `service_id` / `filter_service`).

No inventes otro query. Si el usuario elige “Todos”, no se vuelve a aplicar.

Los ids son los de **gafa.fit**, no ids del builder.

### Ganchos CSS de cada tarjeta

Cada `.gafa-meeting-card` trae servicio y franja para pintar u ocultar
cosas con CSS del sitio (Hybrix: un color AM, otro Open Gym, otro PM;
ocultar el coach en una página).

| Gancho | Ejemplo | Para |
| --- | --- | --- |
| `class="… service-open-gym"` | igual que v1 | servicio |
| `data-service="open-gym"` | slug sin acentos | servicio |
| `data-service-id="12"` | id gafa.fit | servicio |
| `data-daypart="am"\|"tarde"\|"pm"` | cortes 12:00 / 17:00 | hora de la sede |
| `.gafa-meeting-staff` | fila del coach | ocultar staff |
| `.gafa-meeting-staff-photo` | foto | ocultar foto |
| `.gafa-meeting-location` | fila de la sede | ocultar sede |

AM y PM del mismo servicio (“Funcional / Hyrox”) se distinguen con
`data-daypart`, no con la clase de servicio. Open Gym a las 9:45 es
`data-daypart="am"` **y** `data-service="open-gym"`: el CSS del servicio
va primero.

El fondo de la tarjeta es un `button` con `background: var(--gafa-control-bg) !important`.
No pelees el `background`: cambia la variable.

```css
.gafa-sdk .gafa-meeting-card[data-daypart="am"] {
  --gafa-control-bg: #123c3a;
  --gafa-color-primary: #2dd4bf;
}
.gafa-sdk .gafa-meeting-card[data-service="open-gym"] {
  --gafa-control-bg: #16365c;
  --gafa-color-primary: #60a5fa;
}
.gafa-sdk .gafa-meeting-card[data-daypart="pm"] {
  --gafa-control-bg: #141a22;
}

/* En esta página no aplica el coach */
.gafa-sdk .gafa-meeting-staff,
.gafa-sdk .gafa-meeting-staff-photo {
  display: none !important;
}
```

---

## 8. Catálogo, header, auth — atributos

<a id="widget-catalogo"></a>
<a id="widget-auth"></a>

### Paquetes / membresías

| Atributo | Dónde | Efecto |
| --- | --- | --- |
| `data-gf-filterbyname` | `combo-list` / `membership-list` | Filtra por nombre |
| `data-buq-brand` | esos + purchase | Slug de marca |

### Header `login-register`

| Atributo | Efecto |
| --- | --- |
| `data-bq-combine-waitlist="true"` | Junta lista de espera en la cuenta |

### Auth en página `login-register-pages`

| Atributo | Efecto |
| --- | --- |
| `data-gf-initial="login"\|"register"\|"password-recovery"\|"profile"` | Vista inicial |
| `data-gf-base-url` | Base para links del form |

### Membresía en checkout

| Cómo | Efecto |
| --- | --- |
| `SHOW_MEMBERSHIP_OPTIONS: true` en options | Muestra el link |
| `show-membership-options` en el shortcode de compra | Igual |
| Default | Link oculto; guardar tarjeta + renovar ON |

---

## 9. HTML plano — comprar, reservar, carrito, cuenta

<a id="widget-compra"></a>

El IIFE ya llama `enablePurchaseButtons()`. Sirve para nodos que el builder
pinta después (sliders, AJAX).

| Atributo | Qué abre |
| --- | --- |
| `data-gf-buy` + `data-gf-combo-id` | Checkout con ese paquete (salta catálogo) |
| `data-gf-buy` + `data-gf-membership-id` | Checkout membresía |
| `data-gf-buy` + `data-gf-product-id` | Checkout producto |
| `data-gf-brand` / `data-gf-location` / `data-gf-location-id` | Acotan marca/sede |
| `data-gf-cart` | Carrito (catálogo + pedido) |
| `data-gf-cart-count` | Número; `data-gf-cart-empty="true"` si va vacío |
| `data-gf-account` | Popup de cuenta |
| `data-gf-reserve` + `data-gf-meeting-id` | Reserva de esa clase |

Alias legacy: `data-bq-combo-id`, `data-bq-membership-id`, `data-bq-product-id`,
`data-bq-meeting-id`, `data-buq-brand`.

```html
<button data-gf-buy data-gf-combo-id="971" data-gf-brand="the-base">Comprar</button>
<button data-gf-reserve data-gf-meeting-id="84213" data-gf-location="cdmx">Reservar</button>
<a href="#" data-gf-cart>Carrito (<span data-gf-cart-count>0</span>)</a>
<button type="button" data-gf-account>Mi cuenta</button>
```

Ids = gafa.fit. El nombre y el precio los pone el catálogo, no el HTML.

---

## 10. JavaScript (`window.GafaThemeSDK`)

El bundle lo crea solo. No llames `createGafaSdk` otra vez en Buq-Webs/WP
salvo que sepas que no hay embed.

```js
const sdk = await window.GafaSdkReady; // o window.GafaThemeSDK cuando ya arrancó
// window.GafaSdk es el mismo objeto

sdk.openReservation({
  meetingId: 84213,
  brandSlug: "the-base",
  locationSlug: "cdmx",
});

sdk.openCheckout({
  brandSlug: "the-base",
  preselect: { type: "combo", id: 971 },
  skipCatalog: true,
});

sdk.openAccount();
sdk.enablePurchaseButtons(); // el IIFE ya lo hizo si el auto-scan está on
sdk.mount(pageRoot);         // SPA: ver §2
sdk.destroy(pageRoot);
```

También: `window.addEventListener("buq:sdk:ready", …)` y `sdk.ready`.

| Método | Para qué |
| --- | --- |
| `openReservation({ meetingId, brandSlug?, locationSlug?, locationId? })` | Misma reserva que el calendario, sin calendario |
| `openCheckout({ brandSlug?, preselect?, skipCatalog?, locationSlug? })` | Carrito / pago |
| `openAccount()` | Login o perfil |
| `mount(root, { exclusive? })` / `destroy(root)` | Ciclo de vida por instancia. Idempotentes. Default `exclusive: true` en un HTMLElement para que el auto-scan no entre |
| `mountCalendar` / `mountAuth` / `mountCatalog` / `mountProfile` | Solo si montas a mano (apps React) |
| `track` / `heartbeat` | Hub. No tires si falla |

`client.openCheckout` / `client.openReservationCheckout` (contrato viejo) hoy
abren los modales nativos. Código nuevo: los métodos del `sdk`.

---

## 11. Concierge — opt-in (apagado por default)

<a id="widget-concierge"></a>

Mismo script, mismas options, mismo `THEME`. No es un bundle aparte ni un
iframe. **Cargar `gafa-sdk.js` no lo enciende**: hace falta config que lo
prenda.

`CONCIERGE` acepta `true`, `{}` o un partial. Los defaults los arma
`createLiveConciergeConfig()` (catálogo live, textos de la compañía). El
objeto largo de abajo sigue válido.

### 11.1 Cómo se activa

**Con la config alcanza.** La barra flota sobre la página, no ocupa un lugar
en el layout, así que el bootstrap le cuelga su propio contenedor al `body`.
Prenderla en el Hub (o mandar `CONCIERGE` en `[data-gf-options]`) la pinta en
todas las páginas que carguen el script. No hay que tocar el HTML del sitio.

| Caso | Qué pasa |
| --- | --- |
| Config encendida, sin nodo | Se monta sola al final del `body`. |
| Config encendida, con nodo | Se monta **en el nodo**, donde el sitio lo puso. No sale una segunda. |
| `<body data-gf-concierge="off">` | Esa página queda excluida, diga lo que diga el Hub. |
| Nodo sin config en ningún lado | `console.warn` y nada más. El calendario y el checkout siguen. |

Ojo con el cambio de criterio: antes el nodo era lo que encendía la barra en
**esa** URL, así que ponerlo en el header global se consideraba un error.
Ahora es al revés — encendida, sale en todo el sitio, y para dejarla fuera de
una página se usa `data-gf-concierge="off"` en su `<body>`.

**Nodo HTML** (opcional; solo si quieres mandar tú dónde va):

```html
<section data-gf-theme="concierge"></section>
```

Si el theme v1 sigue cargado, usa el alias para no pelear el shortcode viejo:

```html
<section data-gafa-v2="concierge"></section>
```

**Config declarativa.** El SDK busca, en este orden:

| Prioridad | Fuente | Cuándo |
| --- | --- | --- |
| 1 | `data-gafa-concierge-fixture` / `data-gf-concierge-fixture` en el nodo | Solo demos. Valores: `fitspin`, `demo-studio`. **Nunca** se asume solo. |
| 2 | `<script data-gafa-concierge-config type="application/json">` (en el nodo o global) | Config suelta, fuera de options |
| 3 | `CONCIERGE` (o `concierge`) ya mergeado: Hub + `[data-gf-options]` | **Camino de producción.** `true` / `{}` / partial alcanzan. |

Sin esas tres: no hay Concierge. Fitspin **no** es el default del registry.

Opcional en el nodo: `data-gafa-concierge-live` / `data-gf-concierge-live`
fuerza hidratar sedes/paquetes desde el cliente BUQ (equivalente a
`catalog.live: true`). `="false"` lo apaga aunque el JSON traiga `live`.

Apps React: `sdk.concierge.mount({ partnerId, config, container })`.
Mismo objeto `CONCIERGE`, no un fixture implícito.

### 11.2 WhatsApp — opcional

**No se lee de gafa.fit.** Si no pones teléfono, **no sale el botón**. El resto
del Concierge monta igual.

| Qué pones | Qué pasa |
| --- | --- |
| Omites `contact.whatsapp` o lo dejas `""` | Sin icono, sin chip. Listo. |
| `"5215512345678"` (dígitos, con lada, sin `+`) | Icono en la barra. Clic → `https://wa.me/5215512345678` |

México (móvil): `52` + `1` + 10 dígitos. USA: `1` + 10 dígitos.
Un `+52 55 …` o un string raro **sí** tira la config. Vacío no.

`capabilities.whatsapp: false` oculta el botón aunque haya número.

### 11.3 Catálogo — `products: []` + `live: true`

Sí: en producción **siempre** deja `products` vacío y `live: true`. El SDK
pide a BUQ **todos** los paquetes y membresías de **esta** `COMPANY_ID`
(según `capabilities.packages` / `memberships`). No hay que listarlos.

| `catalog` | Qué pasa |
| --- | --- |
| `{ "live": true, "products": [] }` | **Default de socio.** Trae todo lo de la compañía. |
| `{ "live": true, "products": [ { "type": "combo", "id": "680", … } ] }` | Allowlist: si esos IDs existen en BUQ, solo esos. Si no matchean, cae a todo lo live. Casi nunca lo necesitas. |
| `{ "live": false, "products": [ … ] }` | Catálogo fijo a mano. Fixtures / demos. |

`experience` (chips, grupos, switcher de sede) solo **presenta**. No trae
precios ni IDs.

### 11.4 Ejemplo mínimo de producción

Mismo `[data-gf-options]` de siempre. Añade `CONCIERGE` y el nodo.

Camino corto (recomendado). Theme y WhatsApp pueden vivir en el Hub:

```html
<script data-gf-options type="application/json">
  {
    "COMPANY_ID": 190,
    "API_CLIENT": "…",
    "API_SECRET": "…",
    "CONCIERGE": true
  }
</script>
<section data-gf-theme="concierge"></section>
```

`true` o `{}` = defaults live (toda la compañía). Un partial pisa lo que
haga falta: `{ "contact": { "whatsapp": "5215512345678" }, "displayName": "Bunker" }`.

Objeto completo (sigue válido; ya no es obligatorio):

```html
<script data-gf-options type="application/json">
  {
    "GAFA_FIT_URL": "https://buq.partners",
    "COMPANY_ID": 190,
    "API_CLIENT": "…",
    "API_SECRET": "…",
    "THEME": { "colorScheme": "dark", "allowUserColorScheme": false },
    "CONCIERGE": {
      "id": "bunker",
      "displayName": "Bunker Indoor Golf",
      "locale": "es-MX",
      "timezone": "America/Mexico_City",
      "buq": {
        "companyId": 190,
        "brands": [{ "slug": "bunker", "name": "Bunker Indoor Golf", "locationIds": ["pending"] }]
      },
      "studios": [],
      "catalog": { "version": "live", "products": [], "live": true },
      "routes": {
        "web": { "home": "/", "calendar": "/", "packages": "/paquetes" },
        "webview": { "home": "/", "calendar": "/", "packages": "/paquetes" }
      },
      "contact": { "whatsapp": "5215512345678" },
      "copy": {
        "assistantName": "Concierge",
        "greeting": "¡Hola! Soy el concierge de Bunker. ¿Reservamos o vemos paquetes?",
        "title": "Bunker Concierge",
        "subtitle": "Tu asistente personal",
        "fallback": "Puedo ayudarte con horarios, paquetes, sedes y reservas.",
        "scope": "Solo puedo ayudar con Bunker Indoor Golf."
      },
      "capabilities": {
        "schedule": true,
        "packages": true,
        "memberships": true,
        "account": true,
        "directReservation": true,
        "whatsapp": true
      },
      "theme": { "mode": "dark", "accent": "#F3D15E", "foreground": "#111111", "icon": "sparkles" },
      "fallbacks": { "calendar": true, "packages": true, "account": true, "whatsapp": true },
      "security": { "allowedOrigins": ["https://web.buq.mx"] },
      "experience": {
        "locationSwitcher": true,
        "openingActions": [
          { "label": "Reservar", "action": { "kind": "reservar" } },
          { "label": "Comprar paquetes", "action": { "kind": "comprar" } },
          { "label": "Mi cuenta", "action": { "kind": "cuenta" } },
          { "label": "Horarios de hoy", "action": { "kind": "horarios_hoy" } }
        ],
        "groups": [
          { "id": "paquetes", "label": "Paquetes", "match": { "types": ["combo"] } },
          { "id": "membresias", "label": "Membresías", "match": { "types": ["membership"] } }
        ]
      }
    }
  }
</script>

<section data-gafa-v2="concierge"></section>
```

`security.allowedOrigins`: orígenes extra del socio. Vacío `[]` no bloquea.
`localhost` y `*.trycloudflare.com` ya son de confianza (previews).

`id` = slug corto (`^[a-z0-9][a-z0-9-]{1,62}$`). Una config por marca /
página. Si no hay WhatsApp, quita `contact.whatsapp` (o déjalo `""`):
el botón no sale. `products: []` + `live: true` trae todo el catálogo.

**Agente: no implementes Concierge con chat custom, Intercom ni CSS encima
del calendario.** Si la marca no lo pidió, **no pongas el nodo**.

---

## 12. Cross-sell — por desarrollar, contrato reservado

**Estado:** oferta **dentro del checkout** (footer fijo de “Tu pedido” y
thank you). El shortcode de página `cross-sell` sigue **sin `mount`**.

Se configura en el Hub (Tienda → Sugerencia al pagar). Ahí se elige el
paquete, la membresía o el producto **por nombre**; el ID de gafa.fit se
guarda solo. También se puede poner en options:

```json
"CROSS_SELL": {
  "enabled": true,
  "payTitle": "¿Quieres agregar algo más?",
  "thanksTitle": "¿Algo más para después de tu clase?",
  "itemType": "combo",
  "itemId": 971,
  "itemType2": "combo",
  "itemId2": 972
}
```

También `items: [{ "type": "combo", "id": 971 }, …]`. Hasta tres en el
Hub. Si hay varios, la lista scrollea. Al agregar uno, los demás se
quedan (el que ya está en el carrito se oculta).

Los títulos son libres. En pay, “Agregar” suma al carrito y actualiza el
total. En thank you, abre de nuevo el pago de ese ítem. Si hay reserva,
v1 mandaba `reservations_id` (`getFancyForBuyProduct`); v2 hace lo mismo
en la compra extra. Si la reserva aún no existe, el extra viaja con
`meetings_id` en el mismo `/reservate`.

El bloque de página `cross-sell` sigue **sin `mount`**.

---

## 13. Entornos

| `BUQ_ENV` | API | Uso |
| --- | --- | --- |
| `production` (default) | `https://buq.partners/` | Socios |
| `staging` | `https://buq.com.mx/` | Stripe nuevo |
| `development` | `https://buq.technology/` | Dev |

En staging el checkout avisa: GafaPay puede cobrar en Stripe de producción.
No uses tarjeta real.

---

## 14. Qué no es trabajo del sitio

| Lo hace el SDK | No lo hagas en Buq-Webs / WP |
| --- | --- |
| Overlays de login / cuenta / reserva / checkout | CSS o JS sobre `.gafa-*-overlay` |
| Paleta y logo | `!important` del kit, observers, pelear especificidad |
| Carrito en `localStorage` | Otro carrito paralelo |
| Login OAuth + token AES (compatible con v1 y la app) | Otro auth |
| Toasts de error de login/pago | Banners custom con “runtime” / ERROR-05 |
| PayPal hold / Stripe dark | Parches al iframe |
| Heartbeats al Hub | POST a `GAFA_FIT_URL` “para analytics” |

---

## 15. Prompt para pegarle a otro agente

Copia esto tal cual:

```
Instala el SDK v2 de Buq. Guía: docs/v2-agente.md del repo GafaMX/GFtheme.

1. UN script:
   https://cdn.jsdelivr.net/gh/GafaMX/GFtheme@cdn-live/docs/v2-sdk/gafa-sdk.js
   No cambies el src. No copies packages/react-sdk. No pulses Republish en Buq-Webs.

2. UN <script data-gf-options type="application/json"> con COMPANY_ID, API_CLIENT,
   API_SECRET de ESTA marca y THEME (colores + logo). Contrato de colores:
   docs/v2-theme-colors.md.

   Marca locked (The Base/ATLIC): colorScheme dark|light + allowUserColorScheme false
   + colors.background/surface/text/….
   Fitspin: THEME light, logoUrl + logoUrlDark, SIN lock.

3. Contenedores data-gf-theme (o data-gafa-v2 si el v1 sigue cargado):
   login-register en header, meetings-calendar en clases, combo-list / membership-list
   o botones data-gf-buy. Filtros del calendario: filter-bq-location, etc.

4. Compras/reservas sueltas: data-gf-buy + data-gf-combo-id | membership-id | product-id.
   Reservar clase: data-gf-reserve + data-gf-meeting-id. Ids de gafa.fit.

5. No CSS de overlays, no MutationObserver, no selectores internos del SDK.
   Concierge está APAGADO salvo CONCIERGE (true, {} o partial), venga del Hub
   o del HTML. Encendido flota sola: sin nodo el SDK cuelga el suyo del body.
   El nodo data-gf-theme=concierge solo manda DÓNDE va, y
   data-gf-concierge="off" en el body excluye esa página.
   WhatsApp es opcional: sin teléfono no hay botón.
   catalog.live true + products [] = todos los paquetes de ESTA compañía.
   No inventes un chat. Cross-sell sigue reservado: no pinta.
   No implementes un carrusel paralelo.
   SPA: `data-gf-autoscan="off"` + `await window.GafaSdkReady` + `sdk.mount(root)` /
   `sdk.destroy(root)`. El auto-scan no debe pelear con el montaje a mano.

6. Nunca muestres credit.name interno. Hard refresh para ver el bundle nuevo.
```

---

## 16. Verificación

Después de pegar options + widgets:

1. Hard refresh. Network: `gafa-sdk.js` y luego `gafa-sdk.bundle.<stamp>.js`.
2. Calendario pinta clases de **esta** compañía.
3. Header abre cuenta y carrito (overlay a pantalla, no un cajón del tema).
4. Un `data-gf-buy` abre checkout con el producto correcto.
5. Si hay `THEME.colors`, overlays y calendario son **la misma** paleta
   desde el primer frame. Sin flash blanco.
6. Fitspin (si aplica) sigue el toggle del sitio.
7. Consola: cero 401 por `COMPANY_ID` / llaves ajenas.
8. Si hay Concierge: barra visible. Sin `contact.whatsapp`, no hay icono WA.
   Con número, abre `wa.me/<dígitos de ESTA marca>`. “Comprar” hidrata **toda**
   la compañía (`products: []` + `live`), no Demo Studio / Fitspin.
   Sin `CONCIERGE`: no hay barra. Eso es correcto.

Si el color no cambia: el `THEME` no está llegando al JSON, o hay CSS del
sitio encima. Quita el CSS. No subas especificidad.
