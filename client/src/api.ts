export type Session = {
  user: { id: string; email: string };
  accessToken: string;
  expiresAt: string;
  expiresIn: number;
};

export type Project = {
  id: string;
  name: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const response = await fetch("/api/v1" + path, {
    method: options.method ?? "GET",
    headers: {
      ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
      ...(options.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
    },
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
    signal: options.signal ?? AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || !("data" in result)) {
    const field =
      result?.error?.fields && Object.values(result.error.fields)[0];
    const message = typeof field === "string" ? field : result?.error?.message;
    throw new ApiError(
      response.status,
      typeof message === "string" ? message : "Request failed. Try again.",
    );
  }
  return result.data as T;
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return "Could not reach TokenOps. Check the server and try again.";
}
