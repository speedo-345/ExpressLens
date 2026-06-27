import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  id: { type: String, unique: true, default: () => `usr_${Date.now().toString(36)}` },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  role: { type: String, default: 'customer' },
  bio: String,
  phoneNumber: String,
  address: {
    street: String,
    city: String,
    pincode: String
  }
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
