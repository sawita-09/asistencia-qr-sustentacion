import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { ProveedorSesion } from './auth/ProveedorSesion'
import { RutaProtegida, RutaSoloPublica } from './auth/Rutas'
import { IngresarPage } from './features/acceso/IngresarPage'
import { NuevaContrasenaPage } from './features/acceso/NuevaContrasenaPage'
import { RecuperarPage } from './features/acceso/RecuperarPage'
import { CarnetsPage } from './features/carnets/CarnetsPage'
import { EstudiantesPage } from './features/estudiantes/EstudiantesPage'
import { ImportarNominaPage } from './features/estudiantes/ImportarNominaPage'
import { FichaEstudiantePage } from './features/estudiantes/FichaEstudiantePage'
import { InicioPage } from './features/inicio/InicioPage'
import { AniosPage } from './features/organizacion/AniosPage'
import { CalendarioPage } from './features/organizacion/CalendarioPage'
import { DocentesPage } from './features/organizacion/DocentesPage'
import { HorariosPage } from './features/organizacion/HorariosPage'
import { InstitucionPage } from './features/organizacion/InstitucionPage'
import { PersonalPage } from './features/personal/PersonalPage'
import { LayoutAutenticado } from './layouts/LayoutAutenticado'

export default function App() {
  return (
    <BrowserRouter>
      <ProveedorSesion>
        <Routes>
          <Route element={<RutaSoloPublica />}>
            <Route path="/ingresar" element={<IngresarPage />} />
            <Route path="/recuperar" element={<RecuperarPage />} />
          </Route>
          {/* Los enlaces de correo crean una sesión: estas rutas no redirigen. */}
          <Route path="/activar" element={<NuevaContrasenaPage variante="activar" />} />
          <Route path="/restablecer" element={<NuevaContrasenaPage variante="restablecer" />} />

          <Route element={<RutaProtegida />}>
            <Route element={<LayoutAutenticado />}>
              <Route index element={<InicioPage />} />
              <Route element={<RutaProtegida roles={['ADMIN']} />}>
                <Route path="/personal" element={<PersonalPage />} />
                <Route path="/organizacion/anios" element={<AniosPage />} />
                <Route path="/organizacion/institucion" element={<InstitucionPage />} />
                <Route path="/organizacion/docentes" element={<DocentesPage />} />
              </Route>
              <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR', 'DOCENTE']} />}>
                <Route path="/estudiantes" element={<EstudiantesPage />} />
                <Route path="/estudiantes/:id" element={<FichaEstudiantePage />} />
                <Route path="/carnets" element={<CarnetsPage />} />
              </Route>
              <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR']} />}>
                <Route path="/estudiantes/importar" element={<ImportarNominaPage />} />
                <Route path="/organizacion/calendario" element={<CalendarioPage />} />
                <Route path="/organizacion/horarios" element={<HorariosPage />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ProveedorSesion>
    </BrowserRouter>
  )
}
