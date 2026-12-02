# اختبارات المتصفح الحقيقي (Playwright E2E)

## الغرض وحدود التغطية

هذا المجلد يحتوي اختبارات تعمل داخل متصفح حقيقي عبر Playwright. يشغّل GitHub Actions الاختبارات تلقائيًا عند كل `push` و`pull_request`، ويمكن تشغيله يدويًا من تبويب Actions عبر `workflow_dispatch`. وجود الاختبار في المستودع لا يعني وحده أنه اجتاز؛ المرجع هو نتيجة تشغيل الـ workflow لكل commit.

| المجال | الاختبار الموجود | حالة التحقق المسجلة في التوثيق |
|---|---|---|
| فتح التطبيق Offline بعد زيارة Online | `basic-scenarios.spec.js` | موجود؛ يُشغّل آليًا ضمن CI بعد دفع التغيير |
| الصلاة/القبلة Offline عند أول فتح للتبويب | `prayer-offline.spec.js` | اختبار Node بنيوي موجود؛ اختبار المتصفح يُشغّل آليًا ضمن CI |
| عرض الهاتف وعدم التمرير الأفقي | `mobile-storage-sw.spec.js` | موجود لمحاكاة Pixel 7 وiPhone 13؛ يُشغّل آليًا ضمن CI |
| فشل الكتابة بسبب `QuotaExceededError` | `storage-quota-regression.js` + اختبار E2E | Node وE2E ضمن CI |
| دورة حياة Service Worker | `sw-update-lifecycle-regression.js` + اختبار E2E | Node وE2E ضمن CI |
| التحديث الفعلي من عامل قديم إلى عامل جديد مع تبويب قديم | لا يوجد اختبار قبول كامل حاليًا | غير مثبت |
| الصوت الفعلي على أجهزة Android/iOS | لا يوجد اختبار جهاز فعلي | غير مثبت |
| GPS والبوصلة والحساسات الفعلية | اختبارات صلاحيات/واجهة فقط | يلزم اختبار جهاز فعلي |
| Safari على iOS فعليًا | WebKit محاكاة عبر Playwright فقط | غير مثبت على iPhone فعلي |
| استعادة نسخة احتياطية كبيرة تحت ضغط | لا يوجد اختبار حجم/ضغط شامل | غير مثبت |

**تمييز مهم:** اختبار `mobile-webkit` يستخدم محرك WebKit مع إعدادات جهاز iPhone 13؛ لا يساوي اختبار Safari على iOS. ومحاكاة `QuotaExceededError` لا تملأ قرص الهاتف فعليًا.

## متطلبات التثبيت

من جذر المشروع:

```bash
npm install
npx playwright install chromium
npx playwright install webkit
```

على Linux قد تحتاج إلى:

```bash
npx playwright install-deps chromium
npx playwright install-deps webkit
```

## التشغيل الآلي (GitHub Actions)

الملف: `.github/workflows/ci.yml`

يعمل الـ workflow عند:
- كل `push` إلى المستودع.
- كل `pull_request` (بما في ذلك تحديثات الـ PR).
- التشغيل اليدوي عبر `workflow_dispatch`.

ترتيب بوابة CI (`npm run test:ci`):
1. `npm run version:check` — يمنع اختلاف أرقام الإصدار.
2. `npm run test:unit` — يشغّل اختبارات Node.
3. `npm run test:e2e` — يشغّل مشاريع Chromium وMobile Chromium وMobile WebKit، بما فيها سيناريوهات Offline وService Worker الموجودة.

عند الفشل، يفشل الـ job ويُرفع تقرير Playwright وملفات الفشل كـ Artifact لمدة 14 يومًا. نجاح محاكاة WebKit لا يثبت التوافق على جهاز iPhone فعلي.

## التشغيل

