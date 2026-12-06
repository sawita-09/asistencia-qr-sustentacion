import { activarFamilia, cerrarSesion, expect, ingresar, registrarFamilia, test } from './apoyo'

const MARCA = Date.now().toString(36)

test.describe('Ayuda en la aplicación (F15a, RF-AYU-01, RF-AYU-02)', () => {
  test('el auxiliar abre el «?» del escáner y el capítulo desde la página de ayuda', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/escaner')
    await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo.getByRole('heading', { name: 'Escáner QR' })).toBeVisible()
    await expect(dialogo).toContainText('Cambiar cámara')

    await dialogo.getByRole('link', { name: 'Ver en la página de ayuda' }).click()
    await expect(page).toHaveURL(/\/ayuda\/escaner$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Escáner QR' })).toBeVisible()
    await page.getByRole('link', { name: 'Volver al índice de la ayuda' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Ayuda' })).toBeVisible()
  })

  test('el docente llega a Ayuda desde el menú y no ve capítulos ajenos', async ({ page }) => {
    await ingresar(page, 'docente')
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Ayuda' })
      .click()
    await expect(page).toHaveURL(/\/ayuda$/)
    // Dentro del contenido: el menú tiene sus propios enlaces con el mismo nombre.
    const contenido = page.getByRole('main')
    await expect(contenido.getByRole('heading', { level: 1, name: 'Ayuda' })).toBeVisible()
    await expect(contenido.getByRole('link', { name: 'Asistencia del día' })).toBeVisible()
    await expect(contenido.getByRole('link', { name: 'Escáner QR' })).toHaveCount(0)
    await expect(contenido.getByRole('link', { name: 'Personal' })).toHaveCount(0)
    await expect(contenido.getByRole('heading', { name: 'Configuración' })).toHaveCount(0)
  })

  test('sin sesión se ve la guía de familias; la ayuda del personal pide ingresar', async ({
    page,
  }) => {
    await page.goto('/ingresar')
    await page.getByRole('link', { name: '¿Cómo funciona para las familias?' }).click()
    await expect(page).toHaveURL(/\/ayuda\/familias$/)
    await expect(page.getByRole('link', { name: 'Crear la cuenta de familia' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Escáner QR' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Crear la cuenta de familia' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Crear la cuenta de familia' }),
    ).toBeVisible()
    await expect(page.getByText('Crear cuenta nueva').first()).toBeVisible()

    await page.goto('/ayuda/escaner')
    await expect(page).toHaveURL(/\/ingresar$/)
  })

  test('la familia tiene su «?» y su propia página de ayuda', async ({ page }) => {
    const correo = await registrarFamilia(`Ayuda${MARCA}`, {
      estudiante: '90000004',
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion: 'B',
    })
    await activarFamilia(page, correo)

    await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
    await dialogo.getByRole('link', { name: 'Ver en la página de ayuda' }).click()
    await expect(page).toHaveURL(/\/familia\/ayuda\/mi-familia$/)
    await page.getByRole('link', { name: 'Volver al índice de la ayuda' }).click()
    const indice = page.getByRole('main')
    await expect(indice.getByRole('link', { name: 'Avisos en el celular' })).toBeVisible()
    await expect(indice.getByRole('link', { name: 'Inicio' })).toHaveCount(0)
    // La cuenta de familia no entra a la ayuda del personal (ADR-14).
    await page.goto('/ayuda')
    await expect(page).toHaveURL(/\/familia$/)
  })

  test('las capturas de los capítulos clave cargan de verdad (F15b)', async ({ page }) => {
    await ingresar(page, 'auxiliar')
    for (const capitulo of ['escaner', 'ficha-estudiante']) {
      await page.goto(`/ayuda/${capitulo}`)
      const imagen = page.getByRole('main').getByRole('img').first()
      await expect(imagen).toBeVisible()
      await expect
        .poll(() => imagen.evaluate((e) => (e as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0)
    }
    // También sin sesión, en la guía de familias.
    await cerrarSesion(page)
    await page.goto('/ayuda/familias/mi-familia')
    const publica = page.getByRole('main').getByRole('img').first()
    await expect(publica).toBeVisible()
    await expect
      .poll(() => publica.evaluate((e) => (e as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
  })

  test.describe('recorrido guiado al primer ingreso (F15c, N-188)', () => {
    test.use({ conRecorrido: true })

    test('el auxiliar lo ve al entrar, lo termina y no vuelve; desde Ayuda lo relanza', async ({
      page,
    }) => {
      await ingresar(page, 'auxiliar')
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('1 de 7')
      await expect(recorrido).toContainText('Tu Inicio')
      // El menú señalado queda marcado como actual.
      await expect(page.locator('[data-ayuda-actual]')).toHaveAttribute('data-ayuda', 'menu:/')
      for (let i = 0; i < 6; i++) await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(recorrido).toContainText('7 de 7')
      await expect(page.locator('[data-ayuda-actual]')).toHaveAttribute('data-ayuda', 'ayuda')
      await recorrido.getByRole('button', { name: 'Terminar' }).click()
      await expect(recorrido).toHaveCount(0)

      await page.reload()
      await expect(page.getByRole('region', { name: 'Resumen' })).toBeVisible()
      await expect(recorrido).toHaveCount(0)

      await page.goto('/ayuda')
      await page.getByRole('button', { name: 'Ver el recorrido otra vez' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(recorrido).toContainText('1 de 7')
      await recorrido.getByRole('button', { name: 'Cerrar el recorrido' }).click()
      await expect(recorrido).toHaveCount(0)
    })

    test('en el celular, el paso del menú lo abre solo y al cerrar el recorrido lo cierra', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await ingresar(page, 'docente')
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('1 de 4')
      const abrirMenu = page.getByRole('button', { name: 'Abrir menú' })
      await expect(abrirMenu).toHaveAttribute('aria-expanded', 'true')
      await expect(
        page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Inicio' }),
      ).toBeVisible()
      await recorrido.getByRole('button', { name: 'Cerrar el recorrido' }).click()
      await expect(abrirMenu).toHaveAttribute('aria-expanded', 'false')
    })

    test('el administrador que también es auxiliar ve primero el suyo; la familia tiene el suyo', async ({
      page,
    }) => {
      await ingresar(page, 'admin')
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('Primero, la institución')
      await recorrido.getByRole('button', { name: 'Cerrar el recorrido' }).click()
      // La cuenta de prueba solo es administradora: no sigue otro recorrido.
      await expect(recorrido).toHaveCount(0)
      await cerrarSesion(page)

      const correo = await registrarFamilia(`Recorrido${MARCA}`, {
        estudiante: '90000004',
        fecha_nacimiento: '2012-05-01',
        grado: 1,
        seccion: 'B',
      })
      await activarFamilia(page, correo)
      await expect(recorrido).toContainText('1 de 5')
      await expect(page.locator('[data-ayuda-actual]')).toHaveAttribute(
        'data-ayuda',
        'pantalla:mi-familia:titulo',
      )
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(page.locator('[data-ayuda-actual]')).toHaveAttribute(
        'data-ayuda',
        'pantalla:mi-familia:agregar',
      )
      await recorrido.getByRole('button', { name: 'Cerrar el recorrido' }).click()
      await expect(recorrido).toHaveCount(0)
    })
  })

  test.describe('recorridos por pantalla desde el «?» (F15d, N-188)', () => {
    test('el auxiliar recorre el escáner: cada paso señala su zona; Horarios no tiene recorrido', async ({
      page,
    }) => {
      await ingresar(page, 'auxiliar')
      await page.goto('/asistencia/escaner')
      await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
      await page.getByRole('button', { name: 'Recorrer esta pantalla' }).click()

      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('1 de 4')
      const actual = page.locator('[data-ayuda-actual]')
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:escaner:modo')
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:escaner:horario')
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:escaner:camara')
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:escaner:lecturas')
      await recorrido.getByRole('button', { name: 'Terminar' }).click()
      await expect(recorrido).toHaveCount(0)
      // Se puede repetir: no deja marca de «visto».
      await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
      await expect(page.getByRole('button', { name: 'Recorrer esta pantalla' })).toBeVisible()
      await page.keyboard.press('Escape')

      await page.goto('/organizacion/horarios')
      await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
      await expect(
        page.getByRole('dialog').getByRole('heading', { name: 'Horarios' }),
      ).toBeVisible()
      await expect(page.getByRole('button', { name: 'Recorrer esta pantalla' })).toHaveCount(0)
    })

    test('en una laptop, la cajita nunca sale de la pantalla y el marco sigue al desplazar', async ({
      page,
    }) => {
      // Pantalla baja, como una laptop con la barra del navegador: aquí la cajita quedaba
      // fuera en «Estudiantes» (lista más alta que la pantalla) y no se podía avanzar.
      await page.setViewportSize({ width: 1366, height: 625 })
      await ingresar(page, 'auxiliar')
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      const dentro = async () => {
        const caja = (await recorrido.boundingBox())!
        expect(caja.y, 'la cajita no sale por arriba').toBeGreaterThanOrEqual(0)
        expect(caja.y + caja.height, 'ni por abajo').toBeLessThanOrEqual(625)
        expect(caja.x + caja.width, 'ni por la derecha').toBeLessThanOrEqual(1366)
      }
      /** Diferencia entre el marco amarillo y el elemento señalado (0 si coinciden). */
      const desfase = () =>
        page.evaluate(() => {
          const marco = document.querySelector('[data-recorrido] > div[aria-hidden]')!
          const actual = document.querySelector('[data-ayuda-actual]')!
          return Math.abs(
            marco.getBoundingClientRect().top - (actual.getBoundingClientRect().top - 6),
          )
        })

      for (const [ruta, pasos] of [
        ['/estudiantes', 4],
        ['/', 5],
      ] as const) {
        await page.goto(ruta)
        await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
        await page.getByRole('button', { name: 'Recorrer esta pantalla' }).click()
        for (let i = 1; i <= pasos; i++) {
          await expect(recorrido).toContainText(`${i} de ${pasos}`)
          await expect(page.locator('[data-ayuda-actual]')).toBeVisible()
          await expect.poll(desfase).toBeLessThan(3)
          await dentro()
          // La persona mueve la página: el marco va con el elemento.
          await page.mouse.move(700, 300)
          await page.mouse.wheel(0, 200)
          await expect.poll(desfase).toBeLessThan(3)
          await dentro()
          // Un clic de verdad: fallaría si el botón estuviera fuera de la pantalla.
          await recorrido
            .getByRole('button', { name: i === pasos ? 'Terminar' : 'Siguiente' })
            .click()
        }
        await expect(recorrido).toHaveCount(0)
      }
    })

    test('el «?» de Importar nóminas abre su capítulo y su recorrido, no los de la ficha', async ({
      page,
    }) => {
      await ingresar(page, 'admin')
      await page.goto('/estudiantes/importar')
      await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
      await expect(
        page.getByRole('dialog').getByRole('heading', { name: 'Importar nóminas', level: 1 }),
      ).toBeVisible()
      await page.getByRole('button', { name: 'Recorrer esta pantalla' }).click()
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('Aula y PDF')
      await expect(page.locator('[data-ayuda-actual]')).toHaveAttribute(
        'data-ayuda',
        'pantalla:importar-nominas:formulario',
      )
      await recorrido.getByRole('button', { name: 'Cerrar el recorrido' }).click()
    })

    test('la familia recorre Mi familia desde su «?»', async ({ page }) => {
      const correo = await registrarFamilia(`Pantalla${MARCA}`, {
        estudiante: '90000004',
        fecha_nacimiento: '2012-05-01',
        grado: 1,
        seccion: 'B',
      })
      await activarFamilia(page, correo)
      await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
      await page.getByRole('button', { name: 'Recorrer esta pantalla' }).click()
      const recorrido = page.getByRole('dialog', { name: 'Recorrido guiado' })
      await expect(recorrido).toContainText('1 de 4')
      const actual = page.locator('[data-ayuda-actual]')
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:mi-familia:titulo')
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      // Con una solicitud pendiente, la lista existe y se señala.
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:mi-familia:solicitudes')
      await recorrido.getByRole('button', { name: 'Siguiente' }).click()
      await expect(actual).toHaveAttribute('data-ayuda', 'pantalla:mi-familia:avisos')
      await recorrido.getByRole('button', { name: 'Terminar' }).click()
      await expect(recorrido).toHaveCount(0)
    })
  })

  test.describe('manual para imprimir (F15e, N-189)', () => {
    test('el auxiliar abre el manual con la institución y sus capítulos; el docente no ve Personal', async ({
      page,
    }) => {
      await ingresar(page, 'auxiliar')
      await page.goto('/ayuda')
      await page.getByRole('link', { name: /manual completo/i }).click()
      await expect(page).toHaveURL(/\/ayuda\/manual$/)
      await expect(page.getByRole('heading', { level: 1, name: 'Manual de uso' })).toBeVisible()
      await expect(page.getByText('Manual del auxiliar')).toBeVisible()
      // En la portada (el capítulo «Institución» también habla del código modular).
      await expect(page.locator('header.portada').getByText(/Código modular/)).toBeVisible()
      await expect(page.getByRole('combobox', { name: 'Perfil del manual' })).toHaveCount(0)
      const escaner = page.locator('#capitulo-escaner')
      await expect(escaner.getByRole('heading', { name: 'Escáner QR' })).toBeVisible()
      const imagen = escaner.getByRole('img').first()
      await expect
        .poll(() => imagen.evaluate((e) => (e as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0)
      await expect(page.locator('#capitulo-personal')).toHaveCount(0)
      await expect(page.locator('#capitulo-mi-familia')).toHaveCount(0)

      await cerrarSesion(page)
      await ingresar(page, 'admin')
      await page.goto('/ayuda/manual?rol=docente')
      await expect(page.getByRole('combobox', { name: 'Perfil del manual' })).toHaveValue('docente')
      await expect(page.locator('#capitulo-relacion-diaria')).toBeVisible()
      await expect(page.locator('#capitulo-personal')).toHaveCount(0)
    })

    test('sin sesión, el manual de las familias trae solo lo público', async ({ page }) => {
      await page.goto('/ayuda/familias')
      await page.getByRole('link', { name: /manual completo/i }).click()
      await expect(page).toHaveURL(/\/ayuda\/familias\/manual$/)
      await expect(page.getByText('Manual para las familias')).toBeVisible()
      await expect(page.locator('#capitulo-registro-familia')).toBeVisible()
      await expect(page.locator('#capitulo-escaner')).toHaveCount(0)
    })
  })

  test('cada rol del personal ve en Ayuda solo lo que su menú permite', async ({ page }) => {
    await ingresar(page, 'admin')
    await page.goto('/ayuda')
    for (const grupo of [
      'Primeros pasos',
      'Asistencia',
      'Reportes',
      'Estudiantes y personal',
      'Configuración',
    ]) {
      await expect(page.getByRole('heading', { name: grupo })).toBeVisible()
    }
    // En el contenido (el menú también tiene «Personal»).
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Personal', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Familia' })).toHaveCount(0)
  })
})
