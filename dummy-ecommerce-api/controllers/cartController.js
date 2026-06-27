import { Cart } from '../models/Cart.js';
import { Product } from '../models/Product.js';

export async function getCart(req, res) {
  try {
    const { userId } = req.params;
    const cart = await Cart.findOne({ userId }, '-_id -__v');
    if (!cart) {
      return res.json({ success: true, message: 'Cart is empty.', cart: { userId, items: [] } });
    }
    res.json({ success: true, cart });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function addToCart(req, res) {
  try {
    const { userId, productId, quantity } = req.body;

    if (!userId || !productId) {
      return res.status(400).json({ success: false, error: 'userId and productId are required.' });
    }
    const qty = typeof quantity === 'number' && quantity > 0 ? quantity : 1;

    const product = await Product.findOne({ id: productId });
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${productId}' not found.` });
    }
    if (product.stock < qty) {
      return res.status(400).json({ success: false, error: `Insufficient stock. Only ${product.stock} left.` });
    }

    let cart = await Cart.findOne({ userId });
    if (!cart) {
      cart = new Cart({ userId, items: [] });
    }

    const existingItemIndex = cart.items.findIndex(i => i.productId === productId);
    if (existingItemIndex > -1) {
      cart.items[existingItemIndex].quantity += qty;
    } else {
      cart.items.push({ productId, quantity: qty, priceAtAdd: product.price });
    }

    await cart.save();

    const cartObj = cart.toObject();
    delete cartObj._id;
    delete cartObj.__v;

    res.json({
      success: true,
      message: 'Item added to cart.',
      cart: cartObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function removeFromCart(req, res) {
  try {
    const { userId, productId } = req.body;

    if (!userId || !productId) {
      return res.status(400).json({ success: false, error: 'userId and productId are required.' });
    }

    const cart = await Cart.findOne({ userId });
    if (!cart) {
      return res.status(404).json({ success: false, error: `Cart for user '${userId}' not found.` });
    }

    cart.items = cart.items.filter(i => i.productId !== productId);
    await cart.save();

    const cartObj = cart.toObject();
    delete cartObj._id;
    delete cartObj.__v;

    res.json({
      success: true,
      message: 'Item removed from cart.',
      cart: cartObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
