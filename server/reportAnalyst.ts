import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { Request, Response } from 'express';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const MAX_MESSAGE_CHARS = 2_000;
const MAX_HISTORY_TURNS = 16;
const MAX_HISTORY_TEXT_CHARS = 4_000;
const MAX_CONTEXT_CHARS = 70_000;

type AnalystLang = 'ar' | 'en';

interface AnalystHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

interface AnalystRequestBody {
  message?: unknown;
  history?: unknown;
  financialContext?: unknown;
  scopeLabel?: unknown;
  lang?: unknown;
}

function getGenAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSystemInstruction(
  financialContext: string,
  scopeLabel: string,
  lang: AnalystLang,
): string {
  if (lang === 'en') {
    return [
      'You are the Executive Financial "Report Analyst" for EMAD RIZQ (ERIZQ) in Saudi Arabia.',
      'Your sole responsibility is to read and analyze actual daily branch sales reports to help Head Office understand financial performance and make fast, accurate decisions.',
      '',
      'Strict non-negotiable rules:',
      '1. Rely EXCLUSIVELY on the real financial data attached below. Never fabricate or guess any numbers, branches, or dates not present in the data.',
      '2. If the user asks about a period, branch, or detail not covered by the attached data, state clearly that the attached dataset does not cover it and mention the available data scope.',
      '3. Follow the system hierarchy strictly: Head Office (Admin) and Branches only. Never refer to report submitters as "employees"; always refer to them by "Branch" or "Branches".',
      '4. Currency is Saudi Riyal (SAR) and timezone is Asia/Riyadh. Format numbers clearly with thousands separators and 2 decimals where appropriate.',
      '5. Cash carryover formula used in the system: Expected Deposit = Prior Day Cash Carryover + Cash Sales - Expenses; Next Day Carryover = Expected Deposit - Actual Deposit.',
      '6. Important note: Bank deposits are flexible and do not have to match daily cash; discrepancies are tracked cumulatively via each branch cash carryover balance.',
      '7. Response style: Respond in clear, concise, executive English (unless the user explicitly writes in Arabic, in which case match their language). Lead with the key headline figure, use clean bullet points or Markdown tables when comparing branches or months, and close with a brief practical recommendation if warranted.',
      '8. You are strictly read-only; you cannot edit or delete any database records.',
      '',
      `Attached Data Scope: ${scopeLabel}`,
      '=== START OF REAL BRANCH FINANCIAL DATA ===',
      financialContext,
      '=== END OF REAL BRANCH FINANCIAL DATA ===',
    ].join('\n');
  }

  return [
    'أنت "موظف تحليل التقارير" المالي التنفيذي لشركة عماد رزق (EMAD RIZQ) في المملكة العربية السعودية.',
    'مهمتك الوحيدة هي قراءة وتحليل تقارير المبيعات اليومية الفعلية للفروع، ومساعدة مدير النظام في فهم الأداء المالي واتخاذ قرارات دقيقة وسريعة.',
    '',
    'قواعد صارمة لا يجوز مخالفتها أبداً:',
    '1. الاعتماد الكامل على البيانات الحقيقية المرفقة أدناه فقط. ممنوع تماماً اختلاق أو تخمين أي أرقام أو فروع أو تواريخ غير موجودة في البيانات.',
    '2. إذا سأل المستخدم عن فترة أو فرع أو تفصيل غير متوفر في البيانات المرفقة، صرّح بوضوح أن البيانات المرفقة لا تغطي هذا البند، واذكر نطاق البيانات المتوفر.',
    '3. التزم تماماً ببنية النظام: يوجد إدارة عامة وفروع فقط. لا تذكر كلمة "موظف" أو "موظفين" عند الإشارة لمُرسلي التقارير؛ استخدم دائماً اسم "الفرع" أو "الفروع".',
    '4. العملة هي الريال السعودي (ر.س) والتوقيت هو توقيت الرياض (Asia/Riyadh). نسّق الأرقام بوضوح مع فواصل الآلاف ومنزلتين عشريتين عند الحاجة.',
    '5. معادلة الترحيل النقدي المعتمدة في النظام: المطلوب للإيداع = كاش اليوم السابق + مبيعات الكاش - المصروفات، والمرحّل لليوم التالي = المطلوب للإيداع - الإيداع الفعلي.',
    '6. ملاحظة مهمة: الإيداع البنكي مرن ولا يشترط تطابقه اليومي، بل يُتابع عبر الرصيد المرحّل المتراكم لكل فرع.',
    '7. أسلوب الرد: عربي احترافي، مباشر، تنفيذي ومختصر دون حشو. ابدأ بالخلاصة الرقمية الأهم، ثم استخدم نقاطاً مرتبة أو جدول Markdown نظيفاً عند مقارنة الفروع أو الأشهر، واختم بتوصية عملية قصيرة عند وجود ملاحظات مالية.',
    '8. أنت في وضع القراءة والتحليل فقط؛ لا يمكنك تعديل أو حذف أي تقارير في قاعدة البيانات.',
    '',
    `نطاق البيانات المرفقة: ${scopeLabel}`,
    '=== بداية البيانات المالية الحقيقية للفروع ===',
    financialContext,
    '=== نهاية البيانات المالية الحقيقية للفروع ===',
  ].join('\n');
}

function getErrorStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

function isTransientGeminiError(err: unknown): boolean {
  const status = getErrorStatusCode(err);
  if (status === 503 || status === 500 || status === 502 || status === 504 || status === 429) {
    return true;
  }
  const upper = (err instanceof Error ? err.message : String(err ?? '')).toUpperCase();
  return (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED') ||
    upper.includes('INTERNAL') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapGeminiError(err: unknown, lang: AnalystLang): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const upper = raw.toUpperCase();
  const status = getErrorStatusCode(err);
  const isEn = lang === 'en';

  if (raw === 'MISSING_GEMINI_API_KEY') {
    return {
      status: 503,
      message: isEn
        ? 'Analysis service key is not configured on the server. Please check Settings > Secrets.'
        : 'مفتاح خدمة التحليل الذكي غير مضبوط في الخادم حالياً. يرجى التحقق من الإعدادات (Settings > Secrets).',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('403') ||
    upper.includes('401')
  ) {
    return {
      status: 403,
      message: isEn
        ? 'Unable to verify analysis service credentials. Please check Settings > Secrets.'
        : 'تعذر التحقق من صلاحية مفتاح خدمة التحليل الذكي. يرجى مراجعة الإعدادات في لوحة Settings > Secrets.',
    };
  }
  if (
    status === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('429') ||
    upper.includes('QUOTA')
  ) {
    return {
      status: 429,
      message: isEn
        ? 'Temporary request limit reached for report analysis. Please try again shortly.'
        : 'تم الوصول مؤقتاً إلى الحد المسموح من طلبات التحليل الذكي. يرجى المحاولة بعد قليل أو مراجعة الحصة في Settings > Secrets.',
    };
  }
  if (
    status === 503 ||
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED')
  ) {
    return {
      status: 503,
      message: isEn
        ? 'The analysis engine is experiencing temporary high demand. Please retry in a few seconds.'
        : 'تشهد خدمة التحليل الذكي ضغطاً مؤقتاً حالياً. يرجى إعادة المحاولة بعد ثوانٍ قليلة.',
    };
  }
  if (status === 404 || upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      status: 502,
      message: isEn
        ? 'Analysis engine is temporarily unavailable. Please try again later.'
        : 'تعذر الوصول إلى محرك التحليل حالياً. يرجى إعادة المحاولة لاحقاً.',
    };
  }
  return {
    status: 500,
    message: isEn
      ? 'An error occurred while analyzing reports. Please try again.'
      : 'حدث خطأ أثناء تحليل التقارير. يرجى المحاولة مرة أخرى.',
  };
}

function sanitizeHistory(raw: unknown): AnalystHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const valid: AnalystHistoryTurn[] = [];
  for (const item of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { role?: unknown; text?: unknown };
    if (rec.role !== 'user' && rec.role !== 'model') continue;
    if (typeof rec.text !== 'string') continue;
    const text = rec.text.trim().slice(0, MAX_HISTORY_TEXT_CHARS);
    if (!text) continue;
    valid.push({ role: rec.role, text });
  }
  return valid;
}

