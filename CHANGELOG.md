# Novedades

## 1.3.0
- **Comprobación de espacio en disco** antes de descargar, con un mensaje claro (antes fallaba a mitad).
- **Aviso del administrador** editable desde GitHub (`announcement` en el manifiesto), con caducidad automática y botón para cerrarlo.
- **La ventana recuerda su tamaño y posición**, y no se abre fuera de pantalla si cambias de monitor.
- **Accesibilidad:** tamaño de la interfaz (Ctrl + / Ctrl - / Ctrl 0), respeto a «reducir animaciones» de Windows.
- **Ventana de Novedades** una vez tras cada actualización del launcher.
- En el estado del servidor, al pasar el ratón por «Jugadores» se ven los nombres conectados.
- Barra lateral rediseñada: el botón JUGAR, la cuenta y el estado de los packs siempre se ven completos, incluso en ventanas pequeñas.
- Los errores inesperados del propio launcher quedan en el registro; Dependabot propone actualizaciones de dependencias.

## 1.2.0
- **Aviso legal y permisos** en el primer arranque (bloqueante): qué hace el launcher, qué datos trata y con quién se conecta; casillas de aceptación y de edad/tutor, y permiso opcional para el avatar (mc-heads.net).
- **Ninguna conexión antes de aceptar** (ni noticias, ni actualizaciones, ni descargas, ni estado del servidor), también en el proceso principal.
- **Ajustes → Privacidad y legal**: cambiar el permiso del avatar, leer el aviso, **borrar mis datos** y **revocar mi aceptación**.
- El texto vive en `config/legal.json`; al cambiar su versión se vuelve a pedir la aceptación. Hay pruebas que impiden que el aviso diga algo distinto de lo que hace el código.

## 1.1.0
- **Asistente de bienvenida** en el primer arranque (cuenta Microsoft o nombre, Discord opcional, qué se va a descargar).
- **Progreso por etapas** (Minecraft → Java → OptiFine → Texture Packs → Iniciar) con velocidad y tiempo restante.
- **Galería de capturas** dentro del launcher (miniaturas, vista grande, mostrar en carpeta).
- **Tiempo de juego** y sesiones; **estado de los Texture Packs** en el panel y resultado de la **última sesión** (¿cargó Minecraft los packs?).
- **Diálogo de errores inteligente**: explica la causa probable (memoria, Java, archivos dañados, gráficos) y ofrece Reparar / Copiar informe.
- **Atajos**: Enter (jugar), Esc (cerrar), F5 (actualizar), Ctrl+, (ajustes), F12 (herramientas de desarrollo).
- **Funciona sin internet** con lo ya instalado (probado automáticamente).
- Aviso al descargar/actualizar Texture Packs.

## 1.0.4
- OptiFine se descarga e instala solo (descarga oficial + instalación sin ventanas, con plan B).
- Verificación posterior: lee el registro de Minecraft y avisa si los packs se cargaron o por qué no.
- Revisión profunda de packs (`tools/verify-pack.js`).

## 1.0.3
- Diagnóstico (Ajustes → General), aviso de packs omitidos por OptiFine, diálogo "Falta configurar" para Discord/Microsoft.

## 1.0.2
- Packs privados cifrados (AES-256-GCM), reglas de OptiFine por pack, prioridades.
