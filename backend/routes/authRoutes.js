const express = require('express');
const { body } = require('express-validator');
const { register, login, logout, me } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const passwordRules = () => body('password')
  .isString()
  .withMessage('Password must be text')
  .isLength({ min: 8, max: 72 })
  .withMessage('Password must be between 8 and 72 characters')
  .matches(/[A-Za-z]/)
  .withMessage('Password must include at least one letter')
  .matches(/[0-9]/)
  .withMessage('Password must include at least one number');

router.post(
  '/register',
  authLimiter,
  [
    body('email').trim().isEmail().withMessage('Valid email is required').isLength({ max: 254 }),
    passwordRules(),
    body('restaurantName').trim().isLength({ min: 1, max: 120 }).withMessage('Restaurant name is required'),
    body('phone').trim().isLength({ min: 7, max: 30 }).withMessage('Valid phone number is required'),
    body('acceptTerms').custom((value) => value === true).withMessage('Terms & Conditions must be accepted'),
    body('acceptPrivacy').custom((value) => value === true).withMessage('Privacy Policy must be accepted'),
  ],
  register
);

router.post(
  '/login',
  authLimiter,
  [
    body('email').trim().isEmail().withMessage('Valid email is required').isLength({ max: 254 }),
    body('password').isString().isLength({ min: 1, max: 200 }).withMessage('Password is required'),
  ],
  login
);

router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);

// Hands the browser a CSRF token. Safe to call before login.
router.get('/csrf', (req, res) => {
  res.status(200).json({ success: true, data: { csrfToken: req.csrfToken } });
});

module.exports = router;
