/**
 * Edge Function «despacho-avisos» (E3, F11e): punto de entrada. La lógica está en
 * manejador.ts (probada con `deno test`); aquí solo se lee la configuración y se sirve.
 */
import { crearManejador, dependenciasReales, leerConfiguracion } from './manejador.ts'

Deno.serve(crearManejador(leerConfiguracion((n) => Deno.env.get(n)), dependenciasReales))
