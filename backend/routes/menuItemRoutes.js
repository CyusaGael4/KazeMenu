const express = require('express');
const { list, create, update, remove, availability } = require('../controllers/menuItemController');
const { requireAuth, resolveTenant, requireRole } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.use(requireAuth, resolveTenant, apiLimiter);
const canManage = requireRole('owner', 'manager', 'staff');
router.get('/', list);
router.post('/', canManage, create);
router.put('/:itemId', canManage, update);
router.delete('/:itemId', requireRole('owner', 'manager'), remove);
router.patch('/:itemId/availability', canManage, availability);

module.exports = router;
