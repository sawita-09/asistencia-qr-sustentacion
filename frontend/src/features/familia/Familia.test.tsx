import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { RutaProtegida } from '../../auth/Rutas'
import { ErrorApi } from '../../services/api'
import { servicioFamilia } from '../../services/familia'
import type { CuentaActual } from '../../types/acceso'
import type { ResumenFamilia, Solicitud } from '../../types/familia'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { MiFamiliaPage } from './MiFamiliaPage'
import { RegistroPage } from './RegistroPage'

const AVISO = {
  version: '2026-10-22-borrador',
  texto: 'Aviso de privacidad de prueba.',
  borrador: true,
}
const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }

const PENDIENTE: Solicitud = {
  id: 's-1',
  grado: 1,
  seccion: 'A',
  parentesco: 'MADRE',
  parentesco_otro: null,
  estado: 'PENDIENTE',
  solicitado_en: '2026-10-22T15:00:00Z',
  resuelto_en: null,
  estudiante: null,
}

afterEach(() => vi.restoreAllMocks())

async function llenarRegistro() {
  await userEvent.type(screen.getByLabelText('Nombres'), 'Rosa')
  await userEvent.type(screen.getByLabelText('Apellidos'), 'Quispe Mamani')
  await userEvent.type(screen.getByLabelText('Correo electrónico'), 'rosa@familia.pe')
  await userEvent.type(screen.getByLabelText('Número'), '41234567')
  await userEvent.type(screen.getByLabelText('Celular'), '+51 987 654 321')
  await userEvent.type(screen.getByLabelText(/DNI, carné de extranjería/), 'EST-000001')
  await userEvent.type(screen.getByLabelText('Fecha de nacimiento'), '2012-05-01')
  await userEvent.selectOptions(screen.getByLabelText('Grado'), '1')
  await userEvent.type(screen.getByLabelText('Sección'), 'a')
}

describe('RegistroPage', () => {
  test('envía los datos normalizados con el primer hijo y pide revisar el correo', async () => {
    vi.spyOn(servicioFamilia, 'avisoPrivacidad').mockResolvedValue(AVISO)
    const registrar = vi
      .spyOn(servicioFamilia, 'registrar')
      .mockResolvedValue({ estado: 'REGISTRADA', correo: 'rosa@familia.pe' })
    renderizarAutenticado(<RegistroPage />)

    await screen.findByText('Leer el aviso de privacidad')
    // N-217: el campo del correo recomienda Gmail (a Hotmail y Outlook puede no llegar).
    expect(screen.getByLabelText('Correo electrónico')).toHaveAccessibleDescription(
      /de preferencia un correo de Gmail.*Hotmail y Outlook/,
    )
    await llenarRegistro()
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(screen.getByRole('alert')).toHaveTextContent('aviso de privacidad')
    expect(registrar).not.toHaveBeenCalled()

    await userEvent.click(screen.getByLabelText(/Leí y acepto/))
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))

    expect(registrar).toHaveBeenCalledWith(expect.any(String), {
      tipo_documento: 'DNI',
      numero_documento: '41234567',
      telefono: '987654321',
      estudiante: 'EST-000001',
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion: 'A',
      parentesco: 'MADRE',
      parentesco_otro: null,
      privacidad_version: '2026-10-22-borrador',
      // Sin clave de Turnstile (pruebas): el servidor no lo verifica (N-113).
      captcha: 'sin-captcha',
      correo: 'rosa@familia.pe',
      nombres: 'Rosa',
      apellidos: 'Quispe Mamani',
    })
    expect(await screen.findByText('rosa@familia.pe')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Revisa tu correo' })).toBeInTheDocument()
    // Si el correo no llega (spam o casilla llena), se dice qué revisar y que no cambie de correo.
    expect(
      screen.getByText(
        /Correo no deseado.*espacio libre.*usa el mismo correo.*regístrate con uno de Gmail/,
      ),
    ).toBeInTheDocument()
  })

  test('datos que no coinciden: mensaje genérico y el nuevo intento es otra operación', async () => {
    vi.spyOn(servicioFamilia, 'avisoPrivacidad').mockResolvedValue(AVISO)
    const registrar = vi.spyOn(servicioFamilia, 'registrar').mockRejectedValueOnce(
      new ErrorApi({
        tipo: 'http',
        estado: 422,
        codigo: 'datos_no_verificados',
        mensaje: 'No pudimos verificar los datos del estudiante.',
      }),
    )
    renderizarAutenticado(<RegistroPage />)
    await screen.findByText('Leer el aviso de privacidad')
    await llenarRegistro()
    await userEvent.click(screen.getByLabelText(/Leí y acepto/))
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(
      await screen.findByText('No pudimos verificar los datos del estudiante.'),
    ).toBeInTheDocument()

    registrar.mockResolvedValueOnce({ estado: 'REGISTRADA', correo: 'rosa@familia.pe' })
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(registrar).toHaveBeenCalledTimes(2)
    expect(registrar.mock.calls[0]![0]).not.toBe(registrar.mock.calls[1]![0])
  })
})

