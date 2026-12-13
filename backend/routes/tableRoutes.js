const express = require('express');
const { list, create, update, remove, status } = require('../controllers/tableController');
const { requireAuth, resolveTenant, requireRole } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.use(requireAuth, resolveTenant, apiLimiter);
const canManage = requireRole('owner', 'manager');
router.get('/', list);
router.post('/', canManage, create);
router.put('/:tableId', canManage, update);
router.delete('/:tableId', canManage, remove);
router.patch('/:tableId/status', canManage, status);

module.exports = router;
