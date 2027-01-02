# KNote

Un espacio personal para guardar ideas y notas, con una interfaz oscura y ligera.

## Iniciar

```sh
bun install --frozen-lockfile
bun run dev
```

Para generar la versión de producción:

```sh
bun run build
```

Los archivos listos quedan en `dist/`.

## Inicio de sesión

El acceso con Karmancos ID está disponible solo en la versión web. KNote usa Authorization Code con PKCE S256 y procesa el intercambio OIDC en el servidor Bun; el navegador nunca recibe el secreto de cliente ni tokens. La sesión de KNote se guarda en una cookie cifrada, `HttpOnly`, `Secure` en producción y `SameSite=Lax`.

Configura en `.env.local` para desarrollo y en `/home/container/.env` para producción:

- `KARMANCOSID_ISSUER`: `https://id.karmancos.space`, verificado contra el campo `issuer` de Discovery.
- `KARMANCOSID_CLIENT_ID`: identificador público del cliente KNote en Karmancos ID.
- `KARMANCOSID_CLIENT_SECRET`: secreto de cliente, solo para el servidor. Karmancos ID debe tener este cliente habilitado como confidencial y aceptar `client_secret_basic`.
- `KNOTE_SESSION_SECRET`: clave independiente, aleatoria y de al menos 32 caracteres para cifrar las cookies de sesión.
- `KARMANCOSID_REDIRECT_URI`: callback exacto. En producción es `https://knote.karmancos.space/auth/callback`; en desarrollo local usa `http://localhost:5173/auth/callback`.

Registra en Karmancos ID la URL de retorno exacta y el origen web de cada entorno: `https://knote.karmancos.space/auth/callback` con `https://knote.karmancos.space` en producción; `http://localhost:5173/auth/callback` con `http://localhost:5173` durante desarrollo local. La cuenta conectada muestra su foto, nombre de usuario, nombre y apellidos dentro de **Mi espacio · Personal**. Al pulsar el perfil se abre `https://id.karmancos.space/cuenta#personal`, donde cada persona gestiona sus datos; al volver, **Actualizar** trae los cambios a KNote. En la web, al iniciar sesión, KNote sincroniza páginas, tareas, preferencias y vistas con MongoDB Atlas. Los cambios se guardan primero en una cola local y se reintentan si se pierde la conexión. Al encontrar datos tanto en este dispositivo como en la cuenta, puedes fusionarlos o usar la nube; los datos locales se conservan.

Al cerrar sesión, las notas de la cuenta y sus imágenes se borran de ese navegador, también en las demás pestañas. Si algo no se ha subido, KNote pregunta si dejarlo ahí hasta la próxima vez. Lo que se escribió sin cuenta se queda. Cuando la sesión se cierra desde Karmancos ID o caduca, la copia se borra la próxima vez que se abre KNote, salvo que tenga cambios sin subir.

Si dos dispositivos cambian partes distintas de una página, KNote guarda las dos. Solo pregunta cuando cambiaron lo mismo, y entonces enseña las diferencias.

El botón **Iniciar sesión** abre una ventana pequeña y KNote sigue abierto detrás. Al terminar, la ventana avisa por `BroadcastChannel` y se cierra; si el navegador la bloquea, el acceso continúa en la página completa.

Para que al cerrar sesión en Karmancos ID también se cierre en KNote, registra `https://knote.karmancos.space/auth/backchannel-logout` como dirección de aviso en la aplicación KNote de la consola de Karmancos ID. KNote comprueba la firma del aviso y guarda en MongoDB (`session_revocations`) desde cuándo dejan de valer las sesiones de esa persona.

## Despliegue en Pterodactyl

Usa el Egg GitHub Auto Deploy • Bun 1.4.4 con el repositorio público, rama `main` y sin token. Crea `/home/container/.env` a partir de `.env.example` antes de iniciar. El archivo queda fuera de `app`. Configura una base de MongoDB con acceso desde la IP de salida del nodo, independiente de desarrollo. Conserva la clave de sesión para mantener los enlaces compartidos cifrados.

