import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { aplicarNivel, leerNivel } from './lib/tamanoLetra'
import { registrarServiceWorker } from './lib/serviceWorker'

// El tamaño de letra elegido, antes de dibujar (sin un salto al cargar).
aplicarNivel(leerNivel())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

void registrarServiceWorker()
