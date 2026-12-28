# Cómo poner a la venta el Gestor de Gastos

Todo se hace **desde el navegador**: no hace falta instalar nada ni usar la terminal.
Vas a usar tres páginas: **GitHub** (donde ya está el proyecto), **Cloudflare** (donde se publica la página, gratis) y **Mercado Pago** (para cobrar).

Lleva unos 30 minutos. Hacé los pasos en orden.

> Los menús de Cloudflare y Mercado Pago cambian de nombre de vez en cuando. Si un botón no se llama exactamente igual, buscá uno parecido.

---

## Paso 1. Crear tu cuenta de Cloudflare

1. Entrá a **dash.cloudflare.com/sign-up**.
2. Registrate con tu mail y una contraseña. Confirmá el mail que te llega.
3. Si te pregunta qué querés hacer o te ofrece agregar un dominio, salteá ese paso. No necesitás dominio.

---

## Paso 2. Crear la "base de datos" de compras

Acá se van a guardar los códigos de cada persona que compra.

1. En el menú de la izquierda de Cloudflare, entrá a **Almacenamiento y bases de datos** (en inglés: *Storage & Databases*) → **KV**.
2. Tocá **Crear** (*Create*).
3. En el nombre escribí `LICENCIAS` y confirmá.
4. Vas a ver la base nueva en una lista, con una columna **ID**: un código largo de letras y números, como `3f2a9c...`. **Copialo** (hay un botoncito para copiar al lado).

---

## Paso 3. Poner el ID, el precio y abrir la venta

Esto se edita directo en GitHub.

1. Entrá a tu repositorio en GitHub y abrí el archivo **`wrangler.toml`**.
2. Tocá el **lápiz** ✏️ (arriba a la derecha del archivo) para editarlo.
3. Cambiá estas tres líneas:

   | Antes | Después |
   |---|---|
   | `id = "PEGAR_ACA_EL_ID_DE_KV"` | `id = "el código que copiaste"` (dejá las comillas) |
   | `PRECIO = "9900"` | tu precio en pesos, sin puntos. Ej: `PRECIO = "14900"` |
   | `VENTA_ACTIVA = "false"` | dejalo en `"false"` por ahora. Lo cambiás en el Paso 7 |

4. Tocá **Commit changes** (el botón verde) y otra vez **Commit changes** para confirmar.

---

## Paso 4. Publicar la página

1. En Cloudflare, en el menú de la izquierda, entrá a **Workers y Pages** (*Workers & Pages*).
2. Tocá **Crear** (*Create*) y elegí **Importar un repositorio** (*Import a repository*).
3. Te va a pedir conectar GitHub: tocá **Conectar GitHub**, iniciá sesión y autorizá a Cloudflare. Podés darle acceso solo a este repositorio.
4. Elegí el repositorio **gestor-de-gastos-con-proyecciones**.
5. En el nombre del proyecto poné **`gestor-de-gastos`** (tiene que ser igual al que está en `wrangler.toml`). El resto dejalo como viene.
6. Tocá **Implementar** (*Deploy*). Esperá uno o dos minutos.
7. Cuando termine, te muestra tu dirección, algo como:
   `https://gestor-de-gastos.tu-usuario.workers.dev`
   Abrila: ya deberías ver la página de venta con la demo. El botón de compra va a estar desactivado, y eso está bien.

Desde ahora, **cada vez que cambies algo en GitHub, Cloudflare publica la versión nueva sola**.

---

## Paso 5. Sacar tu clave de Mercado Pago

1. Entrá a **mercadopago.com.ar/developers** con tu cuenta de Mercado Pago (la misma donde querés recibir la plata).
2. Arriba a la derecha entrá a **Tus integraciones** y tocá **Crear aplicación**.
3. Ponele un nombre (ej: *Gestor de Gastos*). Cuando pregunte:
   - tipo de solución: **Pagos online**;
   - si usás una plataforma de e-commerce: **No**;
   - producto: **Checkout Pro**.
4. Dentro de la aplicación vas a ver dos tipos de credenciales:
   - **Credenciales de prueba**: para probar sin plata real.
   - **Credenciales de producción**: para cobrar de verdad. Mercado Pago te puede pedir completar algunos datos de tu negocio para activarlas.
5. De la que vayas a usar, copiá el **Access Token** (es un código largo que empieza con `APP_USR-` o `TEST-`).

⚠️ **Ese código es como la llave de tu cuenta.** No lo pegues en GitHub, ni en un chat, ni se lo mandes a nadie. Solo va en Cloudflare, en el paso siguiente.

