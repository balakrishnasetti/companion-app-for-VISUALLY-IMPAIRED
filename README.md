# BALA — AI Accessibility Companion

BALA is a MERN accessibility application for visually impaired people. It brings a voice-first assistant, image descriptions, document OCR, community-verified hazard reports, volunteer video calls, navigation alerts, trusted contacts, SOS, and an administrator workspace into one accessible web app.

The application is organized as a Vite/React frontend and an Express/Mongoose backend. The backend uses HTTP-only JWT cookies, role authorization, MongoDB, and Socket.IO. WebRTC carries call media; Socket.IO carries call signaling only.

## What is implemented

- English, Telugu, Hindi and Spanish language preferences. Spanish is supported by translated core dashboard/navigation labels, offline speech recognition, Spanish OCR, voice intent routing, AI language prompts and saved preferences. Speech synthesis uses the browser's available `es-ES` voice when installed.
- Offline speech recognition automatically detects English, Telugu, Hindi or Spanish from the spoken command, independently of the selected interface language. BALA continues to speak responses in the selected language.
- An app-wide voice assistant available from every signed-in page. It corrects common wake-word transcription errors, opens feature pages, performs supported actions, and speaks confirmations and results; external actions such as SOS and phone calls remain user-confirmed.
- Normal and voice-assisted credential entry. Voice is never used as authentication; passwords are not spoken or saved as recordings.
- Camera/image-based scene, obstacle, currency and bill analysis through a server-side vision API. Gemini image requests use the documented `generateContent` endpoint; results are explicitly uncertain and are never presented as safety guarantees.
- On-device English, Telugu, Hindi or Spanish document OCR using Tesseract.js. Original scans and recognized text are saved only when a user explicitly chooses “Save image and text”; deleting a saved document also removes its Cloudinary image.
- Volunteer registration, admin verification, availability and weekly schedule, request queue, WebRTC video calls, call history and session ratings. Consented text requests can be answered by the configured AI helper first. If the AI service fails or does not answer within 60 seconds, the request is sent to the verified human-volunteer queue; users can also request a human immediately. Human acceptance opens the private call.
- Voice can connect users to either the AI live guide or a human volunteer. The live guide keeps the rear camera active, sends a 640px JPEG frame to the backend about every three seconds after the prior reply has been spoken, and checks frames locally with COCO-SSD for possible objects. Local warnings are approximate, may miss hazards, and never tell a user to move or claim a path is clear; the on-device model may download on first use. AI descriptions retry if the provider is unavailable while local checks continue when available. The guide does not replace a cane, guide dog or person and stops its camera on request. Human requests enter the existing queue and open a WebRTC call automatically when accepted.
- Hazard reports, administrator review, verified-hazard map and opt-in geolocation alerts. The map uses configurable OpenStreetMap-compatible tiles.
- Optional hazard-report photos are stored as private Cloudinary assets for administrator review. Users can explicitly save scene, obstacle and currency photos to their private Cloudinary photo library. Document scans and OCR text are saved together only after an explicit save. Analysis images and live-guide frames remain transient unless a user explicitly saves an analysis photo; GPS coordinates and structured application data remain in MongoDB.
- An offline starter knowledge library for common animals, plants, non-living materials and natural resources, with voice-searchable spoken explanations.
- Opt-in Google Maps walking directions and optional spoken walking-route steps from OpenStreetMap, alongside BALA's nearby verified hazard alerts. Spoken guidance requires fresh GPS, pauses when location quality is insufficient, and requests a new route after two reliable fixes place the user more than 40 meters from the mapped path.
- Trusted contacts, SOS history, optional Twilio SMS, real-time in-app notifications and an explicit warning that BALA does not dispatch emergency services.
- Protected admin statistics and views for accounts, volunteers, hazards, feedback, notifications, SOS events and audit logs.
- An account-scoped IndexedDB queue for eligible hazard reports, completed-call feedback and preferences, with idempotency keys and a cached app shell.
- Semantic controls, visible focus states, keyboard navigation, responsive layouts, scrollable app navigation, large text, high contrast and reduced motion settings.
- A short, skippable eye-illustration intro on the landing page, with a deep-space palette, blue iris, pulsing glow, stars and restrained lightning. The eye blinks naturally in the intro and on the landing page. The landing, sign-in and signed-in app screens share a blue-black Milky Way theme with colorful blue, violet, pink, teal and amber stars, glowing headings, animated buttons and eye-mark branding. The intro runs once per browser tab session, finishes in under seven seconds, and is bypassed when reduced motion is preferred.
- A separate, muted login welcome intro plays a cropped segment of the supplied video from after its opening insect shot. Playback is capped at 8.5 seconds, skippable, runs once per browser tab, and is bypassed for reduced-motion preferences.

