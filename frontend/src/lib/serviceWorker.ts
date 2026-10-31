/**
 * Registro del service worker al iniciar la aplicación (N-198, ADR-16), para todos: guarda el
 * armazón para el arranque sin red y muestra los avisos al celular (F11e). En desarrollo no se
 * registra: Vite sirve archivos sin huella y no hay armazón que guardar.
 */
import { RUTA_SERVICE_WORKER } from './avisosNavegador'

export async function registrarServiceWorker({
  produccion = import.meta.env.PROD,
  navegador = navigator,
}: { produccion?: boolean; navegador?: Navigator } = {}): Promise<void> {
  if (!produccion || !('serviceWorker' in navegador)) return
  try {
    await navegador.serviceWorker.register(RUTA_SERVICE_WORKER, { scope: '/' })
  } catch {
    // Sin service worker la aplicación funciona igual con red (navegador o modo privado).
  }
}
