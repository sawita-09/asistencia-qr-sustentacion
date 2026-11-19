import { apiComo, expect, ingresar, ruta, test } from './apoyo'

/**
 * Limpieza autorizada de años cerrados (RF-DAT-01, §11.4, N-191) y aviso del límite
 * (N-192). La semilla trae 2023 cerrado y elegible (dos cerrados posteriores: 2024 y 2025)
 * con un aula, dos estudiantes retirados y dos meses cerrados.
 */
test.describe('Limpieza de años cerrados (F12a)', () => {
  test('el administrador exporta el año 2023, archiva y limpia; 2024 no es elegible', async ({
    page,
  }) => {
    await ingresar(page, 'admin')
    await page.goto('/organizacion/anios')
    // Tres años cerrados (2025, 2024, 2023): el enlace del más antiguo es el último.
    const enlaces = page.getByRole('link', { name: 'Exportar y limpiar' })
    await expect(enlaces).toHaveCount(3)
    await enlaces.last().click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Exportar y limpiar el año 2023' }),
    ).toBeVisible()
    await expect(page.getByText(/es elegible para la limpieza/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Limpiar el año' })).toBeDisabled()

    // Paso 1: la exportación descarga un ZIP y registra su huella.
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exportar reportes del año' }).click()
    const archivo = await descarga
    expect(archivo.suggestedFilename()).toMatch(/^exportacion-anio-2023-[0-9a-f]{8}\.zip$/)
    await expect(page.getByText(/Huella SHA-256/)).toBeVisible()
    await expect(page.getByRole('list', { name: 'Exportaciones registradas' })).toContainText(
      '2 archivos',
    )

    // Paso 2: limpiar exige la declaración de archivo, el año y el motivo.
    await page.getByRole('button', { name: 'Limpiar el año' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Limpiar el año 2023' })
    await dialogo.getByLabel('Motivo').fill('Política de conservación ratificada (prueba e2e)')
    await dialogo.getByLabel('Escribe el año para confirmar').fill('2023')
    await dialogo.getByRole('button', { name: 'Limpiar el año' }).click()
    await expect(dialogo.getByText(/archivaste la exportación/)).toBeVisible()
    await dialogo.getByLabel(/Archivé esta exportación fuera del sistema/).check()
    await dialogo.getByRole('button', { name: 'Limpiar el año' }).click()
    await expect(page.getByText(/Año 2023 limpiado/)).toBeVisible()
    await expect(page.getByText(/filas de instantáneas seudonimizadas/)).toBeVisible()

    // Después: la API confirma el estado y 2024 sigue en conservación.
    const admin = await apiComo('admin')
    const anios = (await (await admin.get(ruta('/anios'))).json()) as {
      anio: number
      id: string
      limpiado_en: string | null
    }[]
    const a2023 = anios.find((a) => a.anio === 2023)!
    const a2024 = anios.find((a) => a.anio === 2024)!
    expect(a2023.limpiado_en).not.toBeNull()
    const vista2024 = await (await admin.get(ruta(`/anios/${a2024.id}/limpieza`))).json()
    expect(vista2024.elegible).toBe(false)
    expect(vista2024.motivo_no_elegible).toBe('conservacion')
    // Un año limpiado no se reabre.
    const reabrir = await admin.post(ruta(`/anios/${a2023.id}/reabrir`), {
      data: { operation_id: crypto.randomUUID(), motivo: 'Intento tras la limpieza' },
    })
    expect(reabrir.status()).toBe(409)
    await admin.dispose()

    await page.goto('/organizacion/anios')
    await expect(page.getByRole('heading', { name: 'Año 2024' })).toBeVisible()
    await page.getByRole('link', { name: 'Exportar y limpiar' }).nth(1).click()
    await expect(page.getByText(/Años cerrados posteriores: 1 de 2/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Limpiar el año' })).toHaveCount(0)
  })

  test('el auxiliar no ve ni puede usar la limpieza; Institución muestra el almacenamiento', async ({
    page,
  }) => {
    const auxiliar = await apiComo('auxiliar')
    const anios = (await (await auxiliar.get(ruta('/anios'))).json()) as {
      anio: number
      id: string
    }[]
    const a2025 = anios.find((a) => a.anio === 2025)!
    expect((await auxiliar.get(ruta(`/anios/${a2025.id}/limpieza`))).status()).toBe(403)
    expect(
      (
        await auxiliar.post(ruta(`/anios/${a2025.id}/exportacion`), {
          data: { operation_id: crypto.randomUUID() },
        })
      ).status(),
    ).toBe(403)
    expect((await auxiliar.get(ruta('/institucion/almacenamiento'))).status()).toBe(403)
    await auxiliar.dispose()

    await ingresar(page, 'admin')
    await page.goto('/organizacion/institucion')
    const seccion = page.getByRole('region', { name: 'Almacenamiento' })
    await expect(seccion).toContainText(/% del límite del plan/)
    await expect(seccion.getByRole('progressbar')).toBeVisible()
  })
})
