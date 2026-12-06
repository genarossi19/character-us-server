# Contrato del cliente

HTTP y Socket.IO comparten el origen del backend, con WebSocket como único transporte de Socket.IO. En local, usá `http://localhost:3000` para el socket y `http://localhost:3000/api` para la API. Los orígenes permitidos se configuran con `CORS_ORIGIN`.

- HTTP se documenta en `GET /docs` y `GET /openapi.json`. Login, verificación del correo y Google devuelven `{ user, token, tokenType: "Bearer", expiresIn }` al iniciar sesión. Google recibe `{ credential }` en `POST /api/auth/google`. `GET /api/auth/me` valida el JWT y comprueba el estado actual de la cuenta. `PATCH /api/auth/me` requiere el JWT de la cuenta y recibe `{ name }` (de 1 a 60 caracteres tras recortar espacios). Devuelve `{ name }` y actualiza el nombre visible que se incluye en el perfil. Las escrituras del catálogo requieren el JWT de un administrador.
- Google establece una cookie HttpOnly de 14 días para el origen autorizado. `POST /api/auth/refresh` devuelve un JWT de acceso nuevo y `POST /api/auth/logout` revoca esa sesión. Enviar JSON y credenciales del navegador. La cookie nunca se usa en Socket.IO.
- Socket.IO se documenta aquí y en `GET /docs/socket`. Tipos en [`src/types/socket.ts`](src/types/socket.ts) y [`src/types/Game.ts`](src/types/Game.ts). Verificá validación y códigos de error en [handlers](src/sockets/handlers/).
- `GET /api/rooms/public` requiere el JWT de CharacterUs y devuelve `{ rooms }` con salas en línea, en espera y con lugar, incluyendo ocupación y límite de rondas. Las tarjetas toman una imagen del catálogo de `GET /api/character/category/:categoryId`. Esa imagen es independiente del personaje asignado en la partida.
- `GET /api/stats/me` requiere el JWT de la cuenta y devuelve `{ user, credential }` con las estadísticas guardadas por el juego. `credential` contiene `rank` y `next`. Si hay otro logro, `next` indica `{ rank, metric, current, goal }`. Al alcanzar Leyenda, `next` es `null`. El cliente usa estos datos para representar la tarjeta y su progreso.
- `GET /api/stats/user/:id/profile` es público. Usá el `userId` del jugador en el snapshot para obtener su nombre público, estadísticas acumuladas y credencial en `{ user, credential }`. La ruta usa el ID de cuenta, devuelve `400` para un UUID inválido y `404` si la cuenta no existe. Los invitados tienen `userId: null`. El perfil puede abrirse en la sala sin emitir acciones de juego.

## Registro local y recuperación de contraseña

Usá el cliente HTTP público con la base `VITE_API_URL` terminada en `/api`. Enviá los siguientes cuerpos como JSON.

Antes de `POST /auth/signup`, consultá `GET /auth/signup`. Solo enviá los datos del registro si devuelve `204`. Un `404` indica que ese servidor aún usa el registro anterior y un `503` indica que falta configurar el proveedor de correo.

| POST relativo a `/api` | Cuerpo | Éxito |
| --- | --- | --- |
| `/auth/signup` | `{ username, email, password, confirmPassword }` | `202` con `{ code: "EMAIL_VERIFICATION_REQUIRED", message, verificationToken, retryAfterSeconds: 600 }`. Abrí el formulario del código. |
| `/auth/login` | `{ email, password }` | `200` con la sesión habitual. Para una contraseña correcta de una cuenta local pendiente, responde `403 EMAIL_VERIFICATION_REQUIRED` con el mismo cuerpo que el registro y hay que abrir el formulario del código. |
| `/auth/verify-email` | `{ verificationToken, otp }` | `200` con `{ user, token, tokenType: "Bearer", expiresIn }`. Guardá la sesión y habilitá la navegación de jugador logueado. |
| `/auth/resend-email-verification` | `{ verificationToken }` | `202` con `{ message, retryAfterSeconds: 600 }`. Conservá el mismo `verificationToken` y pedí el código más reciente. |
| `/auth/forgot-password` | `{ email }` | `202` con `{ message, retryAfterSeconds: 60 }`. Mostrá el mensaje genérico y habilitá el campo para el código. |
| `/auth/verify-reset-otp` | `{ email, otp }` | `200` con `{ resetToken, expiresIn: 600 }`. Habilitá el formulario de contraseña nueva y conservá el token en memoria. |
| `/auth/reset-password` | `{ resetToken, password, confirmPassword }` | `204` sin cuerpo. Limpiá el estado de recuperación y volvé al inicio de sesión. |

