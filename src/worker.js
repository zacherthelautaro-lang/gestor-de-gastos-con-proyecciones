/**
 * Tienda del Gestor de Gastos (Cloudflare Worker)
 *
 *  /                 Página de venta (public/index.html)
 *  /demo             La app con datos de ejemplo, para probar antes de comprar
 *  /api/estado       Precio y si la venta está abierta
 *  /api/cotizaciones Dólar oficial, blue, MEP, CCL, cripto, tarjeta, euro y bitcoin (caché de 2 minutos)
 *  POST /comprar     Crea el pago en Mercado Pago y manda a pagar
 *  /gracias          Vuelve de Mercado Pago: verifica el pago y entrega el link
 *  /webhook/mp       Aviso de Mercado Pago (entrega aunque cierren la pestaña)
 *  /recuperar        Volver a obtener el link con número de operación + mail
 *  /app/<código>/    La app comprada (solo con un código válido)
 *
 * Configuración (wrangler.toml / panel de Cloudflare):
 *  PRECIO, VENTA_ACTIVA, PRODUCTO, CONTACTO  (variables)
 *  MP_ACCESS_TOKEN                           (secreto: wrangler secret put MP_ACCESS_TOKEN)
 *  LICENCIAS                                 (base KV)
 */

const MP_API = 'https://api.mercadopago.com';
const mpBase = (env) => env.MP_API_BASE || MP_API; // solo para pruebas locales
const UN_DIA = 60 * 60 * 24;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      if (p === '/api/estado') return json(estado(env));
      if (p === '/api/cotizaciones') return cotizaciones(env, ctx);
      if (p === '/comprar' && request.method === 'POST') return comprar(request, env, url);
      if (p === '/gracias') return gracias(env, url);
      if (p === '/webhook/mp') return webhook(request, env, url);
      if (p === '/recuperar') return recuperar(request, env, url);
      if (p === '/demo' || p === '/demo.html' || p === '/demo/') return servirApp(env, url, '/_app/', { demo: true });
      const m = p.match(/^\/app\/([A-Za-z0-9_-]{20,64})(\/.*)?$/);
      if (m) return app(request, env, url, m[1], m[2]);
      if (p.startsWith('/_app')) return new Response('No encontrado', { status: 404 });
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(err);
      return html(pagina('Algo salió mal', '<h1>Algo salió mal</h1><p>Probá de nuevo en un minuto. Si ya pagaste, tu compra está a salvo: la podés recuperar desde <a href="/recuperar">esta página</a>.</p>'), 500);
    }
  }
};

/* ---------------- Cotizaciones en vivo ---------------- */

