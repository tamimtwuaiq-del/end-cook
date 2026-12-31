# خادم End Cook (Cloudflare Workers + D1)

حسابات بكلمة مرور، وطلبات مشتركة بين الأجهزة، ودفع إلكتروني فقط.

## التشغيل المحلي
```
node server/test/dev.mjs                       # http://localhost:8791/app.html#setup  (رمز الإعداد: local-setup)
node --test server/test/api.test.mjs           # الاختبارات
```

## النشر (من مجلد server)
```
npx wrangler login                             # يفتح المتصفح، وصاحب الحساب يوافق
npx wrangler d1 create end-cook                # انسخ database_id إلى wrangler.toml
npx wrangler d1 execute end-cook --remote --file schema.sql
npx wrangler secret put APP_SECRET             # عشوائي 40 حرف أو أكثر
npx wrangler secret put SETUP_CODE             # رمز إنشاء المشرف الأول
npx wrangler deploy
```
بعدها حط رابط الخادم في `config.js`، وافتح `app.html#setup` لإنشاء المشرف الأول.

- لا تغيّر `APP_SECRET` بعد الإطلاق: كلمات المرور والهويات المشفّرة مربوطة فيه.
- الأسعار في `menu.js`. بعد أي تعديل أعد `npx wrangler deploy` وارفع الموقع معه.

## الدخول بالإيميل (Gmail)
قاعدة قديمة: أعد تنفيذ `schema.sql` أولاً (يضيف جدول `codes` فقط).
```
npx wrangler secret put MAIL_FROM              # حساب Gmail المرسل
npx wrangler secret put GMAIL_PASS             # كلمة مرور التطبيقات: myaccount.google.com/apppasswords
```
بديل Gmail: `BREVO_KEY` بدل `GMAIL_PASS`. بدونهما يبقى التسجيل والدخول بكلمة المرور.
لإيقافه: `npx wrangler secret delete GMAIL_PASS`.

## حسابات المطاعم
المدير يضيف حساب كل مطعم من صفحة الحساب ويختار مطعمه. رمز المطعم محفوظ في `users.prefs` (المفتاح `rest`)، والخادم يحصر الطلبات والإشعارات والدخل في هذا المطعم. حساب بدون مطعم = مشرف عام.

## الدفع الإلكتروني (زيرو)

مخفي ومقفل لين ينحط المفتاح. من لوحة زيرو: الإعدادات ← API ← مفتاح `sk_live_`، ثم:

```
npx wrangler secret put ZERO_KEY
```

- الإيقاف: `npx wrangler secret delete ZERO_KEY`. لا تحذفه وفيه دفعات مفتوحة.
- الرسوم في `menu.js` (`PAY`): المطعم ياخذ سعره كامل، ولنا 5% بدون حد أدنى، ونرسلها لزيرو مع السعر. زيرو تضيف رسومها على الطالب في صفحتها: (4% + ريال) + ضريبة 15% (انقاست من روابط حقيقية 2026-12-23). طلب 10 نرسله 10.50 ويدفع الطالب 12.13.
- الإلغاء يقفل 7:00 صباح يوم الاستلام، مثل الطلب.
- ما فيه محفظة للطالب. لو ألغى طلبه أو وصل دفعه بعد الإقفال (7:00)، يتسجل المبلغ في `users.wallet` كمستحق له، ويطلع للمشرف في صفحة «المرتجعات». المشرف يرجّع الفلوس بنفسه ثم يضغط «رجّعتها».
- مستحقات المطاعم: الفاتورة تنحسب بوقت الدفع، والحساب يقفل كل يوم 1:30 الظهر. «تم التحويل» يقفل الحساب كامل في جدول `payouts` (`cut` وقت القفل). اللي ينلغي بعد القفل ينخصم من الحساب اللي بعده. التسجيل ما يحوّل فلوس.
- مفاتيح `sk_test_` مرفوضة في الموقع الحقيقي.
- كل دفعة محفوظة في جدول `payments` (`base` للمطعم، و`charge` اللي أرسلناه لزيرو قبل رسومها).
- التجربة محلياً: `ZERO=1 MAIL=0 node server/test/dev.mjs`.

## إرسال رموز الدخول

الأول: Cloudflare Email Sending من `login@endcook.com` (`CODE_FROM` و`EMAIL` في `wrangler.toml`). بدون Workers Paid يرسل فقط للإيميلات المؤكدة في الحساب.
ثانياً: Mailjet المجاني، 200 رسالة في اليوم: `npx wrangler secret put MAILJET_KEY` بصيغة `API_KEY:SECRET_KEY`، بعد توثيق الدومين عندهم.
الاحتياط: Gmail (`MAIL_FROM` و`GMAIL_PASS`) إذا رفضت Cloudflare الرسالة.
المتابعة: `npx wrangler tail` ويطلع `mail accepted` أو `failed` مع السبب.

## Webhook زيرو

الرابط في لوحة زيرو (الحدث `order.paid`): `https://end-cook.end-cook.workers.dev/zero/hook`
السر: `npx wrangler secret put ZERO_HOOK`. بدونه الـ Webhook مقفل، والتأكيد يبقى بالسؤال الدوري.
الإشعار ما يأكد الطلب لحاله: الخادم يتحقق من التوقيع ثم يسأل زيرو عن الدفعة.
