import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { ProveedorSesion } from './auth/ProveedorSesion'
import { RutaProtegida, RutaSoloPublica } from './auth/Rutas'
import { AyudaFamiliasPage } from './ayuda/AyudaFamiliasPage'
import { AyudaPage } from './ayuda/AyudaPage'
import { ManualPage } from './ayuda/ManualPage'
import { IngresarPage } from './features/acceso/IngresarPage'
import { NuevaContrasenaPage } from './features/acceso/NuevaContrasenaPage'
import { ConfirmarCorreoPage } from './features/acceso/ConfirmarCorreoPage'
import { RecuperarPage } from './features/acceso/RecuperarPage'
import { DetalleSolicitudPage } from './features/apoderados/DetalleSolicitudPage'
import { SolicitudesApoderadosPage } from './features/apoderados/SolicitudesApoderadosPage'
import { AsistenciaHijoPage } from './features/familia/AsistenciaHijoPage'
import { LayoutFamilia } from './features/familia/LayoutFamilia'
import { MiFamiliaPage } from './features/familia/MiFamiliaPage'
import { MisDatosPage } from './features/familia/MisDatosPage'
import { RegistroPage } from './features/familia/RegistroPage'
import { CierrePage } from './features/asistencia/CierrePage'
import { RegistroManualPage } from './features/asistencia/RegistroManualPage'
import { RelacionDiariaPage } from './features/asistencia/RelacionDiariaPage'
import { CarnetsPage } from './features/carnets/CarnetsPage'
import { CasosRevisionPage } from './features/correcciones/CasosRevisionPage'
import { AlertasPage } from './features/alertas/AlertasPage'
import { AsistenteIAPage } from './features/asistente/AsistenteIAPage'
import { AsistentePage } from './features/asistente/AsistentePage'
import { DetalleAlertaPage } from './features/alertas/DetalleAlertaPage'
import { RiesgoPage } from './features/riesgo/RiesgoPage'
import { CorreccionPage } from './features/correcciones/CorreccionPage'
import { ListaOFicha, Redirigir } from './features/correcciones/redirecciones'
import { ListaJustificacionesPage } from './features/correcciones/ListaJustificacionesPage'
import { SuspendidosPage } from './features/correcciones/SuspendidosPage'
import { EstudiantesPage } from './features/estudiantes/EstudiantesPage'
import { ImportarNominaPage } from './features/estudiantes/ImportarNominaPage'
import { SinAsignacionPage } from './features/estudiantes/SinAsignacionPage'
import { LotesImportadosPage } from './features/estudiantes/LotesImportadosPage'
import { FichaEstudiantePage } from './features/estudiantes/FichaEstudiantePage'
import { AvisosPage } from './features/avisos/AvisosPage'
import { DetalleIncidenciaPage } from './features/incidencias/DetalleIncidenciaPage'
import { IncidenciasPage } from './features/incidencias/IncidenciasPage'
import { InicioPage } from './features/inicio/InicioPage'
import { CierreMensualPage } from './features/mensual/CierreMensualPage'
import { MovimientosPage } from './features/movimientos/MovimientosPage'
import { PendientesSalidaPage } from './features/movimientos/PendientesSalidaPage'
import { ActividadPage } from './features/reportes/ActividadPage'
import { AuditoriaPage } from './features/reportes/AuditoriaPage'
import { EstadisticasPage } from './features/reportes/EstadisticasPage'
import { ReporteMensualPage } from './features/reportes/ReporteMensualPage'
import { AniosPage } from './features/organizacion/AniosPage'
import { LimpiezaAnioPage } from './features/organizacion/LimpiezaAnioPage'
import { BloqueosPage } from './features/organizacion/BloqueosPage'
import { CalendarioPage } from './features/organizacion/CalendarioPage'
import { DocentesPage } from './features/organizacion/DocentesPage'
import { HorariosPage } from './features/organizacion/HorariosPage'
import { InstitucionPage } from './features/organizacion/InstitucionPage'
import { TareasAutomaticasPage } from './features/organizacion/TareasAutomaticasPage'
import { FichaPersonalPage } from './features/personal/FichaPersonalPage'
import { PersonalPage } from './features/personal/PersonalPage'
import { AvisoArranque } from './components/AvisoArranque'
import { Cargando } from './components/Cargando'
import { LayoutAutenticado } from './layouts/LayoutAutenticado'
import { InicioConfiguracion, LayoutConfiguracion } from './layouts/LayoutConfiguracion'