// Dólar (oficial, blue, MEP, CCL, cripto, tarjeta) y euro de DolarApi; bitcoin de CoinGecko.
// Se guarda 2 minutos en caché para que miles de usuarios no saturen las fuentes.
async function cotizaciones(env, ctx) {
  const dolarapi = env.DOLARAPI_BASE || 'https://dolarapi.com'; // se pueden cambiar solo para pruebas locales
  const coingecko = env.COINGECKO_BASE || 'https://api.coingecko.com';
  const cache = caches.default;
  const clave = new Request('https://cache.interno/cotizaciones-v1');
  const guardada = await cache.match(clave);
  if (guardada) return guardada;

  const pedir = (u) => fetch(u, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [dolares, euro, btc] = await Promise.all([
    pedir(dolarapi + '/v1/dolares'),
    pedir(dolarapi + '/v1/cotizaciones/eur'),
    pedir(coingecko + '/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_last_updated_at=true')
  ]);
  const out = { actualizado: new Date().toISOString(), usd: {}, eur: null, btc: null };
  if (Array.isArray(dolares)) {
    for (const d of dolares) {
      if (d && d.casa && isFinite(d.venta)) out.usd[d.casa] = { nombre: d.nombre, compra: Number(d.compra), venta: Number(d.venta), fecha: d.fechaActualizacion };
    }
  }
  if (euro && isFinite(euro.venta)) out.eur = { compra: Number(euro.compra), venta: Number(euro.venta), fecha: euro.fechaActualizacion };
  if (btc && btc.bitcoin && isFinite(btc.bitcoin.usd)) out.btc = { usd: Number(btc.bitcoin.usd), fecha: btc.bitcoin.last_updated_at ? new Date(btc.bitcoin.last_updated_at * 1000).toISOString() : out.actualizado };

  const completo = Object.keys(out.usd).length > 0;
  const res = new Response(JSON.stringify(out), {
    status: completo ? 200 : 502,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
  });
  if (completo) {
    const paraCache = res.clone();
    paraCache.headers.set('Cache-Control', 'public, max-age=120');
    ctx.waitUntil(cache.put(clave, paraCache));
  }
  return res;
}

/* ---------------- Venta ---------------- */

function estado(env) {
  const precio = Number(env.PRECIO) || 0;
  const activo = String(env.VENTA_ACTIVA) === 'true' && !!env.MP_ACCESS_TOKEN && precio > 0;
  return { activo, precio };
}

async function comprar(request, env, url) {
  const est = estado(env);
  if (!est.activo) return Response.redirect(url.origin + '/#comprar', 303);
  const form = await request.formData();
  const mail = String(form.get('mail') || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
    return html(pagina('Revisá tu mail', '<h1>Revisá tu mail</h1><p>Escribí un mail válido para poder enviarte tu compra si la necesitás recuperar.</p><a class="btn" href="/#comprar">Volver</a>'), 400);
  }
  const ref = aleatorio(12);
  await env.LICENCIAS.put('orden:' + ref, JSON.stringify({ precio: est.precio, mail, creada: new Date().toISOString() }), { expirationTtl: 90 * UN_DIA });

  const r = await fetch(mpBase(env) + '/checkout/preferences', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.MP_ACCESS_TOKEN, 'Content-Type': 'application/json', 'X-Idempotency-Key': ref },
    body: JSON.stringify({
      items: [{ id: 'gestor-de-gastos', title: env.PRODUCTO || 'Gestor de Gastos', quantity: 1, unit_price: est.precio, currency_id: 'ARS' }],
      payer: { email: mail },
      external_reference: ref,
      back_urls: { success: url.origin + '/gracias', pending: url.origin + '/gracias', failure: url.origin + '/#comprar' },
      auto_return: 'approved',
      notification_url: url.origin + '/webhook/mp',
      statement_descriptor: 'GESTOR GASTOS'
    })
  });
  if (!r.ok) {
    console.error('Mercado Pago preferencia', r.status, await r.text());
    return html(pagina('No pudimos abrir el pago', '<h1>No pudimos abrir el pago</h1><p>Mercado Pago no respondió. No se te cobró nada. Probá de nuevo en un minuto.</p><a class="btn" href="/#comprar">Volver</a>'), 502);
  }
  const pref = await r.json();
  return Response.redirect(pref.init_point, 303);
}

async function gracias(env, url) {
  const id = url.searchParams.get('payment_id') || url.searchParams.get('collection_id');
  const st = url.searchParams.get('status') || url.searchParams.get('collection_status');
  if (!id || id === 'null') {
    return html(pagina('No encontramos el pago', '<h1>No encontramos el pago</h1><p>Si pagaste, entrá a <a href="/recuperar">Recuperar mi compra</a> con el número de operación de Mercado Pago.</p>'));
  }
  const pago = await obtenerPago(env, id);
  const v = await validar(env, pago);
  if (v.ok) return html(entrega(url.origin, await emitirLicencia(env, pago, v.orden)));
  if (pago && (pago.status === 'pending' || pago.status === 'in_process' || st === 'pending')) {
    return html(pagina('Tu pago está en proceso', '<h1>Tu pago está en proceso</h1><p>Mercado Pago todavía no lo acreditó (pasa con pagos en efectivo o transferencias). Cuando se acredite, entrá a <a href="/recuperar">Recuperar mi compra</a> con este número de operación:</p><p class="codigo">' + esc(id) + '</p>'));
  }
  return html(pagina('El pago no se completó', '<h1>El pago no se completó</h1><p>No se te cobró nada. Podés intentarlo de nuevo cuando quieras.</p><a class="btn" href="/#comprar">Volver a intentar</a>'));
}

async function webhook(request, env, url) {
  let body = {};
  try { if (request.method === 'POST') body = await request.json(); } catch (e) { /* sin cuerpo */ }
  const tipo = body.type || body.topic || url.searchParams.get('type') || url.searchParams.get('topic');
  const id = (body.data && body.data.id) || url.searchParams.get('data.id') || (tipo === 'payment' ? url.searchParams.get('id') : null);
  if (tipo === 'payment' && id) {
    // No confiamos en el aviso: siempre consultamos el pago real a Mercado Pago.
    const pago = await obtenerPago(env, id);
    const v = await validar(env, pago);
    if (v.ok) await emitirLicencia(env, pago, v.orden);
  }
  return new Response('ok');
}

