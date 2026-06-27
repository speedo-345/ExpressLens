import mongoose from 'mongoose';

const productSchema = new mongoose.Schema({
  id: { type: String, unique: true, default: () => `prd_${Date.now().toString(36)}` },
  name: { type: String, required: true },
  description: String,
  price: { type: Number, required: true },
  category: String,
  stock: { type: Number, default: 0 },
  tags: [String],
  imageUrl: String,
  sellerId: { type: String, required: true }
}, { timestamps: true });

export const Product = mongoose.model('Product', productSchema);