// El escáner carga la biblioteca de la cámara solo cuando se entra a esa pantalla.
const EscanerPage = lazy(() =>
  import('./features/asistencia/EscanerPage').then((m) => ({ default: m.EscanerPage })),
)

export default function App() {
  return (
    <BrowserRouter>
      <AvisoArranque />
      <ProveedorSesion>
        <Routes>
          <Route element={<RutaSoloPublica />}>
            <Route path="/ingresar" element={<IngresarPage />} />
            <Route path="/recuperar" element={<RecuperarPage />} />
            <Route path="/registro" element={<RegistroPage />} />
          </Route>
          {/* Los enlaces de correo crean una sesión: estas rutas no redirigen. */}
          <Route path="/activar" element={<NuevaContrasenaPage variante="activar" />} />
          <Route path="/restablecer" element={<NuevaContrasenaPage variante="restablecer" />} />
          <Route path="/confirmar-correo" element={<ConfirmarCorreoPage />} />
          {/* Guía pública para las familias (RF-AYU-02): con o sin sesión. */}
          <Route path="/ayuda/familias" element={<AyudaFamiliasPage />} />
          <Route path="/ayuda/familias/manual" element={<ManualPage modo="publico" />} />
          <Route path="/ayuda/familias/:id" element={<AyudaFamiliasPage />} />

          {/* Cuenta de familia: solo su pantalla (ADR-14). */}
          <Route element={<RutaProtegida tipo="FAMILIA" />}>
            <Route element={<LayoutFamilia />}>
              <Route path="/familia" element={<MiFamiliaPage />} />
              <Route path="/familia/estudiantes/:id" element={<AsistenciaHijoPage />} />
              <Route path="/familia/mis-datos" element={<MisDatosPage />} />
              <Route path="/familia/ayuda" element={<AyudaPage base="/familia/ayuda" />} />
              <Route path="/familia/ayuda/manual" element={<ManualPage modo="familia" />} />
              <Route path="/familia/ayuda/:id" element={<AyudaPage base="/familia/ayuda" />} />
            </Route>
          </Route>

          <Route element={<RutaProtegida tipo="PERSONAL" />}>
            <Route element={<LayoutAutenticado />}>
              <Route index element={<InicioPage />} />
              <Route path="/avisos" element={<AvisosPage />} />
              {/* El personal que también es apoderado (N-117). */}
              <Route path="/mi-familia" element={<MiFamiliaPage />} />
              <Route path="/mi-familia/estudiantes/:id" element={<AsistenciaHijoPage />} />
              <Route path="/mi-familia/mis-datos" element={<MisDatosPage />} />
              {/* Manual de uso dentro del sistema (RF-AYU-01). */}
              <Route path="/ayuda" element={<AyudaPage base="/ayuda" />} />
              <Route path="/ayuda/manual" element={<ManualPage modo="personal" />} />
              <Route path="/ayuda/:id" element={<AyudaPage base="/ayuda" />} />
              <Route element={<RutaProtegida roles={['ADMIN']} />}>
                <Route path="/personal" element={<PersonalPage />} />
                <Route path="/organizacion/docentes" element={<DocentesPage />} />
                <Route path="/estudiantes/importar/lotes" element={<LotesImportadosPage />} />
                {/* N-242 (RF-ASE-14): preguntas al asistente, corrección y entrenamiento. */}
                <Route path="/reportes/asistente-ia" element={<AsistenteIAPage />} />
              </Route>
              <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR', 'DOCENTE']} />}>
                <Route path="/estudiantes" element={<EstudiantesPage />} />
                <Route path="/estudiantes/:id" element={<FichaEstudiantePage />} />
                <Route path="/carnets" element={<CarnetsPage />} />
                <Route path="/asistencia/relacion" element={<RelacionDiariaPage />} />
                <Route path="/reportes/estadisticas" element={<EstadisticasPage />} />
                <Route path="/incidencias" element={<IncidenciasPage />} />
                <Route path="/incidencias/:id" element={<DetalleIncidenciaPage />} />
                {/* F14 (N-205): el tutor solo lee las de sus aulas; la RPC lo decide. */}
                {/* F17 (§6.17): el asistente; permisos y ámbito los decide la base. */}
                <Route path="/asistente" element={<AsistentePage />} />
                <Route path="/asistencia/alertas" element={<AlertasPage />} />
                <Route path="/asistencia/alertas/:id" element={<DetalleAlertaPage />} />
                <Route path="/asistencia/riesgo" element={<RiesgoPage />} />
                {/* N-210: la tutora resuelve las de su aula; la RPC aplica el ámbito. */}
                <Route path="/apoderados/solicitudes" element={<SolicitudesApoderadosPage />} />
                <Route path="/apoderados/solicitudes/:id" element={<DetalleSolicitudPage />} />
              </Route>
              <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR']} />}>
                {/* N-175: el administrador abre cualquier ficha; el auxiliar, la suya. */}
                <Route path="/personal/:id" element={<FichaPersonalPage />} />
                <Route path="/estudiantes/importar" element={<ImportarNominaPage />} />
                <Route path="/estudiantes/sin-aula" element={<SinAsignacionPage />} />
                <Route
                  path="/asistencia/escaner"
                  element={
                    <Suspense fallback={<Cargando texto="Cargando el escáner…" />}>
                      <EscanerPage />
                    </Suspense>
                  }
                />
                <Route path="/asistencia/manual" element={<RegistroManualPage />} />
                <Route path="/asistencia/movimientos" element={<MovimientosPage />} />
                <Route path="/asistencia/pendientes-salida" element={<PendientesSalidaPage />} />
                <Route path="/asistencia/cierre" element={<CierrePage />} />
                <Route path="/asistencia/cierre-mensual" element={<CierreMensualPage />} />
                <Route path="/reportes/mensual" element={<ReporteMensualPage />} />
                <Route path="/reportes/actividad" element={<ActividadPage />} />
                <Route path="/reportes/auditoria" element={<AuditoriaPage />} />
                <Route path="/asistencia/correccion" element={<CorreccionPage />} />
                {/* W15: el menú y las cajas de Inicio abren las listas (N-180); se registra
                    eligiendo al estudiante por aula o desde su ficha. */}
                <Route
                  path="/asistencia/justificaciones"
                  element={
                    <ListaOFicha>
                      <ListaJustificacionesPage />
                    </ListaOFicha>
                  }
                />
                <Route
                  path="/asistencia/suspensiones"
                  element={
                    <ListaOFicha>
                      <SuspendidosPage />
                    </ListaOFicha>
                  }
                />
                <Route
                  path="/asistencia/suspendidos"
                  element={<Redirigir a="/asistencia/suspensiones" />}
                />
                <Route
                  path="/asistencia/justificaciones/lista"
                  element={<Redirigir a="/asistencia/justificaciones" />}
                />
                <Route path="/asistencia/casos" element={<CasosRevisionPage />} />
              </Route>
              {/* Configuración: submenú propio; cada sección conserva sus permisos. */}
              <Route element={<LayoutConfiguracion />}>
                <Route element={<RutaProtegida roles={['ADMIN']} />}>
                  <Route path="/organizacion/institucion" element={<InstitucionPage />} />
                  <Route path="/organizacion/anios" element={<AniosPage />} />
                  <Route path="/organizacion/anios/:id/limpieza" element={<LimpiezaAnioPage />} />
                </Route>
                <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR']} />}>
                  <Route path="/configuracion" element={<InicioConfiguracion />} />
                  <Route path="/organizacion/calendario" element={<CalendarioPage />} />
                  <Route path="/organizacion/horarios" element={<HorariosPage />} />
                  <Route path="/organizacion/bloqueos" element={<BloqueosPage />} />
                  <Route path="/organizacion/tareas" element={<TareasAutomaticasPage />} />
                </Route>
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ProveedorSesion>
    </BrowserRouter>
  )
}
