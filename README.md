# ERIZQ – نظام إدارة تقارير المبيعات اليومية

منصة مركزية لإدارة تقارير المبيعات اليومية للفروع والتحليل المالي وسجل التدقيق لشركة **ERIZQ** في المملكة العربية السعودية (الريال السعودي `SAR` · توقيت الرياض `Asia/Riyadh` · واجهة عربية `RTL`).

---

## المعمارية التقنية

- **الواجهة الأمامية**: React 19 + TypeScript + Vite + Tailwind CSS + React Router + Recharts.
- **قاعدة البيانات والمصادقة**: Firebase Authentication + Cloud Firestore مع قواعد أمان صارمة (`firestore.rules`) وفهارس مركّبة (`firestore.indexes.json`).
- **الخادم الخلفي (`server.ts`)**: Express مع التحقق من رموز مصادقة Firebase (`verifyIdToken`)، والتحقق المالي بالهللة (`/api/reports/validate`)، وتوليد ملفات Excel RTL منسّقة عبر ExcelJS (`/api/exports/excel`) وملفات CSV UTF-8 BOM (`/api/exports/csv`).

---

## دليل النشر الإنتاجي الكامل (Firebase + Vercel)

1. **إنشاء مشروع Firebase**:
   - افتح [Firebase Console](https://console.firebase.google.com) وأنشئ مشروعاً باسم `ERIZQ` (أو استخدم مشروعك الحالي).
2. **تفعيل Firebase Authentication**:
   - من قسم **Authentication → Sign-in method**:
     - فعّل **Google** (مفعّل افتراضياً).
     - لتفعيل الدخول بالبريد الإلكتروني وكلمة المرور، فعّل مزوّد **Email/Password**.
3. **إنشاء قاعدة بيانات Cloud Firestore**:
   - أنشئ قاعدة بيانات Firestore في أقرب منطقة جغرافية (مثل `me-central1` أو `europe-west`).
4. **إعداد النطاقات المصرح بها (Authorized Domains)**:
   - من **Authentication → Settings → Authorized domains** أضف نطاق الإنتاج الخاص بك على Vercel (مثل `erizq.vercel.app` أو نطاقك المخصص).
5. **إعداد بيانات الاعتماد (Service Account) للنشر الخارجي**:
   - في حال النشر خارج AI Studio على خادم مستقل أو Vercel، أنشئ مفتاح حساب خدمة من **Project Settings → Service Accounts** ولا ترفعه أبداً إلى GitHub.
6. **ضبط متغيرات البيئة**:
   - راجع ملف `.env.example` وأضف المتغيرات المطلوبة في **Vercel → Project Settings → Environment Variables**.
7. **النشر على Vercel**:
   - اربط مستودع GitHub بحساب Vercel؛ ملف `vercel.json` معد مسبقاً لأمر البناء `npm run build` ومجلد المخرجات `dist`.
8. **ربط نطاق الإنتاج**:
   - أضف النطاق المخصص من **Vercel → Domains** وتأكد من تفعيل شهادة SSL.
9. **نشر قواعد أمان Firestore**:
   ```bash
   npx firebase deploy --only firestore:rules
   ```
10. **نشر فهارس Firestore**:
    ```bash
    npx firebase deploy --only firestore:indexes
    ```
11. **تفعيل أول مدير نظام بأمان**:
    - البريد الإلكتروني الأول المعتمد كمدير نظام مضبوط في `firestore.rules` و `src/services/firebase.ts`. سجّل الدخول به عبر Google لتفعيل حساب الإدارة، ثم أضف الفروع وبقية المديرين والموظفين من داخل النظام.
12. **التحقق والاختبار قبل الإطلاق**:
    - راجع ملف `security_spec.md` و `firestore.rules.test.ts`، وتحقق من سيناريوهات: منع التكرار، عزل الفروع، طلبات واعتماد التعديل، سجل التدقيق، وتصدير Excel / PDF / CSV.

---

## الأوامر المحلية

```bash
npm install
npm run dev      # تشغيل الخادم والواجهة على المنفذ 3000
npm run lint     # فحص أنواع TypeScript
npm run build    # بناء حزمة الإنتاج
npx eslint firestore.rules  # تدقيق قواعد أمان Firestore
```
