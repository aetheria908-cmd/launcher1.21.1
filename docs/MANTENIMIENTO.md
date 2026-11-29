# Mantenimiento del repositorio

## Estructura
```
src/main        motor (descargas, Minecraft, Java, auth, packs, lanzamiento)
src/renderer    interfaz
config          valores por defecto (marca, URLs, Client IDs)
manifest        base editable + manifest.json generado (no lo edites a mano)
news            noticias
resources       packs, música, vídeos, imágenes
tools           validar packs, generar manifiesto, icono
.github         CI, manifiesto automático, publicación del instalador
```
## Tareas habituales
- Nueva versión del launcher: subir `version` en `package.json` → Actions → *Publicar launcher*.
- Probar antes de publicar: `npm test` (más de 50 pruebas automáticas).
- Cambiar nombre/marca: `config/launcher.config.json` → `brand` y `package.json` → `productName`.
- Cambiar tema visual: `src/renderer/styles.css` (variables en `:root`).

## Problemas frecuentes
| Síntoma | Causa / solución |
|---|---|
| Microsoft falla con 403 al final | La app de Azure aún no está aprobada por Mojang (docs/AUTENTICACION.md) |
| "No se pudo leer la configuración remota" | Revisa que `manifest/manifest.json` existe y la URL de `config/launcher.config.json` apunta a tu repo/rama |
| Pack "inválido" | `node tools/validate-pack.js pack.zip` indica el motivo |
| Minecraft se cierra | El launcher muestra las últimas líneas del log; Ajustes → Reparar instalación |
| Aviso SmartScreen | Sin certificado de firma; ver INSTALACION |

## Seguridad
Descargas solo por HTTPS desde hosts permitidos (`remote.allowedHosts`), SHA-256 en todo, validación estricta del manifiesto (solo datos, nunca se ejecuta nada remoto), protección ZIP Slip/path traversal, tokens cifrados con DPAPI, argumentos JVM filtrados. Recomendación: activa la protección de la rama `main` para que nadie publique manifiestos sin revisión, y firma el instalador con un certificado de código.

## Prueba en Electron real (sin instalar nada)
El flujo **Actions → "Prueba en Electron real" → Run workflow** arranca el launcher en un Windows de GitHub, comprueba que el preload, el IPC, el aislamiento de la interfaz y el cifrado de sesiones funcionan de verdad, y guarda dos capturas de pantalla reales. También se ejecuta solo cada vez que cambia `src/`, `config/` o `package.json`.

- Resultado: en la ejecución, mira el paso **"Arrancar el launcher y comprobarlo"**: cada comprobación sale como `OK`, `AVISO` (informativa) o `FALLO`.
- Descarga el artefacto **smoke** (al final de la página de la ejecución): `01-aviso-legal.png`, `02-pantalla-principal.png` y `smoke-report.json`.
- No usa tus datos ni la red de tus jugadores: trabaja en carpetas temporales y se queda en la pantalla del aviso legal hasta que la prueba lo acepta.
- En local (con Node y `npm install`): `npx electron . --smoke-test --smoke-out=smoke-out`.
