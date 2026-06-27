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

const app = express();
const PORT = 3000;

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
  geminiApiKey: process.env.GEMINI_API_KEY || 'YOUR_GEMINI_API_KEY_HERE',
});

app.listen(PORT, () => {
  console.log(`\n🚀 Test server running at http://localhost:${PORT}`);
  console.log(`🔍 ExpressLens UI at http://localhost:${PORT}/docs\n`);
});
