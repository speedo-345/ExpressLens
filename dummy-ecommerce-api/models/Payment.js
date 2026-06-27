import mongoose from 'mongoose';

const paymentItemSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  quantity: { type: Number, required: true },
  price: { type: Number, required: true }
});

const paymentSchema = new mongoose.Schema({
  id: { type: String, unique: true, default: () => `pay_${Date.now().toString(36)}` },
  userId: { type: String, required: true },
  items: [paymentItemSchema],
  totalAmount: { type: Number, required: true },
  paymentMethod: { type: String, required: true },
  upiId: String,
  status: { type: String, default: 'success' },
  processedAt: { type: Date, default: Date.now }
});

export const Payment = mongoose.model('Payment', paymentSchema);
