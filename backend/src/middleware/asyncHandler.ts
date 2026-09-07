import { Request, Response, NextFunction, RequestHandler } from 'express';

/**
 * Express 4 does not automatically catch a rejected Promise thrown inside
 * an async route handler - without this, a thrown error inside an
 * `async (req, res) => {...}` handler becomes an unhandled rejection and
 * the request just hangs with no response, rather than reaching Express's
 * error middleware. Wrapping every async handler in this forwards the
 * rejection to `next(err)` so the centralized error handler in app.ts can
 * turn it into a proper HTTP response.
 */
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
