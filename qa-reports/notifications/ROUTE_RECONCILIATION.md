# Route & Role Reconciliation (`ROUTE_RECONCILIATION.md`)

- Total `page.tsx` routes in `app/`: **128**
- `/dashboard/admin/**` routes (including dynamic `[id]`/`[name]`): **54** (this is where the earlier `54` figure came from)
- Custom roles in **Create New Roles** (`app/dashboard/admin/create-roles/page.tsx`): None — it creates `ADMIN`, `TEACHER`, `PARENT` (Parent & Student), and `STAFF` (Non-Teaching Staff). `STUDENT` is defined in `shared/roles/roleRegistry.ts` (login redirects to `/dashboard/student` 404 because students use `PARENT` accounts; `/notifications` and `/settings` work directly).

| Role | Static Navigable Routes | Dynamic Routes | Visited in Playwright | Console Errors | Server 5xx / Failed Notif API | Layout Overflow (375/768/1440) |
| --- | --- | --- | --- | --- | --- | --- |
| PARENT | 27 | 2 | 27 | 2 | 0 | 0 overflows |
| TEACHER | 29 | 8 | 29 | 2 | 0 | 0 overflows |
| STAFF | 4 | 0 | 4 | 0 | 0 | 0 overflows |
| STUDENT | 3 | 0 | 3 | 6 | 0 | 0 overflows |
| ADMIN | 54 | 7 | 54 | 0 | 0 | 0 overflows |