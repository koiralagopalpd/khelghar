const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export function toDevanagariDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => DEVANAGARI_DIGITS[Number(d)] ?? d);
}

const BS_MONTHS_NE = [
  'बैशाख',
  'जेठ',
  'असार',
  'साउन',
  'भदौ',
  'असोज',
  'कात्तिक',
  'मंसिर',
  'पुष',
  'माघ',
  'फागुन',
  'चैत',
] as const;

const AD_MONTHS_NE = [
  'जनवरी',
  'फेब्रुअरी',
  'मार्च',
  'अप्रिल',
  'मे',
  'जुन',
  'जुलाई',
  'अगस्ट',
  'सेप्टेम्बर',
  'अक्टोबर',
  'नोभेम्बर',
  'डिसेम्बर',
] as const;

const AD_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const WEEKDAYS_NE = [
  'आइतबार',
  'सोमबार',
  'मंगलबार',
  'बुधबार',
  'बिहीबार',
  'शुक्रबार',
  'शनिबार',
] as const;

// Official Nepal Panchanga BS month day counts anchored at 2075-01-01 BS == 2018-04-14 AD
const BS_MONTH_DAYS: Record<number, readonly number[]> = {
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 29, 30, 30, 30],
  2084: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 31],
  2085: [31, 32, 31, 32, 31, 30, 31, 30, 29, 30, 30, 30],
  2086: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
};

const FALLBACK_BS_MONTHS: readonly number[] = [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30];
const REF_UTC_MS = Date.UTC(2018, 3, 14); // 2018-04-14 == 2075-01-01 BS

// Solar / fixed BS festivals (apply accurately every year)
const FIXED_BS_FESTIVALS: Record<string, string> = {
  '1-1': 'नयाँ वर्ष (विक्रम संवत्)',
  '1-11': 'लोकतन्त्र दिवस',
  '2-15': 'गणतन्त्र दिवस',
  '3-15': 'राष्ट्रिय धान दिवस · दही चिउरा खाने दिन',
  '4-1': 'साउने संक्रान्ति',
  '6-3': 'संविधान दिवस',
  '9-1': 'पुषे संक्रान्ति',
  '9-15': 'तमु ल्होसार · पुषे पन्ध्र',
  '10-1': 'माघे संक्रान्ति · माघी पर्व',
  '10-16': 'शहीद दिवस',
  '11-7': 'प्रजातन्त्र दिवस',
};

// Verified Lunar / Tithi-based festivals for 2082, 2083, and 2084 BS
const YEARLY_BS_FESTIVALS: Record<string, string> = {
  // 2082 BS
  '2082-1-29': 'बुद्ध जयन्ती · उभौली पर्व',
  '2082-4-24': 'जनै पूर्णिमा · रक्षा बन्धन',
  '2082-4-31': 'श्रीकृष्ण जन्माष्टमी',
  '2082-5-10': 'हरितालिका तीज',
  '2082-6-6': 'घटस्थापना',
  '2082-6-13': 'फूलपाती',
  '2082-6-14': 'महाअष्टमी',
  '2082-6-15': 'महानवमी',
  '2082-6-16': 'विजयादशमी (दशैँ टीका)',
  '2082-7-2': 'काग तिहार',
  '2082-7-3': 'कुकुर तिहार · लक्ष्मी पूजा',
  '2082-7-4': 'गाई पूजा · गोवर्धन / म्ह पूजा',
  '2082-7-5': 'भाइटीका',
  '2082-7-10': 'छठ पर्व',
  '2082-8-18': 'योमरी पुन्ही · उधौली पर्व',
  '2082-11-3': 'महाशिवरात्रि',
  '2082-11-18': 'फागु पूर्णिमा (होली · पहाड)',
  '2082-11-19': 'फागु पूर्णिमा (होली · तराई)',

  // 2083 BS
  '2083-1-18': 'बुद्ध जयन्ती · उभौली पर्व',
  '2083-5-12': 'जनै पूर्णिमा · रक्षा बन्धन',
  '2083-5-19': 'श्रीकृष्ण जन्माष्टमी',
  '2083-5-29': 'हरितालिका तीज',
  '2083-6-25': 'घटस्थापना',
  '2083-6-31': 'फूलपाती',
  '2083-7-1': 'महाअष्टमी',
  '2083-7-3': 'महानवमी',
  '2083-7-4': 'विजयादशमी (दशैँ टीका)',
  '2083-7-8': 'कोजाग्रत पूर्णिमा',
  '2083-7-21': 'काग तिहार · धन्वन्तरी जयन्ती',
  '2083-7-22': 'कुकुर तिहार · लक्ष्मी पूजा',
  '2083-7-23': 'गाई पूजा',
  '2083-7-24': 'गोवर्धन पूजा · म्ह पूजा',
  '2083-7-25': 'भाइटीका',
  '2083-7-29': 'छठ पर्व',
  '2083-9-8': 'योमरी पुन्ही · उधौली पर्व',
  '2083-9-10': 'क्रिसमस डे',
  '2083-10-5': 'सोनाम ल्होसार',
  '2083-10-12': 'सरस्वती पूजा (वसन्त पञ्चमी)',
  '2083-11-22': 'महाशिवरात्रि',
  '2083-12-7': 'फागु पूर्णिमा (होली · पहाड)',
  '2083-12-8': 'फागु पूर्णिमा (होली · तराई)',

  // 2084 BS
  '2084-2-6': 'बुद्ध जयन्ती · उभौली पर्व',
  '2084-5-1': 'जनै पूर्णिमा · रक्षा बन्धन',
  '2084-5-8': 'श्रीकृष्ण जन्माष्टमी',
  '2084-5-19': 'हरितालिका तीज',
  '2084-6-14': 'घटस्थापना',
  '2084-6-20': 'फूलपाती',
  '2084-6-21': 'महाअष्टमी',
  '2084-6-22': 'महानवमी',
  '2084-6-23': 'विजयादशमी (दशैँ टीका)',
  '2084-7-10': 'काग तिहार',
  '2084-7-12': 'लक्ष्मी पूजा',
  '2084-7-14': 'भाइटीका',
  '2084-11-11': 'महाशिवरात्रि',
  '2084-11-29': 'फागु पूर्णिमा (होली · पहाड)',
  '2084-11-30': 'फागु पूर्णिमा (होली · तराई)',
};

