// errorController.js
const { Prisma } = require('@prisma/client');
const AppError = require('../utils/appError');

/**
 * Prisma error helpers
 */

const handlePrismaKnownError = (err) => {
  // https://www.prisma.io/docs/orm/reference/error-reference
  switch (err.code) {
    case 'P2002': {
      // Unique constraint failed
      // meta.target is usually an array of fields, ex: ["email"]
      const fields = err.meta?.target?.join(', ') || 'field';
      return new AppError(
        `Duplicate value for ${fields}. Please use another value!`,
        400,
      );
    }

    case 'P2025': {
      // Record not found (update/delete/findUniqueOrThrow)
      return new AppError('No document found with that ID', 404);
    }

    case 'P2003': {
      // Foreign key constraint failed
      const field = err.meta?.field_name || 'related field';
      return new AppError(`Invalid reference: ${field}`, 400);
    }

    case 'P2000': {
      // Value too long for column
      const column = err.meta?.column_name || 'field';
      return new AppError(`Value too long for ${column}`, 400);
    }

    case 'P2011': {
      // Null constraint violation
      const constraint = err.meta?.constraint || 'field';
      return new AppError(`Missing required value for ${constraint}`, 400);
    }

    case 'P2012': {
      // Missing a required value
      return new AppError('Missing required fields.', 400);
    }

    case 'P2023': {
      // Inconsistent column data (often invalid UUID)
      return new AppError('Invalid ID format.', 400);
    }

    default:
      return null; // let it fall through to unknown error
  }
};

const handlePrismaValidationError = () =>
  new AppError('Invalid input data. Please check your request fields.', 400);

const handleJWTError = () =>
  new AppError('Invalid token. Please log in again!', 401);

const handleJWTExpiredError = () =>
  new AppError('Your token has expired! Please log in again.', 401);

/**
 * Send errors
 */

const sendErrorDev = (err, req, res) =>
  res.status(err.statusCode).json({
    status: err.status,
    error: err,
    message: err.message,
    stack: err.stack,
  });

const sendErrorProd = (err, req, res) => {
  // Operational, trusted error: send message to client
  if (err.isOperational) {
    return res.status(err.statusCode).json({
      status: err.status,
      message: err.message,
    });
  }

  // Programming or unknown error: don't leak details
  console.error('ERROR 💥', err);
  return res.status(500).json({
    status: 'error',
    message: 'Something went very wrong!',
  });
};

module.exports = (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;
  err.status = err.status || 'error';

  if (process.env.NODE_ENV === 'development') {
    return sendErrorDev(err, req, res);
  }

  // PRODUCTION
  let error = err;

  // Prisma: Known request errors (unique, not found, fk, etc.)
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const operational = handlePrismaKnownError(error);
    if (operational) error = operational;
  }

  // Prisma: Validation errors (wrong types, wrong args shape, etc.)
  if (error instanceof Prisma.PrismaClientValidationError) {
    error = handlePrismaValidationError();
  }

  // Prisma: Initialization / Rust engine / connection issues (treat as 500)
  // You can special-case these if you want a 503:
  // if (error instanceof Prisma.PrismaClientInitializationError) { ... }

  // JWT
  if (error.name === 'JsonWebTokenError') error = handleJWTError();
  if (error.name === 'TokenExpiredError') error = handleJWTExpiredError();

  sendErrorProd(error, req, res);
};
