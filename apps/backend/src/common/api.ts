import { getRequestId } from './request-context';

export interface ApiSuccess<T> {
  data: T;
  meta: Record<string, unknown>;
  request_id: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  request_id: string;
}

export function ok<T>(data: T, meta: Record<string, unknown> = {}): ApiSuccess<T> {
  return {
    data,
    meta,
    request_id: getRequestId(),
  };
}

export class ApiException extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiException';
  }
}
