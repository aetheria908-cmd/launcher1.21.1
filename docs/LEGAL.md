# Aviso legal y permisos (guía del administrador)

> **Importante:** esto es una base técnica, **no asesoría legal**. Pide a un abogado que revise el texto antes de repartir el launcher, sobre todo en tu país.

## Qué ven los jugadores
1. **Primer arranque:** una pantalla bloqueante con el resumen, el texto completo desplegable y tres casillas:
   - *(obligatoria)* aceptar términos y privacidad;
   - *(obligatoria)* tener la edad mínima o permiso de madre/padre/tutor;
   - *(opcional)* permitir mostrar su avatar de Minecraft (consulta a mc-heads.net con su UUID).
2. **Hasta que aceptan no hay ninguna conexión** (ni noticias, ni actualizaciones, ni descargas, ni estado del servidor). Si pulsan «No acepto», el launcher se cierra.
3. **Ajustes → Privacidad y legal:** pueden cambiar el avatar, releer el aviso, **borrar sus datos** (sesiones, ajustes, caché y registros; no sus mundos) o **revocar** su aceptación.

## Cómo editar el texto
- Edita `config/legal.json` (resumen y secciones). `{entity}`, `{discord}` y `{version}` se sustituyen solos.
- **Sube `version`** (por ejemplo `2027-01-15`) cuando cambies algo importante: todos los jugadores tendrán que aceptar de nuevo.
- Ejecuta `node tools/build-legal.js` para regenerar `docs/legal/TERMINOS_Y_PRIVACIDAD.md` (puedes publicarlo en tu web). Las pruebas fallan si no está al día.
- Publica una versión nueva del launcher (Actions → Publicar launcher): el texto va dentro del programa.

## Lo que el aviso afirma (y las pruebas vigilan)
- El launcher **no tiene telemetría** y no envía datos a los administradores.
- Se conecta solo a: GitHub, Mojang/Microsoft/Xbox, Discord (si se usa), optifine.net, mc-heads.net (con permiso) y tu servidor.
- Si algún día añades una conexión a otro dominio o cualquier analítica, **la prueba `aviso legal: lo que declara coincide con el código` fallará** hasta que actualices el texto.

## Cosas que debes revisar tú (o tu abogado)
- **Datos personales:** según dónde vivan tus jugadores pueden aplicar leyes distintas (por ejemplo, en México la LFPDPPP exige un *aviso de privacidad*; en la UE, el RGPD; en EE. UU., COPPA para menores de 13). Aunque el launcher no envía datos a tu servidor, tú gestionas el Discord, el servidor de juego y la web, y ahí sí puedes tratar datos.
- **Menores:** el texto pide edad mínima o permiso de tutor; comprueba los requisitos de tu país y de Mojang/Microsoft y Discord.
- **Contenido de los Texture Packs:** asegúrate de tener derechos (o licencia) sobre todo lo que distribuyes, incluidas fuentes, sonidos y modelos.
- **Dinero (rangos, tienda):** Mojang tiene normas sobre monetización de servidores; revísalas si cobras.
- **Marca:** el launcher no usa el nombre «Minecraft» como marca propia ni logos de Mojang. Mantén eso.
- **Perfil sin cuenta premium:** el aviso lo describe como modo local que no otorga licencia. Úsalo solo si tu servidor lo permite y decides asumir ese riesgo.
- **Firma del instalador:** sin certificado de firma de código, Windows SmartScreen avisará de «editor desconocido».
- **Contacto:** el aviso remite a tu Discord. Considera añadir un correo en `config/legal.json`.
