/**
 * dummy-ecommerce-api — Server Entry Point (server.js)
 *
 * A fully mocked E-Commerce backend running on port 3001.
 * Mount expresslens on /docs to activate the AI-powered API explorer.
 *
 * Run: node server.js
 * View docs: http://localhost:3001/docs
 */

import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';

import expresslens from 'expresslens';


// ── Import controllers ────────────────────────────────────────────────────────
import { listUsers, getUserById, registerUser, loginUser, updateUser, deleteUser } from './controllers/userController.js';
import { listProducts, getProductById, createProduct, updateProduct, deleteProduct } from './controllers/productController.js';
import { getCart, addToCart, removeFromCart } from './controllers/cartController.js';
import { checkout, getPaymentHistory } from './controllers/paymentController.js';

const app = express();
const PORT = 3000;

app.use(express.json());

// ─────────────────────────────────────────────
// USER ROUTES  (5 endpoints)
// ─────────────────────────────────────────────
app.get('/api/users',                listUsers);
app.get('/api/users/:id',            getUserById);
app.post('/api/users/register',      registerUser);
app.post('/api/users/login',         loginUser);
app.put('/api/users/:id',            updateUser);
app.delete('/api/users/:id',         deleteUser);

// ─────────────────────────────────────────────
// PRODUCT ROUTES  (5 endpoints)
// ─────────────────────────────────────────────
app.get('/api/products',             listProducts);
app.get('/api/products/:id',         getProductById);
app.post('/api/products',            createProduct);
app.put('/api/products/:id',         updateProduct);
app.delete('/api/products/:id',      deleteProduct);

// ─────────────────────────────────────────────
// CART ROUTES  (3 endpoints)
// ─────────────────────────────────────────────
app.get('/api/cart/:userId',         getCart);
app.post('/api/cart/add',            addToCart);
app.delete('/api/cart/remove',       removeFromCart);

// ─────────────────────────────────────────────
// PAYMENT ROUTES  (2 endpoints)
// ─────────────────────────────────────────────
app.post('/api/payments/checkout',   checkout);
app.get('/api/payments/:userId',     getPaymentHistory);

// ─────────────────────────────────────────────
// MOUNT EXPRESSLENS ← one line to rule them all
// ─────────────────────────────────────────────

expresslens(app, {
  ai: {
    baseURL: 'https://api.groq.com/openai/v1',
    apiKey: process.env.GROQ_API_KEY || 'YOUR_GROQ_API_KEY_HERE',
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  },
  jwtSecret: process.env.JWT_SECRET || 'super_secret_dummy_key_123',
});

// ─────────────────────────────────────────────
// START
// ─────────────────────────────────────────────
mongoose.connect('mongodb://127.0.0.1:27017/expresslens_demo')
.then(() => {
  console.log('📦 Connected to MongoDB (expresslens_demo)');
  app.listen(PORT, () => {
    console.log(`\n🛒 Dummy E-Commerce API running at http://localhost:${PORT}`);
    console.log(`🔍 ExpressLens UI at  http://localhost:${PORT}/docs`);
    console.log(`\n📋 Endpoints:`);
    console.log(`   Users    → GET/POST/PUT  /api/users/*`);
    console.log(`   Products → GET/POST/PUT/DELETE /api/products/*`);
    console.log(`   Cart     → GET/POST/DELETE /api/cart/*`);
    console.log(`   Payments → POST/GET /api/payments/*\n`);
  });
})
.catch((err) => {
  console.error('❌ MongoDB Connection Error:', err);
});
