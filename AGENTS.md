# CharacterUs · Backend

- Trabajar en `developer`. Reservar `main` para promoción explícita a producción. Conservar el historial publicado.
- Empezar por el índice del [README](README.md) y leer solo la guía pertinente.
- El runtime entra por `src/index.ts`. Los sockets activos están en `src/sockets/handlers/` y `src/sockets/services/`. Los diagramas y el cliente HTML son referencias históricas.
- Para cambiar el protocolo, contrastar el contrato en `src/types/socket.ts` y `src/types/Game.ts` con los tipos y consumidores en `../character-us-front`. Actualizar [`frontend.md`](frontend.md) para cambios del protocolo público.
- Mantener autorización, identidad estable, limpieza de timers y proyecciones pública y privada al cambiar flujos. Conservar el orden de entrega entre snapshots y eventos.
- Verificar con los comandos del [README](README.md). La suite de sockets usa una conexión PostgreSQL ficticia y abre puertos locales. No sincronizar el esquema con `sequelize.sync({ alter: true })`.
