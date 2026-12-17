# SigmaGPT

SigmaGPT is a full-stack AI chat application built with React, Vite, Express, MongoDB, and the Google Gemini API. It provides JWT-based authentication, per-user conversation history, real-time Server-Sent Events (SSE) streaming, conversation search and management, and hardened backend security.

**Live Demo:** [chatgpt-frontend-wo4w.onrender.com](https://chatgpt-frontend-wo4w.onrender.com)

## Features

- **JWT Authentication**: Register, sign in, and maintain isolated per-user conversation history with bcrypt password hashing and Bearer JWT verification.
- **Streaming AI Responses (SSE)**: Stream assistant replies token-by-token in real time using Server-Sent Events with multi-turn conversation context and stream cancellation.
- **Chat Management**: Search conversations by title or message content, rename threads inline, delete conversations, and view date-grouped chat history (`Today`, `Yesterday`, `Previous 7 Days`, `Older`).
- **Backend Security**: Zod request validation, tiered rate limiting (`express-rate-limit`), Helmet security headers, strict CORS configuration, secret redaction, and centralized error handling.
- **Responsive UI**: Markdown and syntax-highlighted code rendering with a collapsible mobile navigation drawer.

## Screenshots

| Sign In | Create Account |
|:---:|:---:|
| ![SigmaGPT sign-in screen](Frontend/public/images/Login.png) | ![SigmaGPT account creation screen](Frontend/public/images/Register.png) |

| Empty Dashboard | Active Conversation |
|:---:|:---:|
| ![SigmaGPT empty dashboard](Frontend/public/images/Dashboard.png) | ![SigmaGPT active conversation](Frontend/public/images/Dashboard-Working.png) |

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite, React Markdown, Highlight.js |
| Backend | Node.js, Express 5, Mongoose, Zod, Helmet, express-rate-limit |
| Auth & Security | JWT (`jsonwebtoken`), `bcryptjs` |
| Data | MongoDB |
| AI | Google Gemini API (Streaming & Standard) |

## Project Structure

```text
SigmaGPT/
|-- Backend/
|   |-- config/env.js             # Environment validation and secret redaction
|   |-- middleware/
|   |   |-- auth.js               # JWT signing and Bearer auth middleware
|   |   |-- errorHandler.js       # Centralized error & 404 normalization
|   |   |-- rateLimiter.js        # API, auth, and chat rate limiters
|   |   `-- validate.js           # Zod request validation middleware
|   |-- models/
|   |   |-- Thread.js             # User-scoped conversation schema
|   |   `-- User.js               # User schema with bcrypt hashing
|   |-- routes/
|   |   |-- auth.js               # Register, login, and session verification routes
|   |   `-- chat.js               # Thread management and SSE streaming routes
|   |-- tests/api.test.js         # Backend API & security integration tests
|   |-- utils/
|   |   |-- AppError.js           # Operational error class
|   |   `-- gemini.js             # Gemini SDK client & SSE stream helper
|   |-- app.js                    # Express app factory
|   |-- server.js                 # Database connection and HTTP server startup
|   |-- .env.example
|   `-- package.json
|-- Frontend/
|   |-- src/
|   |   |-- api.js                # Authenticated fetch & SSE stream parser
|   |   |-- AuthPage.jsx          # Sign-in and registration view
|   |   |-- App.jsx               # Session state and context provider
|   |   |-- Chat.jsx              # Streaming Markdown message renderer
|   |   |-- ChatWindow.jsx        # Chat input, stream controls, and account menu
|   |   |-- Sidebar.jsx           # Search, rename, delete, and grouped history
|   |   `-- MyContext.jsx         # Shared application context
|   `-- package.json
`-- README.md
```

## Prerequisites

- Node.js 18 or newer
- MongoDB, local or hosted
- A Google Gemini API key

## Getting Started

1. Install dependencies:

   ```bash
   cd Backend
   npm install

   cd ../Frontend
   npm install
   ```

2. Create `Backend/.env` from `Backend/.env.example`:

   ```env
   PORT=8080
   NODE_ENV=development
   MONGODB_URI=mongodb://127.0.0.1:27017/sigmagpt
   JWT_SECRET=replace_with_a_long_random_secret_at_least_32_characters
   JWT_EXPIRES_IN=7d
   GEMINI_API_KEY=your_google_ai_studio_api_key
   GEMINI_MODEL=gemini-3.5-flash-lite
   CORS_ORIGIN=http://localhost:5173
   ```

3. Start the backend:

   ```bash
   cd Backend
   npm run dev
   ```

   The API listens on `http://localhost:8080`.

4. Start the frontend in another terminal:

   ```bash
   cd Frontend
   npm run dev
   ```

   Open the local URL printed by Vite (typically `http://localhost:5173`).

## API Endpoints

### Authentication (`/api/auth`)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create a user account and return a JWT |
| `POST` | `/api/auth/login` | Authenticate user credentials and return a JWT |
| `GET` | `/api/auth/me` | Return the currently authenticated user |

### Conversations & Streaming (`/api`, requires `Authorization: Bearer <token>`)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/thread?q=...` | List user's conversations (optional search filter) |
| `GET` | `/api/thread/:threadId` | Load messages for a user-owned conversation |
| `PATCH` | `/api/thread/:threadId` | Rename a conversation |
| `DELETE` | `/api/thread/:threadId` | Delete a conversation |
| `POST` | `/api/chat/stream` | Stream assistant response via Server-Sent Events |
| `POST` | `/api/chat` | Non-streaming assistant response |

## Verification Commands

```bash
# Backend tests
cd Backend && npm test

# Frontend lint & production build
cd Frontend && npm run lint && npm run build
```

## Production Deployment

The repository includes a [`render.yaml`](/render.yaml) Blueprint for deploying the
backend and frontend as separate Render services.

1. Create a new Render Blueprint and select this repository.
2. Set the `MONGODB_URI` and `GEMINI_API_KEY` secret values in the Render dashboard.
3. Keep `CORS_ORIGIN` set to the exact frontend origin, or update it if your static
   service uses a custom domain.
4. Update `VITE_API_BASE_URL` if the backend service uses a custom domain.

The backend API is configured as `https://chatgpt-backend-o1k6.onrender.com/api`.
The frontend build includes the `/api` suffix in `VITE_API_BASE_URL`.