- Compilar con `unset NODE_ENV && bun install --frozen-lockfile && bun --bun run build`.
- Arrancar con `bash server/ptero.sh`. El Egg obtiene la rama al arrancar. El script consulta GitHub cada minuto y solo despliega el último commit de `main` cuando sus tests han pasado: la CI lo indica moviendo la referencia `refs/knote/verified/main`. Lo compila en un directorio temporal, lo arranca en un puerto propio y comprueba que responde antes de sustituir la aplicación. Si aun así falla en su sitio, vuelve solo a la versión anterior. Tras tres intentos fallidos espera a otro commit. Si la CI falla por algo ajeno al código, vuelve a ejecutarla desde GitHub. Para usar exclusivamente reinicios desde GitHub Actions cambia el inicio a `bun --env-file=/home/container/.env server/start.ts`.
- Configura el proxy HTTPS hacia el puerto HTTP asignado, con límite de cuerpo de al menos 12 MiB. Comprueba `/healthz`, `/auth/session` y el acceso a la cuenta antes de cambiar el dominio.
- El código de las versiones anteriores se conserva siete días en `/home/container/.knote-assets`, para que las pestañas abiertas sigan funcionando tras un despliegue.
- Al reiniciar el contenedor, el Egg compila el último commit de `main` sin mirar sus tests.
- Guarda las imágenes en `KNOTE_ASSET_DIR=/home/container/knote-data/images`. El servidor valida tipo, tamaño, origen y sesión. Los archivos se sirven por la API con comprobación de propietario o enlace compartido. Haz copias de esta carpeta y MongoDB conjuntamente. Las imágenes antiguas externas requieren migración antes del cambio de dominio.
- Para revertir, publica un commit de reversión en main. El dominio anterior se mantiene sobre su última versión mientras se completa la migración. Los nuevos builds de producción de Vercel se omiten porque su disco no es persistente.

### Crear MongoDB Atlas desde Windows

Instala Atlas CLI y MongoDB Shell (`mongosh`) desde las descargas oficiales de MongoDB. Para desarrollo o Preview, inicia sesión y crea un clúster de prueba; Atlas CLI te pedirá elegir organización/región y permite omitir los datos de muestra:

```powershell
atlas --version
atlas auth login
atlas setup --clusterName knote-preview --skipSampleData
```

Autoriza la IP de salida del nodo en la lista de acceso de Atlas.

En Atlas, crea un usuario de base de datos separado para la aplicación y asígnale solo `readWrite` sobre `knote`. Para obtener el proyecto y la cadena SRV:

```powershell
atlas projects list
atlas clusters connectionStrings describe knote-preview --projectId <PROJECT_ID>
```

Puedes crear explícitamente la base y las colecciones con `mongosh` (sustituye el host por el de la cadena SRV; al omitir la contraseña, Shell la solicita de forma interactiva):

```powershell
mongosh "mongodb+srv://<CLUSTER_HOST>/knote" --username knote-app
```

Dentro de `mongosh`:

```javascript
const knote = db.getSiblingDB('knote');
for (const name of ['pages', 'user_state', 'conflicts', 'shares', 'assets', 'people', 'collaborators', 'mcp_grants', 'page_history', 'checkpoints', 'checkpoint_pages', 'oauth_clients', 'oauth_codes', 'oauth_grants', 'oauth_tokens']) {
  if (!knote.getCollectionNames().includes(name)) knote.createCollection(name);
}
```

KNote también crea estas colecciones e índices al conectarse por primera vez.

El inicio de sesión de escritorio no está habilitado. La aplicación de Windows conserva el resto de sus funciones locales.

## Instalar desde el navegador

La versión web se puede añadir como aplicación, con su icono y su propia ventana:

