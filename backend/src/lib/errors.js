/** An error whose message is safe to show to the person using the shop. */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}
export const badRequest = (message, code = 'bad_request', details) => new AppError(400, code, message, details);
export const notFound = (message = 'Not found.') => new AppError(404, 'not_found', message);
export const conflict = (message, code = 'conflict', details) => new AppError(409, code, message, details);
export const unavailable = (message, code = 'unavailable') => new AppError(503, code, message);
