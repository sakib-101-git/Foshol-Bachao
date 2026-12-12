// Authentication routes: register, login, current user
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { hashPassword, comparePassword } = require('../utils/hash');

const DEMO = { email: 'demo@harvestguard.com', password: 'demo123', id: 'demo-farmer-001' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const publicUser = ({ passwordHash, ...user }) => user;

module.exports = function authRoutes({ store, auth, config }) {
  const router = express.Router();

  router.post('/register', async (req, res) => {
    try {
      const { email, phone, password, name, preferredLanguage = 'bn' } = req.body || {};
      if (!email || !password || !name) {
        return res.status(400).json({ error: 'Missing required fields', errorBn: 'প্রয়োজনীয় তথ্য অনুপস্থিত' });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      if (!EMAIL_RE.test(normalizedEmail)) {
        return res.status(400).json({ error: 'Invalid email address', errorBn: 'ইমেইল ঠিকানা সঠিক নয়' });
      }
      if (String(password).length < 6) {
        return res.status(400).json({
          error: 'Password must be at least 6 characters',
          errorBn: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে',
        });
      }

      let user;
      try {
        user = await store.createUser({
          id: uuidv4(),
          email: normalizedEmail,
          phone: phone ? String(phone).trim() : '',
          passwordHash: await hashPassword(String(password)),
          name: String(name).trim(),
          preferredLanguage: preferredLanguage === 'en' ? 'en' : 'bn',
        });
      } catch (err) {
        if (err.code === 'DUPLICATE_EMAIL') {
          return res.status(409).json({ error: 'Email already registered', errorBn: 'এই ইমেইল ইতিমধ্যে নিবন্ধিত' });
        }
        throw err;
      }

      res.status(201).json({
        message: 'Registration successful',
        messageBn: 'নিবন্ধন সফল হয়েছে',
        token: auth.generateToken(user),
        user: publicUser(user),
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Server error', errorBn: 'সার্ভার ত্রুটি' });
    }
  });

  router.post('/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password required', errorBn: 'ইমেইল এবং পাসওয়ার্ড প্রয়োজন' });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      let user = await store.findUserByEmail(normalizedEmail);

      // The shared demo account is created on first use.
      if (!user && config.enableDemoAccount && normalizedEmail === DEMO.email && password === DEMO.password) {
        try {
          user = await store.createUser({
            id: DEMO.id,
            email: DEMO.email,
            phone: '+8801712345678',
            passwordHash: await hashPassword(DEMO.password),
            name: 'Demo Farmer',
            preferredLanguage: 'bn',
          });
        } catch (err) {
          if (err.code !== 'DUPLICATE_EMAIL') throw err;
          user = await store.findUserByEmail(DEMO.email); // created by a parallel request
        }
      }

      if (!user || !(await comparePassword(String(password), user.passwordHash))) {
        return res.status(401).json({ error: 'Invalid email or password', errorBn: 'ভুল ইমেইল বা পাসওয়ার্ড' });
      }

      res.json({
        message: 'Login successful',
        messageBn: 'লগইন সফল',
        token: auth.generateToken(user),
        user: publicUser(user),
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Server error', errorBn: 'সার্ভার ত্রুটি' });
    }
  });

  router.get('/me', auth.authMiddleware, async (req, res) => {
    try {
      const user = await store.findUserById(req.user.id);
      if (!user) return res.status(401).json({ error: 'Please log in again', errorBn: 'অনুগ্রহ করে আবার লগইন করুন' });
      res.json({ user: publicUser(user) });
    } catch (err) {
      console.error('Get user error:', err);
      res.status(500).json({ error: 'Server error' });
    }
  });

  return router;
};
