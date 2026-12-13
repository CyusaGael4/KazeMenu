const express = require('express');
const { list, create, update, remove } = require('../controllers/categoryController');
const { requireAuth, resolveTenant, requireRole } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.use(requireAuth, resolveTenant, apiLimiter);
const canManage = requireRole('owner', 'manager');
router.get('/', list);
router.post('/', canManage, create);
router.put('/:categoryId', canManage, update);
router.delete('/:categoryId', canManage, remove);

module.exports = router;
