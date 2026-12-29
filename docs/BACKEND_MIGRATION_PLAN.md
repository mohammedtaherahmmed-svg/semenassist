# SemenAssist independent backend migration

## Objective

Move the Express/tRPC backend and its MySQL data out of the current Manus-hosted
runtime without interrupting the existing production app. Keep Android analysis
on-device. The independent backend remains responsible for licensing, device
verification, license administration, signed app updates, and explicitly
approved optional AI review.

## Current verified baseline

- The Android runtime API base URL in `app.config.ts` defaults to
  `https://semenassist-bvur8ptx.manus.space`.
- The app still derives its Android package identifier from a
  `space.manus...` identifier and constructs a Manus-style OAuth scheme.
- The backend is Express plus tRPC in `server/_core/index.ts`.
- Drizzle is configured for MySQL through `DATABASE_URL`.
- A root `Dockerfile` exists and builds the backend.
- The NVIDIA morphology endpoint exists, but its image privacy/de-identification
  gate and Android double-check workflow are not complete.
- This repository branch does not itself provision a host, database, DNS,
  TLS certificate, backups, or production secrets.

## Staging foundation

`deploy/docker-compose.staging.yml` provides a starting point for a separate
API container and MySQL 8.4 container. It binds the API only to host loopback
(`127.0.0.1:3000`) so a separately configured TLS reverse proxy can front it.
The database uses a persistent Docker volume and a health check.

To prepare a staging host:

1. Install a supported Docker Engine and Docker Compose plugin.
2. Copy `deploy/staging.env.example` to `deploy/staging.env` on the host.
3. Generate distinct, long random database credentials. Keep the file outside
   version control and restrict its filesystem permissions.
4. Configure the required independent authentication, OAuth, session,
   storage, and update-signing settings after those code paths are migrated.
5. Start only the staging stack; do not point production Android builds at it.
6. Apply Drizzle migrations using the reviewed migration procedure. Do not run
   schema changes against the current production database from this stack.

The compose file is scaffolding, not a declaration that the application is
already Manus-independent. The API may not become fully operational until
authentication and other Manus-dependent integrations have been replaced.

## Migration workstreams

### 1. Runtime and configuration
- Separate backend deployment configuration from Expo/mobile configuration.
- Make the API base URL an explicit release-time setting; remove the Manus
  fallback only in a separately reviewed app release.
- Add startup validation for required environment variables and a readiness
  endpoint that does not disclose secrets or internal diagnostics.
- Add structured logs, request IDs, graceful shutdown, and bounded resource use.

### 2. Identity and authentication
- Inventory every Manus OAuth portal/API dependency, callback, cookie, session,
  and user identifier.
- Select and implement the replacement identity provider or owned auth service.
- Define a stable internal user ID and a safe mapping from existing user records.
- Test login, logout, session expiry, account recovery, and authorization before
  any production cutover.

### 3. Database
- Inventory schema, migrations, indexes, constraints, and all persistent data.
- Provision a separate MySQL database with least-privilege credentials.
- Create and rehearse encrypted backups and restore procedures.
- Validate row counts, referential integrity, license/device mappings, and
  migration rollback before considering a production data copy.

### 4. Licensing and signed updates
- Preserve Android Keystore device identity and existing license semantics.
- Move license verification, suspension/admin operations, and signed update
  manifest hosting to the independent backend.
- Verify signing-key continuity on real test devices; never place private
  signing keys in the repository or Android client.

### 5. Storage and external services
- Inventory Manus storage proxy and uploaded-file dependencies.
- Choose independent object storage if required; migrate files with checksums.
- Keep NVIDIA credentials server-side only. Do not send patient identifiers or
  identifiable microscopy images to external AI services.
- Do not enable image forwarding until explicit consent, metadata/identifier
  removal, privacy checks, and audit controls are implemented.

### 6. Observability and operations
- Configure TLS termination, firewall rules, restricted admin access, uptime
  monitoring, log retention, alerting, and automated encrypted backups.
- Test restore, service restart, database restart, and provider outage behavior.
- Document incident response and credential rotation.

## Release gates

No production cutover until all of the following are evidenced:

- Staging authentication and authorization tests pass.
- Licensing and device binding tests pass on physical Android devices.
- Signed update verification passes on physical Android devices.
- Database migration and restore rehearsal pass.
- Storage migration checksums match, if storage is used.
- TLS, firewall, backups, monitoring, and rollback are verified.
- The Android app is tested against staging without affecting the production
  API or production database.
- The owner explicitly approves the production cutover.

## Safety boundaries

- Do not modify production DNS, Manus settings, production secrets, or the
  production database during this foundation phase.
- Do not delete or decommission Manus. Keep it as the production fallback
  until the independent service is proven and cutover is explicitly approved.
- Never commit real `.env` files, API keys, database passwords, OAuth secrets,
  or update-signing private keys.


## Source-code dependency audit (main branch)

The initial code audit confirms that moving only the container is insufficient:

- `server/_core/oauth.ts` calls the project SDK for authorization-code exchange,
  user-info retrieval, session-token creation, and request authentication.
  This is a direct identity/session migration dependency.
- `server/_core/context.ts` authenticates every tRPC request through that SDK.
- `server/_core/env.ts` reads Manus-specific project, OAuth, JWT, and Forge
  storage variables. A generic `JWT_SECRET` fallback exists, but that does not
  replace the SDK's token/session behavior.
- `server/_core/storageProxy.ts` uses the Forge API URL and key to request
  presigned storage URLs. This needs an independent object-storage design or
  a verified replacement service before storage-dependent workflows can move.
- `server/_core/cookies.ts` still uses Manus-named session cookie identifiers.
  Cookie naming can be changed, but only together with a coordinated session
  migration and client compatibility plan.
- `app.config.ts` still contains a Manus API fallback, Manus-derived Android
  application identifier, and Manus-style OAuth scheme.
- `server/db.ts` uses MySQL through `DATABASE_URL`; this makes a separate
  database technically feasible, but does not prove that data has been copied
  or that migrations have been rehearsed.

These findings make authentication/session and storage replacement the first
code-level blockers after the deployment scaffold. Keep the current production
identity provider, storage, database, and API URL untouched until replacements
are implemented and verified in staging.