describe('MiFamiliaPage', () => {
  test('no muestra el nombre del estudiante hasta que se aprueba (N-114)', async () => {
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue({
      apoderado: {
        tipo_documento: 'DNI',
        numero_documento: '41234567',
        telefono: '987654321',
        privacidad_version: 'v',
      },
      solicitudes: [
        PENDIENTE,
        {
          ...PENDIENTE,
          id: 's-2',
          estado: 'APROBADO',
          estudiante: { id: 'e-2', codigo: 'EST-000002', apellidos: 'Rojas', nombres: 'Luis' },
        },
      ],
    })
    renderizarAutenticado(<MiFamiliaPage />, FAMILIA)

    expect(await screen.findByText('Estudiante de 1.º A')).toBeInTheDocument()
    expect(screen.getByText('Pendiente de aprobación')).toBeInTheDocument()
    expect(screen.getByText('Rojas, Luis')).toBeInTheDocument()
  })

  test('el apoderado agrega otro estudiante sin repetir sus datos (N-102)', async () => {
    const resumen: ResumenFamilia = {
      apoderado: {
        tipo_documento: 'DNI',
        numero_documento: '41234567',
        telefono: '987654321',
        privacidad_version: 'v',
      },
      solicitudes: [PENDIENTE],
    }
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue(resumen)
    const solicitar = vi
      .spyOn(servicioFamilia, 'solicitarVinculo')
      .mockResolvedValue({ estado: 'SOLICITADA', solicitud_id: 's-3' })
    renderizarAutenticado(<MiFamiliaPage />, FAMILIA)

    await userEvent.click(await screen.findByRole('button', { name: 'Agregar estudiante' }))
    const dialogo = screen.getByRole('dialog', { name: 'Agregar estudiante' })
    expect(within(dialogo).queryByText('Tus datos de apoderado')).toBeNull()
    await userEvent.type(within(dialogo).getByLabelText(/DNI, carné de extranjería/), '001234567')
    await userEvent.type(within(dialogo).getByLabelText('Fecha de nacimiento'), '2011-03-15')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Grado'), '2')
    await userEvent.type(within(dialogo).getByLabelText('Sección'), 'b')
    expect(within(dialogo).queryByText(/autorización\s+escrita/)).toBeNull()
    await userEvent.selectOptions(within(dialogo).getByLabelText('Parentesco'), 'OTRO')
    // N-223: quien no es madre, padre ni tutor sabe desde el formulario que le pedirán la autorización.
    expect(within(dialogo).getByText(/autorización\s+escrita/)).toBeInTheDocument()
    await userEvent.type(within(dialogo).getByLabelText('¿Cuál?'), 'Madrina')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar solicitud' }))

    expect(solicitar).toHaveBeenCalledWith(expect.any(String), {
      estudiante: '001234567',
      fecha_nacimiento: '2011-03-15',
      grado: 2,
      seccion: 'B',
      parentesco: 'OTRO',
      parentesco_otro: 'Madrina',
    })
    expect(await screen.findByText(/Solicitud enviada/)).toBeInTheDocument()
  })

  test('el personal que aún no es apoderado completa sus datos la primera vez (N-117)', async () => {
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue({ apoderado: null, solicitudes: [] })
    vi.spyOn(servicioFamilia, 'avisoPrivacidad').mockResolvedValue(AVISO)
    const solicitar = vi
      .spyOn(servicioFamilia, 'solicitarVinculo')
      .mockResolvedValue({ estado: 'SOLICITADA', solicitud_id: 's-1' })
    renderizarAutenticado(<MiFamiliaPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    expect(await screen.findByText('Todavía no agregaste a ningún estudiante.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Agregar estudiante' }))
    const dialogo = screen.getByRole('dialog', { name: 'Agregar estudiante' })
    await userEvent.type(within(dialogo).getByLabelText('Número'), '41112222')
    await userEvent.type(within(dialogo).getByLabelText('Celular'), '912345678')
    await userEvent.type(within(dialogo).getByLabelText(/DNI, carné de extranjería/), '70000001')
    await userEvent.type(within(dialogo).getByLabelText('Fecha de nacimiento'), '2012-05-01')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Grado'), '1')
    await userEvent.type(within(dialogo).getByLabelText('Sección'), 'A')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Parentesco'), 'PADRE')
    await userEvent.click(await within(dialogo).findByLabelText(/Leí y acepto/))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar solicitud' }))

    expect(solicitar).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        tipo_documento: 'DNI',
        numero_documento: '41112222',
        telefono: '912345678',
        privacidad_version: AVISO.version,
      }),
    )
  })
})

