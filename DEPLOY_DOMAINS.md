# Domains to allow (GitHub Pages is the main host)

An origin is only the scheme and host: `https://movilover.github.io` (no `/Bana/`).

| Where | What to add |
|---|---|
| Firebase console > Authentication > Settings > Authorized domains | `movilover.github.io` (plus any Vercel, Render or custom domain) |
| Cloudflare R2 bucket > CORS policy | AllowedOrigins: the same origins, only the methods you use |
| `worker/wrangler.toml` > `ALLOWED_ORIGINS` | comma separated https origins, never `*` |
| Render backend > `CORS_ALLOWED_ORIGINS` | the same list |

Every `VITE_*` value is public. API secrets and service accounts belong only in GitHub Actions secrets or Render secret variables.