const FIXED_AD_SPECIALS: Record<string, string> = {
  '1-1': 'अंग्रेजी नयाँ वर्ष',
  '3-8': 'अन्तर्राष्ट्रिय महिला दिवस',
  '5-1': 'अन्तर्राष्ट्रिय श्रमिक दिवस',
  '12-25': 'क्रिसमस डे',
};

export interface BsDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..32
  monthNameNe: string;
  weekdayIndex: number; // 0=Sun..6=Sat
  weekdayNe: string;
  formattedNe: string;
  shortFormattedNe: string;
}

export interface NepalClockSnapshot {
  greetingNe: string;
  periodNe: 'बिहान' | 'दिउँसो' | 'साँझ' | 'रात्रि';
  time12StrNe: string;
  timeShortNe: string;
  bs: BsDateParts;
  adYear: number;
  adMonth: number;
  adDay: number;
  adFormattedEn: string;
  adFormattedNe: string;
  festivalNe: string | null;
  upcomingFestivals: Array<{ bsFormattedNe: string; label: string; daysAway: number }>;
}

function getNepalParts(date: Date) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const read = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const adYear = Number(read('year')) || date.getUTCFullYear();
  const adMonth = Number(read('month')) || date.getUTCMonth() + 1;
  const adDay = Number(read('day')) || date.getUTCDate();
  let hour24 = Number(read('hour'));
  if (!Number.isFinite(hour24) || hour24 === 24) hour24 = 0;
  const minute = Number(read('minute')) || 0;
  const second = Number(read('second')) || 0;
  const weekdayShort = read('weekday');
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekdayIndex = weekdayMap[weekdayShort] ?? new Date(Date.UTC(adYear, adMonth - 1, adDay)).getUTCDay();
  return { adYear, adMonth, adDay, hour24, minute, second, weekdayIndex };
}

