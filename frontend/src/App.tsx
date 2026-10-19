import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { ProveedorSesion } from './auth/ProveedorSesion'
import { RutaProtegida, RutaSoloPublica } from './auth/Rutas'
import { IngresarPage } from './features/acceso/IngresarPage'
import { NuevaContrasenaPage } from './features/acceso/NuevaContrasenaPage'
import { RecuperarPage } from './features/acceso/RecuperarPage'
import { InicioPage } from './features/inicio/InicioPage'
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
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ProveedorSesion>
    </BrowserRouter>
  )
}
