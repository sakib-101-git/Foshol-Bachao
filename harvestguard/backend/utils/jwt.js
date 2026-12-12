// JWT helpers and the auth middleware used by every protected route.
const jwt = require('jsonwebtoken');

function createAuth({ jwtSecret, jwtExpiresIn = '7d' }) {
  function generateToken(user) {
    return jwt.sign({ id: user.id, email: user.email }, jwtSecret, { expiresIn: jwtExpiresIn });
  }

  function verifyToken(token) {
    try {
      return jwt.verify(token, jwtSecret);
    } catch {
      return null;
    }
  }

  // Rejects requests without a valid "Authorization: Bearer <jwt>" header.
  function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const payload = token ? verifyToken(token) : null;
    if (!payload || !payload.id) {
      return res.status(401).json({
        error: 'Please log in again',
        errorBn: 'অনুগ্রহ করে আবার লগইন করুন',
      });
    }
    req.user = { id: payload.id, email: payload.email };
    next();
  }

  return { generateToken, verifyToken, authMiddleware };
}

module.exports = { createAuth };