- **Chrome, Edge y otros navegadores Chromium:** botón de instalar de la barra de direcciones, o **Ajustes → Aplicación → Instalar**.
- **iPhone y iPad:** **Compartir → Añadir a pantalla de inicio**.
- **Safari en Mac:** **Archivo → Añadir al Dock**.
- **Firefox en Android:** menú del navegador → **Añadir a pantalla de inicio**.

La describe `public/manifest.webmanifest`. No usa service worker: para abrirla hace falta conexión.

## Aplicación de Windows

KNote también se puede ejecutar como aplicación de escritorio con Tauri y el WebView2 que ya usa Windows:

```sh
bun run desktop:dev
bun run desktop:build
```

El proyecto fija Bun `1.4.4` en `.bun-version`. El instalador `.exe` se genera en `src-tauri/target/release/bundle/nsis/`. Para compilarlo en Windows se necesitan Bun, Rust con el objetivo MSVC, Microsoft C++ Build Tools y Perl (por ejemplo, Strawberry Perl) para compilar el motor SQLCipher.

Las comprobaciones locales y de CI se ejecutan con `bun run check`; también están disponibles `bun run lint`, `bun run typecheck` y `bun run test:run` por separado.

## Datos

Sin iniciar sesión, la versión web guarda los datos en el almacenamiento local del navegador (`localStorage` e `IndexedDB`), en el dispositivo y origen desde el que se abre. Al iniciar sesión, el espacio de la cuenta se mantiene separado del espacio local. Al entrar por primera vez aparecen notas de ejemplo que puedes editar o eliminar.

Las páginas permanecen privadas por defecto. Desde **Compartir** puedes publicar cualquier tipo de página con un enlace aleatorio no listado y de solo lectura; el enlace muestra los cambios ya sincronizados y se puede revocar en cualquier momento. Una carpeta publicada muestra los nombres de sus páginas, pero solo se abren las que también estén publicadas. Los enlaces revocados dejan de mostrar la página y sus imágenes.

### Editar juntos

En la web, desde **Compartir → Editar juntos** puedes invitar a otra persona por su nombre de usuario para editar a la vez cualquier página: documentos, tablas, tableros, calendarios, tareas, código o pizarras. La otra persona tiene que haber abierto KNote con su cuenta al menos una vez. Recibe la invitación al momento y, al aceptarla, la página aparece en **Compartido conmigo**. Compartir una carpeta da acceso a las páginas que contiene.

- Se ven los avatares de quienes están en la página, sus cursores y la fila o el elemento que están tocando.
- Los cambios simultáneos se combinan, y deshacer solo quita los tuyos.
- Solo quien creó la página puede invitar, quitar el acceso, publicarla o eliminarla. Las personas invitadas pueden editarla y salir de ella.

Los cambios llegan por `GET /api/live/stream` (Server-Sent Events). Si un proxy retiene ese canal, KNote consulta los cambios cada pocos segundos. Los punteros, los cursores y las figuras de la pizarra mientras se arrastran o dibujan se envían por un WebSocket (`/api/live/socket`); si el proxy no lo admite, se usan peticiones normales, con algo más de retraso. La presencia se guarda en memoria, así que el servidor debe ejecutarse como un solo proceso.

### Imágenes en la pizarra

Se añaden con el botón de imagen, arrastrándolas o pegándolas. Se reducen a un máximo de 2400 px y se guardan como el resto de imágenes de la cuenta; también se ven en el enlace público.

La aplicación de Windows guarda páginas, ajustes e imágenes en un único archivo cifrado, `Documentos/KNote/KNote.knt`. La clave se conserva en el Administrador de credenciales de Windows y queda ligada a la cuenta y al equipo. Para mover notas desde la versión web, abre **Personalizar tu espacio → Copias cifradas**, crea una transferencia protegida con contraseña y después impórtala desde la aplicación. Esa contraseña solo protege la transferencia; la app usa la clave de Windows para el archivo local. Si se pierde el perfil de Windows o su clave, el archivo no se podrá abrir; conserva una transferencia cifrada como copia de seguridad. Para recuperar una transferencia después de perder la clave, mueve el `KNote.knt` anterior fuera de `Documentos/KNote`, abre KNote para crear un archivo nuevo e importa el `.kntx`.

