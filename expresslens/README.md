# 🔍 ExpressLens — Zero-Config AI API Explorer

**ExpressLens** is a plug-and-play middleware for Express.js that automatically generates a beautiful, Postman-like testing UI for all your routes — with AI-powered test data generation via Google Gemini.

---

## ⚡ Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Add your Gemini API key

In `test-server.js`, find this line:
```js
expresslens(app, { geminiApiKey: 'YOUR_GEMINI_API_KEY_HERE' });
```
Replace with your key from [Google AI Studio](https://aistudio.google.com/app/apikey) (free tier works).

### 3. Build the UI (one time only)

```bash
npm run build:ui
```

### 4. Start the server

```bash
npm start
```

### 5. Open the UI

Visit: **http://localhost:3000/docs**

---

## 🏗️ Architecture

```
expresslens/
├── test-server.js          # Demo Express server (your routes go here)
├── backend/
│   ├── index.js            # Core middleware (route extractor + static UI server)
│   └── llm.js              # Gemini AI engine with caching
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Full React UI (Postman-style dark interface)
│   │   └── main.jsx        # Entry point
│   └── package.json
└── package.json
```

---

## 🔧 How It Works

### Pillar 1 — JS Reflection (Memory Reader)
ExpressLens dives into `app._router.stack` to extract every registered route. It uses JavaScript's `.toString()` to read the live function code from memory — no file parsing needed.

### Pillar 2 — Gemini AI (Payload Generator)
When you click **"Generate with AI"**, ExpressLens sends the route's source code to Gemini 1.5 Flash with a prompt to extract all `req.body` fields and generate realistic dummy data. Results are cached in memory to avoid repeat API calls.

### Pillar 3 — Pre-built React UI
The React interface is compiled ahead of time (`npm run build:ui`) and served as static files. Load time: ~50ms.

---

## 🔌 Use in Your Own Project

Copy the `backend/` folder and `frontend/dist/` folder to your project. Then add one line:

```js
const expresslens = require('./backend/index');
expresslens(app, { geminiApiKey: process.env.GEMINI_API_KEY });
```

> ⚠️ Call this **after** all your routes are registered.

---

## 🌐 Endpoints

| Endpoint | Description |
|---|---|
| `GET /docs` | The ExpressLens UI |
| `GET /__expresslens_routes` | Returns all extracted routes as JSON |
| `POST /__expresslens_analyze` | AI payload generation via Gemini |

---

## 📝 Notes

- Uses **Gemini 1.5 Flash** (free tier) — no paid plan needed
- All requests are made with native `fetch` — no SDKs, no LangChain
- In-memory caching means Gemini is only called **once per route per session**
- Safe for development only — do not expose `/docs` in production
