import { Product } from '../models/Product.js';

export async function listProducts(req, res) {
  try {
    const products = await Product.find({}, '-_id -__v');
    res.json({ success: true, count: products.length, products });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getProductById(req, res) {
  try {
    const { id } = req.params;
    const product = await Product.findOne({ id }, '-_id -__v');
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${id}' not found.` });
    }
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function createProduct(req, res) {
  try {
    const { name, description, price, category, stock, tags, imageUrl, sellerId } = req.body;

    if (!name || typeof name !== 'string') {
      return res.status(400).json({ success: false, error: 'Product name is required.' });
    }
    if (typeof price !== 'number' || price <= 0) {
      return res.status(400).json({ success: false, error: 'A valid price > 0 is required.' });
    }
    if (!sellerId) {
      return res.status(400).json({ success: false, error: 'sellerId is required.' });
    }

    const newProduct = await Product.create({
      name,
      description: description || '',
      price,
      category: category || 'Uncategorized',
      stock: stock || 0,
      tags: tags || [],
      imageUrl: imageUrl || null,
      sellerId
    });

    const prodObj = newProduct.toObject();
    delete prodObj._id;
    delete prodObj.__v;

    res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      product: prodObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function updateProduct(req, res) {
  try {
    const { id } = req.params;
    const updates = req.body;
    
    delete updates.id;
    delete updates.sellerId;

    const product = await Product.findOneAndUpdate({ id }, updates, { new: true, select: '-_id -__v' });
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${id}' not found.` });
    }

    res.json({ success: true, message: 'Product updated.', product });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function deleteProduct(req, res) {
  try {
    const { id } = req.params;
    const product = await Product.findOneAndDelete({ id });
    if (!product) {
      return res.status(404).json({ success: false, error: `Product '${id}' not found.` });
    }
    res.json({ success: true, message: `Product '${id}' deleted successfully.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
