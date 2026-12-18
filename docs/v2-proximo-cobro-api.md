# Contrato de backend · «Próximo cobro» y «Tarjeta» en la membresía (SDK V2 / legacy)

Para: gafa.fit. Front: GFtheme `packages/react-sdk`, rama `crispi/cambiar-tarjeta-v2`.
Endpoint: `GET /api/me/brand/{brand}/memberships` (auth del socio, ya existe).

## Qué hace el front hoy

El perfil (Perfil › Créditos y membresías) pinta, dentro de la fila de cada membresía, un bloque informativo:

- **Próximo cobro**: fecha larga y debajo el monto con moneda (`2 de enero de 2027` / `MXN 1,299.00`).
- **Tarjeta**: marca y últimos 4 (`Visa •••• 4242`).

Cada parte sale **sola y solo si viene completa**. Si gafa.fit no manda los campos, el bloque no se renderiza y no cambia nada
visible (publicar el front antes que el backend es seguro). El front **no** inventa el monto con el precio del catálogo ni
usa `expiration_date` como próximo cobro.

## Campos nuevos (opcionales) por cada elemento de la respuesta

```json
{
  "id": 123,
  "memberships_id": 9,
  "membership": { "id": 9, "name": "Ilimitada mensual" },
  "expiration_date": "2027-01-02 00:00:00",
  "auto_renews": true,
  "next_payment": { "date": "2027-01-02", "amount": 1299.00, "currency": "MXN" },
  "card": { "brand": "visa", "last4": "4242" }
}
```

| Campo | Tipo | Regla |
| --- | --- | --- |
| `next_payment` | objeto \| `null` | Solo con suscripción activa que se cobra sola. Omitir o `null` si no hay próximo cobro (suscripción cancelada, sin cobro programado, membresía de pago único). |
| `next_payment.date` | string | Fecha del próximo cobro, `YYYY-MM-DD` (también acepta fecha-hora ISO). En la zona de la marca. `YYYY-MM-DD` se muestra como día de calendario sin correrse por zona horaria. |
| `next_payment.amount` | number (o string numérico) | Lo que se va a cobrar, en **unidades de la moneda** (1299.00 = $1,299.00), **no centavos**. Tiene que ser el monto real de la suscripción, no el precio de catálogo. |
| `next_payment.currency` | string | ISO 4217 de 3 letras (`MXN`). Obligatoria: sin ella el front no muestra el monto. |
| `card` | objeto \| `null` | La tarjeta con la que se hará ese cobro. |
| `card.last4` | string (4 dígitos) | Obligatorio para mostrar la tarjeta. |
| `card.brand` | string, opcional | `visa`, `mastercard`, `amex`… El front lo capitaliza; sin marca muestra solo `•••• 4242`. |

Los dos objetos son independientes: si hay tarjeta pero no próximo cobro (o al revés), se muestra solo esa parte.
`auto_renews` es el campo que ya pide `docs/v2-cambiar-tarjeta-api.md` para el botón «Cambiar tarjeta».

## Relación con `expiration_date`

En legacy, `expiration_date` es el **vencimiento del periodo pagado** y el perfil lo muestra como «Vence el …».
Cuando hay suscripción, ese día suele coincidir con el siguiente cobro, pero es una coincidencia de calendario, no el mismo dato:
el cobro puede reintentarse, fallar o cambiar de monto. Por eso el front **no** usa `expiration_date` como sustituto
silencioso de `next_payment.date`: si el backend no manda `next_payment`, no hay «Próximo cobro». Si gafa.fit quiere que
coincidan, que lo mande explícito en `next_payment.date`.

## De dónde podrían salir los datos

Lo que **sí se verificó** leyendo el código local de gafa.fit (`/workspace/torniquete-the-base/gafa.fit`, solo lectura):

- `UserApiController@memberships` devuelve `allMembershipsWithValidityInfoInBrand(...)->with('membership')`: la fila de
  `users_memberships` con su `membership`. Hoy no incluye nada de suscripción, monto ni tarjeta (tampoco `auto_renews`: ese nombre no existe en el código local).
- La suscripción local es `App\Models\Subscriptions\Subscription` (tabla `subscriptions`): `status` (`active`/`inactive`),
  `recurrence_days`, `users_recurrent_payments_id`, `subscription_id_gafapay` y el producto (`product_type`/`product_id`).
  Sus pagos están en `subscriptions_payments` (`status`, `completion_time`, `renewal_time`, `purchases_id`).
  `users_memberships` se liga a la compra (`purchases_id`), y `UserMembershipTrait::subscription_payment()` (en `UsersMemberships`) usa el pago activo de esa compra.
- Esa tabla local **no** tiene `next_payment_date`, monto ni token de tarjeta. El `renewal_time` del último pago completo es la
  fecha en que se debe resolver el siguiente cobro según el código local, pero no se verificó que sea la fecha real con la que cobra GAFApay.
- Búsqueda de `last4`, `last_four`, `card_brand` en `app/` y `database/migrations/`: no hay columna activa de marca/últimos 4
  (solo una migración comentada de 2019 y librerías de terceros). Lo que no se pudo ver es el contenido de
  `users_recurrent_payment.payment_data` (está en `$fillable`; no se inspeccionó qué guarda).

Lo que **viene de lo que se nos dijo, no verificado** (no hay copia local de GAFApay en la caja):

- En GAFApay, la tabla `subscriptions` tiene `next_payment_date`, `amount` y `srpago_recurrent_token`. Si es así,
  `next_payment.date` = `next_payment_date` y `next_payment.amount` = `amount` de la suscripción ligada a la compra de esa membresía
  (gafa.fit ya guarda `subscription_id_gafapay` para ligarlas). **Confirmar** unidad de `amount` (¿pesos o centavos?) y la moneda; la moneda
  podría salir de la marca (`brand->currencies_id`) si GAFApay no la guarda.
- `srpago_recurrent_token` es un token de cobro, no una tarjeta legible: de ahí **no** salen marca ni últimos 4.

Opciones para marca y últimos 4 (a decidir en backend; ninguna está verificada):

1. Que GAFApay guarde `brand` y `last4` de la tarjeta de la suscripción y los devuelva (o gafa.fit los consulte) —
   lo ideal es que se actualicen en el `card-change/confirm`, que ya devuelve `card: { brand, last4 }` (ver `docs/v2-cambiar-tarjeta-api.md`).
2. Consultar el PaymentMethod/Customer del procesador (Stripe) a partir del método de cobro de la suscripción y leer `card.brand` / `card.last4`.
   Hay que confirmar con el equipo de GAFApay con qué método de cobro se está cobrando hoy cada suscripción.
3. Guardar `brand`/`last4` en gafa.fit (p. ej. en `users_recurrent_payment`) al crear la suscripción y al cambiar tarjeta.

Si no hay forma confiable de saber la tarjeta de una suscripción, omitir `card` (el front simplemente no muestra «Tarjeta»).

## Privacidad y seguridad

- Solo para el socio del token y solo de sus propias membresías (como hoy).
- Nunca mandar el token de cobro, el número completo ni IDs de método de pago: solo `brand` y `last4`.
- Es lectura: no dispara ningún cobro ni llamada de escritura a GAFApay/Stripe.

## Pruebas sugeridas en backend

- Membresía con suscripción activa → `next_payment` y `card` completos.
- Membresía de pago único o suscripción cancelada → sin `next_payment`.
- Suscripción sin tarjeta legible → `next_payment` sin `card`.
- `amount` en unidades de moneda, `currency` de 3 letras, `last4` de 4 dígitos.