El nombre de usuario admite 3–30 letras ASCII, números o guiones bajos después de recortar los extremos. El correo válido admite hasta 254 caracteres, se recorta y pasa a minúsculas. La contraseña requiere al menos 8 caracteres y hasta 72 bytes UTF-8, que podés contar con `new TextEncoder().encode(password).length`. Conservá sus espacios, excluí caracteres de control ASCII y compará la confirmación exactamente.

Guardá `verificationToken` en memoria. Es la autorización provisional del registro o login pendiente y vence en una hora. Guardá el access token y marcá `isLoggedIn` solo cuando recibas una respuesta de sesión. Si una API privada devuelve `403 EMAIL_VERIFICATION_REQUIRED` sin `verificationToken`, pedí volver al login para empezar la verificación.

El OTP se envía como un string de seis dígitos y puede empezar con cero. Vence a los 10 minutos o al agotar cinco intentos. Esperá `retryAfterSeconds` para reenviar. La verificación admite hasta cinco envíos por correo en una hora. Si recibís `429 VERIFICATION_RATE_LIMITED`, respetá la pausa indicada. Con `400 INVALID_VERIFICATION_TOKEN`, volvé al registro o al login según el origen del flujo.

El registro y el reenvío confirman la solicitud cuando el proveedor acepta el mensaje. La cuenta local se crea al validar el OTP. Si falla el envío, se revierte el intento y se puede volver a solicitar. La recuperación envía códigos únicamente a cuentas locales con correo verificado. La solicitud de recuperación devuelve el mismo `202` para correos válidos durante la operación normal. El token de recuperación es de un solo uso y vence a los 10 minutos.

Mostrá los errores de campo de `400` y `409` desde `errors[campo]`. Si recibís `400 INVALID_OTP`, permití corregir el código o pedir otro. Para `400 INVALID_RESET_TOKEN`, reiniciá la recuperación. Tratá `503` como indisponibilidad temporal. Al finalizar, usá `POST /api/auth/login` con la contraseña nueva. El botón y la sesión de Google siguen su flujo habitual.

## Acciones Socket.IO

ACK exitoso `{ success: true, data? }` o error `{ success: false, code, message }`. Sin callback, los rechazos pueden llegar por `actionError` con el nombre de la acción en `event`.