export function adToBs(adYear: number, adMonth: number, adDay: number, weekdayIndex?: number): BsDateParts {
  let diff = Math.round((Date.UTC(adYear, adMonth - 1, adDay) - REF_UTC_MS) / 86_400_000);
  let bsYear = 2075;
  if (diff < 0) diff = 0;

  while (true) {
    const months = BS_MONTH_DAYS[bsYear] || FALLBACK_BS_MONTHS;
    const yearDays = months.reduce((sum, d) => sum + d, 0);
    if (diff < yearDays) break;
    diff -= yearDays;
    bsYear++;
  }

  const months = BS_MONTH_DAYS[bsYear] || FALLBACK_BS_MONTHS;
  let bsMonth = 1;
  for (const mDays of months) {
    if (diff < mDays) break;
    diff -= mDays;
    bsMonth++;
  }
  const bsDay = diff + 1;
  const wIdx =
    typeof weekdayIndex === 'number'
      ? weekdayIndex
      : new Date(Date.UTC(adYear, adMonth - 1, adDay)).getUTCDay();
  const monthNameNe = BS_MONTHS_NE[bsMonth - 1] || '';
  const weekdayNe = WEEKDAYS_NE[wIdx] || '';

  return {
    year: bsYear,
    month: bsMonth,
    day: bsDay,
    monthNameNe,
    weekdayIndex: wIdx,
    weekdayNe,
    formattedNe: `बि.सं. ${toDevanagariDigits(bsYear)} ${monthNameNe} ${toDevanagariDigits(bsDay)}, ${weekdayNe}`,
    shortFormattedNe: `${toDevanagariDigits(bsYear)} ${monthNameNe} ${toDevanagariDigits(bsDay)}`,
  };
}

export function getFestivalForDate(bs: BsDateParts, adMonth: number, adDay: number): string | null {
  const yearlyKey = `${bs.year}-${bs.month}-${bs.day}`;
  const fixedBsKey = `${bs.month}-${bs.day}`;
  const fixedAdKey = `${adMonth}-${adDay}`;
  return (
    YEARLY_BS_FESTIVALS[yearlyKey] ||
    FIXED_BS_FESTIVALS[fixedBsKey] ||
    FIXED_AD_SPECIALS[fixedAdKey] ||
    null
  );
}

export function getNepalClockSnapshot(date: Date = new Date()): NepalClockSnapshot {
  const { adYear, adMonth, adDay, hour24, minute, second, weekdayIndex } = getNepalParts(date);
  const bs = adToBs(adYear, adMonth, adDay, weekdayIndex);

  let greetingNe = 'नमस्कार, शुभ बिहानी';
  let periodNe: NepalClockSnapshot['periodNe'] = 'बिहान';
  if (hour24 >= 4 && hour24 < 12) {
    greetingNe = 'नमस्कार, शुभ बिहानी';
    periodNe = 'बिहान';
  } else if (hour24 >= 12 && hour24 < 17) {
    greetingNe = 'नमस्कार, शुभ दिउँसो';
    periodNe = 'दिउँसो';
  } else if (hour24 >= 17 && hour24 < 20) {
    greetingNe = 'नमस्कार, शुभ साँझ';
    periodNe = 'साँझ';
  } else {
    greetingNe = 'नमस्कार, शुभ रात्रि';
    periodNe = 'रात्रि';
  }

  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const hh = String(hour12).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const ss = String(second).padStart(2, '0');
  const time12StrNe = `${toDevanagariDigits(hh)}:${toDevanagariDigits(mm)}:${toDevanagariDigits(ss)} ${periodNe}`;
  const timeShortNe = `${toDevanagariDigits(hh)}:${toDevanagariDigits(mm)} ${periodNe}`;

  const festivalNe = getFestivalForDate(bs, adMonth, adDay);
  const adFormattedEn = `${adYear} ${AD_MONTHS_SHORT[adMonth - 1]} ${adDay}`;
  const adFormattedNe = `सन् ${toDevanagariDigits(adYear)} ${AD_MONTHS_NE[adMonth - 1]} ${toDevanagariDigits(adDay)}`;

  // Next up to 3 upcoming festivals within 60 days
  const upcomingFestivals: NepalClockSnapshot['upcomingFestivals'] = [];
  const baseUtc = Date.UTC(adYear, adMonth - 1, adDay);
  for (let offset = 1; offset <= 60 && upcomingFestivals.length < 3; offset++) {
    const d = new Date(baseUtc + offset * 86_400_000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const fBs = adToBs(y, m, day);
    const fLabel = getFestivalForDate(fBs, m, day);
    if (fLabel) {
      upcomingFestivals.push({
        bsFormattedNe: fBs.shortFormattedNe,
        label: fLabel,
        daysAway: offset,
      });
    }
  }

  return {
    greetingNe,
    periodNe,
    time12StrNe,
    timeShortNe,
    bs,
    adYear,
    adMonth,
    adDay,
    adFormattedEn,
    adFormattedNe,
    festivalNe,
    upcomingFestivals,
  };
}
