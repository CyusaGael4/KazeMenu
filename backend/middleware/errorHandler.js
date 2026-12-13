const ApiError = require('../utils/ApiError');

const isProduction = () => process.env.NODE_ENV === 'production';

const notFound = (req, res, next) => {
  next(new ApiError(404, 'Route not found'));
};

const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';

  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  } else if (err.code === 11000) {
    statusCode = 409;
    message = 'Duplicate value';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid id';
  } else if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    message = 'Images must be 3 MB or smaller.';
  } else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    statusCode = 400;
    message = 'Upload one image at a time.';
  }

  if (res.headersSent) return next(err);

  // Never leak internal error text or stack traces to clients in production.
  if (statusCode >= 500) {
    console.error(err);
    if (isProduction()) message = 'Internal server error';
  } else if (!isProduction()) {
    console.warn(err.message);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(typeof err.code === 'string' && { code: err.code }),
    ...(!isProduction() && statusCode >= 500 && { stack: err.stack }),
  });
};

module.exports = { notFound, errorHandler };
