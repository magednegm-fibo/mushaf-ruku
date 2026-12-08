# اختبارات المتصفح الحقيقي (Playwright E2E)

## الغرض وحدود التغطية

هذا المجلد يحتوي سيناريوهات اختبار متصفح باستخدام Playwright، محفوظة كأدوات تطوير/توثيق اختيارية. أُزيل GitHub Actions workflow الخاص باختبارات المشروع في الإصدار 1.0.977 بقرار صاحب المشروع؛ لذلك لا تُشغّل هذه الاختبارات تلقائيًا عند `push` أو `pull_request`، ولا يوجد تشغيل يدوي لها من تبويب Actions. وجود ملفات الاختبار لا يعني أن التطبيق يحتاج إلى تشغيلها لاعتماد الإصدار، ولا يعني أنها نُفذت أو اجتازتها.

| المجال | الاختبار الموجود | حالة التحقق المسجلة في التوثيق |
|---|---|---|
| فتح التطبيق Offline بعد زيارة Online | `basic-scenarios.spec.js` | موجود كاختبار اختياري؛ لا يُشغّل تلقائيًا |
| الصلاة/القبلة Offline عند أول فتح للتبويب | `prayer-offline.spec.js` | ملفات اختبار موجودة؛ لا تشغيل تلقائي |
| عرض الهاتف وعدم التمرير الأفقي | `mobile-storage-sw.spec.js` | موجود لمحاكاة Pixel 7 وiPhone 13؛ لا تشغيل تلقائي |
| فشل الكتابة بسبب `QuotaExceededError` | `storage-quota-regression.js` + اختبار E2E | ملفات اختبار اختيارية؛ لا تشغيل تلقائي |
| دورة حياة Service Worker | `sw-update-lifecycle-regression.js` + اختبار E2E | ملفات اختبار اختيارية؛ لا تشغيل تلقائي |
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

## حالة GitHub Actions

لا يوجد حاليًا Workflow لاختبارات GitHub Actions في `.github/workflows/ci.yml`؛ أُزيل في الإصدار 1.0.977 بناءً على قرار صاحب المشروع. لذلك:
- لا تُشغّل اختبارات Playwright أو Node تلقائيًا عند `push` أو `pull_request`.
- لا يوجد `workflow_dispatch` لاختبارات هذا المشروع.
- لا تعتمد عملية نشر GitHub Pages على ملف CI المحذوف؛ إعداد Pages منفصل.
- تبقى أوامر التشغيل المحلية أدناه موثقة لمن يختار استخدامها، لكنها ليست شرطًا لاعتماد الإصدار.

## سجل التشغيل التاريخي قبل إزالة Workflow

هذه نتائج تشغيلات سابقة موثقة من سجل GitHub Actions، وليست طلبًا لإعادة الاختبارات أو شرطًا للإصدارات الحالية:

- **Mushaf-Ruku CI #6:** تشغيل `push` ناجح على commit `27ffee1`.
- **GitHub Pages deployment #260:** نشر ناجح على commit `71e8ae7`. هذا commit مختلف عن commit تشغيل CI #6؛ يجب عدم دمج نتيجتي التشغيلين في سجل واحد.
- **Mushaf-Ruku CI #7:** تشغيل يدوي عبر `workflow_dispatch` على الفرع `main` بتاريخ 2026-12-08. نجحت مهمة **Critical Checks**. أما **Extended Browser Tests** فانتهت بالفشل: **21 اختبارًا ناجحًا و2 فاشلان**.
  - `e2e/basic-scenarios.spec.js:202:3` — سيناريو فتح التطبيق Offline بعد التحميل الأول.
  - `e2e/prayer-offline.spec.js:12:3` — سيناريو الصلاة/القبلة Offline دون فتح سابق.
- سجل التشغيل يثبت فشل هذين الاختبارين في بيئة Playwright لذلك التشغيل فقط؛ ولا يثبت بمفرده وجود عطل في الاستخدام الفعلي للتطبيق، كما لا يثبت نجاح هذين السيناريوهين آليًا.
- أُزيل Workflow الاختبارات لاحقًا بقرار صاحب المشروع في 1.0.977. لا يوجد حاليًا تشغيل تلقائي أو `workflow_dispatch` لهذا الـ Workflow في الحزمة الحالية.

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

هذه أوامر اختبار اختيارية للمطورين عند الحاجة. لا تُشغّل تلقائيًا ولا تُعد شرطًا لاعتماد الإصدار. لا يُسجّل نجاح أي اختبار إلا إذا نُفّذ فعلًا وكانت له نتيجة موثقة.

## سياسة تسجيل النتائج

إذا اختار المطور تشغيل الاختبارات في مراجعة مستقبلية، فيمكنه تسجيل:
1. الأمر الذي تم تشغيله.
2. عدد الاختبارات الناجحة والفاشلة والمتخطاة.
3. اسم المتصفح/المشروع وإصدار Playwright عند تشغيل E2E.
4. أي فشل معروف مع مرجعه وسبب عدم اعتباره نجاحًا.
5. لا تصف محاكاة الجهاز بأنها اختبار جهاز فعلي.
