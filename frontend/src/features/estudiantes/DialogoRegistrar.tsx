import { useState, type FormEvent } from 'react'

import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { servicioEstudiantes, type DatosRegistro } from '../../services/estudiantes'
import type { ResultadoEstudiante } from '../../types/estudiantes'
import type { Anio, Aula } from '../../types/organizacion'
import { hoyIso } from '../organizacion/formato'
import { CamposDocumento } from './CamposDocumento'
import { problemaDocumento } from './documento'
import { fechaEfectivaPropuesta } from './useAulas'

type Props = {
  abierto: boolean
  anio: Anio
  aulas: Aula[]
  alCerrar: () => void
  alRegistrar: (resultado: ResultadoEstudiante) => void
}

const vacio = (anio: Anio): DatosRegistro => ({
  apellidos: '',
  nombres: '',
  fecha_nacimiento: '',
  tipo_documento: 'DNI',
  numero_documento: '',
  aula_id: '',
  fecha_efectiva: fechaEfectivaPropuesta(anio, hoyIso()),
})

/** Registro individual (RF-EST-02): identidad, documento y aula desde la fecha efectiva. */
export function DialogoRegistrar({ abierto, anio, aulas, alCerrar, alRegistrar }: Props) {
  const [datos, setDatos] = useState<DatosRegistro>(() => vacio(anio))
  const [errores, setErrores] = useState<Partial<Record<keyof DatosRegistro, string>>>({})
  const comando = useComando((operationId: string, entrada: DatosRegistro) =>
    servicioEstudiantes.registrar(operationId, entrada),
  )
  const activas = aulas.filter((a) => a.estado === 'ACTIVA')

  function cambiar<K extends keyof DatosRegistro>(campo: K, valor: DatosRegistro[K]) {
    setDatos((previo) => ({ ...previo, [campo]: valor }))
  }

  function cerrar() {
    if (comando.ocupado) return
    setDatos(vacio(anio))
    setErrores({})
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nuevos: typeof errores = {}
    if (!datos.apellidos.trim()) nuevos.apellidos = 'Escribe los apellidos.'
    if (!datos.nombres.trim()) nuevos.nombres = 'Escribe los nombres.'
    if (!datos.fecha_nacimiento) nuevos.fecha_nacimiento = 'Indica la fecha de nacimiento.'
    const documento = problemaDocumento(datos.tipo_documento, datos.numero_documento)
    if (documento) nuevos.numero_documento = documento
    if (!datos.aula_id) nuevos.aula_id = 'Elige el aula.'
    if (!datos.fecha_efectiva) nuevos.fecha_efectiva = 'Indica la fecha efectiva.'
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return

    const resultado = await comando.enviar({
      ...datos,
      apellidos: datos.apellidos.trim(),
      nombres: datos.nombres.trim(),
      numero_documento: datos.numero_documento.trim(),
    })
    if (resultado !== null) {
      alRegistrar(resultado)
      cerrar()
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo={`Registrar estudiante · ${anio.anio}`}
      descripcion="El sistema le asigna un N.º de carnet propio. Un documento ya registrado no se duplica."
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            etiqueta="Apellidos"
            value={datos.apellidos}
            onChange={(e) => cambiar('apellidos', e.target.value)}
            error={errores.apellidos}
            maxLength={100}
            autoComplete="off"
          />
          <Campo
            etiqueta="Nombres"
            value={datos.nombres}
            onChange={(e) => cambiar('nombres', e.target.value)}
            error={errores.nombres}
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <CamposDocumento
          tipo={datos.tipo_documento}
          numero={datos.numero_documento}
          error={errores.numero_documento}
          alCambiarTipo={(tipo) => cambiar('tipo_documento', tipo)}
          alCambiarNumero={(numero) => cambiar('numero_documento', numero)}
        />
        <Campo
          etiqueta="Fecha de nacimiento"
          type="date"
          value={datos.fecha_nacimiento}
          onChange={(e) => cambiar('fecha_nacimiento', e.target.value)}
          error={errores.fecha_nacimiento}
          ayuda="Solo la ven el administrador y los auxiliares."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Selector
            etiqueta="Aula"
            value={datos.aula_id}
            onChange={(e) => cambiar('aula_id', e.target.value)}
            error={errores.aula_id}
          >
            <option value="">Elige un aula</option>
            {activas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
          <Campo
            etiqueta="Fecha efectiva"
            type="date"
            min={anio.inicio}
            max={anio.fin}
            value={datos.fecha_efectiva}
            onChange={(e) => cambiar('fecha_efectiva', e.target.value)}
            error={errores.fecha_efectiva}
            ayuda="Desde ese día se le exige asistencia en el aula. Antes, no tiene faltas."
          />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.pendiente ? 'Reintentar' : 'Registrar'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
