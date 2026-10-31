import {
  Camera,
  CameraOff,
  Clock,
  CloudOff,
  LogIn,
  LogOut,
  ScanLine,
  Send,
  SwitchCamera,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import { ETIQUETA_RESULTADO, type ModoEscaner } from '../../types/asistencia'
import { textoAula } from '../estudiantes/aula'
import { horaCorta } from '../organizacion/formato'
import {
  describirResultado,
  normalizarToken,
  procesarTecla,
  TECLADO_VACIO,
  tonoDeResultado,
} from './escaneo'
import { useCamara, useCamarasDisponibles, type LadoCamara } from './useCamara'
import type { ElementoCola } from './colaEscaner'
import { useEnLinea } from './useEnLinea'
import { useEscaneo, type Escaneo } from './useEscaneo'

const HORA = new Intl.DateTimeFormat('es-PE', { timeStyle: 'medium', timeZone: 'America/Lima' })
/** N-184: la cámara elegida se recuerda en este equipo. */
const CLAVE_CAMARA = 'escaner.camara'
function leerLado(): LadoCamara {
  try {
    return localStorage.getItem(CLAVE_CAMARA) === 'user' ? 'user' : 'environment'
  } catch {
    return 'environment'
  }
}
/** «07:30:00» más minutos → «07:40». */
function sumarMinutos(hora: string, minutos: number): string {
  const [h, m] = hora.split(':').map(Number)
  const total = (h ?? 0) * 60 + (m ?? 0) + minutos
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
export const MENSAJE_CODIGO_AJENO = 'El código leído no es un carnet del sistema.'

/**
 * Escaneo continuo con modo Ingreso o Salida explícito (RF-ASI-01). Entrada por
 * cámara o por lector USB (que escribe como teclado). Cada lectura muestra su
 * resultado sin pedir confirmación (RF-ASI-02). ADMIN y AUXILIAR.
 */
export function EscanerPage() {
  const cuenta = useCuenta()
  const enLinea = useEnLinea()
  const [modo, setModo] = useState<ModoEscaner | null>(null)
  const [camaraActiva, setCamaraActiva] = useState(false)
  const [errorCamara, setErrorCamara] = useState<string | null>(null)
  const [permiso, setPermiso] = useState(false)
  const camaras = useCamarasDisponibles(permiso)
  const [lado, setLado] = useState<LadoCamara>(leerLado)
  // Horario general vigente (la franja de arriba, N-184).
  const horario = useConsulta(
    'escaner:horario',
    async (senal) => (await servicioOrganizacion.listarVersionesHorario(senal))[0] ?? null,
  )
  const video = useRef<HTMLVideoElement>(null)
  const {
    escaneos,
    escanear,
    limpiar,
    pendientes,
    vencidos,
    otrasCuentas,
    enviarAhora,
    descartarVencido,
  } = useEscaneo(modo, cuenta.id)
  const [ignorado, setIgnorado] = useState<string | null>(null)
  const recibirRef = useRef<(texto: string) => void>(() => {})

  // El receptor cambia con el modo; se guarda en una referencia para los listeners.
  useEffect(() => {
    recibirRef.current = (texto: string) => {
      const token = normalizarToken(texto)
      if (!token) {
        setIgnorado(MENSAJE_CODIGO_AJENO)
        return
      }
      setIgnorado(null)
      escanear(token)
    }
  }, [escanear])

  useCamara({
    activa: camaraActiva && modo !== null,
    facingMode: lado,
    video,
    alEncender: () => setPermiso(true),
    alLeer: (texto) => recibirRef.current(texto),
    alFallar: (mensaje) => {
      setErrorCamara(mensaje)
      setCamaraActiva(false)
    },
  })

  // Lector USB: escribe el token como teclado y termina con Enter.
  useEffect(() => {
    let estado = TECLADO_VACIO
    const alTeclear = (evento: KeyboardEvent) => {
      const objetivo = evento.target as HTMLElement | null
      if (objetivo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(objetivo.tagName)) return
      const { estado: nuevo, token } = procesarTecla(estado, evento.key, Date.now())
      estado = nuevo
      if (token) {
        evento.preventDefault()
        recibirRef.current(token)
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [])

  const ultimo = escaneos[0]

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ScanLine className="size-6" aria-hidden="true" />
          Escáner
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Elige el modo y acerca el carnet a la cámara o usa el lector USB. La hora y la
          clasificación las decide el servidor.
        </p>
      </div>

      {horario.datos ? (
        <section
          aria-label="Horario de hoy"
          data-ayuda="pantalla:escaner:horario"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-borde bg-superficie px-4 py-2 text-sm"
        >
          <Clock className="size-4 text-primario" aria-hidden="true" />
          <span>
            <span className="text-texto-suave">Apertura</span> {horaCorta(horario.datos.apertura)}
          </span>
          <span>
            <span className="text-texto-suave">Entrada</span> {horaCorta(horario.datos.entrada)}
          </span>
          <span className="font-medium text-texto">
            <span className="font-normal text-texto-suave">Puntual hasta</span>{' '}
            {sumarMinutos(horario.datos.entrada, horario.datos.tolerancia_minutos)}
          </span>
          <span>
            <span className="text-texto-suave">Límite del QR</span>{' '}
            {horaCorta(horario.datos.limite_qr)}
          </span>
          <span>
            <span className="text-texto-suave">Salida</span>{' '}
            {horaCorta(horario.datos.salida_regular)}
          </span>
          <span className="text-xs text-texto-suave">
            Horario general; un aula con horario especial puede diferir.
          </span>
        </section>
      ) : null}

      {!enLinea || pendientes > 0 || otrasCuentas > 0 ? (
        <EstadoSinConexion
          enLinea={enLinea}
          pendientes={pendientes}
          otrasCuentas={otrasCuentas}
          alEnviar={() => void enviarAhora()}
        />
      ) : null}
      {vencidos.length > 0 ? (
        <LecturasVencidas vencidos={vencidos} alDescartar={descartarVencido} />
      ) : null}

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Modo"
        data-ayuda="pantalla:escaner:modo"
      >
        <Boton
          variante={modo === 'INGRESO' ? 'primario' : 'secundario'}
          onClick={() => setModo('INGRESO')}
          aria-pressed={modo === 'INGRESO'}
        >
          <LogIn className="size-4" aria-hidden="true" />
          Ingreso
        </Boton>
        <Boton
          variante={modo === 'SALIDA' ? 'primario' : 'secundario'}
          onClick={() => setModo('SALIDA')}
          aria-pressed={modo === 'SALIDA'}
        >
          <LogOut className="size-4" aria-hidden="true" />
          Salida
        </Boton>
        {modo ? (
          <Insignia tono="primario">Modo {modo === 'INGRESO' ? 'ingreso' : 'salida'}</Insignia>
        ) : (
          <span className="text-sm text-aviso">Elige Ingreso o Salida para empezar.</span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <section
          aria-label="Cámara"
          data-ayuda="pantalla:escaner:camara"
          className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
        >
          <h2 className="text-base font-semibold text-texto">Cámara</h2>
          {camaras.length > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-texto-suave">
                {lado === 'environment' ? 'Cámara trasera' : 'Cámara frontal'}
              </span>
              <Boton
                variante="secundario"
                className="min-h-9"
                onClick={() => {
                  const nuevo: LadoCamara = lado === 'environment' ? 'user' : 'environment'
                  setLado(nuevo)
                  try {
                    localStorage.setItem(CLAVE_CAMARA, nuevo)
                  } catch {
                    // Sin almacenamiento local: no se recuerda, nada más.
                  }
                }}
              >
                <SwitchCamera className="size-4" aria-hidden="true" />
                Cambiar cámara
              </Boton>
            </div>
          ) : null}
          <video
            ref={video}
            className={`aspect-square w-full rounded-md bg-texto object-cover ${camaraActiva ? '' : 'hidden'}`}
            muted
            playsInline
          />
          <Boton
            variante="secundario"
            disabled={!modo}
            onClick={() => {
              setErrorCamara(null)
              setCamaraActiva((v) => !v)
            }}
          >
            {camaraActiva ? (
              <CameraOff className="size-4" aria-hidden="true" />
            ) : (
              <Camera className="size-4" aria-hidden="true" />
            )}
            {camaraActiva ? 'Detener cámara' : 'Encender cámara'}
          </Boton>
          {errorCamara ? <Aviso tipo="error">{errorCamara}</Aviso> : null}
          <p className="text-xs text-texto-suave">
            Lector USB: solo apunta al carnet; el código llega como si se escribiera y termina con
            Enter.
          </p>
        </section>

        <section
          className="flex flex-col gap-3"
          aria-live="polite"
          data-ayuda="pantalla:escaner:lecturas"
        >
          {ignorado ? <Aviso tipo="aviso">{ignorado}</Aviso> : null}
          {ultimo ? (
            <TarjetaEscaneo escaneo={ultimo} grande />
          ) : (
            <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
              Todavía no hay lecturas.
            </p>
          )}
          {escaneos.length > 1 ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-texto">Últimas lecturas</h2>
                <Boton variante="texto" className="min-h-8 px-2 text-xs" onClick={limpiar}>
                  Limpiar
                </Boton>
              </div>
              <ul className="flex flex-col gap-2">
                {escaneos.slice(1).map((e) => (
                  <li key={e.id}>
                    <TarjetaEscaneo escaneo={e} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}

function plural(n: number, uno: string, varios: string) {
  return `${n} ${n === 1 ? uno : varios}`
}

/** Estado de la conexión y de la cola local (N-195). Nunca muestra lo pendiente como registrado. */
function EstadoSinConexion({
  enLinea,
  pendientes,
  otrasCuentas,
  alEnviar,
}: {
  enLinea: boolean
  pendientes: number
  otrasCuentas: number
  alEnviar: () => void
}) {
  return (
    <section
      aria-label="Lecturas sin conexión"
      className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-aviso bg-aviso-suave px-4 py-3 text-sm text-texto"
    >
      <CloudOff className="size-5 shrink-0 text-aviso" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {!enLinea ? (
          <p className="font-semibold">
            Sin conexión: las lecturas se guardan en este equipo y se envían solas al volver la red.
          </p>
        ) : null}
        {pendientes > 0 ? (
          <p>
            {plural(pendientes, 'lectura pendiente de enviar', 'lecturas pendientes de enviar')}.
            Todavía no están registradas.
          </p>
        ) : null}
        {otrasCuentas > 0 ? (
          <p className="text-xs text-texto-suave">
            {plural(
              otrasCuentas,
              'lectura pendiente de otra cuenta',
              'lecturas pendientes de otra cuenta',
            )}{' '}
            en este equipo: solo esa cuenta puede enviarlas.
          </p>
        ) : null}
      </div>
      {pendientes > 0 ? (
        <Boton variante="secundario" onClick={alEnviar} disabled={!enLinea}>
          <Send className="size-4" aria-hidden="true" />
          Enviar ahora
        </Boton>
      ) : null}
    </section>
  )
}

/** Lecturas de un día anterior: no se envían (N-197); se cargan a mano y se descartan. */
function LecturasVencidas({
  vencidos,
  alDescartar,
}: {
  vencidos: ElementoCola[]
  alDescartar: (id: string) => void
}) {
  return (
    <section
      aria-label="Lecturas vencidas"
      className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
    >
      <p className="font-semibold text-texto">Lecturas de otro día que no llegaron a enviarse</p>
      <p className="text-xs text-texto-suave">
        Ya no se envían. Si sabes de quién son, cárgalas en Registro manual (contingencia) y
        descártalas.
      </p>
      <ul className="divide-y divide-borde">
        {vencidos.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2 py-1">
            <span>
              {e.modo === 'INGRESO' ? 'Ingreso' : 'Salida'} · {e.fecha} ·{' '}
              {HORA.format(new Date(e.hora))}
            </span>
            <Boton
              variante="texto"
              className="min-h-8 px-2 text-xs"
              onClick={() => alDescartar(e.id)}
            >
              Descartar
            </Boton>
          </li>
        ))}
      </ul>
    </section>
  )
}

function TarjetaEscaneo({ escaneo, grande = false }: { escaneo: Escaneo; grande?: boolean }) {
  const { estado } = escaneo
  const borde =
    estado.fase === 'ok'
      ? { exito: 'border-exito', aviso: 'border-aviso', peligro: 'border-peligro' }[
          tonoDeResultado(estado.resultado)
        ]
      : estado.fase === 'rechazado'
        ? 'border-peligro'
        : 'border-borde'
  return (
    <article
      className={`rounded-lg border-2 bg-superficie ${borde} ${grande ? 'p-5' : 'p-3'}`}
      aria-label={`Lectura de ${HORA.format(new Date(escaneo.momento))}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {estado.fase === 'ok' ? (
            <>
              <p className={`font-semibold text-texto ${grande ? 'text-2xl' : 'text-base'}`}>
                {estado.resultado.estudiante.apellidos}, {estado.resultado.estudiante.nombres}
              </p>
              <p className="text-sm text-texto-suave">
                {estado.resultado.estudiante.codigo} · {textoAula(estado.resultado.estudiante)}
              </p>
              <p className={`mt-1 font-medium ${grande ? 'text-xl' : 'text-sm'}`}>
                {describirResultado(estado.resultado)}
              </p>
              {estado.resultado.hecho?.diferido && estado.resultado.hecho.hora_dispositivo ? (
                <p className="text-xs text-texto-suave">
                  Registrado sin conexión · hora del equipo{' '}
                  {HORA.format(new Date(estado.resultado.hecho.hora_dispositivo))}
                </p>
              ) : null}
            </>
          ) : estado.fase === 'enviando' ? (
            <p className="text-sm text-texto-suave">Registrando…</p>
          ) : estado.fase === 'pendiente' ? (
            <>
              <p className="font-medium text-aviso">
                {escaneo.modo === 'INGRESO' ? 'Ingreso' : 'Salida'} leído a las{' '}
                {HORA.format(new Date(escaneo.momento))}
              </p>
              <p className="text-sm text-texto-suave">{estado.mensaje}</p>
            </>
          ) : (
            <p className="font-medium text-peligro">Rechazado: {estado.mensaje}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-texto-suave">
          <span>{HORA.format(new Date(escaneo.momento))}</span>
          {estado.fase === 'ok' ? (
            <Insignia tono={tonoDeResultado(estado.resultado)}>
              {ETIQUETA_RESULTADO[estado.resultado.resultado]}
            </Insignia>
          ) : null}
          {estado.fase === 'pendiente' ? (
            <Insignia tono="aviso">Pendiente de enviar</Insignia>
          ) : null}
        </div>
      </div>
    </article>
  )
}
