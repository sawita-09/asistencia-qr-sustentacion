import { describe, expect, it } from 'vitest'

import { mensajeCambioCorreo, validarCorreoNuevo } from './misDatos'

describe('Mis datos del apoderado (N-213)', () => {
  it('valida el correo nuevo', () => {
    expect(validarCorreoNuevo('rosa.nueva@correo.pe', 'rosa@correo.pe')).toBeNull()
    expect(validarCorreoNuevo('rosa@', 'rosa@correo.pe')).toBe('Escribe un correo válido.')
    expect(validarCorreoNuevo(' ROSA@correo.pe ', 'rosa@correo.pe')).toBe(
      'Es el mismo correo que ya tienes.',
    )
  })

  it('traduce los errores de Auth', () => {
    expect(mensajeCambioCorreo({ code: 'email_exists' })).toMatch(/ya tiene una cuenta/)
    expect(mensajeCambioCorreo({ code: 'over_email_send_rate_limit' })).toMatch(
      /Espera unos minutos/,
    )
    expect(mensajeCambioCorreo({})).toMatch(/No se pudo enviar el enlace/)
  })
})