describe('MiFamiliaPage: cierres y retiro (N-121, N-122)', () => {
  test('un rechazo muestra el texto fijo, nunca el motivo, y el apoderado retira lo pendiente', async () => {
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue({
      apoderado: {
        tipo_documento: 'DNI',
        numero_documento: '41234567',
        telefono: '987654321',
        privacidad_version: 'v',
      },
      solicitudes: [PENDIENTE, { ...PENDIENTE, id: 's-2', estado: 'RECHAZADO' }],
    })
    const retirar = vi
      .spyOn(servicioFamilia, 'retirar')
      .mockResolvedValue({ id: 's-1', estado: 'RETIRADO' })
    renderizarAutenticado(<MiFamiliaPage />, FAMILIA)

    expect(
      await screen.findByText('No se pudo aprobar. Acércate a la institución.'),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retirar solicitud' }))
    const dialogo = screen.getByRole('dialog', { name: 'Retirar solicitud' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Retirar' }))
    expect(retirar).toHaveBeenCalledWith(expect.any(String), 's-1')
  })
})

function UbicacionActual() {
  const ubicacion = useLocation()
  return <p>{ubicacion.pathname + ubicacion.search}</p>
}

describe('rutas por tipo de cuenta (ADR-14)', () => {
  function como(cuenta: CuentaActual, ruta: string) {
    const valor: ValorSesion = {
      sesion: { estado: 'autenticado', cuenta },
      ingresar: vi.fn(),
      completarIngreso: vi.fn(),
      cerrarSesion: vi.fn(),
      reintentar: vi.fn(),
    }
    render(
      <ContextoSesion.Provider value={valor}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route element={<RutaProtegida tipo="FAMILIA" />}>
              <Route path="/familia" element={<p>Pantalla de familia</p>} />
              <Route path="/familia/estudiantes/:id" element={<p>Hijo en familia</p>} />
            </Route>
            <Route element={<RutaProtegida tipo="PERSONAL" />}>
              <Route path="/" element={<p>Inicio del personal</p>} />
              <Route path="/asistencia/escaner" element={<p>Escáner</p>} />
              <Route path="/mi-familia/estudiantes/:id" element={<UbicacionActual />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ContextoSesion.Provider>,
    )
  }

  test('una cuenta de familia siempre termina en su pantalla', () => {
    como(FAMILIA, '/asistencia/escaner')
    expect(screen.getByText('Pantalla de familia')).toBeInTheDocument()
  })

  test('el personal no entra a la pantalla de la cuenta de familia', () => {
    como({ ...ADMIN, apoderado: true }, '/familia')
    expect(screen.getByText('Inicio del personal')).toBeInTheDocument()
  })

  test('el aviso al celular de un personal apoderado abre su «Mi familia» en el día (N-161)', () => {
    como({ ...ADMIN, apoderado: true }, '/familia/estudiantes/e-1?fecha=2026-10-20')
    expect(screen.getByText('/mi-familia/estudiantes/e-1?fecha=2026-10-20')).toBeInTheDocument()
  })
})