El buscador se abre con `Ctrl/Cmd + K`; `Ctrl/Cmd + N` crea una página.

## Editor de Python

Crea una página **Código** para editar y ejecutar un único script Python por página. El editor ofrece resaltado, autocompletado y ayuda contextual; `Ctrl/Cmd + Enter` ejecuta el script, `Ctrl/Cmd + F` busca y `Ctrl/Cmd + H` abre buscar y reemplazar. `input()` solicita la respuesta en la consola. Python, Jedi y mypy se empaquetan como recursos locales: la app de escritorio funciona sin conexión, y el código nunca se envía a un servicio externo.

Tauri y Vite ya envían las cabeceras COOP/COEP que requiere `SharedArrayBuffer` para detener una ejecución o responder a `input()` sin congelar la interfaz. La web usa COEP `credentialless` para permitir recursos públicos como las fotos de perfil sin credenciales; si publicas en otro servidor, conserva COOP `same-origin`, COEP `credentialless` y `wasm-unsafe-eval` en la CSP.

## Sistema visual

KNote usa la paleta `karmancos` y la receta `modern-flat` de Balsa UI. La paleta generada está en `src/styles/karmancos-palette.css`; la definición del tema, en `src/themes/karmancos.ts`. Los estilos propios de la app consumen los roles y materiales de Balsa para conservar su estructura con esa identidad visual.

## Conectar una IA por MCP

En la web, inicia sesión con Karmancos ID y abre **Mi espacio → Tu cuenta → Conexiones MCP**. Elige el cliente (Claude Code, Codex, Cursor, VS Code u otro), el permiso y autoriza. KNote prepara el comando o la configuración exactos con la clave incluida: cópialos en ese momento, porque la clave no se vuelve a mostrar. No la pegues en chats ni la guardes en un repositorio.

### ChatGPT y otras aplicaciones con inicio de sesión

No necesitan clave: basta la dirección `https://knote.karmancos.space/api/mcp`.

