import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { ErrorApi } from '../../services/api'
import { servicioAsistente } from '../../services/asistente'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { CuentaActual } from '../../types/acceso'
import type { RespuestaAsistente } from '../../types/asistente'
import type { EstudianteDetalle } from '../../types/estudiantes'
import { ADMIN } from '../organizacion/pruebas'
import { FichaEstudiantePage } from '../estudiantes/FichaEstudiantePage'
import { AsistenteFlotante } from './AsistenteFlotante'
import { AsistentePage } from './AsistentePage'
import { ProveedorAsistente } from './ContextoAsistente'
import { olvidarConversaciones } from './memoria'
import { useAsistente } from './usoAsistente'

// Datos ficticios.
const ANA = '00000000-0000-0000-0000-000000000001'

function respuesta(cambios: Partial<RespuestaAsistente>): RespuestaAsistente {
  return {
    tipo: 'respuesta',
    intencion: 'faltas_cuantas',
    parametros: {},
    texto: '',
    lineas: [],
    atajos: [],
    candidatos: [],
    sugerencias: ['¿Cuántos faltaron hoy?'],
    uso_id: 'uso-1',
    ...cambios,
  }
}

function abrir(ruta = '/asistente') {
  const cuenta: CuentaActual = { ...ADMIN, roles: ['AUXILIAR'] }
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <ProveedorAsistente>
          <Routes>
            <Route path="/asistente" element={<AsistentePage />} />
            <Route path="/asistencia/correccion" element={<p>Pantalla de corrección</p>} />
            <Route path="/" element={<p>Inicio</p>} />
          </Routes>
          <AsistenteFlotante />
        </ProveedorAsistente>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

describe('AsistentePage (F17)', () => {
  test('pregunta, muestra la respuesta con sus líneas y lleva a la pantalla con el atajo', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue(['¿Cuántos faltaron hoy en 5.º A?'])
    const preguntar = vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(
      respuesta({
        intencion: 'faltas_quienes',
        texto: '4.º B, ayer: 1 falta.',
        lineas: ['García Paz, Rosa — 4.º B'],
        atajos: [
          {
            texto: 'Justificar o corregir: García Paz, Rosa',
            ruta: `/asistencia/correccion?estudiante=${ANA}&fecha=2026-11-30`,
          },
        ],
      }),
    )
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'q alumnos faltaron en el 4B ayer')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))

    expect(preguntar).toHaveBeenCalledWith('q alumnos faltaron en el 4B ayer', null, null)
    const conversacion = screen.getByRole('region', { name: 'Conversación con el asistente' })
    expect(await within(conversacion).findByText('4.º B, ayer: 1 falta.')).toBeInTheDocument()
    expect(within(conversacion).getByText('García Paz, Rosa — 4.º B')).toBeInTheDocument()
    expect(screen.getByLabelText('Tu pregunta')).toHaveValue('')

    await usuario.click(screen.getByRole('link', { name: /Justificar o corregir/ }))
    expect(await screen.findByText('Pantalla de corrección')).toBeInTheDocument()
  })

  test('explica una pantalla con sus pasos numerados (preguntas sobre el sistema)', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(
      respuesta({
        intencion: 'ayuda',
        texto: '«Relación diaria»: La lista de un día. Paso a paso:',
        lineas: ['1. Elige la Fecha.', '2. Descarga el Excel.'],
        atajos: [{ texto: 'Abrir «Relación diaria»', ruta: '/asistencia/relacion' }],
      }),
    )
    const usuario = userEvent.setup()
    abrir()
    await usuario.type(screen.getByLabelText('Tu pregunta'), 'para que es la relacion diaria')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    const conversacion = screen.getByRole('region', { name: 'Conversación con el asistente' })
    const pasos = await within(conversacion).findByRole('list')
    expect(pasos.tagName).toBe('OL')
    expect(
      within(pasos)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Elige la Fecha.', 'Descarga el Excel.'])
  })

  test('las preguntas frecuentes de la cuenta se preguntan con un toque', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue(['¿Cuántos faltaron hoy en 5.º A?'])
    const preguntar = vi
      .spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValue(respuesta({ texto: '5.º A, hoy: 2 faltas.' }))
    const usuario = userEvent.setup()
    abrir()

    await usuario.click(
      await screen.findByRole('button', { name: '¿Cuántos faltaron hoy en 5.º A?' }),
    )
    expect(preguntar).toHaveBeenCalledWith('¿Cuántos faltaron hoy en 5.º A?', null, null)
    expect(await screen.findByText('5.º A, hoy: 2 faltas.')).toBeInTheDocument()
  })

  test('si las frecuentes no cargan, igual hay botones', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockRejectedValue(new Error('sin red'))
    abrir()
    expect(
      await screen.findByRole('button', { name: '¿Cuántos faltaron hoy?' }),
    ).toBeInTheDocument()
  })

  test('con varios estudiantes, se elige y se vuelve a preguntar sobre el elegido', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    const preguntar = vi
      .spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValueOnce(
        respuesta({
          tipo: 'elegir_estudiante',
          intencion: 'estudiante_dia',
          texto: 'Hay más de un estudiante con ese nombre. ¿Cuál es?',
          candidatos: [
            { id: ANA, nombre: 'García Paz, Rosa — 4.º B' },
            { id: 'otro', nombre: 'García Torres, Juan — 5.º A' },
          ],
          uso_id: null,
        }),
      )
      .mockResolvedValueOnce(
        respuesta({ intencion: 'estudiante_dia', texto: 'García Paz, Rosa, hoy: puntual.' }),
      )
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'garcia vino hoy?')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await usuario.click(await screen.findByRole('button', { name: 'García Paz, Rosa — 4.º B' }))

    expect(preguntar).toHaveBeenLastCalledWith('garcia vino hoy?', ANA, {
      intencion: 'estudiante_dia',
    })
    expect(await screen.findByText('García Paz, Rosa, hoy: puntual.')).toBeInTheDocument()
    expect(screen.getByText('Sobre: García Paz, Rosa — 4.º B')).toBeInTheDocument()
  })

  test('desde la ficha pregunta sobre ese estudiante', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      id: ANA,
      codigo: 'EST-000001',
      apellidos: 'Quispe Rojas',
      nombres: 'Ana',
    } as EstudianteDetalle)
    const preguntar = vi
      .spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValue(respuesta({ texto: 'Quispe Rojas, Ana, hoy: puntual.' }))
    const usuario = userEvent.setup()
    abrir(`/asistente?estudiante=${ANA}`)

    expect(await screen.findByText('Quispe Rojas, Ana')).toBeInTheDocument()
    await usuario.type(screen.getByLabelText('Tu pregunta'), 'vino hoy?')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    expect(preguntar).toHaveBeenCalledWith('vino hoy?', ANA, null)
  })

  test('«me sirvió» se envía una sola vez y agradece', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(respuesta({ texto: 'Listo.' }))
    const valorar = vi.spyOn(servicioAsistente, 'valorar').mockResolvedValue(undefined)
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'hay alertas')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await usuario.click(await screen.findByRole('button', { name: 'Me sirvió' }))

    expect(valorar).toHaveBeenCalledWith('uso-1', true)
    expect(screen.getByText('Gracias, lo tendremos en cuenta.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No me sirvió' })).toBeNull()
  })

  test('sin entender, ofrece sugerencias y no pide valoración', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(
      respuesta({ tipo: 'no_entendida', intencion: null, texto: 'No entendí la pregunta.' }),
    )
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'jajaja')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))

    const conversacion = screen.getByRole('region', { name: 'Conversación con el asistente' })
    expect(await within(conversacion).findByText('No entendí la pregunta.')).toBeInTheDocument()
    expect(
      within(conversacion).getByRole('button', { name: '¿Cuántos faltaron hoy?' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Me sirvió' })).toBeNull()
  })

  test('un error del servidor se muestra sin perder la conversación', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 429,
        codigo: 'demasiadas_preguntas',
        mensaje: 'Hiciste muchas preguntas seguidas. Espera un momento.',
        requestId: null,
        detalles: [],
      }),
    )
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'hay alertas')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Hiciste muchas preguntas seguidas')
    expect(screen.getByText('hay alertas')).toBeInTheDocument()
  })

  test('la ventanita flotante se abre, conversa y la conversación sigue al volver a abrirla', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(
      respuesta({ texto: 'Secundaria, hoy: 3 faltas.' }),
    )
    const usuario = userEvent.setup()
    const { unmount } = abrir('/')

    await usuario.click(screen.getByRole('button', { name: 'Abrir el asistente' }))
    const ventana = screen.getByRole('dialog', { name: 'Asistente' })
    await usuario.type(within(ventana).getByLabelText('Tu pregunta'), 'cuantos faltaron hoy')
    await usuario.click(within(ventana).getByRole('button', { name: 'Preguntar' }))
    expect(await within(ventana).findByText('Secundaria, hoy: 3 faltas.')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Cerrar la ventana del asistente' }))
    expect(screen.queryByRole('dialog', { name: 'Asistente' })).toBeNull()

    // Como si se cambiara de pantalla o se recargara: la conversación sigue en esta pestaña.
    unmount()
    abrir('/')
    await usuario.click(screen.getByRole('button', { name: 'Abrir el asistente' }))
    expect(screen.getByText('Secundaria, hoy: 3 faltas.')).toBeInTheDocument()
  })

  test('al cerrar sesión la conversación se borra', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioAsistente, 'preguntar').mockResolvedValue(respuesta({ texto: 'Dato.' }))
    const usuario = userEvent.setup()
    const { unmount } = abrir('/')
    await usuario.click(screen.getByRole('button', { name: 'Abrir el asistente' }))
    await usuario.type(screen.getByLabelText('Tu pregunta'), 'hay alertas')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await screen.findByText('Dato.')
    unmount()

    olvidarConversaciones()
    abrir('/')
    await usuario.click(screen.getByRole('button', { name: 'Abrir el asistente' }))
    expect(screen.queryByText('Dato.')).toBeNull()
  })

  test('en la pantalla completa no se muestra el botón flotante', () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    abrir()
    expect(screen.queryByRole('button', { name: 'Abrir el asistente' })).toBeNull()
  })

  test('una pregunta que continúa la anterior lleva lo que se entendió de ella, sin la frase', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    const preguntar = vi
      .spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValueOnce(
        respuesta({
          intencion: 'estudiante_mes',
          parametros: { cuando: 'este_mes', indicador: 'faltas' },
          texto: 'Diciembre: 0 faltas.',
        }),
      )
      .mockResolvedValueOnce(
        respuesta({ intencion: 'estudiante_mes', texto: 'Noviembre: 4 faltas.' }),
      )
    const usuario = userEvent.setup()
    abrir()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'cuantas faltas tiene este mes')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await screen.findByText('Diciembre: 0 faltas.')
    await usuario.type(screen.getByLabelText('Tu pregunta'), 'y en noviembre?')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))

    expect(preguntar).toHaveBeenLastCalledWith('y en noviembre?', null, {
      intencion: 'estudiante_mes',
      cuando: 'este_mes',
      indicador: 'faltas',
    })
    expect(await screen.findByText('Noviembre: 4 faltas.')).toBeInTheDocument()
  })

  test('el estudiante elegido en la ficha se suelta al salir de ella', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    function FichaFalsa() {
      const { abrir } = useAsistente()
      return (
        <>
          <button type="button" onClick={() => abrir({ id: ANA, nombre: 'Quispe Rojas, Ana' })}>
            Preguntar al asistente
          </button>
          <Link to="/">Ir a inicio</Link>
        </>
      )
    }
    const cuenta: CuentaActual = { ...ADMIN, roles: ['AUXILIAR'] }
    const usuario = userEvent.setup()
    render(
      <ContextoSesion.Provider
        value={{
          sesion: { estado: 'autenticado', cuenta },
          ingresar: vi.fn(),
          completarIngreso: vi.fn(),
          cerrarSesion: vi.fn(),
          reintentar: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={[`/estudiantes/${ANA}`]}>
          <ProveedorAsistente>
            <Routes>
              <Route path="/estudiantes/:id" element={<FichaFalsa />} />
              <Route path="/" element={<p>Inicio</p>} />
            </Routes>
            <AsistenteFlotante />
          </ProveedorAsistente>
        </MemoryRouter>
      </ContextoSesion.Provider>,
    )

    await usuario.click(screen.getByRole('button', { name: 'Preguntar al asistente' }))
    expect(screen.getByText('Quispe Rojas, Ana')).toBeInTheDocument()
    await usuario.click(screen.getByRole('link', { name: 'Ir a inicio' }))
    await screen.findByText('Inicio')
    expect(screen.queryByText('Quispe Rojas, Ana')).toBeNull()
  })

  test('con la ficha abierta, la ventanita ya pregunta sobre ese estudiante', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      id: ANA,
      codigo: 'EST-000001',
      apellidos: 'Quispe Rojas',
      nombres: 'Ana',
      asignaciones: [],
    } as unknown as EstudianteDetalle)
    const preguntar = vi
      .spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValue(respuesta({ intencion: 'estudiante_mes', texto: '3 faltas.' }))
    const cuenta: CuentaActual = { ...ADMIN, roles: ['AUXILIAR'] }
    const usuario = userEvent.setup()
    render(
      <ContextoSesion.Provider
        value={{
          sesion: { estado: 'autenticado', cuenta },
          ingresar: vi.fn(),
          completarIngreso: vi.fn(),
          cerrarSesion: vi.fn(),
          reintentar: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={[`/estudiantes/${ANA}`]}>
          <ProveedorAsistente>
            <Routes>
              <Route path="/estudiantes/:id" element={<FichaEstudiantePage />} />
            </Routes>
            <AsistenteFlotante />
          </ProveedorAsistente>
        </MemoryRouter>
      </ContextoSesion.Provider>,
    )
    await screen.findByRole('heading', { name: 'Quispe Rojas, Ana' })

    // Sin tocar «Preguntar al asistente»: solo el botón redondo.
    await usuario.click(screen.getByRole('button', { name: 'Abrir el asistente' }))
    const ventana = screen.getByRole('dialog', { name: 'Asistente' })
    expect(within(ventana).getByText('Quispe Rojas, Ana')).toBeInTheDocument()
    await usuario.type(within(ventana).getByLabelText('Tu pregunta'), 'cuantas faltas tiene?')
    await usuario.click(within(ventana).getByRole('button', { name: 'Preguntar' }))
    expect(preguntar).toHaveBeenCalledWith('cuantas faltas tiene?', ANA, null)
  })

  test('«Sobre» solo queda en las preguntas que fueron sobre el estudiante', async () => {
    vi.spyOn(servicioAsistente, 'frecuentes').mockResolvedValue([])
    vi.spyOn(servicioEstudiantes, 'obtener').mockResolvedValue({
      id: ANA,
      codigo: 'EST-000001',
      apellidos: 'Quispe Rojas',
      nombres: 'Ana',
    } as EstudianteDetalle)
    vi.spyOn(servicioAsistente, 'preguntar')
      .mockResolvedValueOnce(respuesta({ intencion: 'justificaciones', texto: 'No hay.' }))
      .mockResolvedValueOnce(respuesta({ intencion: 'estudiante_mes', texto: '2 faltas.' }))
    const usuario = userEvent.setup()
    abrir(`/asistente?estudiante=${ANA}`)
    await screen.findByText('Quispe Rojas, Ana')

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'cuantas justificaciones hay?')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await screen.findByText('No hay.')
    expect(screen.queryByText('Sobre: Quispe Rojas, Ana')).toBeNull()

    await usuario.type(screen.getByLabelText('Tu pregunta'), 'y sus faltas?')
    await usuario.click(screen.getByRole('button', { name: 'Preguntar' }))
    await screen.findByText('2 faltas.')
    expect(screen.getByText('Sobre: Quispe Rojas, Ana')).toBeInTheDocument()
  })
})