async function recuperar(request, env, url) {
  if (request.method !== 'POST') return html(formRecuperar('', '', url.searchParams.has('vencido') ? 'Ese link de acceso no es válido. Buscá tu compra con estos datos.' : ''));
  const form = await request.formData();
  const id = String(form.get('id') || '').replace(/\D/g, '');
  const mail = String(form.get('mail') || '').trim().toLowerCase();
  if (!id || !mail) return html(formRecuperar(id, mail, 'Completá el número de operación y el mail.'), 400);
  let lic = await env.LICENCIAS.get('pago:' + id, 'json');
  if (!lic) {
    // Por si el aviso de Mercado Pago no llegó: lo consultamos ahora.
    const pago = await obtenerPago(env, id);
    const v = await validar(env, pago);
    if (v.ok) lic = await emitirLicencia(env, pago, v.orden);
  }
  if (!lic || (mail !== lic.mail && mail !== lic.mailMP)) {
    return html(formRecuperar(id, mail, 'No encontramos una compra con esos datos. Revisá el número de operación (solo números) y el mail.'), 404);
  }
  return html(entrega(url.origin, lic));
}

/* ---------------- La app comprada ---------------- */

async function app(request, env, url, token, resto) {
  if (!resto) return Response.redirect(url.origin + '/app/' + token + '/', 301);
  const lic = await env.LICENCIAS.get('lic:' + token);
  if (!lic) {
    if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) return Response.redirect(url.origin + '/recuperar?vencido=1', 302);
    return new Response('No autorizado', { status: 403 });
  }
  const archivo = { '/': '/_app/', '/index.html': '/_app/', '/sw.js': '/_app/sw.js', '/manifest.webmanifest': '/_app/manifest.webmanifest' }[resto];
  if (!archivo) return new Response('No encontrado', { status: 404 });
  return servirApp(env, url, archivo, {});
}

async function servirApp(env, url, archivo, { demo }) {
  const r = await env.ASSETS.fetch(new URL(archivo, url.origin));
  const res = new Response(r.body, r);
  res.headers.set('Cache-Control', 'no-cache');
  res.headers.set('X-Robots-Tag', 'noindex');
  res.headers.set('Referrer-Policy', 'no-referrer');
  if (!demo) res.headers.set('X-Frame-Options', 'DENY');
  return res;
}

/* ---------------- Mercado Pago y licencias ---------------- */

async function obtenerPago(env, id) {
  if (!/^\d+$/.test(String(id)) || !env.MP_ACCESS_TOKEN) return null;
  const r = await fetch(mpBase(env) + '/v1/payments/' + id, { headers: { Authorization: 'Bearer ' + env.MP_ACCESS_TOKEN } });
  if (!r.ok) return null;
  return r.json();
}

// Un pago sirve solo si está aprobado, salió de esta tienda (tiene nuestra orden) y es por el monto correcto.
async function validar(env, pago) {
  if (!pago || pago.status !== 'approved' || !pago.external_reference) return { ok: false };
  const orden = await env.LICENCIAS.get('orden:' + pago.external_reference, 'json');
  if (!orden) return { ok: false };
  if (Number(pago.transaction_amount) + 0.01 < Number(orden.precio)) return { ok: false };
  return { ok: true, orden };
}

async function emitirLicencia(env, pago, orden) {
  const ya = await env.LICENCIAS.get('pago:' + pago.id, 'json');
  if (ya) return ya;
  const lic = {
    token: aleatorio(18),
    pago: String(pago.id),
    mail: String(orden.mail || '').toLowerCase(),
    mailMP: String((pago.payer && pago.payer.email) || '').toLowerCase(),
    monto: pago.transaction_amount,
    fecha: new Date().toISOString()
  };
  await env.LICENCIAS.put('lic:' + lic.token, JSON.stringify(lic));
  await env.LICENCIAS.put('pago:' + lic.pago, JSON.stringify(lic));
  return lic;
}

/* ---------------- Páginas ---------------- */