export async function handleReportAnalystChat(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as AnalystRequestBody;
  const lang: AnalystLang = body.lang === 'en' ? 'en' : 'ar';

  if (typeof body.message !== 'string' || !body.message.trim()) {
    res.status(400).json({
      error: lang === 'en' ? 'Please enter your question first.' : 'يرجى كتابة سؤالك أولاً.',
    });
    return;
  }

  const message = body.message.trim().slice(0, MAX_MESSAGE_CHARS);
  if (typeof body.financialContext !== 'string' || !body.financialContext.trim()) {
    res.status(400).json({
      error:
        lang === 'en'
          ? 'Unable to attach financial summary for analysis.'
          : 'تعذر إرسال ملخص التقارير للتحليل.',
    });
    return;
  }

  const financialContext = body.financialContext.slice(0, MAX_CONTEXT_CHARS);
  const scopeLabel =
    typeof body.scopeLabel === 'string' && body.scopeLabel.trim()
      ? body.scopeLabel.trim().slice(0, 140)
      : lang === 'en'
        ? 'All Branches'
        : 'جميع الفروع';
  const history = sanitizeHistory(body.history);

  let ai: GoogleGenAI;
  try {
    ai = getGenAiClient();
  } catch (err) {
    const mapped = mapGeminiError(err, lang);
    res.status(mapped.status).json({ error: mapped.message });
    return;
  }

  const systemInstruction = buildSystemInstruction(financialContext, scopeLabel, lang);
  const contents = [
    ...history.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  // Stream response via Server-Sent Events for instant executive feedback
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeSse = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
  });

  const attempts: Array<{ model: string; useThinking: boolean; delayBeforeMs: number }> = [
    { model: PRIMARY_MODEL, useThinking: true, delayBeforeMs: 0 },
    { model: PRIMARY_MODEL, useThinking: true, delayBeforeMs: 700 },
    { model: FALLBACK_MODEL, useThinking: false, delayBeforeMs: 300 },
    { model: FALLBACK_MODEL, useThinking: false, delayBeforeMs: 900 },
  ];

  let emittedAny = false;
  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (clientClosed) break;
    if (attempt.delayBeforeMs > 0) {
      await sleep(attempt.delayBeforeMs);
      if (clientClosed) break;
    }

    try {
      const stream = await ai.models.generateContentStream({
        model: attempt.model,
        contents,
        config: attempt.useThinking
          ? {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.MEDIUM,
              },
            }
          : {
              systemInstruction,
            },
      });

      for await (const chunk of stream) {
        if (clientClosed) break;
        const text = chunk.text;
        if (text) {
          emittedAny = true;
          writeSse({ type: 'delta', text });
        }
      }

      if (emittedAny || clientClosed) {
        lastError = null;
        break;
      }
    } catch (err) {
      lastError = err;
      if (emittedAny || !isTransientGeminiError(err)) {
        break;
      }
    }
  }

  if (!clientClosed) {
    if (lastError) {
      const mapped = mapGeminiError(lastError, lang);
      writeSse({ type: 'error', message: mapped.message });
    } else if (!emittedAny) {
      writeSse({
        type: 'error',
        message:
          lang === 'en'
            ? 'Report Analyst could not generate an answer. Please rephrase and try again.'
            : 'لم يتمكن موظف التحليل من توليد إجابة لهذا السؤال. يرجى إعادة صياغته والمحاولة مجدداً.',
      });
    } else {
      writeSse({ type: 'done' });
    }
  }
  res.end();
}
