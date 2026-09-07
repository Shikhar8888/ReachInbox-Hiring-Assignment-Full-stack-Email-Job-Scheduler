import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { logger } from '../lib/logger';

/** Thrown by route handlers that want a specific HTTP status + client-safe message. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Centralized error handler - the last middleware in the chain (see
 * app.ts). Every async route is wrapped in asyncHandler, which forwards
 * thrown/rejected errors here instead of letting them hang the request or
 * crash the process. Logs the full error server-side but only ever sends a
 * generic or explicitly-safe message to the client, never a raw stack
 * trace or internal details that could leak secrets.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return;

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  logger.error({ err }, 'Unhandled error in request pipeline');
  res.status(500).json({ error: 'Internal server error' });
}