---

## Paso 6. Guardar la clave en Cloudflare

1. En Cloudflare → **Workers y Pages** → entrá a **gestor-de-gastos**.
2. Andá a la pestaña **Configuración** (*Settings*) → **Variables y secretos** (*Variables and Secrets*).
3. Tocá **Agregar** (*Add*):
   - **Tipo**: **Secreto** (*Secret*). Importante: no "Texto".
   - **Nombre**: `MP_ACCESS_TOKEN` (exactamente así, en mayúsculas).
   - **Valor**: pegá el Access Token de Mercado Pago.
4. Tocá **Implementar** / **Guardar** (*Deploy* / *Save*).

Queda guardado de forma oculta: ni vos lo vas a poder volver a ver, solo reemplazar.

---

## Paso 7. Abrir la venta

1. En GitHub, volvé a editar **`wrangler.toml`** con el lápiz ✏️.
2. Cambiá `VENTA_ACTIVA = "false"` por `VENTA_ACTIVA = "true"`.
3. **Commit changes**. En un par de minutos Cloudflare publica el cambio.
4. Abrí tu página: el botón ahora dice **Comprar por $…** y funciona.

---

## Paso 8. Hacer una compra de prueba

Antes de compartir la página, probá que todo funcione:

- **Con credenciales de prueba** (recomendado primero): Mercado Pago te da usuarios y tarjetas de prueba en la sección de tu aplicación. Comprá con esos datos y fijate que al final te aparezca **"¡Ya es tuyo!"** con tu link.
- Cuando funcione, repetí el **Paso 6** pegando el Access Token **de producción** (reemplaza al de prueba).
- Opcional: hacé una compra real con tu propia tarjeta y después devolvete la plata desde Mercado Pago.

Listo: compartí tu dirección `https://gestor-de-gastos....workers.dev` en tus redes.

---

## Preguntas del día a día

**¿Dónde veo quién compró?**
En tu cuenta de Mercado Pago, como cualquier cobro. También en Cloudflare → **Almacenamiento y bases de datos** → **KV** → **LICENCIAS**: cada venta aparece como `pago:` seguido del número de operación.

**Alguien perdió su link.**
Que entre a tu página y toque **"Ya compré"** (o vaya a `/recuperar`), y ponga el número de operación de Mercado Pago y su mail.

**Devolví la plata de una venta. ¿Cómo le saco el acceso?**
En la base **LICENCIAS**, buscá `pago:NÚMERO_DE_OPERACIÓN` y abrilo: adentro dice `"token": "..."`. Después buscá la entrada `lic:` seguida de ese token y borrala.

**Quiero cambiar el precio o cerrar la venta.**
Editá `PRECIO` o `VENTA_ACTIVA` en `wrangler.toml` desde GitHub, como en el Paso 3.

**Quiero que aparezca mi Instagram al pie de la página.**
En GitHub, editá `public/index.html`, buscá `var INSTAGRAM = '';` y escribí tu usuario entre las comillas, por ejemplo `var INSTAGRAM = 'miusuario';`.

**Cambié la app. ¿Les llega a quienes ya compraron?**
Sí. Después de editar `public/_app/index.html`, editá también `public/_app/sw.js` y cambiá `VERSION = 'gestor-v1'` por `'gestor-v2'` (la próxima vez `v3`, y así). Les llega la próxima vez que abren la app, y sus datos no se tocan.

**¿Tiene algún costo?**
El plan gratis de Cloudflare alcanza para 100.000 visitas por día. Mercado Pago te cobra su comisión habitual por cada venta.

**Mi repositorio es público. ¿Es un problema?**
Sí: cualquiera podría bajar la app sin pagar. En GitHub → **Settings** → abajo de todo, **Change visibility** → **Private**. Cloudflare sigue funcionando igual.

---

## Para quien sepa usar la terminal (opcional)

Lo mismo, con comandos (necesita [Node.js](https://nodejs.org)):

```bash
npm install
npx wrangler login
npx wrangler kv namespace create LICENCIAS   # pegar el id en wrangler.toml
npx wrangler secret put MP_ACCESS_TOKEN
npx wrangler deploy
```

**Cómo funciona por dentro:** la persona pone su mail y paga en Mercado Pago. El servidor (`src/worker.js`) consulta el pago real a Mercado Pago, verifica que esté aprobado, que sea de esta tienda y por el monto correcto, y le entrega un link único `/app/<código>/`. Las cotizaciones salen de DolarApi (dólar y euro) y CoinGecko (bitcoin), con 2 minutos de caché.
