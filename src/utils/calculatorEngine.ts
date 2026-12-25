/**
 * Pure, deterministic calculator engine for DailyCashCalculatorPanel.
 * - No eval / Function
 * - Proper operator precedence (* and / before + and -)
 * - Exact decimal formatting without scientific notation crashes (e.g. 1e+12, 1e-7)
 * - Unary minus support after * and / (e.g. 100 * -5 = -500)
 * - Leading-zero replacement after operators (e.g. 100 + 05 -> 100 + 5)
 * - Standard repeat-equals behavior (100 + 50 = -> 150, = -> 200, = -> 250)
 * - Zero React state-updater side effects
 */

export type CalcOperator = '+' | '-' | '*' | '/';

export interface CalcHistoryEntry {
  id: number;
  formula: string;
  result: string;
}

export interface CalcRepeatOperation {
  op: CalcOperator;
  operand: string;
}

export interface CalculatorState {
  expression: string;
  lastFormula: string;
  errorMsg: string | null;
  justEvaluated: boolean;
  lastRepeatOp: CalcRepeatOperation | null;
  history: CalcHistoryEntry[];
  nextHistoryId: number;
}

type CalcToken =
  | { type: 'num'; value: number }
  | { type: 'op'; value: CalcOperator };

export const MAX_CALC_HISTORY_ENTRIES = 5;
export const MAX_CALC_EXPRESSION_LENGTH = 48;
const MAX_SAFE_CALC_MAGNITUDE = 1e15;

export function createInitialCalculatorState(): CalculatorState {
  return {
    expression: '0',
    lastFormula: '',
    errorMsg: null,
    justEvaluated: false,
    lastRepeatOp: null,
    history: [],
    nextHistoryId: 1,
  };
}

/**
 * Formats a finite calculation result into clean, non-scientific decimal text
 * while eliminating IEEE-754 float noise (e.g. 0.1 + 0.2 -> "0.3").
 */
