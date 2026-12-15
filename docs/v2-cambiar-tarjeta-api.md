# SDK V2 · «Cambiar tarjeta» de una membresía (contrato gafa.fit)

Estado: el front ya está en GFtheme (`ProfileWidget` → Créditos → membresía → «Cambiar tarjeta»).
**gafa.fit todavía no tiene estos endpoints.** Mientras no existan, el botón no aparece:
solo se muestra cuando `/me/brand/{brand}/memberships` manda `auto_renews: true`.

## Flujo que aprobó Dev

1. El socio abre su Perfil → Créditos y membresías.
2. En su membresía con cobro automático toca **«Cambiar tarjeta»** (siempre disponible, no solo tras un pago rechazado).
3. Se abre un popup dentro de la web. Nunca sale de la página ni va a una página de Stripe:
   el Payment Element de Stripe se monta en el popup y el SetupIntent se confirma con `redirect: "if_required"`
   (solo 3DS abre la ventana del banco encima).
4. Mete la tarjeta nueva y la guarda. **No se cobra nada** (SetupIntent, no PaymentIntent).
5. Esa tarjeta queda como la que se cobra en la siguiente renovación de esa membresía.
6. Sin lista de tarjetas, sin elegir principal, sin borrar.

## Endpoints (todos con el token del socio, `auth:api`)

La identidad sale del token del usuario, **nunca** de un email del navegador ni de las
credenciales GAFApay de la marca (que el navegador ya tiene).

### 1. `GET /api/me/brand/{brand}/memberships` (ya existe) — agregar `auto_renews`

`auto_renews: true` solo si la membresía tiene una suscripción activa que se cobra sola
(`subscriptions` de GAFApay con `status=1`, ligada a la compra de esa `users_memberships`).

### 2. `POST /api/me/brand/{brand}/memberships/{users_memberships.id}/card-change`

- Verifica que la membresía sea del usuario del token y que `auto_renews` sea verdadero (si no, 404/409).
- Busca o crea el customer de Stripe de ESE usuario en la cuenta de la marca (servidor a servidor).
- Crea un SetupIntent: `customer`, `usage: off_session`, `payment_method_types: [card]`, metadata con marca, usuario y suscripción.
- Respuesta 200 (puede venir en `data`):

```json
{ "publishable_key": "pk_test_…", "stripe_account": "acct_… | null", "client_secret": "seti_…_secret_…", "setup_intent_id": "seti_…" }
```

### 3. `POST /api/me/brand/{brand}/memberships/{users_memberships.id}/card-change/confirm`

Body (form): `setup_intent_id=seti_…`

- Recupera el SetupIntent en Stripe y verifica: `status=succeeded`, mismo `customer` del usuario del token, misma membresía en metadata.
- Deja el `payment_method` como el de la renovación:
  - `subscriptions.srpago_recurrent_token` de GAFApay (lo que cobra `Gafapay-cronjobs`) = ese `pm_…`;
  - y `invoice_settings.default_payment_method` del customer (y `default_payment_method` si la suscripción es de Stripe Billing).
- Idempotente: confirmar dos veces el mismo SetupIntent da el mismo resultado.
- Respuesta 200: `{ "card": { "brand": "visa", "last4": "4242" } }`

## Pendiente de verificar en backend

- Hoy la renovación (GAFApay `app/Console/Commands/ProcessRecurringPayments.php`, rama por defecto) cobra con
  `Charge::create([source => subscriptions.srpago_recurrent_token, customer => ClientStripeCustomer::customerIdFor(...)])`.
  Es decir: **la tarjeta de la renovación es `srpago_recurrent_token`**; cambiar el default del customer no basta.
  Hay que confirmar que ese `Charge::create` acepte un `pm_…` guardado con SetupIntent (o pasar ese cobro a
  PaymentIntent `off_session`) antes de publicar.
- No reutilizar `api/stripe.processcard` ni `stripe.client.paymentsource.*` de GAFApay para esto: buscan al cliente por
  email que manda el navegador y solo agregan la tarjeta (no cambian el token de la suscripción).
