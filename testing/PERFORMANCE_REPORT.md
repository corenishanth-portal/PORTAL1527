# Performance Report — SRT School Portal (PORTAL_1527)

## 1. Measured Production Server Metrics (127.0.0.1:3099, Desktop 1280×800)
| Route | Status | TTFB (ms) | FCP (ms) | Full Load (ms, incl. 800ms settle) |
|---|---|---|---|---|
| `/` | 200 | 29 | 148 | 1039 |
| `/login` | 200 | 36 | 424 | 1059 |
| `/login/admin` | 200 | 14 | 184 | 1063 |
| `/login/teacher` | 200 | 8 | 200 | 1014 |
| `/login/parent` | 200 | 10 | 204 | 1025 |
| `/non-existent-404-page` | 404 | 10 | 68 | 969 |

## 2. Architecture & Optimizations Verified
- **Compression & Caching (`next.config.ts`)**: `compress: true`, `poweredByHeader: false`, `images.formats: ['image/avif', 'image/webp']`, `optimizePackageImports: ['lucide-react', 'recharts', 'date-fns', 'xlsx']`.
- **Database Pooling (`lib/db/index.ts`)**: `sanitizeConnectionUrl` enforces `connection_limit=2`, `pool_timeout=8`, `connect_timeout=8`, `pgbouncer=true` for port 6543, plus `withQueryTimeout` (8.5s) and `withDbRetry` for transient Supavisor errors.
- **Optimization Applied**:
  - Removed redundant `/_next/static/:path*` custom `Cache-Control` override in `next.config.ts` so Next.js manages immutable chunk caching natively.
  - Removed unused `getSystemSettings` import from `frontend/app/layout.tsx`.
