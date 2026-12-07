# CharacterUs · Backend

Express sirve la API y Socket.IO controla partidas del impostor en tiempo real. Sequelize usa PostgreSQL de Supabase. El frontend está en el repositorio vecino `../character-us-front`.

| Si trabajás en… | Consultá |
| --- | --- |
| Inicio, servicios, estado o persistencia | [Arquitectura](docs/ARCHITECTURE.md) |
| Eventos Socket.IO, ACK o recuperación | [Contrato para el cliente](frontend.md), servido también en `GET /docs/socket` |
| HTTP y autenticación | Swagger en `GET /docs`, `GET /openapi.json` y [rutas](src/api/routes/) |

## Desarrollo local

Creá `.env.development` a partir de [`.env.example`](.env.example), completá las credenciales de desarrollo y usá `FRONTEND_ORIGIN=http://localhost:5173`.

```sh
npm ci
npm run dev
```

- `npm run dev` carga solo `.env.development` y sirve la API y Socket.IO en `http://localhost:3000`. El arranque requiere `DB_CONNECTION_STRING`, `JWT_SECRET`, `ADMIN_EMAIL` y `ADMIN_HASH`. Usá un `COOKIE_SECRET` propio para AdminJS.
- La conexión PostgreSQL exige TLS y verifica el certificado y el nombre del servidor. Si el certificado requiere una CA propia, cargá el PEM en `DB_SSL_CA`. Los parámetros `sslmode` o `ssl` de la URL no reducen la validación. Si usás archivos de certificados, se aceptan `sslrootcert`, `sslcert` y `sslkey`.
- `FRONTEND_ORIGIN` define el origen del frontend para el entorno. `CORS_ORIGIN` agrega orígenes separados por comas para HTTP y Socket.IO. Para probar desde otro dispositivo, agregá el origen LAN del frontend en `.env.development`.
- `GOOGLE_CLIENT_ID` es opcional y debe coincidir con el del frontend. Habilitar Google requiere el esquema de usuarios descrito en [Arquitectura](docs/ARCHITECTURE.md#persistencia).
- Para la sesión persistente de Google, aplicar [la migración PostgreSQL](migrations/account_sessions.sql) antes de arrancar esta versión. El runtime sigue usando `DB_CONNECTION_STRING`. La expiración es de 14 días desde el inicio de sesión. Vite usa un proxy para la cookie en desarrollo. El origen del frontend debe estar permitido en CORS.

## Verificación de correo y recuperación de contraseña

1. Aplicá [`migrations/password_recovery.sql`](migrations/password_recovery.sql) y [`migrations/email_verification.sql`](migrations/email_verification.sql) en Supabase antes de desplegar el backend. Las migraciones crean las tablas privadas y garantizan que los correos sean únicos sin distinguir mayúsculas. Si falla el índice por cuentas históricas duplicadas, revisá esas cuentas antes de volver a ejecutar la migración.
2. Habilitá Gmail API en un proyecto de Google Cloud. En **Google Auth Platform**, completá **Branding**, elegí **External** en **Audience** y agregá `https://www.googleapis.com/auth/gmail.send` en **Data Access**. Durante la prueba agregá `characterus.support@gmail.com` como **Test user**. En **Clients**, creá un cliente OAuth **Aplicación web** dedicado al envío con `https://developers.google.com/oauthplayground` en **Authorized redirect URIs**. [Autorización de Gmail](https://developers.google.com/workspace/gmail/api/auth/web-server)
3. En [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/), activá **Use your own OAuth credentials** en el engranaje y pegá el ID y secreto del nuevo cliente. Ingresá el scope `https://www.googleapis.com/auth/gmail.send`, pulsá **Authorize APIs** e iniciá sesión como `characterus.support@gmail.com`. Pulsá **Exchange authorization code for tokens** y copiá el **Refresh token**. Para producción, publicá la app OAuth como **In production** antes de generar el token que va a usar Render. En **Testing**, el token de Gmail vence a los siete días. [Vigencia de tokens](https://developers.google.com/identity/protocols/oauth2#expiration)
4. Completá estas variables en `.env.development` para uso local y en **Environment** del backend para producción. Las variables del proceso tienen prioridad sobre el archivo del entorno.

   ```dotenv
   OTP_EMAIL_PROVIDER=gmail
   GMAIL_SENDER=characterus.support@gmail.com
   GMAIL_CLIENT_ID=
   GMAIL_CLIENT_SECRET=
   GMAIL_REFRESH_TOKEN=
   ```

5. Reiniciá `npm run dev` en local. En Render, usá **Save and deploy** si el backend desplegado ya incluye Gmail API. El envío sale por HTTPS y las credenciales quedan en el backend. `GET /api/auth/signup` debe devolver `204` cuando están cargadas. Probá el registro y después **Olvidé mi contraseña** con un buzón al que tengas acceso para confirmar la entrega de ambos códigos.

Para cambiar el remitente de Gmail, autorizá la cuenta nueva y actualizá `GMAIL_SENDER` y `GMAIL_REFRESH_TOKEN`. Para usar Resend con un dominio propio, configurá `OTP_EMAIL_PROVIDER=resend`, `RESEND_API_KEY` y `PASSWORD_RESET_FROM` en el entorno del backend.

Si Gmail devuelve `invalid_grant`, volvé a autorizar la cuenta de soporte con el mismo cliente OAuth, reemplazá `GMAIL_REFRESH_TOKEN` y reiniciá el backend.

Las cuentas locales anteriores a esta migración conservan sus datos. En el próximo inicio de sesión deberán ingresar su contraseña habitual y verificar el correo. La recuperación está disponible para las cuentas locales que ya lo verificaron. Google sigue verificando sus propias cuentas. El contrato HTTP está en [frontend.md](frontend.md#registro-local-y-recuperación-de-contraseña) y en Swagger.

Aplicá [la migración de nombre visible](migrations/profile_display_name.sql) antes de desplegar el backend con edición de perfil.

Para las credenciales de jugador, aplicá [la migración de permisos](migrations/player_credential_permissions.sql) en Supabase antes de desplegar. La API de CharacterUs sigue accediendo a las tablas mediante el rol de `DB_CONNECTION_STRING`. El perfil obtiene su rango y progreso con `GET /api/stats/me`.

## Verificación

| Comando | Alcance |
| --- | --- |
| `npm run build` | Emite JavaScript ESM en `dist/` |
| `npx tsc --noEmit` | Tipos sin generar archivos |
| `npm run test:auth` | Registro, verificación de correo, recuperación y Google con servicios externos simulados |
| `node --test src/db/tests/postgresTls.test.ts` | Verifica que Sequelize mantenga la validación TLS con distintos formatos de conexión |
| `npm run verify:supabase` | Comprueba Supabase y la API en ejecución. `API_BASE_URL` indica el origen, sin `/api`. Solo escribe un usuario temporal si se activa `AUTH_TEST_WRITE=true`. |

Regresiones de Socket.IO con Node 24, sin consultas a PostgreSQL. Algunas pruebas abren puertos locales. Usá las variables de arranque locales o valores de prueba.

```sh
DB_CONNECTION_STRING=postgres://test:test@127.0.0.1:1/test node --test src/sockets/tests/*.test.ts src/sockets/tests/*.test.mjs
```

En PowerShell, asigná antes `$env:DB_CONNECTION_STRING = 'postgres://test:test@127.0.0.1:1/test'` y ejecutá el mismo comando desde `node`.

## Versiones

En `developer` con el árbol limpio, ejecutá `npm version patch`, `npm version minor` o `npm version major`. npm actualiza ambos archivos de paquete y crea el commit `release: vX.Y.Z` y el tag `vX.Y.Z`. OpenAPI toma la versión de `package.json`.

Usá el mismo incremento en ambos repositorios, verificá los builds y publicá `developer` y el tag. Promové a `main` cuando corresponda desplegar.

## Render

- Build `npm ci --include=dev && npm run build`. `npm start` ejecuta `dist/index.js` en modo producción y carga solo `.env` si existe. [`.env.example`](.env.example) es el único archivo de variables versionado.
- En **Environment** del backend, completá las variables de `.env.example` con las credenciales de producción. El inicio exige `FRONTEND_ORIGIN` con el origen de Render y `COOKIE_SECRET`. Usá el mismo cliente de login de Google que en el frontend y las credenciales de Gmail API para los correos.
- Antes de promover v1.0.1, verificá una conexión TLS con la URL PostgreSQL del ambiente de despliegue. Si Node no confía en la cadena por defecto, configurá `DB_SSL_CA` con el certificado CA publicado por el proveedor en formato PEM. [Certificado de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)
- El servidor escucha en `0.0.0.0` usando `PORT`. HTTP y Socket.IO comparten el puerto. Un reinicio termina las partidas activas.

En v1.0.1 se actualizó Express para incorporar la versión corregida de `proxy-addr`. El cambio no requiere migraciones de base de datos.
