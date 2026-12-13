const express = require('express');
const { getOrders, getOrderById, updateOrderStatus, cancelOrder } = require('../controllers/orderController');
const { requireAuth, resolveTenant } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.use(requireAuth, resolveTenant, apiLimiter);

// GET /api/orders - List orders for the authenticated restaurant
router.get('/', getOrders);

// GET /api/orders/:orderId - Get single order detail
router.get('/:orderId', getOrderById);

// PATCH /api/orders/:orderId/status - Update order status
router.patch('/:orderId/status', updateOrderStatus);

// PATCH /api/orders/:orderId/cancel - Cancel an order
router.patch('/:orderId/cancel', cancelOrder);

module.exports = router;
