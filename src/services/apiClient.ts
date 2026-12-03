import { auth } from './firebase';

export class ApiHttpError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('يرجى تسجيل الدخول للمتابعة.');
  }
  const token = await currentUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function sendJsonRequest<T>(method: 'POST' | 'PATCH', url: string, body: unknown): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method,
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = 'فشل الاتصال بالخادم.';
    let code: string | undefined;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data.error) message = data.error;
      if (data.code) code = data.code;
    } catch {
      // ignore json parse error
    }
    throw new ApiHttpError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export async function apiPostJson<T>(url: string, body: unknown): Promise<T> {
  return sendJsonRequest<T>('POST', url, body);
}

export async function apiPatchJson<T>(url: string, body: unknown): Promise<T> {
  return sendJsonRequest<T>('PATCH', url, body);
}

export async function apiPostBlob(url: string, body: unknown): Promise<Blob> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = 'تعذر إنشاء ملف التصدير.';
    let code: string | undefined;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data.error) message = data.error;
      if (data.code) code = data.code;
    } catch {
      // ignore
    }
    throw new ApiHttpError(message, res.status, code);
  }
  return await res.blob();
}
