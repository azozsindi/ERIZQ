// Session token is held strictly in JS module memory (never persisted to localStorage/sessionStorage).
let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function clearSessionToken(): void {
  memorySessionToken = null;
}

export function buildHeaders(requireAuth = true): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (requireAuth) {
    if (!memorySessionToken) {
      throw new Error('يرجى تسجيل الدخول للمتابعة.');
    }
    headers.Authorization = `Bearer ${memorySessionToken}`;
  } else if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) return data.error;
  } catch {
    // ignore invalid json
  }
  return fallback;
}

export async function apiGetJson<T>(url: string, options?: { requireAuth?: boolean }): Promise<T> {
  const headers = buildHeaders(options?.requireAuth ?? true);
  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'فشل جلب البيانات من الخادم.'));
  }
  return (await res.json()) as T;
}

export async function apiPostJson<T>(
  url: string,
  body?: unknown,
  options?: { requireAuth?: boolean },
): Promise<T> {
  const headers = buildHeaders(options?.requireAuth ?? true);
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'فشل تنفيذ الطلب على الخادم.'));
  }
  return (await res.json()) as T;
}

export async function apiPatchJson<T>(url: string, body: unknown): Promise<T> {
  const headers = buildHeaders(true);
  const res = await fetch(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'فشل تحديث البيانات على الخادم.'));
  }
  return (await res.json()) as T;
}

export async function apiPutJson<T>(url: string, body: unknown): Promise<T> {
  const headers = buildHeaders(true);
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'فشل حفظ البيانات على الخادم.'));
  }
  return (await res.json()) as T;
}

export async function apiPostBlob(url: string, body: unknown): Promise<Blob> {
  const headers = buildHeaders(true);
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'تعذر إنشاء ملف التصدير.'));
  }
  return await res.blob();
}