| Acción | Payload | Efecto o datos del ACK |
| --- | --- | --- |
| `createRoom` | `{ username, token, settings, avatarUrl? }` | Devuelve `{ room, session }`. Usuario del JWT y nombre coincidente. Una sala pública con `playMode: "in_person"` devuelve `INVALID_SETTINGS`. Si falta un avatar válido, se asigna uno al azar. |
| `joinRoom` | `{ username, token?, password? }` con `{ code, listedRoomId? }` o `{ inviteRoomId }` | Devuelve `{ room, session }`. El listado requiere `code`, `listedRoomId` y JWT. Una sala que ya no figura devuelve `ROOM_UNAVAILABLE`. El UUID de invitación y el código manual permiten invitados y respetan la contraseña de la sala. |
| `resumeRoom` | `{ roomId, resumeToken }` | Vincula el transporte y devuelve un snapshot privado. |
| `getGameState` | `{ roomId }` | Devuelve snapshot al transporte vinculado. |
| `lobbyReady` | `{ roomId }` | Confirma preparación en espera mediante `roomUpdated`. Repetir es idempotente. |
| `startGame` | `{ roomId }` | Devuelve `{ room }`. Solo el anfitrión, con al menos `max(3, 2 * impostorCount + 1)` jugadores y todos conectados y listos. La capacidad configurada al crear debe admitir ese mínimo. |
| `leaveRoom` / `kickPlayer` | `{ roomId }` / `{ roomId, targetId }` | Salida propia o expulsión por el anfitrión. |
| `changeAvatar` | `{ avatarId }` | Avatar del catálogo disponible, solo en espera. |
| `renewRoomInactivity` | `{ roomId }` | Devuelve `{ expiresAt }` al anfitrión. Solo en espera. |
| `submitWord` | `{ roomId, word }` | Turno propio en línea. Una palabra de hasta 20 caracteres. |
| `completeTurn` | `{ roomId, round, turnIndex }` | Turno propio presencial. Índice desde cero. Una confirmación aceptada se puede reintentar durante el mismo ciclo de palabras sin avanzar otra vez. |
| `debateReady` | `{ roomId }` | Marca preparación para adelantar del debate a votación. |
| `votePlayer` | `{ roomId, targetId }` | Un voto por jugador vivo. |
| `sendChatMessage` | `{ roomId, message }` | Debate y votación en línea. Los mensajes de fantasmas se entregan solo a eliminados. |
| `typingActivity` | `{ roomId, round, phase, active, turnIndex? }` | En línea, durante debate o votación, o durante `word` para el jugador en turno (`turnIndex` obligatorio). Enviar al editar, y `active: false` al enviar, vaciar o dejar el campo. |

Usá el UUID `room.id` en acciones y enlaces de invitación. El código numérico de seis dígitos se ingresa manualmente en el cliente. `PlayerPublic.socketId` conserva el ID estable aunque cambie el `socket.id` del transporte. El handshake se abre sin JWT. El token va en las acciones de cuenta y el token de recuperación solo en `resumeRoom`. No publicar credenciales en URLs, QR, logs ni DTOs públicos.

## Eventos y fases

`playerTyping` añade `playerId` y `ttlMs` a la actividad validada. Se envía a los demás jugadores de la sala, con la misma visibilidad del chat de fantasmas. La actividad vence a los 2,5 s y no viaja en snapshots. El cliente descarta señales de otra sala, ronda, fase o turno.

- **Espera.** `roomUpdated` trae la sala completa, incluida la preparación. La preparación se limpia al entrar, desconectarse en espera y volver al lobby tras una partida. `playerJoined`, `playerLeft`, `playerKicked` y `roomClosed` anuncian cambios de membresía o cierre. En espera, `roomInactivityWarning` avisa a los 35 min, `roomClosed` cierra a los 40 min y `roomInactivityRenewed` anuncia una renovación.
- **Personaje.** `gameStarted` entrega la sala, `characterAssigned` se emite a cada jugador y `phaseChanged` marca el flujo `character → word → debate → voting → results`. El personaje es `null` para impostores. `impostorIds` en la asignación es privado y depende de las reglas de la sala.
- **Turnos.** `turnChanged` incluye jugador, índice, total, ronda y `turnExpiresAt` como timestamp del servidor. En línea, `wordHintRevealed` publica cada pista y `allWordsSubmitted` cierra la fase. En presencial, `turnCompleted` entrega `{ playerId, username, round, turnIndex, skipped }` y luego llega `turnChanged` o `phaseChanged`. El plazo es de 60 s. Un vencimiento completa el turno como omitido. El ACK confirma la acción y el evento de turno o fase determina el avance.
- **Debate y votos.** Las fases duran 40 s cada una. `debateReadyUpdate` informa quién está listo. `chatMessage` entrega la conversación permitida. `voteUpdate` indica quién votó y, con `visibleVotes`, su objetivo. Con votos ocultos, el mapa público queda vacío y el objetivo se omite en eventos y resultados. El snapshot sí devuelve el voto propio.
- **Resultados.** `playerEliminated` y `roundResults` informan la resolución. Al eliminar a un impostor, `roundResults.remainingImpostors` indica cuántos siguen vivos, sin revelar sus identidades. El mismo resultado llega en el snapshot y en el historial de `gameEnded`. Si no hay ganador y quedan rondas, después de 5 s empieza otra ronda con el mismo personaje, roles y eliminados. Tras la última votación, si las reglas normales todavía no dieron un ganador, los impostores ganan y `gameEnded` incluye `reason: "round_limit"`. `gameEnded` revela `impostorIds` y los resultados, seguido de `roomUpdated` con el lobby restablecido. Los ganadores válidos son `innocent` e `impostor`.

