// Converts numeric amounts to English words formatted for Qatari Riyals (QAR) & Dirhams.

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function convertHundreds(num: number): string {
  let out = '';
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;
  if (hundreds > 0) {
    out += `${ONES[hundreds]} Hundred`;
  }
  if (rem > 0) {
    if (out) out += ' ';
    if (rem < 20) {
      out += ONES[rem];
    } else {
      const t = Math.floor(rem / 10);
      const o = rem % 10;
      out += o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
    }
  }
  return out;
}

function integerToWords(n: number): string {
  if (n === 0) return 'Zero';
  let remaining = Math.floor(Math.abs(n));
  const parts: string[] = [];
  let scaleIdx = 0;

  while (remaining > 0 && scaleIdx < SCALES.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const words = convertHundreds(chunk);
      parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIdx += 1;
  }

  return parts.join(' ');
}

export function amountToQarWords(amount: number, currency: string = 'QAR'): string {
  const cur = String(currency || 'QAR').toUpperCase();
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const whole = Math.floor(rounded);
  const sub = Math.round((rounded - whole) * 100);

  let mainSingular = 'Qatari Riyal';
  let mainPlural = 'Qatari Riyals';
  let subSingular = 'Dirham';
  let subPlural = 'Dirhams';

  if (cur === 'INR') {
    mainSingular = 'Indian Rupee';
    mainPlural = 'Indian Rupees';
    subSingular = 'Paisa';
    subPlural = 'Paise';
  } else if (cur === 'NPR') {
    mainSingular = 'Nepali Rupee';
    mainPlural = 'Nepali Rupees';
    subSingular = 'Paisa';
    subPlural = 'Paise';
  } else if (cur === 'USD') {
    mainSingular = 'US Dollar';
    mainPlural = 'US Dollars';
    subSingular = 'Cent';
    subPlural = 'Cents';
  } else if (cur === 'AED') {
    mainSingular = 'UAE Dirham';
    mainPlural = 'UAE Dirhams';
    subSingular = 'Fils';
    subPlural = 'Fils';
  } else if (cur === 'SAR') {
    mainSingular = 'Saudi Riyal';
    mainPlural = 'Saudi Riyals';
    subSingular = 'Halala';
    subPlural = 'Halalas';
  }

  if (whole === 0 && sub === 0) {
    return `Zero ${mainPlural} Only`;
  }

  const mainWord = whole === 1 ? mainSingular : mainPlural;
  const subWord = sub === 1 ? subSingular : subPlural;

  if (whole > 0 && sub > 0) {
    return `${integerToWords(whole)} ${mainWord} and ${integerToWords(sub)} ${subWord} Only`;
  }
  if (whole > 0) {
    return `${integerToWords(whole)} ${mainWord} Only`;
  }
  return `${integerToWords(sub)} ${subWord} Only`;
}
