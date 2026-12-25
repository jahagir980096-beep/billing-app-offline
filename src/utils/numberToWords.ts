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

export function amountToQarWords(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const riyals = Math.floor(rounded);
  const dirhams = Math.round((rounded - riyals) * 100);

  if (riyals === 0 && dirhams === 0) {
    return 'Zero Qatari Riyals Only';
  }

  const riyalWord = riyals === 1 ? 'Qatari Riyal' : 'Qatari Riyals';
  const dirhamWord = dirhams === 1 ? 'Dirham' : 'Dirhams';

  if (riyals > 0 && dirhams > 0) {
    return `${integerToWords(riyals)} ${riyalWord} and ${integerToWords(dirhams)} ${dirhamWord} Only`;
  }
  if (riyals > 0) {
    return `${integerToWords(riyals)} ${riyalWord} Only`;
  }
  return `${integerToWords(dirhams)} ${dirhamWord} Only`;
}
