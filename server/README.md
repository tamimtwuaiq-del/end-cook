# خادم End Cook (Cloudflare Workers + D1)

حسابات بكلمة مرور، وطلبات مشتركة بين الأجهزة، ومحفظة تنشحن من البوفية مع سجل.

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
