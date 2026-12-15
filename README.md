# MIKEY CLINIC – AI Dental Receptionist

A starter full-stack project with:
- Embeddable chat widget (`/embed.js`)
- Claude-powered chat through a secure server-side API call
- Basic service/price information
- Appointment request form API
- Admin login, appointment status management, and conversation viewer
- SQLite database stored in `data/`

## Important before real-world use

This project is a working starter, not a clinic-certified medical or booking system. The prices are demo estimates supplied for the prototype. Verify all prices, the exact street address, clinic hours, dentist credentials, and actual services before publishing. Appointment requests remain **Pending** until clinic staff confirm them.

The admin dashboard stores patient names, phone numbers, appointment requests and chatbot conversations. These are personal data and conversations may contain health-related information. Before collecting real patient data, obtain appropriate consent, publish a privacy notice, restrict staff access, use HTTPS, set a strong admin password, secure and back up the database, and confirm applicable Indian privacy and healthcare requirements. Do not request detailed medical histories in the chatbot.

## Requirements

- Node.js 20 or newer
- An Anthropic API key for Claude-powered replies (optional for local fallback demo)

## Run locally

1. Extract the ZIP.
2. Open a terminal in this project folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Set `SESSION_SECRET` to a long random value.
6. Set a strong unique `ADMIN_PASSWORD`.
7. Add `ANTHROPIC_API_KEY` if you want live Claude responses.
8. Run `npm start`.
9. Open `http://localhost:3000` for the demo.
10. Open `http://localhost:3000/admin` for the admin dashboard.

If no API key is configured, the chatbot uses a limited built-in fallback response. It will not behave like a full AI model.

## Embed on another website

After deploying this Node app to a public HTTPS host, add this immediately before `</body>` on the client's website:

```html
<script src="https://YOUR-DEPLOYED-DOMAIN/embed.js"></script>
```

Replace `https://YOUR-DEPLOYED-DOMAIN` with the actual URL provided by your hosting platform. Do not use a made-up URL. The widget is served from your chatbot deployment and calls its own backend.

## Deployment notes

Deploy this as a Node.js web service on a host that supports Node 20 and persistent storage. Configure all `.env.example` variables in the host's environment-variable settings. Set `BASE_URL` to the real HTTPS deployment URL. Ensure the host provides a persistent disk/volume mounted so the `data/` folder survives restarts; otherwise SQLite data can be lost on some hosts.

Set `NODE_ENV=production`, a strong `SESSION_SECRET`, unique admin credentials, and your Anthropic key. Test `/`, `/widget`, `/embed.js`, `/admin`, chat, and appointment submission after deployment.

## Appointment workflow

The API saves appointment requests as `Pending`. Clinic staff review the admin dashboard and manually contact the patient to confirm. This starter does not connect to a calendar, SMS, WhatsApp, or email service.

## API endpoints

- `GET /api/clinic`
- `POST /api/chat`
- `POST /api/appointments`
- `POST /api/admin/login`
- `GET /api/admin/appointments` (admin session)
- `PATCH /api/admin/appointments/:id` (admin session)
- `GET /api/admin/conversations` (admin session)

## Security limitations to address before production

- The default session store is in-memory; use a persistent production session store for multi-instance deployments.
- Add CSRF protection and stricter origin allowlisting before exposing the admin panel publicly.
- Configure database backups, retention/deletion controls, and access logging.
- Use a managed database and secure hosting appropriate for sensitive personal data.
- Consider adding email/WhatsApp notifications only through properly secured server-side integrations.
