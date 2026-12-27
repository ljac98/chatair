# ChatAir · Airbnb Co-hosts Chat

Monorepo MVP para administrar alojamientos con chat privado entre copropietarios. Incluye frontend React/Vite, API NestJS, PostgreSQL/Prisma, Socket.IO, RBAC básico, invitaciones, reservas, bot de eventos, webhook autenticado y notificaciones FCM opcionales.

## Estructura

```text
apps/
  backend/       NestJS REST, Socket.IO, Prisma
  frontend/      React, Vite, TypeScript, Tailwind, Zustand
packages/
  shared/        tipos compartidos
docker-compose.yml
```

## Requisitos

- Node.js 22 o posterior y npm 10 o posterior.
- Docker Desktop con Docker Compose v2 (para la opción Docker).
- Las notificaciones push necesitan un proyecto Firebase propio. La conexión real de Airbnb requiere acceso de socio/proveedor autorizado; no se usa scraping ni se guardan credenciales de Airbnb.

## Arranque con Docker

```bash
cp .env.example .env
```

En PowerShell: `Copy-Item .env.example .env`. Cambia ambos secretos JWT y el secreto del webhook antes de exponer el servicio fuera de localhost.

```bash
docker compose up --build
```

Abre `http://localhost:5173`; Swagger queda en `http://localhost:3000/api/v1/api/docs`. Compose arranca PostgreSQL, aplica el esquema con Prisma, carga el seed idempotente y levanta API y frontend.

## Desarrollo local

```bash
npm install
Copy-Item .env.example .env # PowerShell; en macOS/Linux: cp .env.example .env
docker compose up -d db
npm run db:generate
npm run db:push
npm run db:seed
npm run dev
```

`npm run dev` inicia API en `http://localhost:3000` y Vite en `http://localhost:5173`. Scripts útiles: `npm run build`, `npm test`, `npm run db:migrate`, `npm run db:push` y `npm run db:seed`.

## Cuenta de prueba

El seed crea:

| Rol | Correo |
| --- | --- |
| Administradora | `admin@chatair.local` |
| Copropietario | `cohost1@chatair.local` |
| Copropietaria | `cohost2@chatair.local` |
| Copropietaria | `cohost3@chatair.local` |
| Invitado | `guest@chatair.local` |

Contraseña de todas: `ChatAirDemo#2026`. Son datos locales de demostración; cambia o elimina estas cuentas antes de desplegar.

## Funcionalidad

- Registro e inicio de sesión con Argon2id, JWT de acceso breve y refresh tokens rotatorios almacenados como hash.
- Creación de alojamiento con chat privado; la pertenencia se valida en REST y al unirse a salas Socket.IO.
- Invitaciones por correo: la API genera token de un solo uso y siete días de vigencia; el MVP devuelve el token para compartirlo manualmente y solo se acepta si coincide el correo autenticado.
- Mensajes persistidos, paginación por cursor (`before`, `limit`), respuesta a mensajes y lecturas.
- Reservas únicas por alojamiento + referencia externa; eventos idempotentes por `eventId`; cada evento publica mensaje de bot, crea notificaciones internas y manda FCM cuando está configurado.
- El botón “Probar evento demo” crea una reserva marcada `isDemo` y `source=SIMULATED`.
- Guardas de pertenencia/rol, validación global de DTO, Helmet, CORS configurable y límite global de peticiones.

## Firebase Cloud Messaging

1. Crea un proyecto Firebase y una app web; habilita Cloud Messaging y genera una clave Web Push (VAPID).
2. Copia la configuración pública en las variables `VITE_FIREBASE_*` del `.env`.
3. En `apps/frontend/public/firebase-messaging-sw.js`, reemplaza `REPLACE_WITH_*` con los mismos valores de la app web. Para cambios en `.env`, recompila el frontend.
4. Genera una cuenta de servicio Firebase Admin y guarda su JSON minificado en `FIREBASE_SERVICE_ACCOUNT_JSON` (solo backend). No incluyas ese JSON en el frontend ni lo subas al repositorio.
5. Pulsa el icono de campana y concede permiso en un origen HTTPS o localhost.

Sin Admin SDK configurado, las notificaciones quedan guardadas en PostgreSQL y se pueden consultar en `GET /api/v1/notifications`.

## Render

El Blueprint [`render.yaml`](./render.yaml) configura la API NestJS, el frontend estático y PostgreSQL en Oregon. Está preparado para planes gratuitos; la base Postgres gratuita vence a los 30 días y luego se elimina tras el período de gracia si no se actualiza. La API y el sitio gratuitos también pueden dormir cuando están inactivos. No uses esta configuración para datos importantes. El simulador de reservas se apaga en Render (`DEMO_MODE=false`) y el seed de cuentas de prueba no se ejecuta en producción.

## Airbnb y webhook

Airbnb no ofrece una API pública universal para integraciones de cualquier desarrollador. El proveedor oficial no puede activarse sin credenciales y autorización emitidas por Airbnb o un socio autorizado. El MVP recibe eventos normalizados de un proveedor autorizado en `POST /api/v1/integrations/airbnb/webhook`; la cabecera `x-chatair-signature` es el HMAC-SHA256 hexadecimal de `JSON.stringify(payload)` con `AIRBNB_WEBHOOK_SECRET`. Los emisores deben serializar el JSON con el mismo orden de propiedades. El cuerpo pasa validación DTO y los eventos repetidos no vuelven a publicar mensajes.

No se implementa scraping, login automatizado ni lectura de Gmail. Para ingestión de correo hace falta configurar OAuth de Gmail y permisos del buzón; ese adaptador de proveedor de correo no está incluido todavía. Eventos simulados se habilitan solo cuando `DEMO_MODE=true`.

## Endpoints principales

- Auth: `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout`.
- Usuario: `GET /api/v1/users/me`.
- Alojamientos: `POST/GET /api/v1/properties`, `GET /api/v1/properties/:id`, `DELETE /api/v1/properties/:id`.
- Invitaciones: `POST /api/v1/properties/:id/invitations`, `POST /api/v1/invitations/accept`, `GET /api/v1/properties/:id/members`.
- Chat: `GET/POST /api/v1/chats/:id/messages`; Socket.IO usa `chat:join`, `chat:leave` y `chat:message`.
- Reservas: `GET /api/v1/properties/:id/reservations`.
- Integraciones: `POST /api/v1/integrations/airbnb/webhook` y `POST /api/v1/properties/:id/integrations/airbnb/simulate`.
- Swagger: `/api/v1/api/docs`.

## Verificación

`npm test` ejecuta las pruebas unitarias de seguridad; `npm run build` compila API y frontend. `docker compose up --build` es la comprobación integrada de servicios. No se pudo ejecutar esas comprobaciones en el entorno de autoría actual porque Node.js, npm y Docker no están instalados; ejecútalas en una máquina con los requisitos indicados.