export function formatCalculatorNumber(total: number): { ok: true; value: string } | { ok: false; error: string } {
  if (!Number.isFinite(total)) {
    return { ok: false, error: 'Math error' };
  }
  if (Math.abs(total) >= MAX_SAFE_CALC_MAGNITUDE) {
    return { ok: false, error: 'Number too large' };
  }

  const normalized = Number(total.toPrecision(12));
  if (!Number.isFinite(normalized)) {
    return { ok: false, error: 'Math error' };
  }
  if (normalized === 0 || Object.is(normalized, -0)) {
    return { ok: true, value: '0' };
  }

  const rawStr = String(normalized);
  if (!/[eE]/.test(rawStr)) {
    return { ok: true, value: rawStr };
  }

  // Expand scientific notation cleanly without floating-point artifacts
  const sign = normalized < 0 ? '-' : '';
  const [mantissa, expPart] = Math.abs(normalized).toExponential(11).split('e');
  const exp = parseInt(expPart, 10);
  const digits = mantissa.replace('.', '').replace(/0+$/, '') || '0';

  if (exp >= 0) {
    const intLen = exp + 1;
    if (intLen >= digits.length) {
      return { ok: true, value: sign + digits + '0'.repeat(intLen - digits.length) };
    }
    const intPart = digits.slice(0, intLen);
    const fracPart = digits.slice(intLen).replace(/0+$/, '');
    return { ok: true, value: fracPart ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}` };
  }

  const leadingZeros = Math.abs(exp) - 1;
  // Tiny sub-precision dust like 1e-13 rounds cleanly to 0
  if (leadingZeros >= 11) {
    return { ok: true, value: '0' };
  }
  const fracPart = ('0'.repeat(leadingZeros) + digits).slice(0, 12).replace(/0+$/, '');
  return { ok: true, value: fracPart ? `${sign}0.${fracPart}` : '0' };
}

function tokenizeExpression(trimmed: string): { ok: true; tokens: CalcToken[] } | { ok: false; error: string } {
  const tokens: CalcToken[] = [];
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    const prev = tokens[tokens.length - 1];
    const isUnaryMinus = ch === '-' && (!prev || prev.type === 'op');
    const isUnaryPlus = ch === '+' && (!prev || prev.type === 'op');

    if (isUnaryPlus) {
      i++;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || ch === '.' || isUnaryMinus) {
      let numStr = isUnaryMinus ? '-' : '';
      if (isUnaryMinus) i++;
      let dotCount = 0;

      while (i < trimmed.length && ((trimmed[i] >= '0' && trimmed[i] <= '9') || trimmed[i] === '.')) {
        if (trimmed[i] === '.') {
          dotCount++;
          if (dotCount > 1) return { ok: false, error: 'Invalid input' };
        }
        numStr += trimmed[i];
        i++;
      }

      if (numStr === '-' || numStr === '.' || numStr === '-.') {
        return { ok: false, error: 'Invalid input' };
      }

      const parsed = Number(numStr);
      if (!Number.isFinite(parsed)) {
        return { ok: false, error: 'Invalid input' };
      }
      tokens.push({ type: 'num', value: parsed });
    } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      if (!prev || prev.type === 'op') {
        return { ok: false, error: 'Invalid input' };
      }
      tokens.push({ type: 'op', value: ch });
      i++;
    } else {
      return { ok: false, error: 'Invalid input' };
    }
  }

  return { ok: true, tokens };
}

/**
 * Pure, safe arithmetic parser/evaluator (no eval / no Function).
 * Supports +, -, *, /, decimals, unary minus, and proper precedence.
 */
export function evaluateArithmeticExpression(
  raw: string
): { ok: true; value: string; lastRepeatOp: CalcRepeatOperation | null } | { ok: false; error: string } {
  const cleaned = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');

  if (!cleaned) return { ok: true, value: '0', lastRepeatOp: null };

  // Strip trailing dangling operator(s) gracefully so pressing "=" on "200+" returns "200"
  const trimmed = cleaned.replace(/[+\-*/.]+$/, '');
  if (!trimmed) return { ok: true, value: '0', lastRepeatOp: null };

  const tokRes = tokenizeExpression(trimmed);
  if (!tokRes.ok) return tokRes;

  const tokens = tokRes.tokens;
  if (tokens.length === 0) return { ok: true, value: '0', lastRepeatOp: null };
  if (tokens[tokens.length - 1].type === 'op') {
    tokens.pop();
  }
  if (tokens.length === 0) return { ok: true, value: '0', lastRepeatOp: null };

  // Capture trailing (op, operand) for standard repeat-equals behavior (e.g. 100 + 50 = = -> 200)
  let lastRepeatOp: CalcRepeatOperation | null = null;
  if (tokens.length >= 3) {
    const maybeOp = tokens[tokens.length - 2];
    const maybeRhs = tokens[tokens.length - 1];
    if (maybeOp.type === 'op' && maybeRhs.type === 'num') {
      const fmtRhs = formatCalculatorNumber(maybeRhs.value);
      if (fmtRhs.ok) {
        lastRepeatOp = { op: maybeOp.value, operand: fmtRhs.value };
      }
    }
  }

  // Pass 1: resolve * and /
  const addSubTokens: CalcToken[] = [tokens[0]];
  for (let idx = 1; idx < tokens.length; idx += 2) {
    const opTok = tokens[idx];
    const rhsTok = tokens[idx + 1];
    if (!opTok || opTok.type !== 'op' || !rhsTok || rhsTok.type !== 'num') {
      return { ok: false, error: 'Invalid input' };
    }
    if (opTok.value === '*' || opTok.value === '/') {
      const lhsTok = addSubTokens.pop();
      if (!lhsTok || lhsTok.type !== 'num') return { ok: false, error: 'Invalid input' };
      if (opTok.value === '/') {
        if (rhsTok.value === 0) {
          return { ok: false, error: 'Cannot divide by 0' };
        }
        addSubTokens.push({ type: 'num', value: lhsTok.value / rhsTok.value });
      } else {
        addSubTokens.push({ type: 'num', value: lhsTok.value * rhsTok.value });
      }
    } else {
      addSubTokens.push(opTok, rhsTok);
    }
  }

  // Pass 2: resolve + and -
  const first = addSubTokens[0];
  if (!first || first.type !== 'num') return { ok: false, error: 'Invalid input' };
  let total = first.value;
  for (let idx = 1; idx < addSubTokens.length; idx += 2) {
    const opTok = addSubTokens[idx];
    const rhsTok = addSubTokens[idx + 1];
    if (!opTok || opTok.type !== 'op' || !rhsTok || rhsTok.type !== 'num') {
      return { ok: false, error: 'Invalid input' };
    }
    if (opTok.value === '+') total += rhsTok.value;
    else if (opTok.value === '-') total -= rhsTok.value;
  }

  const formatted = formatCalculatorNumber(total);
  if (!formatted.ok) return formatted;

  return { ok: true, value: formatted.value, lastRepeatOp };
}

export function formatDisplayExpression(expr: string): string {
  return expr
    .replace(/\*/g, ' × ')
    .replace(/\//g, ' ÷ ')
    .replace(/\+/g, ' + ')
    .replace(/([\d.])-/g, '$1 − ');
}

export function calcClear(state: CalculatorState): CalculatorState {
  return {
    ...state,
    expression: '0',
    lastFormula: '',
    errorMsg: null,
    justEvaluated: false,
    lastRepeatOp: null,
  };
}

export function calcClearHistory(state: CalculatorState): CalculatorState {
  return {
    ...state,
    history: [],
  };
}

export function calcBackspace(state: CalculatorState): CalculatorState {
  if (state.errorMsg) {
    return calcClear(state);
  }
  const prev = state.expression;
  let next = '0';
  if (prev.length > 1 && prev !== '0') {
    const sliced = prev.slice(0, -1);
    next = sliced === '' || sliced === '-' ? '0' : sliced;
  }
  return {
    ...state,
    expression: next,
    errorMsg: null,
    justEvaluated: false,
    lastRepeatOp: null,
  };
}

export function calcAppendDigit(state: CalculatorState, digit: string): CalculatorState {
  if (!/^[0-9]$/.test(digit)) return state;

  if (state.justEvaluated || state.errorMsg) {
    return {
      ...state,
      expression: digit,
      lastFormula: '',
      errorMsg: null,
      justEvaluated: false,
      lastRepeatOp: null,
    };
  }

  const prev = state.expression;
  if (prev === '0') {
    return { ...state, expression: digit, errorMsg: null };
  }
  if (prev === '-0') {
    return { ...state, expression: '-' + digit, errorMsg: null };
  }

  // Replace standalone leading zero after any operator (e.g. "100+0" + "5" -> "100+5")
  const trailingZeroMatch = prev.match(/^(.*[+\-*/])0$/);
  if (trailingZeroMatch) {
    return {
      ...state,
      expression: trailingZeroMatch[1] + digit,
      errorMsg: null,
    };
  }

  if (prev.length >= MAX_CALC_EXPRESSION_LENGTH) {
    return state;
  }

  return {
    ...state,
    expression: prev + digit,
    errorMsg: null,
  };
}

export function calcAppendDecimal(state: CalculatorState): CalculatorState {
  if (state.justEvaluated || state.errorMsg) {
    return {
      ...state,
      expression: '0.',
      lastFormula: '',
      errorMsg: null,
      justEvaluated: false,
      lastRepeatOp: null,
    };
  }

  const prev = state.expression;
  if (prev.length >= MAX_CALC_EXPRESSION_LENGTH) return state;

  const parts = prev.split(/[+\-*/]/);
  const currentSegment = parts[parts.length - 1] ?? '';
  if (currentSegment.includes('.')) return state;

  const next = currentSegment === '' ? `${prev}0.` : `${prev}.`;
  return {
    ...state,
    expression: next,
    errorMsg: null,
  };
}

export function calcAppendOperator(state: CalculatorState, op: CalcOperator): CalculatorState {
  if (state.errorMsg) {
    return {
      ...state,
      expression: op === '-' ? '-' : `0${op}`,
      lastFormula: '',
      errorMsg: null,
      justEvaluated: false,
      lastRepeatOp: null,
    };
  }

  const prev = state.expression;
  let next: string;

  if (!prev) {
    next = op === '-' ? '-' : '0';
  } else if (prev === '0' && op === '-') {
    next = '-';
  } else if (/[*/]-$/.test(prev)) {
    // Replacing unary minus after * or / with a new operator replaces both (e.g. "100*-" + "+" -> "100+")
    next = op === '-' ? prev : prev.slice(0, -2) + op;
  } else if (/[*/]$/.test(prev) && op === '-') {
    // Allow negative right-hand operand for multiplication/division: "100*" + "-" -> "100*-"
    next = prev + '-';
  } else if (/[+\-*/]$/.test(prev)) {
    if (prev.length === 1 && prev === '-' && op !== '-') {
      next = '0';
    } else {
      next = prev.slice(0, -1) + op;
    }
  } else if (prev.endsWith('.')) {
    next = prev.slice(0, -1) + op;
  } else {
    next = prev + op;
  }

  return {
    ...state,
    expression: next,
    errorMsg: null,
    justEvaluated: false,
    lastRepeatOp: null,
  };
}

export function calcEvaluate(state: CalculatorState): CalculatorState {
  if (state.errorMsg) {
    return calcClear(state);
  }

  // Standard repeat-equals: pressing "=" repeatedly after "100 + 50 =" yields 150 -> 200 -> 250
  const isRepeatEquals = state.justEvaluated && state.lastRepeatOp !== null;
  const exprToEval = isRepeatEquals
    ? `${state.expression}${state.lastRepeatOp!.op}${state.lastRepeatOp!.operand}`
    : state.expression;

  const trimmedRaw = exprToEval.replace(/[+\-*/.]+$/, '');
  const res = evaluateArithmeticExpression(exprToEval);
  if (!res.ok) {
    return {
      ...state,
      errorMsg: res.error,
      justEvaluated: true,
      lastRepeatOp: null,
    };
  }

  const formattedFormula = formatDisplayExpression(trimmedRaw || exprToEval);
  const hadOperator = /[+\-*/]/.test((trimmedRaw || '').replace(/^-/, ''));

  // If user pressed "=" on a single number with no repeat op, keep existing formula cleanly
  if (!hadOperator && !isRepeatEquals) {
    return {
      ...state,
      expression: res.value,
      errorMsg: null,
      justEvaluated: true,
    };
  }

  const nextId = state.nextHistoryId;
  const nextHistory = [
    { id: nextId, formula: formattedFormula, result: res.value },
    ...state.history,
  ].slice(0, MAX_CALC_HISTORY_ENTRIES);

  return {
    ...state,
    expression: res.value,
    lastFormula: `${formattedFormula} =`,
    errorMsg: null,
    justEvaluated: true,
    lastRepeatOp: isRepeatEquals ? state.lastRepeatOp : res.lastRepeatOp,
    history: nextHistory,
    nextHistoryId: nextId + 1,
  };
}

export function calcReuseHistoryResult(state: CalculatorState, resultValue: string): CalculatorState {
  const cleanResult = String(resultValue || '0').trim();
  if (!cleanResult) return state;

  if (state.justEvaluated || state.errorMsg || state.expression === '0' || !state.expression) {
    return {
      ...state,
      expression: cleanResult,
      lastFormula: '',
      errorMsg: null,
      justEvaluated: false,
      lastRepeatOp: null,
    };
  }

  const prev = state.expression;
  if (/[+\-*/]$/.test(prev)) {
    let next: string;
    if (cleanResult.startsWith('-') && prev.endsWith('+')) {
      next = prev.slice(0, -1) + cleanResult;
    } else if (cleanResult.startsWith('-') && prev.endsWith('-')) {
      next = prev.slice(0, -1) + '+' + cleanResult.slice(1);
    } else {
      next = prev + cleanResult;
    }
    return {
      ...state,
      expression: next,
      errorMsg: null,
      justEvaluated: false,
      lastRepeatOp: null,
    };
  }

  return {
    ...state,
    expression: cleanResult,
    lastFormula: '',
    errorMsg: null,
    justEvaluated: false,
    lastRepeatOp: null,
  };
}

export function getCalcLivePreview(state: CalculatorState): string {
  if (state.errorMsg || state.justEvaluated) return '';
  if (!/[+\-*/]/.test(state.expression.replace(/^-/, ''))) return '';
  const res = evaluateArithmeticExpression(state.expression);
  if (!res.ok) return '';
  return `= ${res.value}`;
}
