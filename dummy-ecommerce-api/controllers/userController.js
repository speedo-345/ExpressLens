import { User } from '../models/User.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isStrongPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8;
}

export async function listUsers(req, res) {
  try {
    const users = await User.find({}, '-passwordHash -_id -__v');
    res.json({ success: true, count: users.length, users });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getUserById(req, res) {
  try {
    const { id } = req.params;
    const user = await User.findOne({ id }, '-passwordHash -_id -__v');
    if (!user) {
      return res.status(404).json({ success: false, error: `User '${id}' not found.` });
    }
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function registerUser(req, res) {
  try {
    const { firstName, lastName, email, password, role, avatarUrl, bio, phoneNumber } = req.body;

    if (!firstName || typeof firstName !== 'string') {
      return res.status(400).json({ success: false, error: 'firstName is required.' });
    }
    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, error: 'A valid email address is required.' });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ success: false, error: `Email '${email}' is already registered.` });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({ success: false, error: 'Password must be at least 8 characters.' });
    }

    const newUser = await User.create({
      firstName,
      lastName: lastName || '',
      email,
      passwordHash: `$2b$10$mock_${Buffer.from(password).toString('base64').slice(0, 16)}`,
      role: role || 'customer',
      bio: bio || '',
      phoneNumber: phoneNumber || '',
      avatarUrl: avatarUrl || null,
      address: {}
    });

    const userObj = newUser.toObject();
    delete userObj.passwordHash;
    delete userObj._id;
    delete userObj.__v;

    res.status(201).json({
      success: true,
      message: 'User registered successfully.',
      user: userObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function loginUser(req, res) {
  try {
    const { email, password, rememberMe } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'email and password are required.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }

    const token = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${Buffer.from(
      JSON.stringify({ sub: user.id, role: user.role, exp: Date.now() + 86400000 })
    ).toString('base64')}.MOCK_SIGNATURE`;

    const userObj = user.toObject();
    delete userObj.passwordHash;
    delete userObj._id;
    delete userObj.__v;

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      expiresIn: rememberMe ? '30d' : '1d',
      user: userObj,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function updateUser(req, res) {
  try {
    const { id } = req.params;
    const updates = req.body;
    
    // Prevent sensitive field updates directly
    delete updates.id;
    delete updates.passwordHash;
    delete updates.email;

    const user = await User.findOneAndUpdate({ id }, updates, { new: true, select: '-passwordHash -_id -__v' });
    if (!user) {
      return res.status(404).json({ success: false, error: `User '${id}' not found.` });
    }

    res.json({ success: true, message: 'Profile updated.', user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function deleteUser(req, res) {
  try {
    const { id } = req.params;
    const user = await User.findOneAndDelete({ id });
    if (!user) {
      return res.status(404).json({ success: false, error: `User '${id}' not found.` });
    }
    res.json({ success: true, message: `User '${id}' deleted successfully.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}