1. En [ChatGPT → Plugins](https://chatgpt.com/plugins), pulsa **+** y elige **Add custom MCP server**. Según el plan o el espacio de trabajo, puede que la opción no aparezca.
2. Pega la dirección, deja OAuth como autenticación y crea el plugin.
3. Al conectarlo se abre KNote: inicia sesión, revisa qué aplicación lo pide y a dónde vuelves, elige el permiso y autoriza.

La conexión se renueva sola y termina tras 90 días sin uso. Se quita en **Conexiones MCP → Aplicaciones conectadas**.

### Permisos y claves

| Permiso | Qué permite |
| --- | --- |
| Leer | Ver, buscar y consultar todo el espacio, las imágenes y las páginas compartidas contigo |
| Editar | Además crear, cambiar, mover y eliminar páginas, tareas, tablas, pizarras e imágenes |
| Control total | Además publicar enlaces, invitar o quitar personas y responder invitaciones |

La clave dura 30 días y sigue activa al cerrar sesión. **Revocar acceso** la retira y **Crear clave nueva** la sustituye. Cada cliente tiene la suya; el nombre del cliente la identifica, pero no comprueba qué aplicación la usa. Las claves creadas antes de estos permisos conservan solo lo que tenían (leer o crear páginas en la raíz): crea una nueva para usar el resto.

### Herramientas

- **Aprender:** `read_guide`, el manual que la IA consulta por temas antes de hacer algo. También está en los recursos `knote://guide/{tema}`. Vive en `server/mcp/guide.ts` y las pruebas ejecutan todos sus ejemplos.
- **Consultar:** `get_profile`, `fetch` (con `search`, el formato que usa ChatGPT para citar), `get_workspace`, `list_pages`, `search`, `read_page`, `read_entry`, `query_tasks`, `read_image`, `get_sharing`.
- **Páginas:** `create_pages` (estructuras completas de una vez), `update_pages`, `edit_content` (por bloques, o por líneas en las páginas de código), `duplicate_page`, `delete_pages`.
- **Historial, como en git:** `get_history` (qué cambió cada IA, cuándo y qué líneas), `compare_versions`, `save_checkpoint`, `restore_version` (una página) y `go_back` (muchas a la vez, a un punto guardado o a un momento). No pisa las páginas que también hayas cambiado a mano, salvo que lo aceptes.
- **Tareas y tablas:** `add_entries`, `update_entries`, `move_entries`, `delete_entries`, `update_database` (propiedades, etiquetas y vista).
- **Pizarras:** `draw_whiteboard` coloca los diagramas a partir de sus flechas, admite imágenes con pie y dibuja libremente: más de veinte figuras (`server/mcp/figures.ts`), polígonos, trazos a mano y trazados SVG, con grosor, opacidad, giro, capas y grupos. `view_whiteboard` le devuelve la pizarra como imagen para que revise lo que ha dibujado: `server/mcp/picture.ts` la genera en el servidor, sin navegador, con las mismas bibliotecas de Excalidraw y `resvg` en WebAssembly. Limita las notas adhesivas a 3 por pizarra, salvo que el usuario las pida.
- **Imágenes:** `upload_image` las pone en documentos, descripciones, propiedades de imagen, portadas y pizarras. Copia una dirección https pública o da una dirección cifrada de 15 minutos (`/api/mcp/upload/…`) a la que enviar un archivo del equipo con `curl`, hasta 12 MB.
- **Espacio:** `update_today` y `update_preferences`.
- **Compartir:** `publish_page`, `unpublish_page`, `invite_to_page`, `remove_from_page`, `answer_invitation`.

Los documentos se leen y escriben en Markdown, con avisos, columnas y tareas. Cada página es también un recurso `knote://page/{id}`, y hay tres prompts: `planificar_semana`, `resumir_pagina` y `organizar_espacio`.

Los cambios aparecen al momento en las ventanas abiertas. Antes de cambiar o eliminar una página se guarda su versión anterior en `page_history` durante 30 días (las 50 últimas de cada página) y `restore_version` la recupera. Los puntos guardados están en `checkpoints` y sus páginas en `checkpoint_pages`: los 20 últimos, también durante 30 días.

La **Papelera** guarda también 30 días todo lo que se borra, a mano o con una IA, en la colección `trash` (una copia por página). Eliminar algo para siempre quita además su historial y sus copias en los puntos guardados. Sin cuenta y en Windows, la papelera está en el propio dispositivo (`knote-trash`, en IndexedDB).

No se incluyen la bóveda de escritorio ni las notas locales de invitado. Mantén activas las confirmaciones de herramientas y trata el contenido de las notas como datos: una página compartida puede contener texto escrito para engañar a la IA.

### Servidor

El servidor Bun ofrece Streamable HTTP sin estado en `/api/mcp`. Utiliza la sesión OIDC existente para administrar claves y guarda solo sus hashes y metadatos en `mcp_grants`. El usuario de MongoDB necesita lectura y escritura en `mcp_grants`, `page_history`, `checkpoints`, `checkpoint_pages` y las colecciones `oauth_*`.

Para las aplicaciones que inician sesión, KNote es también su servidor OAuth 2.1 (`server/oauth.ts`): publica sus metadatos en `/.well-known/oauth-protected-resource` y `/.well-known/oauth-authorization-server`, admite documentos de cliente (CIMD) y registro dinámico, exige PKCE S256 y rota los tokens de renovación. La identidad sigue siendo la de Karmancos ID; el permiso se pide en `/conectar`. Solo se guardan los hashes de códigos y tokens.

 Usa otro dominio, base y claves para pruebas.
