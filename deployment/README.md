# SmarterASP.NET Windows deployment preparation

This directory contains templates only. Do not activate them until the final UI/UX review is approved and hosting prerequisites are verified. Do not enable automatic GitHub deployment yet.

## Local development

Keep the existing project-root `.env` and `data/` directory unchanged. Run `node --test tests/*.test.js`, then `npm start`.

## Before deployment

- Confirm Node.js 22 or newer (prefer a supported, patched LTS release), Windows-compatible npm dependencies including bcrypt, and how the hosting build installs them. Never upload the Mac's `node_modules`.
- Confirm the actual application root and a writable private directory outside ALL web roots and GitHub deployment targets. Confirm Windows ACLs, durability across deploy/recycle, and atomic replacement support. A folder outside the app alone is not necessarily private on a shared host.
- Confirm only one process may write the JSON files, including during app-pool recycling and deployments. `processesPerApplication="1"` limits the handler instances but does not prove there are no overlapping workers.
- Confirm IIS terminates TLS, the backend is inaccessible directly, and the actual proxy chain overwrites untrusted forwarded headers. Enable `TRUST_PROXY=1` only if exactly one trusted hop is confirmed; otherwise adapt the code to the verified topology. Do not disable HTTPS protection to make startup work.
- Confirm how the control panel generates or replaces `web.config` and whether deploys preserve external private paths. Keep auto-deployment off until this is tested.
- Back up the existing site and any production records before changing it. Use fresh production data; do not upload local test users, sessions, or password hashes.

## Production setup (after approval)

1. Prepare the private storage directory and a separate private environment file outside web roots with access limited to the application identity and authorized administrators. Use `production.env.example` as a reference; never commit or publish the real file. Generate a fresh random secret locally with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and store it privately. Keep it unchanged across restarts.
2. Fill in `APP_ORIGIN` with the canonical HTTPS origin, `DATA_DIR` with the verified absolute directory, and `TRUST_PROXY` according to the verified network configuration. Do not set `PORT` manually in that file.
3. Adapt `web.config.example` to the actual runtime and private environment file path. The handler supplies `PORT` and `NODE_ENV`. Place the final `web.config` at the application root only at deployment. The template contains no credentials.
4. Install locked dependencies in a Windows-compatible environment (`npm ci --omit=dev` if supported). Keep the GitHub repository private. Use manual deployment approval and ensure the production environment file and records are not part of the deployment artifact.
5. Verify HTTPS, secure cookie flags, origin rejection, login and registration throttling, dashboard authorization, CRUD and transitions, and persistence across restart/redeployment. Confirm requests to private files and source/config paths cannot expose their contents. Do not share session cookies or passwords in logs or screenshots.
6. Keep regular restricted-access backups of production account/selection data and test restoration. Session backups should not be restored blindly: they may revive old authenticated sessions. Rate limit counters currently reset on restart; revisit persistence if required for real public use.

## References

- https://www.smarterasp.net/support/kb/a1970/quick-start-node_js.aspx
- https://www.smarterasp.net/github_deploy
- https://learn.microsoft.com/en-us/iis/extensions/httpplatformhandler/httpplatformhandler-configuration-reference