External capabilities require configuration. AI image analysis needs the backend-only `AI_API_KEY` and `VISION_MODEL`; AI volunteer replies use `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL`. Password recovery needs Resend credentials; SOS text messages need Twilio; production WebRTC on restrictive networks may need coturn REST credentials. Missing services return a clear error or deliver the assistance request to the human queue rather than fabricating an AI response.

To enable image analysis locally with Gemini, add a Gemini API key to `AI_API_KEY` and set `VISION_MODEL=gemini-2.5-flash` in `backend/.env`, then restart the backend. The backend calls Gemini's `generateContent` endpoint with JPEG base64 `inline_data`; the key is sent only in the backend request header. Keep the key out of frontend environment variables and source control.

The Gemini unpaid tier may use submitted images and prompts to improve Google products, and human reviewers may process them. Google advises against submitting personal, sensitive or confidential information to unpaid services. Use only non-personal test images with that tier; review [Google's Gemini API terms](https://ai.google.dev/gemini-api/docs/terms) and data practices before enabling real-user images. Paid-tier data terms differ.

## Requirements

- Node.js 20 or later
- npm 10 or later
- MongoDB 6 or later, locally or through MongoDB Atlas

Camera, microphone and geolocation access require a secure context: use `localhost` in development and HTTPS in production.

## Local setup (Windows PowerShell)

From this folder:

```powershell
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Set `MONGO_URI` and a private random `JWT_SECRET` of at least 32 characters in `backend\.env`. Start MongoDB, then run both applications:

```powershell
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`. The Express API listens on `http://localhost:5000`; its liveness endpoint is `GET /api/health`.

The development command runs the API and Vite in parallel. A valid MongoDB URI is required for the API to start; health and authorization tests do not require a database.

## Environment configuration

See [`backend/.env.example`](./backend/.env.example) and [`frontend/.env.example`](./frontend/.env.example) for the complete variable list. Never commit `.env` files or place server secrets in `VITE_*` variables.

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Private signing key, at least 32 characters |
| `CLIENT_URL` | Exact allowed frontend origins; comma-separated for multiple origins |
| `AI_API_KEY` | Private server-side API key for vision and optional AI volunteer replies |
| `VISION_MODEL` | Gemini image model (for example `gemini-2.5-flash`) |
| `AI_BASE_URL`, `AI_MODEL` | OpenAI-compatible API base and vision model (Gemini defaults in `backend/.env.example`) |
| `UPLOAD_MAX_MB` | Maximum streamed media upload size in MB (250 by default; multipart uploads use temporary backend disk space) |
| `AI_IMAGE_MAX_MB` | Separate maximum AI image-analysis payload size in MB (8 by default) |
| `CLOUDINARY_UPLOAD_MAX_MB` | Cloudinary upload limit in MB (300 by default; actual plan/account limits may be lower) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Backend-only Cloudinary credentials for saved photos, document scans and hazard-report photos; never use `VITE_*` variables for these secrets |
| `RESEND_API_KEY`, `MAIL_FROM` | Optional one-time password-reset email delivery |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Optional SOS SMS delivery to the user's trusted contacts |
| `TURN_URLS`, `TURN_SHARED_SECRET` | Optional coturn REST endpoint and shared signing secret; the API issues one-hour credentials |
| `VITE_API_URL`, `VITE_SOCKET_URL` | Browser-visible API and Socket.IO origins |
| `VITE_MAP_TILE_URL`, `VITE_MAP_ATTRIBUTION` | Optional frontend map tile provider and required attribution |

The default map uses OpenStreetMap tiles and its attribution. Respect the selected provider's usage policy before a public deployment. Do not use a long-lived TURN username/password: the backend derives expiring credentials from the coturn shared secret.

Cloudinary stores explicitly saved image files, not user accounts, passwords, GPS coordinates, reports or other structured records. Those remain in MongoDB. Saved images use authenticated Cloudinary delivery with signed view links; anyone who obtains a signed link may view the image until it is deleted. Delete the saved record to remove its image. Live-guide frames are not retained. Photo, document and online hazard uploads stream to Cloudinary in chunks; confirm the Cloudinary plan and backend temporary disk capacity can support uploads up to the configured limits. Offline hazard-photo attachments remain limited to 5 MB. Configure Cloudinary credentials in the backend environment before enabling these uploads.

## Create the first administrator

Public registration intentionally allows only `USER` and `VOLUNTEER` roles. Register the administrator account, then promote that account directly in MongoDB using a trusted operator session:

```javascript
use bala_accessibility
db.users.updateOne(
  { email: "admin@example.com" },
  { $set: { role: "ADMIN" } }
)
```

Sign out and back in for the new role to take effect. Administrators can verify volunteer profiles and community hazard reports from `/app/admin`.

## Run, test and build

```powershell
npm run test --workspace backend
npm run build
npm audit
```

The Node test suite covers voice intent mapping, Spanish/Telugu/Hindi commands, supported-language validation, image validation, health, request validation, authentication gates and safe 404 responses. Database-backed flows should additionally be exercised against a disposable MongoDB database before deployment.

## Documentation

- [API reference](./API.md)
- [Database models and data handling](./DATA_MODEL.md)
- [Deployment and operational checklist](./DEPLOYMENT.md)

## Important limitations

- BALA does not monitor for a wake word outside the signed-in app. While signed in, supported browsers start speech recognition automatically and pause while BALA speaks. Browser recognition may send audio to the browser's speech service. If that service is unavailable or the browser does not support it, press **Activate BALA** to use on-device Whisper instead.
- Voice commands include “hello assistant,” “go to the home page,” “take me to my dashboard,” “open settings,” “go back,” “read this page for me,” “read the next section,” “repeat that,” “stop speaking,” “scroll down,” “focus field destination,” “type the library into destination,” “open camera,” and “take a photo.” The assistant shows listening, processing, speaking and error states, and provides visible stop, cancel and repeat controls. Say “confirm” to proceed with actions that send, save, call, report, or delete; say “cancel that” to cancel a pending action. Password fields cannot be dictated. Camera use requires browser permission, while file pickers and some native dialogs still require a direct tap or browser confirmation.
- On-device speech recognition performance depends on the device, available memory, and browser audio support. After browser speech recognition reports a network failure, BALA automatically starts its on-device Whisper fallback; microphone permission and the initial model download may be required. Voice controls have visible, keyboard-accessible alternatives.
- Spanish support is being rolled out in phases. Core dashboard/navigation labels, speech, OCR, AI prompts and saved preferences support Spanish now; remaining fixed interface copy and feature instructions still fall back to English while further Spanish localization is completed.
- OCR needs a network connection the first time a language's recognition data is downloaded. OCR runs in the browser; source scans are not stored unless the user explicitly saves the document image and extracted text.
- On-device Whisper downloads its multilingual model the first time you use the fallback. The model is cached by your browser; audio transcription then runs on your device and the audio is not sent to BALA or a speech-recognition service. You need an internet connection for the initial model download and enough device memory to run it. Whisper recording is push-to-talk, with a 15-second limit per recording.
- AI descriptions, obstacle detection, currency extraction and community reports can be wrong or incomplete. Use ordinary mobility aids and verify financial details.
- Spoken walking guidance uses OpenStreetMap geocoding and foot-routing services only after the user starts it; the destination and current coordinates are sent to those services, and GPS updates continue only while guidance is active. Google Maps receives the entered destination and current coordinates only after the user opens its link. Routes and GPS can be inaccurate, hazard reports can be incomplete or out of date, and BALA does not detect every obstacle or prevent collisions. Continue using ordinary mobility aids and verify the route.
- The offline knowledge library is a limited, English-language starter set, not a complete encyclopedia or camera-based object identifier. It does not send lookups to a service.
- Volunteer video calls need camera/microphone permission and working peer connectivity. Configure coturn for networks that cannot connect using STUN alone.
- SOS records an event and can attempt to text configured trusted contacts. It does not contact or dispatch emergency services.
- The application does not store documents unless the user chooses “Save to history.” Saved OCR text can be deleted by its owner.
