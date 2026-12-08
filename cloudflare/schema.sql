-- ایک قدم نیکی کی طرف — D1 schema + seed data
-- Same tables and same seed content as the original SQLite version (../server.js + lib/seed.js).
-- Run with:  wrangler d1 execute ek-qadam-db --remote --file=schema.sql
-- …or paste into the D1 console (Storage & Databases → D1 → ek-qadam-db → Console).
-- Safe to re-run: tables are created IF NOT EXISTS and seed inserts use plain INSERTs,
-- so run it ONCE on a fresh database (the Worker also self-seeds empty tables at runtime).

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, member_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL, date TEXT NOT NULL, count INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT,
  UNIQUE(member_id, date)
);
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER, member_id INTEGER, date TEXT,
  old_count INTEGER, new_count INTEGER, note TEXT, by_admin INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS hadiths (
  id INTEGER PRIMARY KEY AUTOINCREMENT, arabic TEXT, urdu TEXT, book TEXT, reference TEXT, explanation TEXT
);
CREATE TABLE IF NOT EXISTS special_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, person TEXT,
  hijri_month INTEGER, day_from INTEGER, day_to INTEGER, kind TEXT, teaching TEXT
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, title TEXT, person TEXT, topic TEXT, url TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT, at TEXT NOT NULL DEFAULT (datetime('now')), active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS monthly_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ym TEXT UNIQUE, total INTEGER, per_member TEXT, generated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings ( key TEXT PRIMARY KEY, value TEXT );


