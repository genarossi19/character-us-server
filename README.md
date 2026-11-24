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

- El arranque requiere `DB_CONNECTION_STRING`, `JWT_SECRET`, `ADMIN_EMAIL` y `ADMIN_HASH`. Usá un `COOKIE_SECRET` propio para AdminJS. El puerto por defecto es `3000`.
- `CORS_ORIGIN` agrega orígenes separados por comas para HTTP y Socket.IO. Para probar desde otro dispositivo, agregá el origen LAN del frontend. El acceso desde localhost y desde el frontend de Render está configurado en [`env.ts`](src/config/env.ts).
- `GOOGLE_CLIENT_ID` es opcional y debe coincidir con el del frontend. Habilitar Google requiere el esquema de usuarios descrito en [Arquitectura](docs/ARCHITECTURE.md#persistencia).
- Para la sesión persistente de Google, aplicar [la migración PostgreSQL](migrations/account_sessions.sql) antes de arrancar esta versión. El runtime sigue usando `DB_CONNECTION_STRING`. La expiración es de 14 días desde el inicio de sesión. Vite usa un proxy para la cookie en desarrollo. El origen del frontend debe estar permitido en CORS.

## Verificación

| Comando | Alcance |
| --- | --- |
| `npm run build` | Emite JavaScript ESM en `dist/` |
| `npx tsc --noEmit` | Tipos sin generar archivos |
| `npm run test:auth` | Autenticación con Google y base simulados |
| `npm run verify:supabase` | Comprueba Supabase y la API en ejecución. `API_BASE_URL` indica el origen, sin `/api`. Solo escribe un usuario temporal si se activa `AUTH_TEST_WRITE=true`. |

Regresiones de Socket.IO con Node 24, sin consultas a PostgreSQL. Algunas pruebas abren puertos locales. Usá las variables de arranque locales o valores de prueba.

```sh
DB_CONNECTION_STRING=postgres://test:test@127.0.0.1:1/test node --test src/sockets/tests/*.test.ts src/sockets/tests/*.test.mjs
```

En PowerShell, asigná antes `$env:DB_CONNECTION_STRING = 'postgres://test:test@127.0.0.1:1/test'` y ejecutá el mismo comando desde `node`.

## Render

- Build `npm ci --include=dev && npm run build`. Inicio con `npm start` desde la raíz del repositorio; ejecuta `dist/index.js` y permite servir el Markdown y los archivos HTML que el runtime lee de la raíz.
- Configurá las variables en el servicio y habilitá el origen del frontend. Definí `COOKIE_SECRET` en producción.
- El servidor escucha en `0.0.0.0` usando `PORT`. HTTP y Socket.IO comparten el puerto. Un reinicio termina las partidas activas.
