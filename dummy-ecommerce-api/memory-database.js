/**
 * dummy-ecommerce-api — In-Memory Database
 *
 * Pre-seeded arrays acting as the "database" for the demo.
 * All CRUD operations modify these arrays directly.
 * Demonstrates: in-memory data structures, data modeling.
 */

// ── Users ─────────────────────────────────────────────────────────────────────
export const users = [
  {
    id: "usr_001",
    firstName: "Aarav",
    lastName: "Sharma",
    email: "aarav.sharma@example.com",
    passwordHash: "$2b$10$mockhashabcdef123456",
    role: "admin",
    bio: "Full-stack developer and coffee enthusiast.",
    phoneNumber: "+91-9876543210",
    address: { street: "42 MG Road", city: "Bengaluru", pincode: "560001" },
    createdAt: "2025-01-15T08:00:00.000Z",
  },
  {
    id: "usr_002",
    firstName: "Priya",
    lastName: "Nair",
    email: "priya.nair@example.com",
    passwordHash: "$2b$10$mockhashxyz789012",
    role: "customer",
    bio: "Interior designer with a love for gadgets.",
    phoneNumber: "+91-9123456780",
    address: { street: "7 Marine Drive", city: "Mumbai", pincode: "400020" },
    createdAt: "2025-03-22T10:30:00.000Z",
  },
  {
    id: "usr_003",
    firstName: "Rohan",
    lastName: "Mehta",
    email: "rohan.mehta@example.com",
    passwordHash: "$2b$10$mockhash345678",
    role: "customer",
    bio: "Photographer and travel blogger.",
    phoneNumber: "+91-9988776655",
    address: { street: "15 Connaught Place", city: "New Delhi", pincode: "110001" },
    createdAt: "2025-06-01T14:00:00.000Z",
  },
];

// ── Products ──────────────────────────────────────────────────────────────────
export const products = [
  {
    id: "prd_001",
    name: "Mechanical Keyboard Pro X",
    description: "TKL layout, RGB backlit, Cherry MX Brown switches.",
    price: 7499,
    category: "Electronics",
    stock: 45,
    tags: ["keyboard", "mechanical", "rgb", "gaming"],
    imageUrl: "https://example.com/images/keyboard-pro-x.jpg",
    sellerId: "usr_001",
    createdAt: "2025-02-10T09:00:00.000Z",
  },
  {
    id: "prd_002",
    name: "Noise-Cancelling Earbuds Z5",
    description: "ANC, 40hr battery, multipoint Bluetooth 5.3.",
    price: 4999,
    category: "Electronics",
    stock: 120,
    tags: ["earbuds", "anc", "wireless", "audio"],
    imageUrl: "https://example.com/images/earbuds-z5.jpg",
    sellerId: "usr_001",
    createdAt: "2025-04-05T11:15:00.000Z",
  },
  {
    id: "prd_003",
    name: "Minimalist Leather Wallet",
    description: "RFID-blocking, 6-card slots, full-grain leather.",
    price: 1299,
    category: "Accessories",
    stock: 200,
    tags: ["wallet", "leather", "rfid", "minimalist"],
    imageUrl: "https://example.com/images/leather-wallet.jpg",
    sellerId: "usr_002",
    createdAt: "2025-05-18T07:45:00.000Z",
  },
  {
    id: "prd_004",
    name: "Portable SSD 1TB",
    description: "USB-C 3.2 Gen 2, 1050MB/s read, shock-resistant.",
    price: 5999,
    category: "Electronics",
    stock: 82,
    tags: ["ssd", "storage", "portable", "usb-c"],
    imageUrl: "https://example.com/images/portable-ssd.jpg",
    sellerId: "usr_001",
    createdAt: "2025-06-12T16:00:00.000Z",
  },
];

// ── Carts ─────────────────────────────────────────────────────────────────────
export const carts = [
  {
    userId: "usr_002",
    items: [
      { productId: "prd_001", quantity: 1, priceAtAdd: 7499 },
      { productId: "prd_003", quantity: 2, priceAtAdd: 1299 },
    ],
    updatedAt: "2025-07-10T12:00:00.000Z",
  },
  {
    userId: "usr_003",
    items: [
      { productId: "prd_002", quantity: 1, priceAtAdd: 4999 },
    ],
    updatedAt: "2025-07-11T08:30:00.000Z",
  },
];

// ── Payments ──────────────────────────────────────────────────────────────────
export const payments = [
  {
    id: "pay_001",
    userId: "usr_002",
    items: [
      { productId: "prd_004", quantity: 1, price: 5999 },
    ],
    totalAmount: 5999,
    paymentMethod: "UPI",
    upiId: "priya@oksbi",
    status: "success",
    processedAt: "2025-07-08T10:00:00.000Z",
  },
];

// ── ID generator ──────────────────────────────────────────────────────────────
export function generateId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
}
