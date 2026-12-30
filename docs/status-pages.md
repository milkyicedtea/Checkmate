# Status page visibility and access

Each status page has one `visibility` setting that controls who can view it. New pages default to `team`.

## Visibility modes

| Visibility | Who can view                                                 |
| ---------- | ------------------------------------------------------------ |
| `team`     | Any authenticated member of the page's team                  |
| `users`    | An authenticated same-team member listed in `allowedUserIds` |
| `public`   | Anyone with the page address, including anonymous viewers    |

Own-team admins and superadmins can preview `users` pages even when they are not on the allow list.

## Response status

- Missing or invalid JWT on a `team` or `users` page returns `401`.
- Authenticated but not allowed (another team, or missing from `allowedUserIds`) returns `403`.
- Resolving a `team` or `users` page by custom domain returns `404`.
- Unknown status page slugs return `404`.

Custom-domain resolution serves only `public` pages. Cross-origin access for a custom domain is allowed only while that page is `public`; a stored `customDomain` on a `team` or `users` page stays inactive until the page becomes public.

## Public payloads

Public page payloads and incident responses never include `allowedUserIds` or internal monitor fields. Monitor URL and port are included only when the shared `showURL` setting is enabled.

## Allowed users

- `users` visibility requires at least one allowed user, and every ID is validated against the owning team before saving.
- Switching a page to `team` or `public` clears `allowedUserIds`.
- An allowed ID that no longer resolves (deleted user, or user moved to another team) grants no access: the same-team check runs before the allow list is consulted. The admin edit form drops unresolved allowed user IDs before saving.
- In phase 1, allowed viewers are ordinary team accounts and can see the team's monitors. Least-privilege external viewer identity is separate work.

## Caching and rate limits

- Status-page API responses are sent with `Cache-Control: private, no-store`.
- The client clears its SWR cache on login, logout, `401`, registration, and password change so a cached payload from one viewer is never shown to the next.
- Custom-domain CORS decisions are cached briefly and rechecked after expiry; API access checks still run on every request.
- Status-page requests use the general API rate limiter (600 requests a minute per address in production; disabled when `NODE_ENV=development`). API keys are limited separately to 300 requests a minute.
