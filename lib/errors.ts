export class AppError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(code: string, status = 400, details?: unknown) {
    super(code);
    this.code = code; this.status = status; this.details = details;
  }
}
export const forbidden = () => new AppError("forbidden", 403);
export const unauthorized = () => new AppError("unauthorized", 401);
