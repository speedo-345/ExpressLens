/**
 * ExpressLens — Test Server (test-server.js)
 *
 * A dummy Express server with realistic MERN-style routes to demonstrate
 * how ExpressLens works. Mount it in one line and you get a full API explorer.
 *
 * Run: node test-server.js  (or: npm start / npm run dev)
 *
 * Uses ES Modules (import/export) — requires "type":"module" in package.json.
 */

import express from 'express';
import expresslens from './backend/index.js';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Load local settings before configuring ExpressLens. Keep the legacy backend
// env-file location supported for existing local setups.
const projectDir = dirname(fileURLToPath(import.meta.url));
const envFile = join(projectDir, '.env');
for (const candidate of [envFile, join(projectDir, 'backend', '.env')]) {
  if (existsSync(candidate)) process.loadEnvFile(candidate);
}

// The demo is loopback-only, so provision one stable local password on first
// run and save it in the ignored project .env file. Existing env values win.
if (!process.env.EXPRESSLENS_ACCESS_KEY) {
  process.env.EXPRESSLENS_ACCESS_KEY = randomBytes(32).toString('hex');
}

const envContents = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
if (!/^\s*(?:export\s+)?EXPRESSLENS_ACCESS_KEY\s*=\s*\S.*$/m.test(envContents)) {
  const separator = envContents && !/[\r\n]$/.test(envContents) ? '\n' : '';
  appendFileSync(envFile, `${separator}EXPRESSLENS_ACCESS_KEY=${process.env.EXPRESSLENS_ACCESS_KEY}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

console.log('\n🔐 Local ExpressLens login');
console.log('Username: expresslens');
console.log(`Password: ${process.env.EXPRESSLENS_ACCESS_KEY}`);
console.log('This password is saved in the ignored expresslens/.env file. Keep it private.\n');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// ─────────────────────────────────────────────
// ROUTE 1: POST /api/auth/login
// ─────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
  const email = req.body.email;
  const password = req.body.password;
  const rememberMe = req.body.rememberMe;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  res.json({
    success: true,
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    user: { id: '64abc123', email, rememberMe: rememberMe || false },
  });
});

// ─────────────────────────────────────────────
// ROUTE 2: POST /api/users/register
// ─────────────────────────────────────────────
app.post('/api/users/register', (req, res) => {
  const { firstName, lastName, email, password, role, avatarUrl } = req.body;

  if (!firstName || !email || !password) {
    return res.status(400).json({ error: 'firstName, email, and password are required' });
  }

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    userId: 'mongo_id_here',
    profile: { firstName, lastName, email, role: role || 'user', avatarUrl },
  });
});

// ─────────────────────────────────────────────
// ROUTE 3: POST /api/products/create
// ─────────────────────────────────────────────
app.post('/api/products/create', (req, res) => {
  const { name, description, price, category, stock, tags, imageUrl } = req.body;

  if (!name || !price || !category) {
    return res.status(400).json({ error: 'name, price, and category are required' });
  }

  res.status(201).json({
    success: true,
    product: {
      id: 'prod_001',
      name,
      description,
      price: parseFloat(price),
      category,
      stock: stock || 0,
      tags: tags || [],
      imageUrl,
      createdAt: new Date().toISOString(),
    },
  });
});

// ─────────────────────────────────────────────
// ROUTE 4: PUT /api/users/profile
// ─────────────────────────────────────────────
app.put('/api/users/profile', (req, res) => {
  const { userId, bio, phoneNumber, address, socialLinks } = req.body;

  if (!userId) {
    return res.status(400).json({ error: 'userId is required' });
  }

  res.json({
    success: true,
    message: 'Profile updated',
    updated: { userId, bio, phoneNumber, address, socialLinks },
  });
});

// ─────────────────────────────────────────────
// ROUTE 5: GET /api/products
// ─────────────────────────────────────────────
app.get('/api/products', (_req, res) => {
  res.json({
    success: true,
    products: [
      { id: 'prod_001', name: 'Sample Widget', price: 19.99, category: 'tools' },
    ],
  });
});

// ─────────────────────────────────────────────
// MOUNT EXPRESSLENS — one line is all you need
// ─────────────────────────────────────────────
expresslens(app, {
  accessKey: process.env.EXPRESSLENS_ACCESS_KEY,
  jwtSecret: process.env.JWT_SECRET,
  ai: {
    baseURL: process.env.EXPRESSLENS_AI_BASE_URL,
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.GROQ_MODEL,
  },
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🚀 Test server running at http://127.0.0.1:${PORT}`);
  console.log(`🔍 ExpressLens UI at http://127.0.0.1:${PORT}/docs/\n`);
});