`settings.mode` admite `classic` y `anonymous`. En Clásico los impostores se conocen entre sí y los objetivos de los votos son visibles. En Anónimo ambos se mantienen ocultos durante la partida.

`settings.playMode` es independiente de `settings.mode`. `online` es el valor por defecto. Las salas `in_person` siempre se crean privadas y se accede con invitación. Las palabras y el debate son orales. El servidor devuelve `INVALID_MODE` para palabras escritas y mensajes de chat del lobby o la partida.

`settings.maxRounds` acepta `3`, `5`, `10` o `null`. Si se omite, la partida queda sin límite. Se conserva en `room.settings` al crear, unirse, iniciar y recuperar una sala. `totalRounds` sigue por compatibilidad con clientes anteriores y no define el límite.

Si no quedan impostores vivos, ganan los inocentes. Si los impostores vivos superan a los inocentes, incluso si solo quedan impostores, ganan los impostores. También ganan en paridad si se conocen o si queda un jugador por bando, porque sus votos se empatarían. Con dos o más impostores anónimos, la paridad permite seguir jugando. Se evalúa al cerrar una votación y tras una baja definitiva durante la partida. Un empate de votos no elimina a nadie.

## Recuperación y privacidad

`createRoom` y `joinRoom` devuelven `session: { roomId, playerId, resumeToken }`. Guardá esa credencial por pestaña, separada del JWT. `reconnectTimeout` informa la gracia de 60 s al desconectarse. `resumeRoom` entrega el snapshot en el ACK antes de publicar `roomUpdated` y conserva los plazos en curso. Un reinicio del servidor invalida la recuperación.

El snapshot incluye sala, jugador, hora del servidor, fase y turno con sus plazos, pistas, asignación privada, voto propio, votantes, preparación, chat permitido y resultados. En presencial, `completedTurns` trae las confirmaciones del ciclo y `hasSubmittedWord` refleja la confirmación propia. Pistas y chat quedan vacíos. La forma exacta se define en [`getGameSnapshot`](src/sockets/services/session.service.ts).

`RoomPublic` y `PlayerPublic` excluyen credenciales, personaje y roles. Aplicá las mismas reglas de privacidad en emisiones y snapshots. Las asignaciones privadas se entregan por jugador, y la revelación final pertenece a `gameEnded`.
### Chat del lobby
En una sala en línea en espera, un miembro conectado puede emitir `sendLobbyMessage({ roomId, message }, ack)` con 1–300 caracteres tras recortar espacios. Sus compañeros reciben `roomUpdated`. El snapshot de la sala en línea en espera incluye `lobbyMessages` con las últimas 50 entradas en orden (`id`, `kind: "chat" | "system"`, `username`, `text`). Los avisos de ingreso, salida, expulsión y confirmación de listo los genera el servidor. El historial se reinicia al volver al lobby tras una partida.
