import { createRequire } from "node:module";

const { version } = createRequire(import.meta.url)("../../package.json") as { version: string };

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "CharacterUs API",
    version,
    description:
      "Documentacion rapida de la API HTTP. Para eventos Socket.IO, acknowledgements y flujo de juego, ver /docs/socket. AsyncAPI queda reservado como futura extension.",
  },
  servers: [{ url: "/", description: "Servidor actual" }],
  externalDocs: {
    description: "Contrato completo de Socket.IO",
    url: "/docs/socket",
  },
  tags: [
    { name: "Auth", description: "Registro, sesion JWT y perfil actual" },
    { name: "Categories", description: "Catalogo de categorias" },
    { name: "Characters", description: "Catalogo de personajes" },
    { name: "Stats", description: "Estadisticas y ranking" },
    { name: "Rooms", description: "Salas públicas disponibles" },
  ],
  paths: {
    "/api/rooms/public": {
      get: {
        tags: ["Rooms"],
        summary: "Listar salas públicas en espera con plazas disponibles",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description: "Listado actual de salas en memoria",
            content: { "application/json": { schema: {
              type: "object",
              required: ["rooms"],
              properties: { rooms: { type: "array", items: { $ref: "#/components/schemas/PublicRoomSummary" } } },
            } } },
          },
          "401": { description: "Token ausente", content: jsonSchema("Error") },
          "403": { description: "Token inválido o vencido", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/signup": {
      get: {
        tags: ["Auth"],
        summary: "Comprobar que el servidor admite el registro con verificación por correo",
        responses: {
          "204": { description: "Flujo de verificación habilitado" },
          "503": { description: "Servicio de correo sin configurar", content: jsonSchema("Error") },
        },
      },
      post: {
        tags: ["Auth"],
        summary: "Iniciar el registro local y solicitar un código de verificación",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SignupRequest" },
            },
          },
        },
        responses: {
          "202": { description: "Registro pendiente. La cuenta se crea después de verificar el correo.", content: jsonSchema("EmailVerificationPending") },
          "400": { description: "Campos invalidos", content: jsonSchema("ValidationError") },
          "409": { description: "Correo ya registrado con una cuenta local o de Google", content: jsonSchema("ValidationError") },
          "429": { description: "Límite de envíos", content: jsonSchema("VerificationRateLimited") },
          "503": { description: "Verificación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Iniciar sesion",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/LoginRequest" } },
          },
        },
        responses: {
          "200": { description: "Sesion creada", content: jsonSchema("AuthResponse") },
          "400": { description: "Campos invalidos", content: jsonSchema("ValidationError") },
          "401": { description: "Credenciales invalidas", content: jsonSchema("Error") },
          "403": { description: "Contraseña válida y correo local pendiente de verificación", content: jsonSchema("EmailVerificationPending") },
          "429": { description: "Límite de envíos para cuentas pendientes", content: jsonSchema("VerificationRateLimited") },
          "503": { description: "Verificación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/verify-email": {
      post: {
        tags: ["Auth"],
        summary: "Verificar correo local e iniciar sesión",
        requestBody: { required: true, content: jsonSchema("VerifyEmailRequest") },
        responses: {
          "200": { description: "Correo verificado, cuenta habilitada y sesión iniciada", content: jsonSchema("AuthResponse") },
          "400": { description: "Campos inválidos o código incorrecto, vencido, consumido o agotado", content: jsonSchema("EmailVerificationError") },
          "409": { description: "El correo ya tiene otra cuenta", content: jsonSchema("ValidationError") },
          "503": { description: "Verificación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/resend-email-verification": {
      post: {
        tags: ["Auth"],
        summary: "Solicitar otro código de verificación conservando la autorización",
        description: "Disponible 10 minutos después del último envío aceptado. La respuesta 429 informa la espera restante.",
        requestBody: { required: true, content: jsonSchema("EmailVerificationTokenRequest") },
        responses: {
          "202": { description: "Envío del nuevo código aceptado por el proveedor", content: jsonSchema("OtpRequestAccepted") },
          "400": { description: "Campos inválidos o autorización vencida, reemplazada o consumida", content: jsonSchema("EmailVerificationError") },
          "429": { description: "Límite de envíos", content: jsonSchema("VerificationRateLimited") },
          "503": { description: "Verificación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/forgot-password": {
      post: {
        tags: ["Auth"],
        summary: "Solicitar un código de recuperación",
        description: "Para cuentas locales con correo verificado. La respuesta 202 es genérica, incluso si no se genera un envío. Código de 6 dígitos válido por 10 minutos y hasta 5 intentos.",
        requestBody: { required: true, content: jsonSchema("ForgotPasswordRequest") },
        responses: {
          "202": { description: "Solicitud recibida", content: jsonSchema("OtpRequestAccepted") },
          "400": { description: "Campos inválidos", content: jsonSchema("ValidationError") },
          "503": { description: "Recuperación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/verify-reset-otp": {
      post: {
        tags: ["Auth"],
        summary: "Validar el código y obtener autorización de recuperación",
        requestBody: { required: true, content: jsonSchema("VerifyResetOtpRequest") },
        responses: {
          "200": { description: "Código consumido y token emitido", content: jsonSchema("VerifyResetOtpResponse") },
          "400": { description: "Campos inválidos o código incorrecto, vencido, consumido o agotado", content: jsonSchema("RecoveryError") },
          "503": { description: "Recuperación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Guardar la nueva contraseña",
        description: "Consume el token de recuperación. Después del éxito se puede iniciar sesión con la contraseña nueva.",
        requestBody: { required: true, content: jsonSchema("ResetPasswordRequest") },
        responses: {
          "204": { description: "Contraseña actualizada" },
          "400": { description: "Campos inválidos o token vencido, inválido o consumido", content: jsonSchema("RecoveryError") },
          "503": { description: "Recuperación no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/google": {
      post: {
        tags: ["Auth"],
        summary: "Iniciar sesion o crear cuenta con Google",
        description: "Callback JavaScript de Google Identity Services. Recibe un ID token y devuelve un JWT de CharacterUs. No vincula cuentas existentes por email.",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/GoogleLoginRequest" } } },
        },
        responses: {
          "200": { description: "Sesion creada", content: jsonSchema("AuthResponse") },
          "400": { description: "Credencial requerida", content: jsonSchema("ValidationError") },
          "401": { description: "Credencial invalida o email no verificado", content: jsonSchema("Error") },
          "403": { description: "Origen no permitido", content: jsonSchema("Error") },
          "409": { description: "Email ya registrado con otra identidad", content: jsonSchema("Error") },
          "415": { description: "Se requiere application/json", content: jsonSchema("Error") },
          "500": { description: "Error interno", content: jsonSchema("Error") },
          "503": { description: "Google no configurado", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Obtener perfil actual",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Perfil actualizado", content: jsonSchema("CurrentUserResponse") },
          "401": { description: "Token ausente o usuario inexistente", content: jsonSchema("Error") },
          "403": { description: "Token invalido o expirado", content: jsonSchema("Error") },
        },
      },
      patch: {
        tags: ["Auth"],
        summary: "Actualizar el nombre visible",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: {
            type: "object", required: ["name"], additionalProperties: false,
            properties: { name: { type: "string", minLength: 1, maxLength: 60 } },
          } } },
        },
        responses: {
          "200": { description: "Nombre guardado", content: { "application/json": { schema: {
            type: "object", required: ["name"], properties: { name: { type: "string" } },
          } } } },
          "400": { description: "Nombre inválido", content: jsonSchema("Error") },
          "401": { description: "Sesión ausente", content: jsonSchema("Error") },
          "403": { description: "Sesión inválida", content: jsonSchema("Error") },
          "404": { description: "Cuenta inexistente", content: jsonSchema("Error") },
          "503": { description: "Servicio temporalmente no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Renovar el JWT de una sesión de Google",
        description: "Requiere la cookie de cuenta, origen permitido y body JSON.",
        responses: {
          "200": { description: "JWT renovado", content: jsonSchema("AuthResponse") },
          "401": { description: "Sesión ausente o vencida", content: jsonSchema("Error") },
          "403": { description: "Origen o contenido rechazado", content: jsonSchema("Error") },
          "503": { description: "Renovación temporalmente no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Revocar la sesión persistente de Google",
        description: "Revoca la cookie actual. Requiere origen permitido y body JSON.",
        responses: {
          "204": { description: "Sesión cerrada" },
          "403": { description: "Origen o contenido rechazado", content: jsonSchema("Error") },
          "503": { description: "Cierre temporalmente no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/category": {
      get: {
        tags: ["Categories"],
        summary: "Listar categorias",
        responses: {
          "200": {
            description: "Categorias disponibles",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/CategoryListItem" } },
              },
            },
          },
        },
      },
      post: {
        tags: ["Categories"],
        summary: "Crear categoria (admin)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/CategoryWrite" } },
          },
        },
        responses: {
          "201": { description: "Categoria creada", content: jsonSchema("Category") },
          "400": { description: "Nombre requerido", content: jsonSchema("Error") },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
        },
      },
    },
    "/api/category/{id}": {
      parameters: [uuidParameter("id", "ID de categoria")],
      get: {
        tags: ["Categories"],
        summary: "Obtener categoria por ID",
        responses: {
          "200": { description: "Categoria", content: jsonSchema("Category") },
          "404": { description: "Categoria no encontrada", content: jsonSchema("Error") },
        },
      },
      put: {
        tags: ["Categories"],
        summary: "Actualizar categoria (admin)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/CategoryWrite" } },
          },
        },
        responses: {
          "200": { description: "Categoria actualizada", content: jsonSchema("Category") },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
          "404": { description: "Categoria no encontrada", content: jsonSchema("Error") },
        },
      },
      delete: {
        tags: ["Categories"],
        summary: "Eliminar categoria (admin)",
        security: [{ bearerAuth: [] }],
        responses: {
          "204": { description: "Categoria eliminada" },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
          "404": { description: "Categoria no encontrada", content: jsonSchema("Error") },
        },
      },
    },
    "/api/character": {
      get: {
        tags: ["Characters"],
        summary: "Listar personajes",
        responses: {
          "200": {
            description: "Personajes",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/Character" } },
              },
            },
          },
        },
      },
      post: {
        tags: ["Characters"],
        summary: "Crear personaje (admin)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/CharacterWrite" } },
          },
        },
        responses: {
          "201": { description: "Personaje creado", content: jsonSchema("Character") },
          "400": { description: "Nombre y category_id requeridos", content: jsonSchema("Error") },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
        },
      },
    },
    "/api/character/{id}": {
      parameters: [uuidParameter("id", "ID de personaje")],
      get: {
        tags: ["Characters"],
        summary: "Obtener personaje por ID",
        responses: {
          "200": { description: "Personaje", content: jsonSchema("Character") },
          "404": { description: "Personaje no encontrado", content: jsonSchema("Error") },
        },
      },
      put: {
        tags: ["Characters"],
        summary: "Actualizar personaje (admin)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/CharacterWrite" } },
          },
        },
        responses: {
          "200": { description: "Personaje actualizado", content: jsonSchema("Character") },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
          "404": { description: "Personaje no encontrado", content: jsonSchema("Error") },
        },
      },
      delete: {
        tags: ["Characters"],
        summary: "Eliminar personaje (admin)",
        security: [{ bearerAuth: [] }],
        responses: {
          "204": { description: "Personaje eliminado" },
          "401": { description: "Token requerido", content: jsonSchema("Error") },
          "403": { description: "No es administrador", content: jsonSchema("Error") },
          "404": { description: "Personaje no encontrado", content: jsonSchema("Error") },
        },
      },
    },
    "/api/character/category/{categoryId}": {
      parameters: [uuidParameter("categoryId", "ID de categoria")],
      get: {
        tags: ["Characters"],
        summary: "Listar personajes de una categoria",
        responses: {
          "200": {
            description: "Personajes de la categoria",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/Character" } },
              },
            },
          },
        },
      },
    },
    "/api/character/random/{categoryId}": {
      parameters: [uuidParameter("categoryId", "ID de categoria")],
      get: {
        tags: ["Characters"],
        summary: "Obtener personaje aleatorio de una categoria",
        responses: {
          "200": { description: "Personaje", content: jsonSchema("Character") },
          "404": { description: "No hay personajes para la categoria", content: jsonSchema("Error") },
        },
      },
    },
    "/api/stats/leaderboard": {
      get: {
        tags: ["Stats"],
        summary: "Obtener ranking de usuarios",
        parameters: [
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 50, default: 10 },
          },
          {
            name: "sort",
            in: "query",
            schema: {
              type: "string",
              enum: ["games_won", "games_played", "times_impostor", "times_eliminated"],
              default: "games_won",
            },
          },
        ],
        responses: {
          "200": {
            description: "Ranking",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/UserStats" } },
              },
            },
          },
        },
      },
    },
    "/api/stats/me": {
      get: {
        tags: ["Stats"],
        summary: "Obtener las estadísticas y la credencial de la cuenta autenticada",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Estadísticas y credencial", content: jsonSchema("MyStatsResponse") },
          "401": { description: "Sesión requerida", content: jsonSchema("Error") },
          "403": { description: "Sesión inválida o correo sin verificar", content: jsonSchema("Error") },
          "404": { description: "Usuario no encontrado", content: jsonSchema("Error") },
          "503": { description: "Servicio temporalmente no disponible", content: jsonSchema("Error") },
        },
      },
    },
    "/api/stats/user/{id}": {
      parameters: [uuidParameter("id", "ID de usuario")],
      get: {
        tags: ["Stats"],
        summary: "Obtener estadisticas y partidas recientes de un usuario",
        responses: {
          "200": { description: "Estadisticas", content: jsonSchema("UserStatsResponse") },
          "404": { description: "Usuario no encontrado", content: jsonSchema("Error") },
        },
      },
    },
    "/api/stats/user/{id}/profile": {
      parameters: [uuidParameter("id", "ID de la cuenta")],
      get: {
        tags: ["Stats"],
        summary: "Consultar el perfil público, las estadísticas acumuladas y la credencial",
        responses: {
          "200": { description: "Perfil público", content: jsonSchema("PublicPlayerProfile") },
          "400": { description: "ID inválido", content: jsonSchema("Error") },
          "404": { description: "Jugador no encontrado", content: jsonSchema("Error") },
          "503": { description: "Perfil temporalmente no disponible", content: jsonSchema("Error") },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Token obtenido de /api/auth/verify-email, /api/auth/login o /api/auth/google.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["message"],
        properties: { message: { type: "string" } },
      },
      ValidationError: {
        allOf: [
          { $ref: "#/components/schemas/Error" },
          {
            type: "object",
            properties: {
              errors: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
            },
          },
        ],
      },
      SignupRequest: {
        type: "object",
        required: ["username", "email", "password", "confirmPassword"],
        properties: {
          username: { type: "string", minLength: 3, maxLength: 30, pattern: "^[a-zA-Z0-9_]+$", example: "character_player" },
          email: { type: "string", format: "email", maxLength: 254, example: "player@example.com" },
          password: { $ref: "#/components/schemas/NewPassword" },
          confirmPassword: { type: "string", format: "password", description: "Debe coincidir exactamente con password." },
        },
      },
      LoginRequest: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email", example: "player@example.com" },
          password: { type: "string", format: "password" },
        },
      },
      NewPassword: {
        type: "string",
        format: "password",
        minLength: 8,
        maxLength: 72,
        description: "Máximo de 72 bytes en UTF-8. No admite caracteres de control ASCII.",
      },
      ForgotPasswordRequest: {
        type: "object",
        required: ["email"],
        properties: { email: { type: "string", format: "email", maxLength: 254 } },
      },
      OtpRequestAccepted: {
        type: "object",
        required: ["message", "retryAfterSeconds"],
        properties: { message: { type: "string" }, retryAfterSeconds: { type: "integer", description: "Espera en segundos. Verificación de correo: 600. Recuperación de contraseña: 60." } },
      },
      EmailVerificationPending: {
        allOf: [
          { $ref: "#/components/schemas/OtpRequestAccepted" },
          {
            type: "object",
            required: ["code", "verificationToken"],
            properties: {
              code: { type: "string", const: "EMAIL_VERIFICATION_REQUIRED" },
              verificationToken: { type: "string", pattern: "^[a-f0-9]{64}$", description: "Autorización de verificación válida por una hora." },
            },
          },
        ],
      },
      VerificationRateLimited: {
        allOf: [
          { $ref: "#/components/schemas/OtpRequestAccepted" },
          { type: "object", required: ["code"], properties: { code: { type: "string", const: "VERIFICATION_RATE_LIMITED" } } },
        ],
      },
      EmailVerificationTokenRequest: {
        type: "object",
        required: ["verificationToken"],
        properties: { verificationToken: { type: "string", pattern: "^[a-f0-9]{64}$" } },
      },
      VerifyEmailRequest: {
        allOf: [
          { $ref: "#/components/schemas/EmailVerificationTokenRequest" },
          {
            type: "object",
            required: ["otp"],
            properties: { otp: { type: "string", pattern: "^[0-9]{6}$", example: "012345" } },
          },
        ],
      },
      EmailVerificationError: {
        allOf: [
          { $ref: "#/components/schemas/ValidationError" },
          { type: "object", properties: { code: { type: "string", enum: ["INVALID_OTP", "INVALID_VERIFICATION_TOKEN"] } } },
        ],
      },
      VerifyResetOtpRequest: {
        type: "object",
        required: ["email", "otp"],
        properties: {
          email: { type: "string", format: "email", maxLength: 254 },
          otp: { type: "string", pattern: "^[0-9]{6}$", example: "012345" },
        },
      },
      VerifyResetOtpResponse: {
        type: "object",
        required: ["resetToken", "expiresIn"],
        properties: {
          resetToken: { type: "string", pattern: "^[a-f0-9]{64}$" },
          expiresIn: { type: "integer", example: 600 },
        },
      },
      ResetPasswordRequest: {
        type: "object",
        required: ["resetToken", "password", "confirmPassword"],
        properties: {
          resetToken: { type: "string", pattern: "^[a-f0-9]{64}$" },
          password: { $ref: "#/components/schemas/NewPassword" },
          confirmPassword: { type: "string", format: "password", description: "Debe coincidir exactamente con password." },
        },
      },
      RecoveryError: {
        allOf: [
          { $ref: "#/components/schemas/ValidationError" },
          { type: "object", properties: { code: { type: "string", enum: ["INVALID_OTP", "INVALID_RESET_TOKEN"] } } },
        ],
      },
      GoogleLoginRequest: {
        type: "object",
        required: ["credential"],
        properties: { credential: { type: "string", minLength: 1, maxLength: 16384, description: "ID token devuelto por Google Identity Services." } },
      },
      AuthUser: {
        type: "object",
        required: ["id", "username", "email", "gamesPlayed", "gamesWon", "timesImpostor", "timesEliminated", "isGuest"],
        properties: {
          id: { type: "string", format: "uuid" },
          username: { type: "string" },
          name: { type: "string", maxLength: 60 },
          email: { type: "string", format: "email" },
          gamesPlayed: { type: "integer", minimum: 0 },
          gamesWon: { type: "integer", minimum: 0 },
          timesImpostor: { type: "integer", minimum: 0 },
          timesEliminated: { type: "integer", minimum: 0 },
          isGuest: { type: "boolean", example: false },
        },
      },
      AuthResponse: {
        type: "object",
        required: ["user", "token", "tokenType", "expiresIn"],
        properties: {
          user: { $ref: "#/components/schemas/AuthUser" },
          token: { type: "string", description: "JWT de acceso" },
          tokenType: { type: "string", enum: ["Bearer"] },
          expiresIn: { type: "integer", example: 3600 },
        },
      },
      CurrentUserResponse: {
        type: "object",
        required: ["user"],
        properties: { user: { $ref: "#/components/schemas/AuthUser" } },
      },
      PublicRoomSummary: {
        type: "object",
        required: ["id", "code", "name", "categoryId", "mode", "playMode", "impostorCount", "playerCount", "maxPlayers", "maxRounds"],
        properties: {
          id: { type: "string", format: "uuid" },
          code: { type: "integer", minimum: 100000, maximum: 999999 },
          name: { type: "string" },
          categoryId: { type: "string", format: "uuid" },
          mode: { type: "string", enum: ["classic", "anonymous"] },
          playMode: { type: "string", enum: ["online"] },
          impostorCount: { type: "integer" },
          playerCount: { type: "integer" },
          maxPlayers: { type: "integer" },
          maxRounds: { type: "integer", enum: [3, 5, 10, null], nullable: true },
        },
      },
      CategoryListItem: {
        type: "object",
        required: ["id", "name"],
        properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } },
      },
      Category: {
        type: "object",
        required: ["id", "name", "status"],
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          description: { type: ["string", "null"] },
          status: { type: "string", enum: ["active", "inactive"] },
        },
      },
      CategoryWrite: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          status: { type: "string", enum: ["active", "inactive"] },
        },
      },
      Character: {
        type: "object",
        required: ["id", "name", "category_id"],
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          description: { type: ["string", "null"] },
          imageUrl: { type: ["string", "null"], format: "uri" },
          category_id: { type: "string", format: "uuid" },
        },
      },
      CharacterWrite: {
        type: "object",
        required: ["name", "category_id"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          imageUrl: { type: "string", format: "uri", description: "Se persiste en la columna image (TEXT)." },
          category_id: { type: "string", format: "uuid" },
        },
      },
      UserStats: {
        type: "object",
        required: ["id", "username", "games_played", "games_won", "times_impostor", "times_eliminated"],
        properties: {
          id: { type: "string", format: "uuid" },
          username: { type: "string" },
          games_played: { type: "integer", minimum: 0 },
          games_won: { type: "integer", minimum: 0 },
          times_impostor: { type: "integer", minimum: 0 },
          times_eliminated: { type: "integer", minimum: 0 },
        },
      },
      UserStatsResponse: {
        type: "object",
        required: ["user", "recentGames"],
        properties: {
          user: { $ref: "#/components/schemas/PlayerStats" },
          recentGames: { type: "array", items: { type: "object", additionalProperties: true } },
        },
      },
      PlayerStats: {
        allOf: [{ $ref: "#/components/schemas/UserStats" }, {
          type: "object",
          required: ["impostor_wins", "impostor_losses", "innocent_wins", "innocent_losses"],
          properties: {
            impostor_wins: { type: "integer", minimum: 0 },
            impostor_losses: { type: "integer", minimum: 0 },
            innocent_wins: { type: "integer", minimum: 0 },
            innocent_losses: { type: "integer", minimum: 0 },
            created_at: { type: "string", format: "date-time" },
          },
        }],
      },
      CredentialRank: {
        type: "string",
        enum: ["rookie", "winner", "veteran", "impostor", "innocent", "legend"],
      },
      PlayerCredential: {
        type: "object",
        readOnly: true,
        required: ["rank", "next"],
        properties: {
          rank: { $ref: "#/components/schemas/CredentialRank" },
          next: {
            type: ["object", "null"],
            required: ["rank", "metric", "current", "goal"],
            properties: {
              rank: { $ref: "#/components/schemas/CredentialRank" },
              metric: { type: "string", enum: ["games_played", "games_won", "impostor_wins", "innocent_wins"] },
              current: { type: "integer", minimum: 0 },
              goal: { type: "integer", minimum: 1 },
            },
          },
        },
      },
      MyStatsResponse: {
        type: "object",
        required: ["user", "credential"],
        properties: {
          user: { $ref: "#/components/schemas/PlayerStats" },
          credential: { $ref: "#/components/schemas/PlayerCredential" },
        },
      },
      PublicPlayerProfile: {
        type: "object",
        required: ["user", "credential"],
        properties: {
          user: { allOf: [{ $ref: "#/components/schemas/PlayerStats" }, {
            type: "object",
            required: ["name"],
            properties: { name: { type: ["string", "null"] } },
          }] },
          credential: { $ref: "#/components/schemas/PlayerCredential" },
        },
      },
    },
  },
} as const;

function jsonSchema(name: string) {
  return {
    "application/json": {
      schema: { $ref: `#/components/schemas/${name}` },
    },
  };
}

function uuidParameter(name: string, description: string) {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string", format: "uuid" },
  };
}
