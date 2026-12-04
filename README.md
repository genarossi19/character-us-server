# CharacterUs · Backend

Express sirve la API y Socket.IO controla partidas del impostor en tiempo real. Sequelize usa PostgreSQL de Supabase. El frontend está en el repositorio vecino `../character-us-front`.

| Si trabajás en… | Consultá |
| --- | --- |
| Inicio, servicios, estado o persistencia | [Arquitectura](docs/ARCHITECTURE.md) |
| Eventos Socket.IO, ACK o recuperación | [Contrato para el cliente](frontend.md), servido también en `GET /docs/socket` |
| HTTP y autenticación | Swagger en `GET /docs`, `GET /openapi.json` y [rutas](src/api/routes/) |

## Desarrollo local

Copiá [`.env.example`](.env.example) a `.env`.

```sh
npm ci
npm run dev
```

- `npm run dev` carga [`.env.development`](.env.development) y sirve la API y Socket.IO en `http://localhost:3000`. El arranque requiere `DB_CONNECTION_STRING`, `JWT_SECRET`, `ADMIN_EMAIL` y `ADMIN_HASH`. Usá un `COOKIE_SECRET` propio para AdminJS.
- `FRONTEND_ORIGIN` define el origen del frontend para el entorno. `CORS_ORIGIN` agrega orígenes separados por comas para HTTP y Socket.IO. Para probar desde otro dispositivo, agregá el origen LAN del frontend en `.env.development.local`.
- `GOOGLE_CLIENT_ID` es opcional y debe coincidir con el del frontend. Habilitar Google requiere el esquema de usuarios descrito en [Arquitectura](docs/ARCHITECTURE.md#persistencia).
- Para la sesión persistente de Google, aplicar [la migración PostgreSQL](migrations/account_sessions.sql) antes de arrancar esta versión. El runtime sigue usando `DB_CONNECTION_STRING`. La expiración es de 14 días desde el inicio de sesión. Vite usa un proxy para la cookie en desarrollo. El origen del frontend debe estar permitido en CORS.

## Verificación de correo y recuperación de contraseña

1. Aplicá [`migrations/password_recovery.sql`](migrations/password_recovery.sql) y [`migrations/email_verification.sql`](migrations/email_verification.sql) en Supabase antes de desplegar el backend. Las migraciones crean las tablas privadas y garantizan que los correos sean únicos sin distinguir mayúsculas. Si falla el índice por cuentas históricas duplicadas, revisá esas cuentas antes de volver a ejecutar la migración.
2. Habilitá Gmail API en Google Cloud. En Google Auth Platform, configurá el acceso externo y agregá el Gmail remitente como usuario de prueba durante el desarrollo. Creá un cliente OAuth de tipo **Aplicación web** con URI de redirección `https://developers.google.com/oauthplayground`. [Autorización de Gmail](https://developers.google.com/workspace/gmail/api/auth/web-server)
3. En [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/), abrí la configuración y elegí **Use your own OAuth credentials**. Ingresá el ID y el secreto del cliente. Autorizá `https://www.googleapis.com/auth/gmail.send` con el Gmail remitente e intercambiá el código por tokens. Copiá el **refresh token**. Si el cliente está en **Testing**, este token vence a los siete días. Para producción, revisá el estado de publicación del cliente y los requisitos de Google. [Vigencia de tokens](https://developers.google.com/identity/protocols/oauth2#expiration)
4. Configurá `GMAIL_SENDER` con el correo autorizado y guardá `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` y `GMAIL_REFRESH_TOKEN` en `.env.development.local`. Para producción, cargá las mismas variables en **Environment** del backend en Render. El backend usa Gmail API por HTTPS y cada destinatario se toma del formulario.
5. Reiniciá el backend local o desplegá primero el backend y después el frontend en Render. Verificá que `GET /api/auth/signup` devuelva `204` y probá el alta y la recuperación con un buzón al que tengas acceso. Sin las variables de correo, ambos flujos responden `503`.

Para cambiar el remitente de Gmail, autorizá la cuenta nueva y actualizá `GMAIL_SENDER` y `GMAIL_REFRESH_TOKEN`. Para usar Resend con un dominio propio, configurá `OTP_EMAIL_PROVIDER=resend`, `RESEND_API_KEY` y `PASSWORD_RESET_FROM` en el entorno del backend.

Las cuentas locales anteriores a esta migración conservan sus datos. En el próximo inicio de sesión deberán ingresar su contraseña habitual y verificar el correo. La recuperación está disponible para las cuentas locales que ya lo verificaron. Google sigue verificando sus propias cuentas. El contrato HTTP está en [frontend.md](frontend.md#registro-local-y-recuperación-de-contraseña) y en Swagger.

Aplicá [la migración de nombre visible](migrations/profile_display_name.sql) antes de desplegar el backend con edición de perfil.

Para las credenciales de jugador, aplicá [la migración de permisos](migrations/player_credential_permissions.sql) en Supabase antes de desplegar. La API de CharacterUs sigue accediendo a las tablas mediante el rol de `DB_CONNECTION_STRING`. El perfil obtiene su rango y progreso con `GET /api/stats/me`.

## Verificación

| Comando | Alcance |
| --- | --- |
| `npm run build` | Emite JavaScript ESM en `dist/` |
| `npx tsc --noEmit` | Tipos sin generar archivos |
| `npm run test:auth` | Registro, verificación de correo, recuperación y Google con servicios externos simulados |
| `npm run verify:supabase` | Comprueba Supabase y la API en ejecución. `API_BASE_URL` indica el origen, sin `/api`. Solo escribe un usuario temporal si se activa `AUTH_TEST_WRITE=true`. |

Regresiones de Socket.IO con Node 24, sin consultas a PostgreSQL. Algunas pruebas abren puertos locales. Usá las variables de arranque locales o valores de prueba.

```sh
DB_CONNECTION_STRING=postgres://test:test@127.0.0.1:1/test node --test src/sockets/tests/*.test.ts src/sockets/tests/*.test.mjs
```

En PowerShell, asigná antes `$env:DB_CONNECTION_STRING = 'postgres://test:test@127.0.0.1:1/test'` y ejecutá el mismo comando desde `node`.

## Render

- Build `npm ci --include=dev && npm run build`. Inicio con `npm start` desde la raíz del repositorio. Carga [`.env.production`](.env.production) y ejecuta `dist/index.js`.
- Configurá las variables en el servicio y habilitá el origen del frontend. Definí `COOKIE_SECRET` en producción.
- El servidor escucha en `0.0.0.0` usando `PORT`. HTTP y Socket.IO comparten el puerto. Un reinicio termina las partidas activas.