-- Seed: 7 verified ahadith
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('مَنْ صَلَّى عَلَيَّ صَلَاةً صَلَّى اللَّهُ عَلَيْهِ بِهَا عَشْرًا', 'جس نے مجھ پر ایک مرتبہ درود بھیجا، اللہ تعالیٰ اس پر دس مرتبہ رحمت نازل فرماتا ہے۔', 'صحیح مسلم', 'حدیث نمبر 408', 'ایک درود کے بدلے دس رحمتیں — اسی لیے ہماری محفل میں درودِ پاک کی کثرت کی ترغیب دی جاتی ہے۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('أَوْلَى النَّاسِ بِي يَوْمَ الْقِيَامَةِ أَكْثَرُهُمْ عَلَيَّ صَلَاةً', 'قیامت کے دن لوگوں میں میرے سب سے زیادہ قریب وہ ہوگا جو مجھ پر سب سے زیادہ درود بھیجتا ہوگا۔', 'جامع ترمذی', 'حدیث نمبر 484', 'کثرتِ درود قیامت کے دن نبی کریم ﷺ کی قربت کا ذریعہ ہے۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَىٰ', 'اعمال کا دارومدار نیتوں پر ہے، اور ہر شخص کو وہی ملے گا جس کی اس نے نیت کی۔', 'صحیح بخاری', 'حدیث نمبر 1', 'ہر نیک عمل سے پہلے نیت درست کر لینا سب سے پہلا قدم ہے۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('الطُّهُورُ شَطْرُ الْإِيمَانِ، وَالْحَمْدُ لِلَّهِ تَمْلَأُ الْمِيزَانَ، وَسُبْحَانَ اللَّهِ وَالْحَمْدُ لِلَّهِ تَمْلَآنِ أَوْ تَمْلَأُ مَا بَيْنَ السَّمَاوَاتِ وَالْأَرْضِ', 'پاکیزگی ایمان کا نصف ہے، اور «الحمد للہ» میزان کو بھر دیتا ہے، اور «سبحان اللہ» اور «الحمد للہ» آسمانوں اور زمین کے درمیان کی فضا کو بھر دیتے ہیں۔', 'صحیح مسلم', 'حدیث نمبر 223', 'پاکیزگی اور ذکرِ الٰہی ایمان کی بنیاد ہیں۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ', 'تم میں سے بہتر وہ ہے جو قرآن سیکھے اور سکھائے۔', 'صحیح بخاری', 'حدیث نمبر 5027', 'قرآن سیکھنا اور آگے سکھانا بہترین عمل ہے۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('لَا يُؤْمِنُ أَحَدُكُمْ حَتَّىٰ يُحِبَّ لِأَخِيهِ مَا يُحِبُّ لِنَفْسِهِ', 'تم میں سے کوئی اس وقت تک کامل مومن نہیں ہو سکتا جب تک اپنے بھائی کے لیے وہی پسند نہ کرے جو اپنے لیے پسند کرتا ہے۔', 'صحیح بخاری / صحیح مسلم', 'بخاری 13، مسلم 45', 'دوسروں کے لیے بھلائی چاہنا ایمان کی علامت ہے۔');
INSERT INTO hadiths (arabic, urdu, book, reference, explanation) VALUES ('الْمُسْلِمُ مَنْ سَلِمَ الْمُسْلِمُونَ مِنْ لِسَانِهِ وَيَدِهِ', 'مسلمان وہ ہے جس کی زبان اور ہاتھ سے دوسرے مسلمان محفوظ رہیں۔', 'صحیح بخاری / صحیح مسلم', 'بخاری 10، مسلم 40', 'زبان کی حفاظت بھی عبادت ہے۔');

-- Seed: 28 Islamic special days (Hijri)
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ شہادت حضرت عمر فاروق رضی اللہ عنہ', 'حضرت عمر فاروق رضی اللہ عنہ', 1, 1, 1, 'شہادت', 'حضرت عمر فاروق رضی اللہ عنہ کا عدل و انصاف آج بھی حکمرانی کی سب سے روشن مثال ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک بابا فرید الدین گنج شکر رحمۃ اللہ علیہ', 'حضرت بابا فرید الدین مسعود گنج شکر رحمۃ اللہ علیہ', 1, 5, 5, 'عرس', 'بابا فرید رحمۃ اللہ علیہ کی تعلیم: دل کو دنیا کی محبت سے خالی کر کے اللہ کی یاد سے آباد کرو۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ عاشورا — شہادتِ امام حسین رضی اللہ عنہ', 'حضرت امام حسین رضی اللہ عنہ', 1, 9, 10, 'شہادت', 'کربلا کا سبق: حق پر ڈٹ جانا، چاہے قیمت جان ہی کیوں نہ ہو۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک داتا گنج بخش رحمۃ اللہ علیہ', 'حضرت علی بن عثمان الہجویری، داتا گنج بخش رحمۃ اللہ علیہ', 2, 18, 20, 'عرس', 'داتا صاحب رحمۃ اللہ علیہ کی مشہور تعلیم: فیضِ عام — اللہ کی مخلوق کی خدمت ہی اصل راہ ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک حضرت بہاؤ الدین زکریا ملتانی رحمۃ اللہ علیہ', 'حضرت بہاؤ الدین زکریا رحمۃ اللہ علیہ', 2, 5, 7, 'عرس', 'حضرت بہاؤ الدین زکریا رحمۃ اللہ علیہ نے ملتان کو علم و روحانیت کا مرکز بنایا۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک شاہ عبداللطیف بھٹائی رحمۃ اللہ علیہ', 'حضرت شاہ عبداللطیف بھٹائی رحمۃ اللہ علیہ', 2, 14, 14, 'عرس', 'شاہ لطیف رحمۃ اللہ علیہ کا پیغام: محبت، سادگی اور انسانیت کی خدمت۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('چہلم — اربعینِ شہدائے کربلا', 'شہدائے کربلا', 2, 20, 20, 'خاص دن', 'شہدائے کربلا کی یاد صبر، وفا اور حق گوئی کا درس دیتی ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک اعلیٰ حضرت امام احمد رضا خان رحمۃ اللہ علیہ', 'امام احمد رضا خان بریلوی رحمۃ اللہ علیہ', 2, 25, 25, 'عرس', 'اعلیٰ حضرت رحمۃ اللہ علیہ کی زندگی عشقِ رسول ﷺ اور علمِ دین کی خدمت سے عبارت ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عید میلاد النبی ﷺ', 'حضور نبی کریم ﷺ', 3, 12, 12, 'خاص دن', 'ولادتِ مصطفیٰ ﷺ تمام جہانوں کے لیے رحمت کا دن ہے — اس دن کثرت سے درود و سلام پڑھیں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('گیارہویں شریف — عرس مبارک غوثِ اعظم رحمۃ اللہ علیہ', 'حضرت شیخ عبدالقادر جیلانی، غوثِ اعظم رحمۃ اللہ علیہ', 4, 11, 11, 'عرس', 'غوثِ اعظم رحمۃ اللہ علیہ کی تعلیم: صدق، توکل اور مخلوقِ خدا کی خدمت۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک حضرت خواجہ نظام الدین اولیاء رحمۃ اللہ علیہ', 'حضرت خواجہ نظام الدین اولیاء محبوبِ الٰہی رحمۃ اللہ علیہ', 4, 18, 18, 'عرس', 'محبوبِ الٰہی رحمۃ اللہ علیہ کی تعلیم: خلقِ خدا سے محبت ہی خدا تک پہنچنے کا راستہ ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک حضرت سلطان باہو رحمۃ اللہ علیہ', 'حضرت سلطان باہو رحمۃ اللہ علیہ', 5, 1, 1, 'عرس', 'سلطان باہو رحمۃ اللہ علیہ کا مشہور درس: «ہو» کے ذکر سے دل زندہ ہوتا ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ وصال سیدنا صدیقِ اکبر رضی اللہ عنہ', 'حضرت ابوبکر صدیق رضی اللہ عنہ', 6, 22, 22, 'وصال', 'سیدنا صدیقِ اکبر رضی اللہ عنہ کی وفاداری اور قربانی ایمان کی معراج ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ ولادت حضرت علی کرم اللہ وجہہ', 'حضرت علی المرتضیٰ کرم اللہ وجہہ', 7, 13, 13, 'خاص دن', 'حضرت علی کرم اللہ وجہہ علم و شجاعت کا دروازہ ہیں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک خواجہ غریب نواز رحمۃ اللہ علیہ', 'حضرت خواجہ معین الدین چشتی اجمیری رحمۃ اللہ علیہ', 7, 6, 6, 'عرس', 'خواجہ غریب نواز رحمۃ اللہ علیہ کی تعلیم: بھوکے کو کھانا اور دکھی کی دلجوئی سب سے بڑی عبادت ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('شبِ معراج', 'واقعۂ معراج النبی ﷺ', 7, 27, 27, 'خاص رات', 'معراج کی رات امت کو نماز کا عظیم تحفہ ملا — نماز کی پابندی کریں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('شبِ برات', 'لیلۃ البراءۃ', 8, 15, 15, 'خاص رات', 'شبِ برات مغفرت کی رات ہے — توبہ، استغفار اور عبادت میں گزاریں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عرس مبارک حضرت لال شہباز قلندر رحمۃ اللہ علیہ', 'حضرت عثمان مروندی، لال شہباز قلندر رحمۃ اللہ علیہ', 8, 18, 18, 'عرس', 'لال شہباز قلندر رحمۃ اللہ علیہ کا پیغام: عشقِ الٰہی اور انسان دوستی۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('آغازِ رمضان المبارک', 'ماہِ رمضان', 9, 1, 1, 'خاص دن', 'رمضان رحمت، مغفرت اور نجات کا مہینہ ہے — اسے غنیمت جانیں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ وصال ام المومنین حضرت خدیجہ رضی اللہ عنہا', 'حضرت خدیجۃ الکبریٰ رضی اللہ عنہا', 9, 10, 10, 'وصال', 'حضرت خدیجہ رضی اللہ عنہا کی وفاداری اور قربانی ہر مومنہ کے لیے نمونہ ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ بدر — غزوۂ بدر الکبریٰ', 'اصحابِ بدر رضی اللہ عنہم', 9, 17, 17, 'خاص دن', 'بدر کا سبق: تعداد نہیں، ایمان اور توکل کامیابی کی کنجی ہے۔ اسی دن ام المومنین حضرت عائشہ صدیقہ رضی اللہ عنہا کا وصال بھی ہوا۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ شہادت حضرت علی کرم اللہ وجہہ', 'حضرت علی المرتضیٰ کرم اللہ وجہہ', 9, 21, 21, 'شہادت', 'حضرت علی کرم اللہ وجہہ کی شہادت علم و عدل کی راہ میں عظیم قربانی ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('رمضان کا آخری عشرہ — لیلۃ القدر کی تلاش', 'لیلۃ القدر', 9, 21, 29, 'خاص ایام', 'آخری عشرے کی طاق راتوں میں لیلۃ القدر تلاش کریں — یہ رات ہزار مہینوں سے بہتر ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('لیلۃ القدر (ستائیسویں رات)', 'لیلۃ القدر', 9, 27, 27, 'خاص رات', 'لیلۃ القدر سلامتی کی رات ہے — دعا، تلاوت اور درود میں گزاریں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عید الفطر', 'شوال کا چاند', 10, 1, 1, 'عید', 'عید شکر اور خوشی کا دن ہے — غریبوں کو اپنی خوشی میں شریک کریں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ عرفہ', 'حج کا عظیم دن', 12, 9, 9, 'خاص دن', 'یومِ عرفہ کی دعا سب سے افضل دعا ہے — اس دن روزہ اور دعا کا خاص اہتمام کریں۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('عید الاضحیٰ', 'قربانی کا دن', 12, 10, 10, 'عید', 'عید الاضحیٰ حضرت ابراہیم علیہ السلام کی قربانی کی یاد اور اطاعت کا درس ہے۔');
INSERT INTO special_days (title, person, hijri_month, day_from, day_to, kind, teaching) VALUES ('یومِ ولادت سیدہ فاطمۃ الزہرا رضی اللہ عنہا', 'حضرت فاطمۃ الزہرا رضی اللہ عنہا', 6, 20, 20, 'خاص دن', 'سیدہ فاطمہ رضی اللہ عنہا کی سادگی، پردہ اور عبادت خواتین کے لیے بہترین نمونہ ہے۔');

-- Seed: gallery (bayans) + Naat links, in the finalised order
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('bayan', 'پیر اجمل رضا قادری صاحب کے بیانات — آفیشل چینل', 'پیر محمد اجمل رضا قادری صاحب', 'بیان', 'https://www.youtube.com/channel/UCxhWp1FeSSx6qbb2f4ohoBg', 0);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('bayan', 'محمد رضا ثاقب مصطفائی صاحب کے بیانات — آفیشل چینل', 'محمد رضا ثاقب مصطفائی صاحب', 'بیان', 'https://www.youtube.com/channel/UCRUcBt1POKGAe8Og1PQIZig', 1);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('bayan', 'مولانا الیاس قادری صاحب کے بیانات — آفیشل چینل', 'علامہ محمد الیاس عطار قادری صاحب', 'بیان', 'https://www.youtube.com/@MaulanaIlyasQadri', 2);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('bayan', 'مفتی اکمل قادری صاحب — الفرقان نیٹ ورک (آفیشل)', 'مفتی محمد اکمل قادری صاحب', 'بیان', 'https://www.youtube.com/channel/UCZCcw3xHJAW4BtHopjY9aHw', 3);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('bayan', 'سید مظفر حسین شاہ صاحب کے بیانات — یوٹیوب تلاش', 'سید مظفر حسین شاہ صاحب', 'بیان', 'https://www.youtube.com/results?search_query=Syed+Muzaffar+Hussain+Shah+bayan', 4);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('naat', 'اویس رضا قادری صاحب کی نعتیں — آفیشل چینل', 'اویس رضا قادری صاحب', 'نعت', 'https://www.youtube.com/channel/UCyvdo5fpPSnidSsM-c7F9wg', 5);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('naat', 'حافظ طاہر قادری صاحب کی نعتیں — یوٹیوب تلاش', 'حافظ طاہر قادری صاحب', 'نعت', 'https://www.youtube.com/results?search_query=Hafiz+Tahir+Qadri+naat', 6);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('naat', 'فرحان علی قادری صاحب کی نعتیں — یوٹیوب تلاش', 'فرحان علی قادری صاحب', 'نعت', 'https://www.youtube.com/results?search_query=Farhan+Ali+Qadri+naat', 7);
INSERT INTO media (kind, title, person, topic, url, sort) VALUES ('naat', 'غلام مصطفیٰ قادری صاحب کی نعتیں — آفیشل چینل', 'غلام مصطفیٰ قادری صاحب', 'نعت', 'https://www.youtube.com/@ghulammustafaqadri', 8);

-- Seed: default settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('leaderboard_public', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('zuhr_start', '750');
INSERT OR IGNORE INTO settings (key, value) VALUES ('hijri_adjust', '0');
INSERT OR IGNORE INTO settings (key, value) VALUES ('markaz_name', 'عِلّیین مرکزِ علم، سیکٹر C-1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('markaz_intro', 'بچوں اور بچیوں کی دینی تعلیم کے لیے قائم ایک چھوٹا سا مرکز، جو اسی نیکی کے سفر کا حصہ ہے۔');
INSERT OR IGNORE INTO settings (key, value) VALUES ('markaz_timings', 'کلاس کے اوقات: پیر تا جمعہ — سہ پہر 4:00 تا شام 6:00');
INSERT OR IGNORE INTO settings (key, value) VALUES ('markaz_holiday', 'ہفتہ وار چھٹی: ہفتہ اور اتوار');
