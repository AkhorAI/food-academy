"use client";
export class ApiError extends Error {
  code: string; status: number; details?: unknown;
  constructor(code: string, status: number, details?: unknown) { super(code); this.code = code; this.status = status; this.details = details; }
}

export async function api<T = unknown>(url: string, method: "GET" | "POST" | "PUT", body?: unknown, csrf?: string): Promise<T> {
  const res = await fetch(url, {
    method, credentials: "same-origin",
    headers: { "content-type": "application/json", ...(csrf ? { "x-csrf-token": csrf } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json?.error?.code ?? "error", res.status, json?.error?.details);
  return json as T;
}
