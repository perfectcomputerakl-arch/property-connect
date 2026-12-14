# PROPERTY CONNECT

Cloud-based, mobile-friendly real-estate marketplace starter for India.

## Included
- Responsive property marketplace UI
- Free property listing form
- Search and filters (property type, purpose, city)
- Direct buyer/seller contact details on listings
- User account registration/login (email + password)
- User dashboard: own listings and status
- Admin moderation endpoint and pending listings view
- Investment opportunity category
- Document metadata upload placeholder (actual file storage needs Cloudflare R2)
- D1 schema and Cloudflare Worker API

## Deploy (Cloudflare)
1. Create a GitHub repository named `property-connect` and upload the contents of this ZIP.
2. In Cloudflare, create a Worker (or Pages project with Functions) connected to the repository.
3. This starter uses a Worker entry point: `src/index.js`.
4. Create a D1 database named `property-connect-db`.
5. Run `schema.sql` against the D1 database.
6. Add a D1 binding named `DB` to the Worker.
7. Set Worker secrets:
   - `AUTH_SECRET`: a long random secret
   - `ADMIN_EMAIL`: your admin email
8. Deploy. Your Worker serves the website from `public/` and API routes under `/api/`.

## D1 migration
Using Wrangler:
```bash
npx wrangler d1 create property-connect-db
npx wrangler d1 execute property-connect-db --remote --file=./schema.sql
```
Update `database_id` in `wrangler.toml` with the ID returned by Cloudflare.

## Important before public launch
This is a working starter, not a legally vetted property transaction service. Add OTP/email verification, rate limiting, CAPTCHA, R2 document storage with private access, audit logs, privacy/terms pages, and legal review before production. Never upload Aadhaar/PAN or title deeds publicly. Admin routes must be protected with strong credentials and MFA.
