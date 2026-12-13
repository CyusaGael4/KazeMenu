const ApiError = require('../utils/ApiError');
const MenuItem = require('../models/MenuItem');
const Category = require('../models/Category');
const { escapeRegex } = require('../utils/escapeRegex');

const EDITABLE_FIELDS = ['categoryId', 'name', 'description', 'price', 'image', 'isAvailable'];
const MAX_PRICE = 10000000;

const pickEditable = (body = {}) => {
  const updates = {};
  for (const field of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) updates[field] = body[field];
  }
  return updates;
};

const parsePrice = (value) => {
  const price = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE) {
    throw new ApiError(400, `Price must be a number between 0 and ${MAX_PRICE}`);
  }
  return price;
};

const list = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;

    const filter = { restaurantId: req.restaurantId };
    if (req.query.categoryId) filter.categoryId = req.query.categoryId;
    if (req.query.isAvailable !== undefined) filter.isAvailable = req.query.isAvailable === 'true';
    if (req.query.search) {
      filter.name = { $regex: escapeRegex(String(req.query.search).slice(0, 100)), $options: 'i' };
    }

    const [items, total] = await Promise.all([
      MenuItem.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      MenuItem.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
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
    const { categoryId, name, description, price, image, isAvailable } = req.body;
    if (!categoryId || typeof name !== 'string' || !name.trim() || price === undefined) {
      throw new ApiError(400, 'categoryId, name and price are required');
    }
    if (description !== undefined && typeof description !== 'string') throw new ApiError(400, 'Description must be text');
    if (image !== undefined && typeof image !== 'string') throw new ApiError(400, 'Image must be a URL');
    const cat = await Category.findOne({ _id: categoryId, restaurantId: req.restaurantId });
    if (!cat) throw new ApiError(400, 'Invalid category');
    const item = await MenuItem.create({
      restaurantId: req.restaurantId,
      categoryId,
      name,
      description,
      price: parsePrice(price),
      image,
      isAvailable: isAvailable !== false,
    });
    res.status(201).json({ success: true, data: item });
  } catch (e) { next(e); }
};

const update = async (req, res, next) => {
  try {
    const updates = pickEditable(req.body);
    if (Object.keys(updates).length === 0) throw new ApiError(400, 'No valid fields to update');
    if (updates.name !== undefined && (typeof updates.name !== 'string' || !updates.name.trim())) {
      throw new ApiError(400, 'Name is required');
    }
    if (updates.price !== undefined) updates.price = parsePrice(updates.price);
    if (updates.categoryId) {
      const cat = await Category.findOne({ _id: updates.categoryId, restaurantId: req.restaurantId });
      if (!cat) throw new ApiError(400, 'Invalid category');
    }
    const item = await MenuItem.findOneAndUpdate(
      { _id: req.params.itemId, restaurantId: req.restaurantId },
      updates,
      { new: true, runValidators: true }
    );
    if (!item) throw new ApiError(404, 'Menu item not found');
    res.json({ success: true, data: item });
  } catch (e) { next(e); }
};

const remove = async (req, res, next) => {
  try {
    const item = await MenuItem.findOneAndDelete({ _id: req.params.itemId, restaurantId: req.restaurantId });
    if (!item) throw new ApiError(404, 'Menu item not found');
    res.json({ success: true, message: 'Menu item deleted' });
  } catch (e) { next(e); }
};

const availability = async (req, res, next) => {
  try {
    if (typeof req.body.isAvailable !== 'boolean') throw new ApiError(400, 'isAvailable must be true or false');
    const item = await MenuItem.findOneAndUpdate(
      { _id: req.params.itemId, restaurantId: req.restaurantId },
      { isAvailable: req.body.isAvailable },
      { new: true, runValidators: true }
    );
    if (!item) throw new ApiError(404, 'Menu item not found');
    res.json({ success: true, data: item });
  } catch (e) { next(e); }
};

module.exports = { list, create, update, remove, availability };