function entrega(origin, lic) {
  const link = origin + '/app/' + lic.token + '/';
  return pagina('¡Ya es tuyo!', `
<h1>¡Ya es tuyo!</h1>
<p>Este es tu acceso personal al Gestor de Gastos. Abrilo desde el celular donde lo vas a usar.</p>
<a class="btn" href="${esc(link)}">Abrir mi Gestor de Gastos</a>
<div class="caja">
  <b>Guardá este link</b>
  <p class="link" id="link">${esc(link)}</p>
  <button type="button" class="btn sec" id="copiar">Copiar link</button>
  <p class="n">Es solo tuyo: no lo compartas. Si lo perdés, lo recuperás con tu número de operación <b>${esc(lic.pago)}</b> y tu mail.</p>
</div>
<h2>Instalalo en tu celular</h2>
<ol>
  <li><b>Android:</b> abrí el link en Chrome y tocá <b>Instalar app</b> (o el menú ⋮ y después <b>Instalar aplicación</b>).</li>
  <li><b>iPhone:</b> abrí el link en Safari, tocá <b>Compartir</b> (el cuadrado con la flecha) y después <b>Agregar a inicio</b>.</li>
  <li>Listo: te queda el ícono en la pantalla. Abre sin internet y tus datos quedan solo en tu teléfono.</li>
</ol>
<script>
document.getElementById('copiar').onclick = function () {
  var t = document.getElementById('link').textContent, b = this;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { b.textContent = 'Copiado'; }, function () {
    var r = document.createRange(); r.selectNodeContents(document.getElementById('link')); var s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
};
</script>`);
}

function formRecuperar(id, mail, error) {
  return pagina('Recuperá tu compra', `
<h1>Recuperá tu compra</h1>
<p>Si ya pagaste, desde acá volvés a tu link de acceso.</p>
${error ? '<p class="aviso" role="alert">' + esc(error) + '</p>' : ''}
<form method="post" action="/recuperar" novalidate>
  <label>Número de operación<span>Son solo números. Está en el comprobante de Mercado Pago.</span>
    <input name="id" inputmode="numeric" autocomplete="off" value="${esc(id)}"></label>
  <label>Tu mail<span>El que pusiste al comprar o el de la cuenta de Mercado Pago que pagó.</span>
    <input name="mail" type="email" autocapitalize="none" autocomplete="email" value="${esc(mail)}"></label>
  <button class="btn">Buscar mi compra</button>
</form>`);
}

function pagina(titulo, cuerpo) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)} · Gestor de Gastos</title><meta name="robots" content="noindex"><link rel="icon" href="/icon-192.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Figtree:wght@400;600;700&display=swap">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#f4f3fb;color:#15122b;font:400 17px/1.55 Figtree,system-ui,sans-serif;padding:40px max(20px,env(safe-area-inset-left))}
main{max-width:620px;margin:0 auto}a{color:#4536c2}
.marca{display:flex;align-items:center;gap:10px;font:800 18px "Bricolage Grotesque",system-ui,sans-serif;text-decoration:none;color:inherit}
.marca i{width:32px;height:32px;border-radius:9px;background:#4536c2;color:#fff;display:grid;place-items:center;font-style:normal}
h1{font:800 clamp(38px,9vw,60px)/1 "Bricolage Grotesque",system-ui,sans-serif;letter-spacing:-.035em;margin:28px 0 16px;text-wrap:balance}
h2{font:800 26px/1.1 "Bricolage Grotesque",system-ui,sans-serif;margin:36px 0 10px}
.btn{display:block;width:100%;text-align:center;background:#4536c2;color:#fff;font:700 18px Figtree,system-ui,sans-serif;padding:18px;border:0;border-radius:14px;text-decoration:none;margin:22px 0;cursor:pointer}
.btn.sec{background:#fff;color:#15122b;border:2px solid #15122b;padding:12px;font-size:16px;margin:12px 0 0}
.caja{background:#fff;border:1px solid #dcd8f0;border-radius:16px;padding:18px 20px}
.link,.codigo{font:600 15px ui-monospace,Menlo,monospace;word-break:break-all;background:#efedfb;padding:10px 12px;border-radius:10px;margin:8px 0 0}
.n{font-size:15px;color:#4b4766;margin-top:12px}ol{padding-left:1.2em}li{margin:10px 0}
label{display:block;font-weight:700;margin-top:18px}label span{display:block;font-weight:400;font-size:15px;color:#4b4766}
input{width:100%;font:inherit;padding:14px;border:2px solid #15122b;border-radius:12px;background:#fff;margin-top:6px}
.aviso{background:#a3231b;color:#fff;border-radius:14px;padding:14px 16px}
:focus-visible{outline:3px solid #4536c2;outline-offset:3px}
</style></head><body><main><a class="marca" href="/"><i>$</i>Gestor de Gastos</a>${cuerpo}</main></body></html>`;
}

/* ---------------- Utilidades ---------------- */

function aleatorio(bytes) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function json(o) { return new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }); }
function html(s, status = 200) { return new Response(s, { status, headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } }); }
