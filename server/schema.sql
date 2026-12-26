-- المبالغ بالهللات (عدد صحيح). CHECK يمنع الرصيد السالب مهما صار في الخادم.
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN('student','staff')), admin INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL, ident TEXT NOT NULL UNIQUE, nid_hash TEXT UNIQUE, nid_enc TEXT, nid_mask TEXT NOT NULL DEFAULT '',
  no TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, pw TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','active','blocked')),
  wallet INTEGER NOT NULL DEFAULT 0 CHECK(wallet>=0), prefs TEXT NOT NULL DEFAULT '{}',
  ver INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, last_login INTEGER);
CREATE TABLE IF NOT EXISTS sessions(
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), rest TEXT NOT NULL, items TEXT NOT NULL,
  subtotal INTEGER NOT NULL, total INTEGER NOT NULL CHECK(total>=0), promo TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, mode TEXT NOT NULL,
  pay TEXT NOT NULL CHECK(pay IN('wallet','cash')), note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL, history TEXT NOT NULL, stars INTEGER, review TEXT, rated_at INTEGER, UNIQUE(group_id,date));
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id,created_at);
CREATE INDEX IF NOT EXISTS orders_date ON orders(date);
-- سجل الحركات: يُضاف إليه فقط. UNIQUE(kind,ref) يمنع تكرار نفس الشحنة أو نفس الاسترداد.
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN('topup','withdraw','order','refund')), ref TEXT NOT NULL, by_id TEXT NOT NULL, by_name TEXT NOT NULL,
  at INTEGER NOT NULL, balance INTEGER, UNIQUE(kind,ref));
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id,id);
CREATE TABLE IF NOT EXISTS notifs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notifs_target ON notifs(target,id);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, by_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, at INTEGER NOT NULL);
-- الدفع الإلكتروني: base يوصل لمحفظة الطالب ثم يندفع منه الطلب، و charge اللي دفعه الطالب مع الرسوم.
CREATE TABLE IF NOT EXISTS payments(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), link TEXT NOT NULL UNIQUE, url TEXT NOT NULL, body TEXT NOT NULL,
  base INTEGER NOT NULL CHECK(base>0), charge INTEGER NOT NULL CHECK(charge>base), state TEXT NOT NULL DEFAULT 'open' CHECK(state IN('open','paid','ordered','wallet')),
  created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0, paid_at INTEGER);
CREATE INDEX IF NOT EXISTS payments_open ON payments(state,checked_at);
-- أيام محجوزة ما اندفعت. كل يوم يندفع لحاله قبل 6:00 صباحه، ومعرّفه هو معرّف دفعته وطلبه. ما يشوفها المطعم
CREATE TABLE IF NOT EXISTS bookings(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), date TEXT NOT NULL, items TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN('open','paid','cancelled','expired')), reminded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS bookings_open ON bookings(state,date);
CREATE INDEX IF NOT EXISTS bookings_user ON bookings(user_id,state,date);
-- اللي حوّله المشرف لكل مطعم. التراجع يعبّي void_at وما ينحذف السطر.
CREATE TABLE IF NOT EXISTS payouts(
  id TEXT PRIMARY KEY, rest TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), by_id TEXT NOT NULL, by_name TEXT NOT NULL,
  at INTEGER NOT NULL, void_at INTEGER, void_by TEXT, cut INTEGER NOT NULL DEFAULT 0);
-- cut: وقت قفل الحساب (1:30 ظهراً) اللي يغطيه التحويل. تحويل واحد لكل حساب
CREATE UNIQUE INDEX IF NOT EXISTS payouts_cut ON payouts(rest,cut) WHERE void_at IS NULL;
CREATE INDEX IF NOT EXISTS orders_rest ON orders(rest,created_at);
-- الشكاوى وطلبات الاسترداد: من الطالب للمشرف. طلب استرداد واحد لكل طلب.
CREATE TABLE IF NOT EXISTS tickets(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK(kind IN('complaint','refund')), order_id TEXT REFERENCES orders(id),
  text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','done','accepted','rejected')), reply TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, closed_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS tickets_refund ON tickets(order_id) WHERE kind='refund';
CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id,created_at);
CREATE INDEX IF NOT EXISTS tickets_status ON tickets(status,created_at);
-- رمز الدخول بالإيميل: محفوظ كبصمة، ولمرة واحدة.
CREATE TABLE IF NOT EXISTS codes(ident TEXT PRIMARY KEY, hash TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS throttle(k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT OR IGNORE INTO meta VALUES('staff_ver',1);