```bash
# اختبارات الوحدة والانحدار (Node)
npm run test:unit

# كل اختبارات المتصفح وفق المشاريع المعرفة في playwright.config.js
npm run test:e2e

# اختبارات المتصفح الأساسية فقط
npx playwright test e2e/basic-scenarios.spec.js --project=chromium

# اختبار Offline للصلاة/القبلة
npx playwright test e2e/prayer-offline.spec.js --project=chromium

# محاكاة هاتف Android
npx playwright test e2e/mobile-storage-sw.spec.js --project=mobile-chromium

# محاكاة WebKit/iPhone
npx playwright test e2e/mobile-storage-sw.spec.js --project=mobile-webkit

# واجهة Playwright
npm run test:e2e:ui

# تشغيل مرئي
npm run test:e2e:headed
```

يشغّل Playwright خادم `serve` تلقائيًا على `http://127.0.0.1:4173` وفق الإعدادات الحالية.

## توزيع الملفات

| الملف | المسؤولية |
|---|---|
| `basic-scenarios.spec.js` | فتح التطبيق، التنقل، البحث، إعدادات العرض، النسخ الاحتياطي، Offline |
| `advanced-scenarios.spec.js` | سيناريوهات RTL والتفاعل والصلاحيات وService Worker |
| `prayer-offline.spec.js` | زيارة Online أولًا، التحقق من تخزين `prayer.js`، ثم أول فتح للصلاة/القبلة Offline |
| `mobile-storage-sw.spec.js` | محاكاة الهاتف، فشل التخزين، تسجيل/تحديث Service Worker |
| `helpers.js` | دوال مساعدة مشتركة |
| `../playwright.config.js` | المشاريع والأجهزة والمحاكاة وإعداد الخادم |

## حالة Offline الصحيحة في التطبيق

- `prayer.js` محمّل مباشرة من `index.html`، وموجود في `CORE_ASSETS` و`DYNAMIC_ASSETS` في `sw.js`. لذلك فهو ليس Lazy-loaded.
- `reader-tafsir.js` محمّل مباشرة من `index.html` وموجود في `DYNAMIC_ASSETS`؛ ليس Lazy-loaded.
- `radio-player.js` يُحمّل عند الحاجة عبر `LazyLoader`، لكنه موجود في `DYNAMIC_ASSETS` ليُخزّن مسبقًا عند نجاح طلب التخزين.
- `quran-tashkeel-dictionary.js` و`tts-diacritizer.js` يُحمّلان في الخلفية بعد تهيئة التفسير عبر `LazyLoader.loadMany`.
- ملفات `CORE_ASSETS` تُخزّن بالتتابع، ويُرفض تثبيت العامل الجديد إذا لم تكتمل. بقية `STATIC_ASSETS` و`DYNAMIC_ASSETS` تُخزّن في مرحلة Best-effort؛ فشل ملف غير Core لا يمنع تثبيت العامل.
- نجاح اختبار Offline يتطلب زيارة Online أولًا، واكتمال تسجيل/تثبيت Service Worker وتخزين الملف المطلوب. لا يعني ذلك أن البث الصوتي الخارجي أو كل مورد اختياري متاح دون إنترنت.

## الاختبارات البنيوية المرتبطة بـ Offline والتخزين والتحديث

```bash
node tests/prayer-offline-precache-regression.js
node tests/storage-quota-regression.js
node tests/sw-update-lifecycle-regression.js
npm run version:check
```

هذه الاختبارات لا تستبدل E2E. الاختبارات البنيوية تفحص الكود وشروطه، بينما E2E تتحقق من السلوك داخل المتصفح. لا يُعلن اجتياز E2E إلا بناءً على نتيجة ناجحة فعلية في GitHub Actions للـ commit المعني.

## سياسة تسجيل النتائج

عند كل مراجعة، سجّل:
1. الأمر الذي تم تشغيله.
2. عدد الاختبارات الناجحة والفاشلة والمتخطاة.
3. اسم المتصفح/المشروع وإصدار Playwright عند تشغيل E2E.
4. أي فشل معروف مع مرجعه وسبب عدم اعتباره نجاحًا.
5. لا تصف محاكاة الجهاز بأنها اختبار جهاز فعلي.
