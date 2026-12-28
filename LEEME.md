# Tienda del Gestor de Gastos

Página de venta + cobro con Mercado Pago + entrega automática de la app, todo en Cloudflare Workers (plan gratis).

## Qué hay en esta carpeta

| Archivo | Qué es |
|---|---|
| `public/index.html` | La página de venta (portada, demo, qué incluye, precio, preguntas) |
| `public/_app/` | La app del Gestor de Gastos. **No es pública**: solo se entrega con un link de compra válido |
| `src/worker.js` | El servidor: cobra, verifica el pago, entrega el link, recupera compras y trae las cotizaciones |
| `wrangler.toml` | Configuración: precio, si la venta está abierta, base de datos |

## Cómo funciona una venta

1. La persona pone su mail y toca **Comprar**. Se crea el pago en Mercado Pago.
2. Paga. Mercado Pago la devuelve a `/gracias` y además avisa a `/webhook/mp`.
3. El servidor **consulta el pago real a Mercado Pago** (no confía en lo que dice el navegador), verifica que esté aprobado, que sea de esta tienda y por el monto correcto, y crea un código único.
4. La persona recibe su link `https://tu-sitio/app/<código>/`, lo abre en el celular y lo instala.
5. Si pierde el link, entra a `/recuperar` con el número de operación y el mail.

## Puesta en marcha (una sola vez, unos 20 minutos)

Necesitás una computadora con [Node.js](https://nodejs.org) instalado.

**1. Instalar y conectar Cloudflare**

```bash
npm install
npx wrangler login
```

**2. Crear la base de datos de compras**

```bash
npx wrangler kv namespace create LICENCIAS
```

Copiá el `id` que te devuelve y pegalo en `wrangler.toml`, en lugar de `PEGAR_ACA_EL_ID_DE_KV`.

**3. Conectar Mercado Pago**

En [mercadopago.com.ar/developers](https://www.mercadopago.com.ar/developers) entrá a **Tus integraciones → Crear aplicación** (tipo *Pagos online*, producto *Checkout Pro*). En **Credenciales de producción** copiá el **Access Token** (empieza con `APP_USR-`) y guardalo así:

```bash
npx wrangler secret put MP_ACCESS_TOKEN
```

El token nunca va dentro de los archivos: queda guardado en Cloudflare.

**4. Precio y apertura de la venta**

En `wrangler.toml` cambiá `PRECIO = "9900"` por tu precio (sin puntos) y `VENTA_ACTIVA = "true"`.

**5. Publicar**

```bash
npx wrangler deploy
```

Te devuelve tu dirección, por ejemplo `https://gestor-de-gastos.tu-usuario.workers.dev`. Esa es la página que compartís.

**Opcional:** en `public/index.html`, completá `var INSTAGRAM = '';` con tu usuario para que aparezca el contacto al pie.

## Probar antes de vender

Usá primero las **credenciales de prueba** de Mercado Pago (token que empieza con `TEST-`) y las tarjetas de prueba que te da Mercado Pago. Cuando una compra de prueba te entregue el link, cambiá al token de producción con el paso 3.

## Ver tus ventas

```bash
npx wrangler kv key list --binding LICENCIAS --remote --prefix "pago:"
```

Cada venta aparece como `pago:<número de operación>`. También las ves en tu cuenta de Mercado Pago.

**Si devolvés el dinero de una venta**, desactivá su acceso:

```bash
npx wrangler kv key get --binding LICENCIAS --remote "pago:NUMERO"
```

```bash
npx wrangler kv key delete --binding LICENCIAS --remote "lic:CODIGO"
```

## Actualizar la app para quienes ya compraron

1. Editá `public/_app/index.html`.
2. En `public/_app/sw.js` cambiá `VERSION = 'gestor-v1'` por `'gestor-v2'` (y así cada vez).
3. `npx wrangler deploy`.

A cada persona le llega la versión nueva la próxima vez que abre la app. Sus datos no se tocan.

## Cotizaciones

`/api/cotizaciones` junta el dólar (oficial, blue, MEP, CCL, cripto, tarjeta) y el euro de [DolarApi](https://dolarapi.com), y el bitcoin de [CoinGecko](https://www.coingecko.com). Se guarda 2 minutos en caché, así que no importa cuánta gente use la app al mismo tiempo. Son servicios gratuitos y públicos; si alguno no responde, la app usa la última cotización guardada en el celular.

## Límites del plan gratis de Cloudflare

100.000 visitas por día y 1.000 compras nuevas por día. Para un lanzamiento sobra.
