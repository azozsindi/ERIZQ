export function parseArabicError(
  error: unknown,
  fallback = 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
): string {
  if (!error) return fallback;
  const raw = error instanceof Error ? error.message : String(error);

  if (raw.includes('DUPLICATE_REPORT')) {
    return 'تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.';
  }
  if (raw.includes('Failed to fetch') || raw.includes('NetworkError')) {
    return 'تعذر الاتصال بالخادم. يرجى التحقق من الاتصال والمحاولة مرة أخرى.';
  }
  return raw.length > 0 && raw.length <= 240 ? raw : fallback;
}
