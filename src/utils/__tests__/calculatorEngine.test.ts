import { describe, expect, it } from 'vitest';
import {
  calcAppendDecimal,
  calcAppendDigit,
  calcAppendOperator,
  calcBackspace,
  calcClear,
  calcEvaluate,
  calcReuseHistoryResult,
  createInitialCalculatorState,
  evaluateArithmeticExpression,
} from '../calculatorEngine';

function pressKeys(sequence: string[]) {
  let state = createInitialCalculatorState();
  for (const key of sequence) {
    if (key >= '0' && key <= '9') state = calcAppendDigit(state, key);
    else if (key === '.') state = calcAppendDecimal(state);
    else if (key === '+' || key === '-' || key === '*' || key === '/') state = calcAppendOperator(state, key);
    else if (key === '=') state = calcEvaluate(state);
    else if (key === 'C') state = calcClear(state);
    else if (key === 'BS') state = calcBackspace(state);
  }
  return state;
}

describe('calculatorEngine — Phase 4 audit test suite (BUG-009)', () => {
  it('Test 1: 0.10 + 0.20 = 0.3 (no floating-point noise)', () => {
    const state = pressKeys(['0', '.', '1', '0', '+', '0', '.', '2', '0', '=']);
    expect(state.errorMsg).toBeNull();
    expect(state.expression).toBe('0.3');
  });

  it('Test 2: 100 + 50 * 2 = 200 (operator precedence)', () => {
    const state = pressKeys(['1', '0', '0', '+', '5', '0', '*', '2', '=']);
    expect(state.errorMsg).toBeNull();
    expect(state.expression).toBe('200');
  });

  it('Test 3: Rapid sequential updates remain pure and deterministic', () => {
    const state = pressKeys([
      '1', '2', '5', '.', '5', '+', '7', '4', '.', '5', '=',
      '5', '0', '+', '2', '5', '=',
    ]);
    expect(state.errorMsg).toBeNull();
    expect(state.expression).toBe('75');
    expect(state.history.length).toBe(2);
    expect(state.history[0].result).toBe('75');
    expect(state.history[1].result).toBe('200');
  });

  it('Test 4: Repeated "=" repeats the last operation (100 + 50 = = = -> 150, 200, 250)', () => {
    let state = pressKeys(['1', '0', '0', '+', '5', '0', '=']);
    expect(state.expression).toBe('150');
    expect(state.lastFormula).toBe('100 + 50 =');

    state = calcEvaluate(state);
    expect(state.expression).toBe('200');
    expect(state.lastFormula).toBe('150 + 50 =');

    state = calcEvaluate(state);
    expect(state.expression).toBe('250');
    expect(state.lastFormula).toBe('200 + 50 =');
  });

  it('Test 5: Negative values and unary minus after * / (100 * -5 = -500)', () => {
    const state = pressKeys(['1', '0', '0', '*', '-', '5', '=']);
    expect(state.errorMsg).toBeNull();
    expect(state.expression).toBe('-500');

    const startNeg = pressKeys(['-', '2', '5', '+', '1', '0', '=']);
    expect(startNeg.errorMsg).toBeNull();
    expect(startNeg.expression).toBe('-15');
  });

  it('Test 6: Leading zeros after operator are replaced cleanly (100 + 05 -> 100+5 = 105)', () => {
    const typing = pressKeys(['1', '0', '0', '+', '0', '5']);
    expect(typing.expression).toBe('100+5');
    const done = calcEvaluate(typing);
    expect(done.expression).toBe('105');

    // Decimal zero must be preserved: 100 + 0.5 -> 100+0.5
    const decimalTyping = pressKeys(['1', '0', '0', '+', '0', '.', '5']);
    expect(decimalTyping.expression).toBe('100+0.5');
    expect(calcEvaluate(decimalTyping).expression).toBe('100.5');
  });

  it('Test 7: Large numbers never emit scientific notation that breaks subsequent operations', () => {
    const large = pressKeys(['1', '0', '0', '0', '0', '0', '0', '*', '1', '0', '0', '0', '0', '0', '0', '=']);
    expect(large.errorMsg).toBeNull();
    expect(large.expression).toBe('1000000000000');
    expect(large.expression).not.toContain('e');

    // Subsequent operation on the 13-digit result must NOT fail with "Invalid input"
    const plusOne = calcEvaluate(calcAppendDigit(calcAppendOperator(large, '+'), '1'));
    expect(plusOne.errorMsg).toBeNull();
    expect(plusOne.expression).toBe('1000000000000'); // within 12 significant digits precision, still no crash
  });

  it('handles division by zero and history reuse cleanly', () => {
    const divZero = pressKeys(['5', '0', '/', '0', '=']);
    expect(divZero.errorMsg).toBe('Cannot divide by 0');

    // Typing a digit after error cleanly recovers
    const recovered = calcAppendDigit(divZero, '9');
    expect(recovered.errorMsg).toBeNull();
    expect(recovered.expression).toBe('9');

    // Reusing a negative history result after "+" produces subtraction cleanly
    let s = pressKeys(['2', '0', '0', '+']);
    s = calcReuseHistoryResult(s, '-50');
    expect(s.expression).toBe('200-50');
    expect(calcEvaluate(s).expression).toBe('150');

    // Direct evaluator sanity
    expect(evaluateArithmeticExpression('200+')).toMatchObject({ ok: true, value: '200' });
  });
});
