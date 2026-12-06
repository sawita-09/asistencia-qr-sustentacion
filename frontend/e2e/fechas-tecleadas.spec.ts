import { expect, ingresar, test } from './apoyo'

/**
 * Fechas escritas con el teclado (W20). Al teclear el año, Chromium entrega «0002», «0020» y
 * «0202» antes de «2026»; cada valor llegaba a la pantalla y disparaba una consulta con ese año.
 * Solo un navegador real reproduce esos valores intermedios: por eso esta prueba no es de Vitest.
 */
test.describe('Fechas tecleadas (W20)', () => {
  test('teclear la fecha de la relación diaria solo consulta fechas completas', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: /Aguilar Prueba/ })).toBeVisible()

    const consultadas: string[] = []
    page.on('request', (peticion) => {
      const fecha = new URL(peticion.url()).searchParams.get('fecha')
      if (fecha !== null && peticion.url().includes('/asistencia/relacion')) consultadas.push(fecha)
    })

    // El 1 de enero del año en curso: siempre es anterior o igual a hoy (el campo no admite futuro).
    const anio = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
    }).format(new Date())
    const campo = page.getByLabel('Fecha', { exact: true })
    await campo.focus()
    // Formato del navegador en es-PE: día, mes y año, con salto automático entre partes.
    await page.keyboard.type(`0101${anio}`, { delay: 80 })

    await expect(campo).toHaveValue(`${anio}-01-01`)
    await expect.poll(() => consultadas.at(-1)).toBe(`${anio}-01-01`)
    // Ningún año a medio teclear llegó al servidor.
    expect(consultadas.filter((fecha) => !fecha.startsWith(`${anio}-`))).toEqual([])
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
