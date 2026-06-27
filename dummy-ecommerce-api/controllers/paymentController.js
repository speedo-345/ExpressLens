import { Payment } from '../models/Payment.js';
import { Cart } from '../models/Cart.js';
import { User } from '../models/User.js';

export async function checkout(req, res) {
  try {
    const { userId, paymentMethod, upiId } = req.body;

    if (!userId) return res.status(400).json({ success: false, error: 'userId is required.' });
    if (!paymentMethod) return res.status(400).json({ success: false, error: 'paymentMethod is required.' });

    const user = await User.findOne({ id: userId });
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

    const cart = await Cart.findOne({ userId });
    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ success: false, error: 'Cart is empty. Nothing to checkout.' });
    }

    if (paymentMethod === 'UPI' && !upiId) {
      return res.status(400).json({ success: false, error: 'upiId is required for UPI payments.' });
    }

    // Calculate total
    let totalAmount = 0;
    cart.items.forEach(item => {
      totalAmount += (item.priceAtAdd || 0) * item.quantity;
    });

    // Mock processing delay
    await new Promise((resolve) => setTimeout(resolve, 800));

    // Create payment record
    const payment = await Payment.create({
      userId,
      items: cart.items.map(i => ({ productId: i.productId, quantity: i.quantity, price: i.priceAtAdd })),
      totalAmount,
      paymentMethod,
      upiId: upiId || null,
      status: 'success'
    });

    // Empty cart
    cart.items = [];
    await cart.save();

    const payObj = payment.toObject();
    delete payObj._id;
    delete payObj.__v;

    res.status(201).json({
      success: true,
      message: 'Payment processed successfully.',
      payment: payObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getPaymentHistory(req, res) {
  try {
    const { userId } = req.params;
    const history = await Payment.find({ userId }, '-_id -__v').sort({ processedAt: -1 });
    res.json({ success: true, count: history.length, payments: history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
