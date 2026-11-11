/**
 * Función de Cloudflare Pages: todo `/api/*` va al backend (Render) con el mismo
 * origen que el sitio (Base §12.1). La URL del backend es la variable `BACKEND_URL`
 * del proyecto de Pages y `PROXY_SECRETO` el secreto compartido con la API (hallazgo P1);
 * la lógica está en despliegue/proxy.ts.
 */
import { reenviarAlBackend } from '../../despliegue/proxy.ts'

type Contexto = { request: Request; env: { BACKEND_URL?: string; PROXY_SECRETO?: string } }

export const onRequest = (contexto: Contexto): Promise<Response> =>
  reenviarAlBackend(
    contexto.request,
    contexto.env.BACKEND_URL,
    fetch,
    undefined,
    contexto.env.PROXY_SECRETO,
  )
