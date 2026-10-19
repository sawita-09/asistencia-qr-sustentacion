# Imágenes públicas del frontend

Todo lo que está en esta carpeta es **público**: cualquier persona que abra el sistema
puede descargarlo.

| Archivo                   | Uso                                                                                        | Dónde se referencia                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `logo-alfonso-ugarte.png` | Escudo institucional                                                                       | `src/components/Escudo.tsx`                                          |
| `fondo-acceso.jpg`        | Fotografía de fondo de las pantallas de acceso (ingresar, recuperar, activar, restablecer) | Constante `FONDO_ACCESO` en `src/features/acceso/PantallaAcceso.tsx` |

## Cambiar la foto de fondo

1. Guarda la foto en esta carpeta con el nombre exacto **`fondo-acceso.jpg`**.
   - Para usar otro nombre o formato (por ejemplo `.webp`), cambia la constante
     `FONDO_ACCESO` en `src/features/acceso/PantallaAcceso.tsx`.
2. Tamaño recomendado: unos **1920 × 1080 px**, en JPG o WebP, **de menos de 400 KB**
   (carga rápido con el wifi del colegio).
3. Si el archivo no existe, se ve el color institucional de respaldo: no falla nada.

## Antes de usar una foto con personas

La foto se mostrará a cualquier visitante de la página de ingreso. Si aparecen
**estudiantes reconocibles (menores de edad)**, se necesita la autorización de la
institución (Ley N.º 29733). Alternativas sin ese problema: la fachada o el patio sin
rostros reconocibles, o una foto con desenfoque.
