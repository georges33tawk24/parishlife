/* Purpose: suggests a person's name in the other script (English ↔ Arabic) for the name forms. A suggestion only fills an empty
   field (or replaces its own earlier suggestion), is marked as a suggestion, and stays editable: a certificate prints the Arabic
   exactly as the office confirms it. Nothing leaves the browser.
   Main functions: suggestName(text, to, known) — the parish's own spellings first (known), then COMMON (Lebanese given and
   family names, and the Abou/Bou/Abi particles), then the El/Al article, then letter-by-letter rules; knownPairs(people) builds
   the parish's spellings from People records; suggestInto(source, people) fills the input named by the source's data-pair. */

const MARKS = /[ً-ٰٟـ]/g; // harakat, shadda, sukun, dagger alef, tatweel
const LATIN = /[A-Za-zÀ-ɏ]/u;
const ARABIC = /[ء-ي]/u;

const enKey = s =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const arKey = s =>
  String(s || '')
    .replace(MARKS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى(?=\s|$)/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

/* English spellings (the first is the one suggested from the Arabic) = Arabic. Common Lebanese names only, spelled as the
   parishes write them; anything else comes from the parish's own records or the letter rules below. */
const COMMON = `
Georges/George=جورج
Elie=إيلي
Elias=إلياس
Charbel/Sharbel=شربل
Joseph=جوزيف
Youssef/Yousef/Youssif/Yusuf=يوسف
Antoine=أنطوان
Antoinette=أنطوانيت
Tony/Toni=طوني
Michel=ميشال
Michael=مايكل
Pierre=بيار
Paul=بول
Boutros/Butros=بطرس
Jean=جان
Johnny=جوني
Jacques=جاك
Fadi/Fady=فادي
Rami/Ramy=رامي
Sami/Samy=سامي
Samir/Sameer=سمير
Nabil/Nabeel=نبيل
Fouad/Fuad=فؤاد
Naji/Najy=ناجي
Nadim/Nadeem=نديم
Najib/Najeeb=نجيب
Jad=جاد
Ziad/Ziyad=زياد
Karim/Kareem=كريم
Marc/Mark=مارك
Rabih=ربيع
Rony/Roni/Ronnie=روني
Roy=روي
Ralph=رالف
Rafic/Rafik/Rafiq=رفيق
Wissam/Wisam=وسام
Walid/Waleed=وليد
Khalil=خليل
Hanna=حنا
Maroun/Maron=مارون
Bechara/Bichara/Bshara=بشارة
Chadi/Chady/Shadi=شادي
Hadi/Hady=هادي
Habib=حبيب
Ibrahim=إبراهيم
Jihad=جهاد
Joe=جو
Kamal=كمال
Nicolas=نيكولا
Raymond=ريمون
Roger=روجيه
Robert=روبير
Simon=سيمون
Tannous=طنوس
Toufic/Toufik/Tawfik=توفيق
Marwan=مروان
Imad=عماد
Issa=عيسى
Mansour=منصور
Salim/Selim=سليم
Sarkis=سركيس
Wadih/Wadie=وديع
Abdo/Abdou=عبدو
Gaby/Gabi=غابي
Camille=كميل
Emile=إميل
Edmond=إدمون
Ghassan=غسان
Jamil/Jameel=جميل
Maher=ماهر
Mario=ماريو
Melhem=ملحم
Nassim/Nasim=نسيم
Patrick=باتريك
Riad/Riyad=رياض
Sleiman/Suleiman/Sulaiman=سليمان
Tarek/Tarik=طارق
Wael=وائل
Chukri/Choukri/Shukri=شكري
Bassam=بسام
Bassel=باسل
Christian=كريستيان
Daniel=دانيال
Dany/Dani=داني
Fares/Faris=فارس
Gilbert=جيلبير
Hikmat=حكمت
Louis=لويس
Mounir/Munir=منير
Nader=نادر
Philippe=فيليب
Serge=سيرج
Victor=فيكتور
William=وليم
Zakhia=زخيا
Marie=ماري
Maria=ماريا
Mariam/Maryam=مريم
Myriam=ميريام
Rita=ريتا
Rima/Reema=ريما
Nada=ندى
Nadine=نادين
Joelle=جويل
Carole/Carol=كارول
Carla=كارلا
Christine=كريستين
Mireille=ميراي
Maya=مايا
Mona/Muna=منى
Lina=لينا
Leila/Layla/Laila=ليلى
Nour/Noor=نور
Rania=رانيا
Sandra=ساندرا
Therese=تريز
Hiba=هبة
Grace=غريس
Joyce=جويس
Josiane=جوزيان
Pascale=باسكال
Patricia=باتريسيا
Nancy=نانسي
Nicole=نيكول
Yara=يارا
Zeina=زينة
Samar=سمر
Siham=سهام
Souad/Suad=سعاد
Hoda/Huda=هدى
Ghada=غادة
Dalia=داليا
Diana=ديانا
Lara=لارا
Jessica=جيسيكا
Mariana=ماريانا
Rafqa/Rafka=رفقا
Georgette=جورجيت
Micheline=ميشلين
Josephine=جوزفين
Claudine=كلودين
Viviane=فيفيان
Nathalie/Natalie=ناتالي
Sylvie=سيلفي
Lea=ليا
Rose=روز
Najwa=نجوى
Nawal=نوال
Abir=عبير
Amal=أمل
Hanane/Hanan=حنان
Jihane/Jihan=جيهان
Liliane=ليليان
Madeleine=مادلين
Mirna=ميرنا
Roula/Rola=رولا
Salma=سلمى
Tania/Tanya=تانيا
Vanessa=فانيسا
Jocelyne=جوسلين
Chantal=شانتال
Denise=دنيز
Gisele=جيزيل
Tawk/Touk=طوق
Haddad=حداد
Khoury/Khouri/Khuri=خوري
Gemayel=الجميل
Frangieh/Frangie=فرنجية
Chamoun=شمعون
Aoun=عون
Karam=كرم
Saade/Saadeh=سعادة
Jaoude=جودة
Rahme/Rahmeh=رحمة
Nehme/Nehmeh=نعمة
Sfeir=صفير
Geagea=جعجع
Nassar=نصار
Abboud=عبود
Azar=عازار
Daher=ضاهر
Fakhoury=فاخوري
Ghanem=غانم
Harb=حرب
Maalouf=معلوف
Matar=مطر
Moussa/Musa=موسى
Rizk/Rizq=رزق
Saliba=صليبا
Salameh/Salame=سلامة
Semaan=سمعان
Torbey=طربيه
Yammine/Yamine=يمين
Zakhour=زخور
Zgheib=زغيب
Chidiac/Chediac=شدياق
Daou=ضو
Nakhoul=نخول
Najjar=نجار
Akiki=عقيقي
Hachem=هاشم
Kassab=قصاب
Kanaan=كنعان
Melki=ملكي
Raad=رعد
Wakim=واكيم
Skaff=سكاف
Lahoud=لحود
Hobeika=حبيقة
Bassil=باسيل
Khalife/Khalifeh=خليفة
Ghosn=غصن
Mouawad=معوض
Kfoury=كفوري
Moukarzel=مكرزل
Tabet=ثابت
Zoghbi=زغبي
Daccache=دكاش
Antoun=أنطون
Chahine/Shahine=شاهين
Eid=عيد
Gerges/Girgis=جرجس
Saad=سعد
Assaf=عساف
Bitar=بيطار
Chalhoub=شلهوب
Debs=دبس
Hakim=حكيم
Jabbour=جبور
Massoud=مسعود
Nasr=نصر
Sabbagh=صباغ
Sakr=صقر
Sayegh=صايغ
Tohme/Tohmeh=طعمة
Wehbe/Wehbeh=وهبة
Younes=يونس
Zein=زين
Abdallah=عبدالله
Atallah=عطالله
Farah=فرح
Kassis=قسيس
Kiwan=كيوان
Mrad=مراد
Nohra=نهرا
Obeid=عبيد
Rouhana=روحانا
Touma=توما
Yazbeck/Yazbek=يزبك
Abou/Abu=أبو
Bou=بو
Abi=أبي`
  .trim()
  .split('\n')
  .map(line => line.split('='));

const TO_AR = new Map(),
  TO_EN = new Map();
for (const [spellings, ar] of COMMON) {
  const english = spellings.split('/');
  for (const e of english) if (!TO_AR.has(enKey(e))) TO_AR.set(enKey(e), ar);
  if (!TO_EN.has(arKey(ar))) TO_EN.set(arKey(ar), english[0]);
}

/* ponytail: letter-by-letter, the last resort. Arabic writes no short vowels and English spellings of one name vary, so this is
   only a first draft for the person to correct; the upgrade is a bigger name list (or the parish's own records, used first). */
const EN_MULTI = [
  ['kh', 'خ'],
  ['gh', 'غ'],
  ['sh', 'ش'],
  ['ch', 'ش'],
  ['th', 'ث'],
  ['dh', 'ذ'],
  ['ph', 'ف'],
  ['ou', 'و'],
  ['oo', 'و'],
  ['ee', 'ي'],
  ['ck', 'ك'],
  ['qu', 'ك']
];
const EN_ONE = {
  b: 'ب',
  d: 'د',
  f: 'ف',
  h: 'ه',
  j: 'ج',
  k: 'ك',
  l: 'ل',
  m: 'م',
  n: 'ن',
  p: 'ب',
  q: 'ق',
  r: 'ر',
  s: 'س',
  t: 'ت',
  v: 'ف',
  w: 'و',
  x: 'كس',
  y: 'ي',
  z: 'ز'
};
function lettersToArabic(word) {
  const w = enKey(word)
    .replace(/[^a-z]/g, '')
    .replace(/([^aeiou])\1/g, '$1'); // Haddad → hadad: Arabic writes a doubled consonant once
  let out = '';
  for (let i = 0; i < w.length;) {
    const rest = w.slice(i);
    if (i > 0 && /^[ae]h$/.test(rest)) {
      out += 'ة'; // Saadeh, Salamah
      break;
    }
    const multi = EN_MULTI.find(([k]) => rest.startsWith(k));
    if (multi) {
      out += i === 0 && multi[0] === 'ou' ? 'أو' : multi[1];
      i += multi[0].length;
      continue;
    }
    const c = w[i],
      next = w[i + 1] || '';
    if (c === 'a') out += i === 0 ? 'أ' : 'ا';
    else if (c === 'e')
      out += i === 0 ? 'إ' : ''; // a short or silent e is not written
    else if (c === 'i') out += i === 0 ? 'إ' : 'ي';
    else if (c === 'o' || c === 'u') out += i === 0 ? 'أو' : 'و';
    else if (c === 'g') out += /[eiy]/.test(next) ? 'ج' : 'غ';
    else if (c === 'c') out += /[eiy]/.test(next) ? 'س' : 'ك';
    else out += EN_ONE[c] || '';
    i++;
  }
  return out;
}

const AR_ONE = {
  ا: 'a',
  أ: 'a',
  إ: 'e',
  آ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'ch', // Lebanese spelling: Charbel, Chamoun
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: '',
  غ: 'gh',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'e',
  و: 'ou',
  ي: 'i',
  ى: 'a',
  ء: '',
  ئ: 'e',
  ؤ: 'ou'
};
function lettersToLatin(word) {
  const parts = [...String(word).replace(MARKS, '')]
    .map((ch, i) =>
      i === 0 && ch === 'و' ? 'w' : i === 0 && ch === 'ي' ? 'y' : i === 0 && ch === 'ع' ? 'a' : AR_ONE[ch] || ''
    )
    .filter(Boolean);
  let out = '';
  // two consonants in a row get an "a" between them (the short vowel Arabic does not write), except before the last letter
  parts.forEach((p, i) => {
    if (out && !/[aeiou]$/.test(out) && !/^[aeiou]/.test(p) && i < parts.length - 1) out += 'a';
    out += p;
  });
  return out ? out[0].toUpperCase() + out.slice(1) : '';
}

const best = counts => (counts ? [...counts].sort((a, b) => b[1] - a[1])[0][0] : '');

/* The parish's own spellings, from its People records ({ given, family, givenAr, familyAr }): the most used one wins. */
export function knownPairs(people = []) {
  const ar = new Map(),
    en = new Map();
  const add = (map, key, value) => {
    const counts = map.get(key) || new Map();
    counts.set(value, (counts.get(value) || 0) + 1);
    map.set(key, counts);
  };
  const pair = (latin, arabic) => {
    const l = String(latin || '').trim(),
      a = String(arabic || '').trim();
    if (!l || !a || ARABIC.test(l) || !ARABIC.test(a) || LATIN.test(a)) return;
    add(ar, enKey(l), a);
    add(en, arKey(a), l);
  };
  for (const p of people || []) {
    pair(p.given, p.givenAr);
    pair(p.family, p.familyAr);
    if (p.given && p.family && p.givenAr && p.familyAr) pair(`${p.given} ${p.family}`, `${p.givenAr} ${p.familyAr}`);
  }
  return { ar, en };
}

const NONE = { ar: new Map(), en: new Map() };

function wordToArabic(word, known) {
  return best(known.ar.get(enKey(word))) || TO_AR.get(enKey(word)) || lettersToArabic(word);
}

function wordToLatin(word, known) {
  const key = arKey(word);
  const found = best(known.en.get(key)) || TO_EN.get(key);
  if (found) return found;
  if (key.startsWith('ال') && key.length > 3) return 'El ' + wordToLatin(word.replace(/^\s*[اأ]ل/, ''), known);
  return lettersToLatin(word);
}

/* The name in the other script, or '' when there is nothing sensible to suggest (empty, or not written in the source script). */
export function suggestName(text, to, known = NONE) {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!value) return '';
  if (to === 'ar') {
    if (!LATIN.test(value) || ARABIC.test(value)) return '';
    const whole = best(known.ar.get(enKey(value)));
    if (whole) return whole;
    const words = value.split(/[\s-]+/).filter(Boolean),
      out = [];
    for (let i = 0; i < words.length; i++) {
      // El Khoury, Al-Hajj: the article joins the next word (الخوري)
      if (/^(el|al)$/i.test(words[i]) && words[i + 1]) {
        out.push('ال' + wordToArabic(words[++i], known).replace(/^ال/, ''));
        continue;
      }
      out.push(wordToArabic(words[i], known));
    }
    return out.filter(Boolean).join(' ');
  }
  if (!ARABIC.test(value) || LATIN.test(value)) return '';
  const whole = best(known.en.get(arKey(value)));
  if (whole) return whole;
  return value
    .split(' ')
    .map(w => wordToLatin(w, known))
    .filter(Boolean)
    .join(' ');
}

/* On leaving a name input: fill its pair (data-pair: an id, or a name in the same form) when that is empty or still holds an
   untouched suggestion; the direction comes from the pair (dir="rtl" is the Arabic one). The non-trusted input event lets the
   form's own checks run; a person typing in the pair (a trusted event) makes it theirs, and it is never replaced again. */
export function suggestInto(source, people = []) {
  const pair = source?.dataset?.pair;
  if (!pair) return;
  const scope = source.form || source.closest('[role="dialog"], .drawer, form') || document;
  const target = scope.querySelector(`#${CSS.escape(pair)}`) || scope.querySelector(`[name="${CSS.escape(pair)}"]`);
  // English input is never turned into Arabic on its own (owner, 8 December 2026): Arabic stays optional and typed by a person.
  if (!target || target.dir === 'rtl' || (target.value.trim() && !target.dataset.suggested)) return;
  const value = source.value.trim()
    ? suggestName(source.value, target.dir === 'rtl' ? 'ar' : 'en', knownPairs(people))
    : '';
  if (value === target.value) return;
  target.value = value;
  if (value) target.dataset.suggested = '1';
  else delete target.dataset.suggested; // the source was emptied: so is its suggestion
  target.dispatchEvent(new Event('input', { bubbles: true }));
}
