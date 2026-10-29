# Capturas de la ayuda

Imágenes **públicas** que ilustran los capítulos clave de la ayuda (`src/ayuda/capitulos/*.md`,
RF-AYU-01, N-187). Todas salen de la **pila efímera de pruebas** con **datos ficticios**
(Ana Aguilar Prueba, 1.º A…): nunca de la nube ni con datos reales.

| Archivo                                    | Capítulo                             |
| ------------------------------------------ | ------------------------------------ |
| `inicio.png`                               | Inicio (auxiliar, pantalla completa) |
| `escaner.png`                              | Escáner QR                           |
| `registro-manual.png`                      | Registro manual                      |
| `movimientos.png`                          | Movimientos                          |
| `cierre-dia.png`                           | Cierre del día                       |
| `estudiantes.png`                          | Estudiantes                          |
| `ficha-estudiante.png`                     | Ficha del estudiante                 |
| `importar-nominas.png`                     | Importar nóminas (vista previa)      |
| `solicitudes-apoderados.png`               | Solicitudes de apoderados            |
| `mi-familia.png`, `mi-familia-celular.png` | Mi familia (computadora y celular)   |

## Regenerarlas

Cuando cambie una de esas pantallas (convención de la Base §14):

```bash
bash supabase/e2e/entorno_e2e.sh                  # pila recién creada
cd frontend && npx playwright test --config e2e/capturas/playwright.config.ts
bash ../supabase/e2e/entorno_e2e.sh apagar
```

El script `e2e/capturas/tomar.ts` prepara el estado (un ingreso, una solicitud pendiente…) y
guarda los PNG aquí. Revisa el `git diff` de las imágenes antes de confirmarlas.

## Manual en PDF

Las mismas capturas ilustran el manual (`/ayuda/manual`). Los PDF por perfil se generan con
`npx playwright test --config e2e/capturas/playwright.config.ts manual.ts` en
`/tmp/asistencia-qr-e2e/manual/` (ver `docs/guias/pruebas-punta-a-punta.md`); no se versionan.
