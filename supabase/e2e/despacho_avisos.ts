/**
 * Integración del despacho de avisos (F11e) sobre la pila e2e, con datos ficticios.
 *
 * Un receptor local hace de servicio de avisos y de celular: tres suscripciones del mismo
 * apoderado responden 201, 410 y 500. Se ejecuta el manejador real de la Edge Function
 * (RPC reales con la clave secreta, cifrado y firma VAPID reales) y se comprueba la base y
 * el texto descifrado. Con DESPACHO_URL y DESPACHO_TOKEN llama, en cambio, a la función servida
 * por el runtime de Supabase (docs/operacion/web-push.md).
 *
 * Uso (con la pila levantada por entorno_e2e.sh):
 *   deno run -A --config supabase/functions/despacho-avisos/deno.json supabase/e2e/despacho_avisos.ts
 */
import { assertEquals } from '@std/assert'
import { Buffer } from 'node:buffer'
import crypto from 'node:crypto'
import * as ece from 'http_ece'
import webpush from 'web-push'
import { crearManejador, dependenciasReales } from '../functions/despacho-avisos/manejador.ts'
import { diaMes } from '../functions/despacho-avisos/texto.ts'

const ENV_ARCHIVO = Deno.env.get('E2E_ENTORNO') ?? '/tmp/asistencia-qr-e2e/entorno.env'
const env = Object.fromEntries(
  (await Deno.readTextFile(ENV_ARCHIVO)).split('\n').filter((l) => l.includes('=')).map((l) => {
    const i = l.indexOf('=')
    return [l.slice(0, i), l.slice(i + 1)]
  }),
)
const DB = env.E2E_DB_URL

async function sql(consulta: string): Promise<string> {
  const salida = await new Deno.Command('psql', {
    args: ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', DB, '-c', consulta],
    stdout: 'piped',
    stderr: 'piped',
  }).output()
  if (!salida.success) throw new Error(new TextDecoder().decode(salida.stderr))
  return new TextDecoder().decode(salida.stdout).trim()
}

// Celulares falsos -------------------------------------------------------------------------------------
function celular() {
  const ecdh = crypto.createECDH('prime256v1')
  ecdh.generateKeys()
  return { ecdh, p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
}
const celulares = { ok: celular(), caducado: celular(), caido: celular() }
const recibidos: Record<string, string> = {}
const servidor = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, async (pedido) => {
  const cual = new URL(pedido.url).pathname.split('/').pop() as keyof typeof celulares
  const cuerpo = Buffer.from(await pedido.arrayBuffer())
  if (cual === 'caducado') return new Response(null, { status: 410 })
  if (cual === 'caido') return new Response(null, { status: 500 })
  const c = celulares[cual]
  recibidos[cual] = ece.decrypt(cuerpo, { version: 'aes128gcm', privateKey: c.ecdh, authSecret: c.auth }).toString(
    'utf8',
  )
  return new Response(null, { status: 201 })
})
const base = `http://127.0.0.1:${servidor.addr.port}/push`

// Datos ficticios: un apoderado con vínculo aprobado y tres celulares --------------------------------------
const [apoderado, estudiante] = (await sql(`
  insert into app.servicio_push (host, solo_https) values ('127.0.0.1', false) on conflict do nothing;
  with u as (
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'despacho.' || gen_random_uuid() || '@e2e.local', '', now(), now(), now(), '{}', '{}') returning id
  ), c as (
    insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'FAMILIA', 'Rosa', 'Despacho' from u returning id
  ), ap as (
    insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
    select id, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now() from c returning cuenta_id
  ), est as (
    insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('Despacho Prueba', 'Ana Lucía', '2012-05-01')
    returning id
  ), vin as (
    insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                       estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
    select ap.cuenta_id, est.id, 'MADRE', 'DNI', 1, 'A', (select id from app.aula limit 1), 'APROBADO',
           (select id from app.cuenta where tipo = 'PERSONAL' limit 1), now(), 'PRESENCIAL',
           (select id from app.cuenta where tipo = 'PERSONAL' limit 1), now()
      from ap, est returning apoderado_id, estudiante_id
  )
  select apoderado_id || '|' || estudiante_id from vin;`)).split('|')

function limpiar() {
  return sql(`
    begin;
    set local session_replication_role = replica;
    delete from app.entrega where outbox_id in (select id from app.outbox where estudiante_id = '${estudiante}');
    delete from app.outbox where estudiante_id = '${estudiante}';
    delete from app.suscripcion where apoderado_id = '${apoderado}';
    delete from app.vinculo_apoderado where apoderado_id = '${apoderado}';
    delete from app.apoderado where cuenta_id = '${apoderado}';
    delete from app.estudiante where id = '${estudiante}';
    delete from app.cuenta where id = '${apoderado}';
    delete from auth.users where id = '${apoderado}';
    delete from app.servicio_push where host = '127.0.0.1';
    commit;`)
}

try {
  for (const [cual, c] of Object.entries(celulares)) {
    await sql(`insert into app.suscripcion (apoderado_id, destino) values ('${apoderado}',
      jsonb_build_object('endpoint', '${base}/${cual}', 'p256dh', '${c.p256dh}', 'auth', '${c.auth}'))`)
  }
  const fecha = await sql(`select app.fecha_escolar()`)
  await sql(`select app.outbox_encolar('${estudiante}', app.fecha_escolar(), 'CLASIFICACION', false, null,
               '{"clasificacion": "FALTA"}', null)`)

  // Manejador real de la Edge Function ---------------------------------------------------------------------
  const vapid = webpush.generateVAPIDKeys()
  const manejador = crearManejador({
    token: 'token-e2e',
    supabaseUrl: env.E2E_SUPABASE_URL,
    clave: env.E2E_SUPABASE_SECRET_KEY,
    vapidPublica: vapid.publicKey,
    vapidPrivada: vapid.privateKey,
    vapidContacto: 'mailto:prueba@example.com',
  }, dependenciasReales)
  // Con DESPACHO_URL se llama a la función servida por el runtime de Supabase (mismo token).
  const remota = Deno.env.get('DESPACHO_URL')
  const pedido = () => ({
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('DESPACHO_TOKEN') ?? 'token-e2e'}` },
  })
  const despachar = () => remota ? fetch(remota, pedido()) : manejador(new Request('http://despacho/', pedido()))

  const r1 = await despachar()
  assertEquals(r1.status, 200)
  assertEquals(await r1.json(), {
    reclamadas: 3,
    enviadas: 1,
    reintentos: 1,
    fallidas: 0,
    caducadas: 1,
    sin_registrar: 0,
  })
  assertEquals(JSON.parse(recibidos.ok).cuerpo, `Ana: falta del ${diaMes(fecha)}`)
  assertEquals(
    await sql(
      `select string_agg(split_part(s.endpoint, '/', 5) || ':' || e.estado || ':' || coalesce(e.ultimo_error, '-')
                  || ':' || s.estado, ' ' order by s.endpoint)
                 from app.entrega e join app.suscripcion s on s.id = e.suscripcion_id where s.apoderado_id = '${apoderado}'`,
    ),
    'caducado:FALLIDA:http_410:CADUCADA caido:REINTENTO:http_500:ACTIVA ok:ENVIADA:-:ACTIVA',
  )
  const r2 = await despachar()
  assertEquals((await r2.json()).reclamadas, 0)
  console.log('OK: el despacho real envía, descifra el celular, caduca el 410 y deja en reintento el 500.')
} finally {
  await limpiar()
  await servidor.shutdown()
}
