import { tokenStore } from '../auth/token';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export interface ApiErrorDetail {
  field: string;
  reason: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(input: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  }) {
    super(input.message);
    this.name = 'ApiError';
    this.status = input.status;
    this.code = input.code;
    this.details = input.details;
    this.requestId = input.requestId;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export type ApiRequestInit = Omit<RequestInit, 'headers'> & {
  token?: string | null;
  headers?: Record<string, string>;
};

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as {
      error?: {
        code?: string;
        message?: string;
        details?: ApiErrorDetail[];
        requestId?: string;
      };
    };
    const error = body.error;
    if (error?.code) {
      return new ApiError({
        status: response.status,
        code: error.code,
        message: error.message ?? 'Đã xảy ra lỗi.',
        details: error.details,
        requestId: error.requestId,
      });
    }
  } catch {
    // Body không phải JSON — dùng fallback bên dưới.
  }
  return new ApiError({
    status: response.status,
    code: `HTTP_${response.status}`,
    message: response.statusText || 'Đã xảy ra lỗi.',
  });
}

export async function apiFetch<T>(path: string, init: ApiRequestInit = {}): Promise<T> {
  const { token: explicitToken, headers, body, ...rest } = init;
  const token = explicitToken === undefined ? tokenStore.get() : explicitToken;
  const response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    body,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });

  if (response.status === 401 && token) {
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
