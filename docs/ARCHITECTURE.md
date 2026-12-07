# Arquitectura del backend

| Área | Código |
| --- | --- |
| Express, HTTP, Socket.IO y Swagger | [`src/index.ts`](../src/index.ts) |
| Rutas, controladores, servicios y middleware HTTP | [`src/api/`](../src/api/) |
| Registro y validación de acciones Socket.IO | [`src/sockets/index.ts`](../src/sockets/index.ts) y [handlers](../src/sockets/handlers/) |
| Salas, juego y reconexión | [`src/sockets/services/`](../src/sockets/services/), servicios `room`, `game` y `session` |
| Reglas puras y tiempos | [`src/game/`](../src/game/) y [`src/config/game.ts`](../src/config/game.ts) |
| Modelos y conexión PostgreSQL | [`src/db/`](../src/db/) |
| AdminJS | [`src/admin/`](../src/admin/), servido en `/admin` |

`RoomState` vive en memoria del proceso e incluye jugadores, personaje, roles, turnos, votos, chat y timers. Una partida activa requiere el mismo proceso incluso durante la reconexión. El [contrato del cliente](../frontend.md) describe las fases y la proyección pública y privada.

El flujo toma la identidad del transporte vinculado. `session.service.ts` guarda el hash del token de recuperación y arma un snapshot para un solo jugador. El juego usa el mismo ID estable durante toda la sala. Al reconstruir la conexión, actualiza el transporte y deja inválido el anterior.

## Persistencia

| Tabla | Contenido |
| --- | --- |
| `users` | Cuenta, `password_hash` bcrypt, fecha de verificación del correo local, identidad Google y estadísticas |
| `characterus_internal.email_verifications` | Registro pendiente o verificación de una cuenta local existente. Guarda los hashes y los límites de envío e intentos. |
| `characterus_internal.password_recovery` | Hash del código temporal, hash del token de un solo uso y límites de envío e intentos para cuentas locales |
| `category`, `character` | Catálogo. `character.category_id` vincula la categoría y `character.image` es `TEXT`, publicado como `imageUrl`. |
| `game_history`, `game_players` | Resultado final y participantes. `winner` admite `innocent` o `impostor`; el invitado puede tener `user_id` nulo. |

Para Google, `users.google_sub` es único, `password_hash` admite nulo y `username` es un nombre visible que puede repetirse. El avatar pertenece a la sala. El servidor arranca con el esquema existente y los cambios de esquema se aplican mediante los archivos SQL de `migrations/`.

El alta local escribe en `users` al verificar el código. Para una cuenta local existente, la verificación actualiza `email_verified_at` conservando el ID y las estadísticas. Las rutas privadas y las altas como jugador autenticado comprueban el estado actual de la cuenta. Solo las cuentas locales verificadas pueden recuperar su contraseña.

La conexión PostgreSQL verifica el certificado y el nombre del servidor por TLS. Node usa su almacén de confianza por defecto. `DB_SSL_CA` permite suministrar un PEM cuando la conexión lo requiere.

## Pendientes técnicos

- Versionar la gestión del esquema.
- La configuración de AdminJS tiene un valor de desarrollo para `COOKIE_SECRET`. Producción debe usar un secreto propio.
- `/test` y `/player` sirven clientes HTML heredados. Para verificar el contrato actual, usar la suite de sockets y el frontend V2.
