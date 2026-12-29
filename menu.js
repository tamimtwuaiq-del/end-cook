/* منيو End Cook — المصدر الوحيد للأسعار: يقرأه التطبيق وخادم البيانات معاً.
 * الصنف: [المعرّف, الاسم, السعر, السعرات (null = غير مذكورة في المنيو), الاسم بالإنجليزي, خيارات, الوصف, شتوي]
 * لا تعِد استخدام معرّف صنف محذوف لصنف جديد.
 */
(function(root){
'use strict';
// soon: المطعم ظاهر بالرمادي «قريباً» والطلب منه مقفل هنا وفي الخادم. احذفها لفتح المطعم
// close: آخر وقت للطلب والدفع والإلغاء صباح يوم الاستلام. prep: دقائق التجهيز من بدء التحضير
const REST = {
  ruqaq:{name:'شاي ورقاق',mark:'رقاق',logo:'assets/logo-ruqaq.png',wide:1,color:'#A8432F',img:'assets/ruqaq.jpg',tags:'رقاق · شاي · كرك',prep:'3–5',close:'7:00',soon:1},
  maps:{name:'MAPS',mark:'M',logo:'assets/logo-maps.jpg',color:'#2B45B8',img:'assets/coffee.jpg',tags:'قهوة مختصة · كرواسون · حلا',prep:'2–5',close:'8:00'},
  rehab:{name:'الرحاب',mark:'ر',logo:'assets/logo-rehab.jpg',color:'#17472F',img:'assets/rehab.jpg',tags:'قهوة · حلا · براوني',prep:'3–5',close:'7:00'},
  khathra:{name:'شاي خثرة',mark:'خ',logo:'assets/logo-khathra.jpg',color:'#A86A00',img:'assets/chai.jpg',tags:'شاي · جباتي · مطبق · فطائر',prep:'4–7',close:'7:00',soon:1},
  subway:{name:'Subway',mark:'S',logo:'assets/logo-subway.png',color:'#00843A',img:'assets/subway-cover.jpg',tags:'ساندويتشات · راب · سلطات',prep:'5–8',close:'7:00',soon:1}
};
// طلب نفس اليوم بعد الفسحة: من 12:00 ظهراً إلى 7:59 مساءً (بالدقائق من بداية اليوم)، ويُحضَّر مباشرة. بعدها الطلب لليوم التالي
const LATE={from:720,to:1200,text:'7:59 مساءً'};
// القسم: [المطعم, عنوان القسم, التصنيف العام, الرمز, الأصناف]
const TEA = {t:'أضف شاي (عرض 15 ر.س)',c:[['','بدون شاي',0,0],['TW','مع شاي ورد',6,1],['TM','مع نعناع مديني',6,1],['TZ','مع شاي زعفران',6,1]]};
const GLASS = {t:'الكوب',c:[['','كوب عادي',0,0],['G','كوب زجاج',2,0]]};
// وجبة = مشروب غازي + طلب جانبي (+10)، والراب أو السلطة (+9)، كما في منيو Subway
const SUB = d=>({t:'الحجم',c:[['','6 إنش',0,0],['F','12 إنش',d,'x2'],['M','6 إنش وجبة',10,null],['FM','12 إنش وجبة',d+10,null],['W','راب',9,null],['S','سلطة',9,null]]});
const SIZE = d=>({t:'الحجم',c:[['','صغير',0,0],['L','كبير',d,0]]});
const CHEF = d=>({t:'الحجم',c:[['','6 إنش',0,0],['F','12 إنش',d,'x2']]});

const SECTIONS = [
 ['ruqaq','رقاق','breakfast','🫓',[
  ['q01','رقاق حساوي',9,225,'',TEA],['q02','رقاق فيتا نعناع',9,135,'',TEA],['q03','رقاق جبن شبس عمان',9,240,'',TEA],
  ['q04','رقاق فيتا سبايسي',9,null,'',TEA],['q05','رقاق لبنة وزعتر',9,165,'',TEA],['q06','رقاق شوكولاتة',9,250,'',TEA]]],
 ['ruqaq','مشروبات ساخنة','drink','🍵',[
  ['q11','شاي أحمر',8,1],['q12','شاي ورد',8,1],['q13','شاي مغربي',8,1],['q14','نعناع زعفران',8,1],['q15','شاي زعفران',8,1],['q16','كرك',9,120]]],

 ['maps','مشروبات ساخنة','drink','☕',[
  ['m01','قهوة اليوم',8,null,'Hot Coffee of the Day',{t:'الحجم',c:[['','8oz',0,0],['L','12oz',2,0]]}],
  ['m03','إسبريسو',10,null,'Espresso'],['m04','أمريكانو حار',12,null,'Hot Americano'],['m05','كورتادو',13,null,'Cortado'],
  ['m06','فلات وايت',15,null,'Flat White'],['m07','كابتشينو',15,null,'Cappuccino'],['m08','لاتيه حار',15,null,'Hot Latte'],['m09','لاتيه',16,null,'Latte'],
  ['m10','سبانش لاتيه حار',18,null,'Hot Spanish Latte'],['m11','هوت شوكليت',15,null,'Hot Chocolate'],['m12','موكا بالشوكولاتة الساخنة',18,null,'Hot Chocolate Mocha'],
  ['m13','V60 حار',16,null,'Hot V60'],['m14','ماتشا',20,null,'Matcha']]],
 ['maps','مشروبات باردة','drink','🧊',[
  ['m21','قهوة اليوم باردة',8,null,'Iced Coffee of the Day',{t:'الحجم',c:[['','8oz',0,0],['L','12oz',2,0]]}],
  ['m23','أمريكانو بارد',15,null,'Iced Americano'],['m24','ألفريدو بارد',15,null,'Ice Alfredo'],['m25','كركديه بارد',15,null,'Iced Hibiscus'],
  ['m26','فلات وايت بارد',16,null,'Iced Flat White'],['m27','لاتيه بارد',17,null,'Iced Latte'],['m28','V60 بارد',18,null,'Ice V60'],
  ['m29','سبانش لاتيه بارد',19,null,'Iced Spanish Latte'],['m30','V60 بارد wtm',20,null,'Ice V60 wtm']]],
 ['maps','مخبوزات وساندويتشات','sandwich','🥐',[
  ['m41','سيغنتشر فيتا',10,null,'Signature Vita'],['m42','تونة',12,null,'Tuna'],['m43','دجاج بالكاري',15,null,'Curry Chicken'],
  ['m44','كرواسون جبن',9,null,'Cheese Croissant'],['m45','كرواسون شيدر',10,null,'Cheddar Croissant'],['m46','كرواسون كاسترد',11,null,'Custard Croissant']]],
 ['maps','حلويات','sweet','🍰',[
  ['m51','كوكونت',5,null,'Coconut'],['m52','كانونشيني شوكولاتة',7,null,'Cannoncini Chocolate'],['m53','كانونشيني كاسترد',7,null,'Cannoncini Custard'],
  ['m54','كرنشي',8,null,'Crunchy'],['m55','كيكة الليمون',9,null,'Lemon Cake'],['m56','كيكة ماربل',9,null,'Marble Cake'],
  ['m57','ماجيك بار',11,null,'Magic Bar'],['m58','كوكيز',12,null,'Cookies'],['m59','تشيز كيك لوتس',15,null,'Lotus Cheesecake']]],

 ['rehab','مشروبات ساخنة','drink','☕',[
  ['r01','قهوة اليوم',7,null,'Hot Coffee of the Day',SIZE(2)],['r02','قهوة مقطرة',17,null,'V60',SIZE(1)],['r03','إسبريسو',9,null,'Espresso'],
  ['r04','لاتيه',16,null,'Latte'],['r05','كابتشينو',15,null,'Cappuccino'],['r06','هوت تشوكلت',16,null,'Hot Chocolate',null,'',1]]],
 ['rehab','مشروبات باردة','drink','🧊',[['r21','قهوة اليوم باردة',7,null,'Iced Coffee of the Day',SIZE(2)]]],
 ['rehab','حلويات','sweet','🍰',[
  ['r41','دولتشي كيك',14,null,'Dolce Cake',null,'غني بالشوكولاتة وحلاوة الكراميل مع مزيج ناعم من الجبنة والكريمة لمذاق متوازن وقوام كريمي.'],
  ['r42','كوكيز براونيز',14,null,'Cookie Brownie',null,'يُقدّم في فخار حراري بطبقة كوكيز مقرمشة وبراونيز طري من الداخل.',1],
  ['r43','تشوكو بينت',14,null,'Choco Peanut',null,'كيك شوكولاتة غني بالنوتيلا وزبدة الفول السوداني، مع كريمة ناعمة، يُقدّم في فخار لتكتمل متعة الحلى الشتوي.',1],
  ['r44','براوني كلاسيك',9,null,'Classic Brownie',null,'من Flè Bakery'],['r45','تشيز كيك براوني',9,null,'Cheesecake Brownie',null,'من Flè Bakery']]],

 ['khathra','مشروبات ساخنة','drink','🍵',[
  ['h01','شاي تلقيمة',5,5,'',GLASS],['h02','شاي كرك',10,70,'',GLASS],['h03','شاي حليب',7,70,'',GLASS],['h04','شاي بخار',5,5,'',GLASS],
  ['h05','شاي أخضر',6,5,'',GLASS],['h06','شاي مغربي',6,5,'',GLASS],['h10','نعناع سادة',5,5,'',GLASS],['h11','زنجبيل حليب',12,5,'',GLASS],
  ['h12','زنجبيل ليمون عسل',8,80,'',GLASS],['h07','ترمس قهوة عربي',40,20],['h08','ترمس شاي كرك',45,300],['h09','ترمس شاي',40,30]]],
 ['khathra','القهوة','drink','☕',[
  ['h21','V60 حار',14.5,300],['h22','قهوة سعودي',7,50],['h23','قهوة تركي',10,7],['h24','V60 بارد',17,null]]],
 ['khathra','عصائر','drink','🍹',[
  ['h31','عوار قلب',17,510],['h32','كركديه',17,28],['h33','برتقال',15,114],['h34','عصير جوافة',15,260],['h35','موهيتو فراولة',17,135],
  ['h36','موهيتو بلوبيري',17,213],['h37','موهيتو رمان',17,61],['h38','نعناع وليمون',14.5,61],['h39','عصير مانجو',15,61]]],
 ['khathra','جباتي','breakfast','🌯',[
  ['h41','جباتي جبن سائل',6,201],['h42','جباتي جبن شيدر',6,230],['h43','جباتي زيت زيتون وزعتر',7,70],['h44','جباتي بيض وجبن',7,300],
  ['h45','جباتي لبنة وعسل',9,320],['h46','جباتي جبن سائل وشبس عمان',7,300],['h47','جباتي جبن وطحينية',9,550],['h48','جباتي جبن سائل بالعسل',9,300],
  ['h49','جباتي لبنة وزعتر',7,300],['h50','جباتي هوت دوج',13.5,300],['h51','جباتي دجاج',12,350],['h52','جباتي بيض وجبن وشبس',9,460]]],
 ['khathra','مطبق','breakfast','🥟',[
  ['h61','مطبق جبن سائل',11.5,300],['h62','مطبق مكس أجبان',13.5,300],['h63','مطبق جبن شيدر',13.5,550],['h64','مطبق بيض بالجبن',12.5,500],
  ['h65','مطبق جبن سائل وشبس عمان',13.5,560],['h66','مطبق بالخضار',13.5,580]]],
 ['khathra','فطائر ساخنة','breakfast','🥧',[
  ['h81','فطيرة لبنة وزيتون',11,null],['h82','فطيرة لبنة',10,null],['h83','فطيرة جبن مالح',10,null],['h84','فطيرة لبنة بالعسل',12,null],
  ['h85','فطيرة بيض وجبن',15,null],['h86','فطيرة جبن سائل وعسل',12,490],['h87','فطيرة جبن سائل',10,null],['h88','فطيرة مكس أجبان',12,520],
  ['h89','فطيرة جبن عكاوي',10,440],['h90','فطيرة لبنة وزعتر',10,400],['h91','فطيرة محمرة حراق',11,520],['h92','فطيرة محمرة عادي',10,300],
  ['h93','فطيرة لبنة ومكسرات',12,520],['h94','عش بلبل ملكي',15,650],['h95','عش بلبل',12,520],['h96','فطيرة بيض وخضار',11,470],
  ['h97','فطيرة مكس خثرة شاي',15,580],['h98','فطيرة دجاج',12,500]]],
 ['khathra','الحلا','sweet','🍪',[
  ['h71','جباتي لوتس',9,30],['h72','جباتي نوتيلا',9,530],['h73','مطبق نوتيلا',13.5,500],['h74','إنجلش كيك',9,552],['h75','كوكيز',9,300],['h76','فطيرة نوتيلا',10,460]]],

 ['subway','صب مورنينج','breakfast','🥐',[
  ['b01','كرواسان جبنة الحلومي',16,470,'Halloumi Croissant'],['b02','كرواسان ديك رومي وجبنة',16,380,'Turkey & Cheese Croissant'],
  ['b03','كرواسان بيض وجبنة',14,500,'Egg & Cheese Croissant'],['b04','قطع هاش براون',4,180,'Hash Brown Bites']]],
 ['subway','دجاج','sandwich','🥖',[
  ['b10','صب شاورما',19,415,'Shawarma Sub',CHEF(10)],
  ['b11','بيري بيري',21,570,'Peri Peri',SUB(10)],['b12','دجاج تيكا',21,610,'Tikka',SUB(10)],['b13','دجاج ترياكي',21,600,'Teriyaki',SUB(10)],
  ['b14','دجاج فاهيتا',21,610,'Fajita',SUB(10)],['b15','صدر دجاج مشوي',21,470,'Roasted Chicken Breast',SUB(10)],
  ['b16','دجاج روتيسري',23,480,'Rotisserie-Style Chicken',SUB(10)],['b17','صدر دجاج بانيه',23,530,'Breaded Chicken',SUB(10)],
  ['b18','سبايسي ميكسيكان',23,440,'Spicy Mexican',CHEF(14)],['b19','ذي غريت سيزر',23,530,'The Great Caesar',CHEF(14)]]],
 ['subway','لحم','sandwich','🥪',[
  ['b21','ستيك وجبنة',23,580,'Steak and Cheese',SUB(10)],['b22','إيتاليان بي إم تي',23,480,'Italian B.M.T.',SUB(10)],['b23','صدر ديك رومي',21,420,'Turkey Breast',SUB(10)],
  ['b24','ذي بيج سوبريم',27,550,'The Big Supreme',CHEF(16)],['b25','لودد بي إم تي',27,510,'Loaded B.M.T.',CHEF(16)]]],
 ['subway','خضار وتونا','sandwich','🥖',[
  ['b31','فيجي ديلايت',17,360,'Veggie Delight',SUB(10)],['b32','تونا',21,490,'Tuna',SUB(10)],['b33','حلومي',21,560,'Halloumi',SUB(10)],
  ['b34','تونا كاتش',25,460,'Tuna Catch',CHEF(14)],['b35','حلوم صن شاين',25,600,'Hallou! Sunshine',CHEF(14)]]],
 ['subway','راب وسلطات','fit','🥗',[
  ['b41','راب دجاج روتيسري',32,610,'Rotisserie-Style Chicken Wrap'],['b42','راب ستيك ومشروم',32,910,'Loaded Steak & Mushroom Wrap'],
  ['b43','سلطة شيكن غواكامولي',29,450,'Chicken Guacamole Salad'],['b44','سلطة ديلوكس تونا',28,320,'Deluxe Tuna Salad']]],
 ['subway','جانبية','snack','🍟',[
  ['b51','بطاطس كريسبرز',8,590,'Potato Crispers'],['b52','تشيكن بايتس',12,270,'Chicken Bites'],['b53','هاش براون',4,147,'Hash Brown'],['b54','شيبس',5,null,'Chips'],
  ['b55','كوكيز',6,229,'Cookies',{t:'العدد',c:[['','حبة',0,0],['3','3 حبات',6,458],['12','12 حبة',34,2519]]}]]],
 ['subway','بوكسات','sandwich','🎁',[
  ['b61','وجبة الأطفال',19,null,'Kids Pack',{t:'المشروب',c:[['','المشروب الأساسي',0,0],['J','عصير',2,null]]}],
  ['b62','سولو صب بوكس',48,null,'Solo Sub Box'],['b63','صب بوكس (16 قطعة)',119,null,'Sub Box'],['b64','صب بوكس كومبو',149,null,'Sub Box Combo']]],
 ['subway','مشروبات','drink','🥤',[
  ['b71','ماء',2,0,'Water'],['b72','مشروب غازي',5,null,'Soft Drink',{t:'الحجم',c:[['','عادي',0,0],['L','كبير',3,null]]}],
  ['b73','ليبتون شاي مثلج',4,null,'Lipton Ice Tea'],['b74','عصير',7,null,'Juice'],['b75','قهوة',6,null,'Coffee'],['b76','ريد بُل',16,null,'Red Bull Energy Drink']]]
];
const EMOJI = {b51:'🍟',b52:'🍗',b53:'🥔',b54:'🍟',b55:'🍪',b04:'🥔',b41:'🌯',b42:'🌯',b71:'💧',b74:'🧃',b75:'☕',b76:'⚡',b10:'🌯',m42:'🥪',r42:'🍪',r43:'🍫',r44:'🍫',r45:'🍫',r06:'🍫',m43:'🥪',m41:'🥪',m57:'🍫',m58:'🍪',m52:'🥐',m53:'🥐',m14:'🍵',q06:'🍫',h72:'🍫',h73:'🍫',h76:'🍫',h74:'🍰',h33:'🍊',h39:'🥭',h07:'🫖',h08:'🫖',h09:'🫖',b61:'🧒'};
const TOP = ['q01','q03','m09','m27','m59','h02','h41','h62','b10','b12','b03'];

// مسببات الحساسية: ما هو ظاهر من اسم الصنف ووصفه فقط. المنيو لا يذكر المكونات كاملة، والتطبيق ينبّه الطالب لذلك.
function allergens(id,sec,name,desc){
  const a=new Set(),t=name+' '+sec+' '+desc;const has=r=>r.test(t);
  if(sec!=='مشروبات ساخنة'&&has(/رقاق|جباتي|مطبق|فطير|عش بلبل|كروا|كيك|كوكيز|براوني|كانونشيني|ماجيك بار|راب|بوكس|الأطفال|بايتس|هاش/)||/^b[123]/.test(id)||/^m4/.test(id))a.add('gluten');
  if(has(/جبن|لبنة|فيتا|حليب|كرك(?!ديه)|لاتيه|كابتشينو|وايت|كورتادو|موكا|شوك|حلومي|حلوم|تشيز|كاسترد|كروا|كيك|كوكيز|براوني|كريمة|نوتيلا|لوتس|ماتشا/)||/^b[123]/.test(id))a.add('dairy');
  if(has(/بيض|كاسترد|كيك|كوكيز|براوني|مايونيز|تونا|تونة/))a.add('egg');
  if(has(/مكسرات|نوتيلا|السوداني|عش بلبل/))a.add('nuts');
  if(has(/زعتر|طحين/)||/^b[123]/.test(id))a.add('sesame');
  if(has(/تونا|تونة/))a.add('fish');
  if(name.includes('كيكة')||name.includes('كيك')||name==='كوكيز')a.add('gluten');
  if(id==='h97')['gluten','dairy'].forEach(x=>a.add(x));
  return [...a];
}
// صور الأصناف: assets/food/<الاسم>.jpg. «صنف» يعني الصورة باسم المعرّف، و«صنف:اسم» يعني صورة مشتركة.
const IMG=Object.fromEntries(`r01:rehab-coffee r02:rehab-v60 r03:rehab-espresso r04:rehab-latte r05:rehab-cappuccino r06:rehab-hot-chocolate r21:rehab-iced-coffee r41:rehab-dolce-cake r42:rehab-cookie-brownie r43:rehab-choco-peanut r44:rehab-classic-brownie r45:rehab-cheesecake-brownie b01 b02 b03 b04 b10 b11 b12 b13 b14 b15 b16 b17 b18 b19 b21 b22 b24 b25 b31 b32 b33 b34 b35 b41 b42 b43 b44 b51 b52 b54 b55 b61 b62 b63 b64 b72 b23:b25 q01:chapati-11 q02:gozleme-3 q03:gozleme-12 q04:gozleme-4 q05:za-atar-5 q06:crepes-8 q11:black-tea-3 q12:tea-glasses-16 q13:mint-tea-14 q14:mint-tea-13 q15:green-tea-10 q16:karak-tea-4 m01:drip-coffee-7 m03:espresso-4 m04:black-coffee-9 m05:flat-white-13 m06:flat-white-6 m07:cappuccino-6 m08:latte-art-12 m09:flat-white-19 m10:flat-white-2 m11:hot-chocolate-2 m12:hot-chocolate-14 m13:drip-coffee-13 m14:latte-macchiato-20 m21:maps-iced-coffee m23:maps-iced-americano m24:maps-iced-alfredo m25:maps-iced-hibiscus m26:maps-iced-flat-white m27:maps-iced-latte m28:maps-iced-v60 m29:maps-iced-spanish-latte m30:maps-iced-v60-wtm m41:cheese-sandwiches-12 m42:tuna-sandwiches-11 m43:chicken-sandwiches-16 m44:croissant-sandwiches-4 m45:croissant-sandwiches-17 m46:croissants-15 m51:coconut-macaroons-9 m52:pains-au-chocolat-3 m53:cream-horns-2 m54:chocolate-bars-4 m55:lemon-cakes-16 m56:marble-cakes-16 m57:marble-cakes-11 m58:chocolate-chip-cookies-18 m59:cheesecakes-14 h01:black-tea-5 h02:masala-chai-4 h03:milk-tea-5 h04:black-tea-12 h05:green-tea-12 h06:mint-tea-14 h10:mint-tea-9 h11:ginger-tea-13 h12:ginger-tea-7 h07:dallah-3 h08:vacuum-flasks-8 h09:vacuum-flasks-15 h21:drip-coffee-13 h22:arabic-coffee-7 h23:turkish-coffee-1 h24:iced-coffee-18 h31:strawberry-juice-10 h32:hibiscus-tea-1 h33:glasses-of-orange-juice-3 h34:guava-juice-3 h35:strawberry-juice-5 h36:mojito-14 h37:pomegranate-juice-19 h38:limonana-1 h39:mango-juice-2 h41:cheese-naan-4 h42:paratha-9 h43:za-atar-5 h44:omelettes-15 h45:paratha-15 h46:gozleme-12 h47:chapati-17 h48:paratha-19 h49:za-atar-9 h50:hot-dogs-8 h51:chicken-sandwiches-7 h52:omelettes-5 h61:martabak-17 h62:martabak-12 h63:martabak-4 h64:martabak-18 h65:martabak-19 h66:martabak-15 h81:fatayer-11 h82:fatayer-7 h83:fatayer-13 h84:borek-2 h85:pide-6 h86:cheese-naan-13 h87:borek-7 h88:borek-8 h89:borek-6 h90:za-atar-5 h91:pide-7 h92:lahmacun-9 h93:fatayer-3 h94:baklava-9 h95:baklava-15 h96:lahmacun-8 h97:pide-2 h98:gozleme-8 h71:crepes-5 h72:crepes-16 h73:crepes-8 h74:pound-cakes-1 h75:chocolate-chip-cookies-9 h76:crepes-9 b53:hash-browns-6 b71:bottled-water-4 b73:iced-tea-10 b74:glasses-of-orange-juice-2 b75:drip-coffee-17 b76:red-bull-cans-15`.split(/\s+/).map(x=>{const [i,f]=x.split(':');return [i,f||i]}));
const MENU=[],OPTS={};
SECTIONS.forEach(([cat,sec,type,emoji,items],si)=>items.forEach(([id,name,price,kcal,en='',opt,desc='',winter])=>{
  MENU.push({id,name,cat,sec,si,type,price,kcal,en,emoji:EMOJI[id]||emoji,img:IMG[id]||'',tall:/^maps-/.test(IMG[id]||''),al:allergens(id,sec,name,desc),desc,drink:type==='drink',tag:winter?'winter':TOP.includes(id)?'top_pick':type==='fit'||id==='b31'?'fit':''});
  if(opt)OPTS[id]={t:opt.t,c:opt.c.map(([c,n,p,k])=>[c,n,p,k==='x2'?kcal:k])};
}));
const PRICES={},RESTOF={},NAMES={};
MENU.forEach(m=>{PRICES[m.id]=m.price;RESTOF[m.id]=m.cat;NAMES[m.id]=m.name;(OPTS[m.id]?OPTS[m.id].c:[]).forEach(([c,n,p])=>{if(c){PRICES[m.id+'|'+c]=Math.round((m.price+p)*100)/100;NAMES[m.id+'|'+c]=`${m.name} · ${n}`}})});
// خصم الجدولة حسب عدد الأيام المختارة
// الدفع الإلكتروني: نرسل لزيرو سعر الطلب + رسومنا (4% وأقلها 50 هللة)، وزيرو تضيف فوقه رسومها على الطالب: (4% + ريال) + ضريبة 15%
const PAY={own:.04,ownMin:50,rate:4,fixed:100,vat:15}; // rate وvat بالمئة، وfixed بالهللات
const paySend=t=>{const h=Math.round(t*100);return (h+Math.max(PAY.ownMin,Math.round(h*PAY.own)))/100};
const payGate=s=>Math.round((Math.round(s*100)*PAY.rate+PAY.fixed*100)*(100+PAY.vat)/10000)/100; // أعداد صحيحة عشان نص الهللة
const payTotal=t=>{const s=paySend(t);return Math.round((s+payGate(s))*100)/100}; // نفس الرقم اللي يطلع في صفحة زيرو
root.EC_MENU={LATE,REST,MENU,OPTS,PRICES,RESTOF,NAMES,paySend,payGate,payTotal};
})(typeof globalThis!=='undefined'?globalThis:this);
