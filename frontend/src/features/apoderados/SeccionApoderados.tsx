import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioVinculos } from '../../services/vinculos'
import { ETIQUETA_PARENTESCO } from '../../types/familia'
import type { ApoderadoDeEstudiante } from '../../types/vinculos'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'

/** Apoderados de un estudiante en su ficha (N-129): administrador y auxiliar. */
export function SeccionApoderados({ estudianteId }: { estudianteId: string }) {
  const lista = useConsulta(`apoderados:${estudianteId}`, (senal) =>
    servicioVinculos.delEstudiante(estudianteId, senal),
  )
  const [revocando, setRevocando] = useState<ApoderadoDeEstudiante | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  return (
    <section className="rounded-lg border border-borde bg-superficie p-4" aria-label="Apoderados">
      <h2 className="mb-3 text-base font-semibold text-texto">Apoderados</h2>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.datos && lista.datos.length === 0 ? (
        <p className="text-sm text-texto-suave">No tiene apoderados con cuenta en el sistema.</p>
      ) : null}
      {lista.datos && lista.datos.length > 0 ? (
        <ul className="flex flex-col gap-2 text-sm">
          {lista.datos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                <Insignia tono={a.estado === 'APROBADO' ? 'exito' : 'aviso'}>
                  {a.estado === 'APROBADO' ? 'Aprobado' : 'Pendiente'}
                </Insignia>
                <span className="font-medium text-texto">{a.nombre}</span>
                <span className="text-texto-suave">
                  {a.parentesco === 'OTRO' ? a.parentesco_otro : ETIQUETA_PARENTESCO[a.parentesco]}{' '}
                  · {a.telefono}
                </span>
              </span>
              {a.estado === 'PENDIENTE' ? (
                <Link
                  to={`/apoderados/solicitudes/${a.id}`}
                  className="text-sm font-medium text-primario hover:underline"
                >
                  Revisar
                </Link>
              ) : a.puede_revocar ? (
                <Boton variante="texto" onClick={() => setRevocando(a)}>
                  Revocar
                </Boton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {revocando ? (
        <DialogoMotivo
          abierto
          peligro
          titulo="Revocar vínculo"
          descripcion={`${revocando.nombre} dejará de ver a este estudiante desde ya. El motivo es interno.`}
          textoBoton="Revocar"
          ejecutar={(op, motivo) => servicioVinculos.revocar(op, revocando.id, motivo)}
          alCerrar={() => setRevocando(null)}
          alCompletar={() => {
            setMensaje('Vínculo revocado.')
            lista.recargar()
          }}
        />
      ) : null}
    </section>
  )
}
