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
