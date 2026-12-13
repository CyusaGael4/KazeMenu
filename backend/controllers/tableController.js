const ApiError = require('../utils/ApiError');
const DiningTable = require('../models/DiningTable');

const EDITABLE_FIELDS = ['tableName', 'tableNumber', 'isActive'];

const pickEditable = (body = {}) => {
  const updates = {};
  for (const field of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) updates[field] = body[field];
  }
  return updates;
};

const list = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;

    const [tables, total] = await Promise.all([
      DiningTable.find({ restaurantId: req.restaurantId })
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      DiningTable.countDocuments({ restaurantId: req.restaurantId }),
    ]);

    res.json({
      success: true,
      data: tables,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (e) { next(e); }
};

const create = async (req, res, next) => {
  try {
    const { tableName, tableNumber, isActive } = req.body;
    if (typeof tableName !== 'string' || typeof tableNumber !== 'string' || !tableName.trim() || !tableNumber.trim()) {
      throw new ApiError(400, 'tableName and tableNumber are required');
    }
    const table = await DiningTable.create({
      restaurantId: req.restaurantId,
      tableName,
      tableNumber,
      isActive: isActive !== false,
    });
    res.status(201).json({ success: true, data: table });
  } catch (e) {
    if (e.code === 11000) return next(new ApiError(409, 'Table number already exists'));
    next(e);
  }
};

const update = async (req, res, next) => {
  try {
    const updates = pickEditable(req.body);
    if (Object.keys(updates).length === 0) throw new ApiError(400, 'No valid fields to update');
    const table = await DiningTable.findOneAndUpdate(
      { _id: req.params.tableId, restaurantId: req.restaurantId },
      updates,
      { new: true, runValidators: true }
    );
    if (!table) throw new ApiError(404, 'Table not found');
    res.json({ success: true, data: table });
  } catch (e) {
    if (e.code === 11000) return next(new ApiError(409, 'Table number already exists'));
    next(e);
  }
};

const remove = async (req, res, next) => {
  try {
    const table = await DiningTable.findOneAndDelete({ _id: req.params.tableId, restaurantId: req.restaurantId });
    if (!table) throw new ApiError(404, 'Table not found');
    res.json({ success: true, message: 'Table deleted' });
  } catch (e) { next(e); }
};

const status = async (req, res, next) => {
  try {
    if (typeof req.body.isActive !== 'boolean') throw new ApiError(400, 'isActive must be true or false');
    const table = await DiningTable.findOneAndUpdate(
      { _id: req.params.tableId, restaurantId: req.restaurantId },
      { isActive: req.body.isActive },
      { new: true, runValidators: true }
    );
    if (!table) throw new ApiError(404, 'Table not found');
    res.json({ success: true, data: table });
  } catch (e) { next(e); }
};

module.exports = { list, create, update, remove, status };
