import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import * as archivos from '../../lib/archivos'
import { ErrorApi } from '../../services/api'
import { servicioAsistente } from '../../services/asistente'
import type { PreguntaRegistrada, PreguntasAsistente } from '../../types/asistente'
import { AsistenteIAPage } from './AsistenteIAPage'

// Datos ficticios.
function pregunta(cambios: Partial<PreguntaRegistrada>): PreguntaRegistrada {
  return {
    id: 'uso-1',
    creado_en: '2026-12-04T13:00:00Z',
    persona: 'Ríos Vega, Carmen',
    perfil: 'AUXILIAR',
    frase: 'hubo muchas faltas esta semana?',
    intencion: 'estudiante_mes',
    parametros: { cuando: 'esta_semana' },
    entendida: true,
    util: false,
    intencion_correcta: null,
    revisado_en: null,
    ...cambios,
  }
}

function lista(preguntas: PreguntaRegistrada[]): PreguntasAsistente {
  return {
    resumen: { total: 12, con_frase: 10, sin_revisar: 4, corregidas: 1, no_sirvio: 2 },
    preguntas,
  }
}

function abrir() {
  return render(
    <MemoryRouter>
      <AsistenteIAPage />
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('AsistenteIAPage', () => {
  test('muestra cifras, quién preguntó, la frase y el voto', async () => {
    vi.spyOn(servicioAsistente, 'preguntas').mockResolvedValue(lista([pregunta({})]))
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    abrir()
    expect(await screen.findByText('hubo muchas faltas esta semana?')).toBeInTheDocument()
    expect(screen.getByText('Ríos Vega, Carmen')).toBeInTheDocument()
    expect(screen.getByText('No le sirvió')).toBeInTheDocument()
    expect(screen.getByText(/Entendió:/)).toHaveTextContent('Entendió: Un estudiante en el mes')
    expect(screen.getByText('Sin revisar').previousSibling).toHaveTextContent('4')
    expect(screen.getByText(/se guardan 90 días/)).toBeInTheDocument()
  })

  test('las recomendadas de cada perfil', async () => {
    vi.spyOn(servicioAsistente, 'preguntas').mockResolvedValue(lista([]))
    const recomendadas = vi
      .spyOn(servicioAsistente, 'recomendadas')
      .mockImplementation(async (perfil) => ({
        perfil: perfil ?? 'AUXILIAR',
        preguntas:
          perfil === 'TUTOR'
            ? [
                {
                  intencion: 'ranking_faltas',
                  parametros: { cuando: 'este_mes' },
                  veces: 6,
                  personas: 3,
                  frase: '¿Quiénes faltan más este mes?',
                },
              ]
            : [],
      }))
    abrir()
    const tutores = (await screen.findByRole('heading', { name: 'Tutores' }))
      .parentElement as HTMLElement
    expect(await within(tutores).findByText(/Quiénes faltan más este mes/)).toBeInTheDocument()
    expect(within(tutores).getByText('(6 veces, 3 personas)')).toBeInTheDocument()
    expect(recomendadas.mock.calls.map((c) => c[0]).sort()).toEqual([
      'ADMIN',
      'AUXILIAR',
      'DOCENTE',
      'TUTOR',
    ])
  })

  test('corregir lo que entendió y recargar', async () => {
    const usuario = userEvent.setup()
    const consultar = vi
      .spyOn(servicioAsistente, 'preguntas')
      .mockResolvedValue(lista([pregunta({})]))
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    const corregir = vi
      .spyOn(servicioAsistente, 'corregir')
      .mockResolvedValue({ id: 'uso-1', intencion_correcta: 'faltas_cuantas' })
    abrir()
    await usuario.selectOptions(await screen.findByLabelText('Debió entender'), 'faltas_cuantas')
    await usuario.click(screen.getByRole('button', { name: 'Corregir' }))
    expect(corregir).toHaveBeenCalledWith('uso-1', 'faltas_cuantas')
    expect(
      await screen.findByText('Corregida: «Cuántos faltaron». El asistente ya la usa.'),
    ).toBeInTheDocument()
    expect(consultar).toHaveBeenCalledTimes(2)
  })

  test('una corrección muy corta se guarda pero avisa que no enseña', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioAsistente, 'preguntas').mockResolvedValue(lista([pregunta({})]))
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    vi.spyOn(servicioAsistente, 'corregir').mockResolvedValue({
      id: 'uso-1',
      intencion_correcta: 'faltas_cuantas',
      ensena: false,
    })
    abrir()
    await usuario.selectOptions(await screen.findByLabelText('Debió entender'), 'faltas_cuantas')
    await usuario.click(screen.getByRole('button', { name: 'Corregir' }))
    expect(
      await screen.findByText(
        'Corregida: «Cuántos faltaron». Es muy corta para enseñarle al asistente (menos de 3 palabras).',
      ),
    ).toBeInTheDocument()
  })

  test('confirmar que estaba bien y el error de la base', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioAsistente, 'preguntas').mockResolvedValue(lista([pregunta({})]))
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    vi.spyOn(servicioAsistente, 'corregir').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 409,
        codigo: 'pregunta_sin_frase',
        mensaje: 'Esa pregunta ya no tiene su frase.',
      }),
    )
    abrir()
    await usuario.click(await screen.findByRole('button', { name: 'Está bien' }))
    expect(await screen.findByText('Esa pregunta ya no tiene su frase.')).toBeInTheDocument()
  })

  test('sin frase (90 días) no se puede corregir; filtros por perfil y por revisar', async () => {
    const usuario = userEvent.setup()
    const consultar = vi
      .spyOn(servicioAsistente, 'preguntas')
      .mockResolvedValue(
        lista([pregunta({ frase: null, intencion_correcta: 'faltas_cuantas', revisado_en: 'x' })]),
      )
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    abrir()
    expect(await screen.findByText('(frase ya borrada)')).toBeInTheDocument()
    expect(screen.getByText('Corregida: Cuántos faltaron')).toBeInTheDocument()
    expect(screen.queryByLabelText('Debió entender')).not.toBeInTheDocument()
    await usuario.selectOptions(screen.getByLabelText('Perfil'), 'TUTOR')
    await usuario.click(screen.getByLabelText('Solo las que falta revisar'))
    expect(consultar).toHaveBeenLastCalledWith(
      { perfil: 'TUTOR', sin_revisar: true },
      expect.anything(),
    )
  })

  test('descargar las frases corregidas', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioAsistente, 'preguntas').mockResolvedValue(lista([]))
    vi.spyOn(servicioAsistente, 'recomendadas').mockResolvedValue({
      perfil: 'AUXILIAR',
      preguntas: [],
    })
    const archivo = { blob: new Blob(['[]']), nombre: 'frases_corregidas_asistente.json' }
    vi.spyOn(servicioAsistente, 'frasesCorregidas').mockResolvedValue(archivo)
    const guardar = vi.spyOn(archivos, 'guardarArchivo').mockImplementation(() => {})
    abrir()
    await usuario.click(await screen.findByRole('button', { name: 'Descargar frases corregidas' }))
    expect(guardar).toHaveBeenCalledWith(archivo.blob, 'frases_corregidas_asistente.json')
  })
})
