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
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const whole = Math.floor(rounded);
  const subUnits = Math.round((rounded - whole) * 100);
  const code = String(currency || 'QAR').trim().toUpperCase();

  let majorSingular = 'Qatari Riyal';
  let majorPlural = 'Qatari Riyals';
  let minorSingular = 'Dirham';
  let minorPlural = 'Dirhams';

  if (code === 'NPR') {
    majorSingular = 'Nepali Rupee';
    majorPlural = 'Nepali Rupees';
    minorSingular = 'Paisa';
    minorPlural = 'Paisa';
  } else if (code === 'INR') {
    majorSingular = 'Indian Rupee';
    majorPlural = 'Indian Rupees';
    minorSingular = 'Paisa';
    minorPlural = 'Paisa';
  } else if (code === 'USD') {
    majorSingular = 'US Dollar';
    majorPlural = 'US Dollars';
    minorSingular = 'Cent';
    minorPlural = 'Cents';
  } else if (code === 'AED') {
    majorSingular = 'UAE Dirham';
    majorPlural = 'UAE Dirhams';
    minorSingular = 'Fils';
    minorPlural = 'Fils';
  } else if (code === 'SAR') {
    majorSingular = 'Saudi Riyal';
    majorPlural = 'Saudi Riyals';
    minorSingular = 'Halala';
    minorPlural = 'Halalas';
  }

  if (whole === 0 && subUnits === 0) {
    return `Zero ${majorPlural} Only`;
  }

  const majorWord = whole === 1 ? majorSingular : majorPlural;
  const minorWord = subUnits === 1 ? minorSingular : minorPlural;

  if (whole > 0 && subUnits > 0) {
    return `${integerToWords(whole)} ${majorWord} and ${integerToWords(subUnits)} ${minorWord} Only`;
  }
  if (whole > 0) {
    return `${integerToWords(whole)} ${majorWord} Only`;
  }
  return `${integerToWords(subUnits)} ${minorWord} Only`;
}
