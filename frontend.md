# Contrato del cliente

HTTP y Socket.IO comparten el origen del backend, con WebSocket como único transporte de Socket.IO. En local, usá `http://localhost:3000` para el socket y `http://localhost:3000/api` para la API. Los orígenes permitidos se configuran con `CORS_ORIGIN`.

- HTTP se documenta en `GET /docs` y `GET /openapi.json`. Login, registro y Google devuelven `{ user, token, tokenType: "Bearer", expiresIn }`. Google recibe `{ credential }` en `POST /api/auth/google`. `GET /api/auth/me` valida el JWT de CharacterUs. Las escrituras del catálogo requieren el JWT de un administrador.
- Google establece una cookie HttpOnly de 14 días para el origen autorizado. `POST /api/auth/refresh` devuelve un JWT de acceso nuevo y `POST /api/auth/logout` revoca esa sesión. Enviar JSON y credenciales del navegador. La cookie nunca se usa en Socket.IO.
- Socket.IO se documenta aquí y en `GET /docs/socket`. Tipos en [`src/types/socket.ts`](src/types/socket.ts) y [`src/types/Game.ts`](src/types/Game.ts). Verificá validación y códigos de error en [handlers](src/sockets/handlers/).
- `GET /api/rooms/public` requiere el JWT de CharacterUs y devuelve `{ rooms }` con salas públicas en línea, en espera y con lugar. El listado usa el estado en memoria del juego; el esquema está en OpenAPI.

## Acciones Socket.IO

ACK exitoso `{ success: true, data? }` o error `{ success: false, code, message }`. Sin callback, los rechazos pueden llegar por `actionError` con el nombre de la acción en `event`.

| Acción | Payload | Efecto o datos del ACK |
| --- | --- | --- |
| `createRoom` | `{ username, token, settings }` | Devuelve `{ room, session }`. Usuario del JWT y nombre coincidente. |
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
- **Resultados.** `playerEliminated` y `roundResults` informan la resolución. Si no hay ganador y quedan rondas, después de 5 s empieza otra ronda con el mismo personaje, roles y eliminados. Tras la última votación, si las reglas normales todavía no dieron un ganador, los impostores ganan y `gameEnded` incluye `reason: "round_limit"`. `gameEnded` revela `impostorIds` y los resultados, seguido de `roomUpdated` con el lobby restablecido. Los ganadores válidos son `innocent` e `impostor`.

`settings.mode` admite `classic` y `anonymous`. En Clásico los impostores se conocen entre sí y los objetivos de los votos son visibles. En Anónimo ambos se mantienen ocultos durante la partida.

`settings.playMode` es independiente de `settings.mode`. `online` es el valor por defecto. Las salas `in_person` siempre se crean privadas y se accede con invitación. Las palabras y el debate son orales. El servidor devuelve `INVALID_MODE` para palabras escritas y mensajes de chat del lobby o la partida.

`settings.maxRounds` acepta `3`, `5`, `10` o `null`. Si se omite, la partida queda sin límite. Se conserva en `room.settings` al crear, unirse, iniciar y recuperar una sala. `totalRounds` sigue por compatibilidad con clientes anteriores y no define el límite.

Si no quedan impostores vivos, ganan los inocentes. Si los impostores vivos igualan o superan a los inocentes vivos, ganan los impostores. Se evalúa al cerrar una votación y tras una baja definitiva durante la partida. Un empate de votos con mayoría inocente no elimina a nadie.

## Recuperación y privacidad

`createRoom` y `joinRoom` devuelven `session: { roomId, playerId, resumeToken }`. Guardá esa credencial por pestaña, separada del JWT. `reconnectTimeout` informa la gracia de 60 s al desconectarse. `resumeRoom` entrega el snapshot en el ACK antes de publicar `roomUpdated` y conserva los plazos en curso. Un reinicio del servidor invalida la recuperación.

El snapshot incluye sala, jugador, hora del servidor, fase y turno con sus plazos, pistas, asignación privada, voto propio, votantes, preparación, chat permitido y resultados. En presencial, `completedTurns` trae las confirmaciones del ciclo y `hasSubmittedWord` refleja la confirmación propia. Pistas y chat quedan vacíos. La forma exacta se define en [`getGameSnapshot`](src/sockets/services/session.service.ts).

`RoomPublic` y `PlayerPublic` excluyen credenciales, personaje y roles. Aplicá las mismas reglas de privacidad en emisiones y snapshots. Las asignaciones privadas se entregan por jugador, y la revelación final pertenece a `gameEnded`.
### Chat del lobby
En una sala en línea en espera, un miembro conectado puede emitir `sendLobbyMessage({ roomId, message }, ack)` con 1–300 caracteres tras recortar espacios. Sus compañeros reciben `roomUpdated`. El snapshot de la sala en línea en espera incluye `lobbyMessages` con las últimas 50 entradas en orden (`id`, `kind: "chat" | "system"`, `username`, `text`). Los avisos de ingreso, salida, expulsión y confirmación de listo los genera el servidor. El historial se reinicia al volver al lobby tras una partida.
