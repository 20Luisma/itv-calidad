const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function getNestedValue(
  record: Readonly<Record<string, unknown>>,
  fieldPath: string
): unknown {
  const parts = fieldPath.split('.');
  let current: unknown = record;
  for (const part of parts) {
    if (!part || FORBIDDEN_PATH_KEYS.has(part)) return undefined;
    if (current === null || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

type TokenKind = 'number' | 'ident' | 'op' | 'cmp' | 'lparen' | 'rparen';

interface Token {
  readonly kind: TokenKind;
  readonly value: string;
}

const TOKEN_SPEC =
  /\s*(?:(===|!==|==|!=|<=|>=|<|>)|([+\-*/])|(\()|(\))|(\d+(?:\.\d+)?)|([a-zA-Z_][a-zA-Z0-9_.]*))/y;

function tokenize(expression: string): Token[] | string {
  const tokens: Token[] = [];
  let offset = 0;
  while (offset < expression.length) {
    const rest = expression.slice(offset);
    if (/^\s+$/.test(rest)) break;
    TOKEN_SPEC.lastIndex = offset;
    const match = TOKEN_SPEC.exec(expression);
    if (!match) {
      return `Unexpected token near: ${rest.slice(0, 16)}`;
    }
    if (match[1]) tokens.push({ kind: 'cmp', value: match[1] });
    else if (match[2]) tokens.push({ kind: 'op', value: match[2] });
    else if (match[3]) tokens.push({ kind: 'lparen', value: '(' });
    else if (match[4]) tokens.push({ kind: 'rparen', value: ')' });
    else if (match[5]) tokens.push({ kind: 'number', value: match[5] });
    else if (match[6]) tokens.push({ kind: 'ident', value: match[6] });
    offset = TOKEN_SPEC.lastIndex;
  }
  return tokens;
}

class ExpressionParser {
  private pos = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly record: Readonly<Record<string, unknown>>
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const token = this.tokens[this.pos];
    if (!token) throw new Error('Unexpected end of expression');
    this.pos += 1;
    return token;
  }

  parseAdditive(): number {
    let left = this.parseMultiplicative();
    while (this.peek()?.kind === 'op') {
      const op = this.peek()?.value;
      if (op !== '+' && op !== '-') break;
      this.consume();
      const right = this.parseMultiplicative();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  private parseMultiplicative(): number {
    let left = this.parseUnary();
    while (this.peek()?.kind === 'op') {
      const op = this.peek()?.value;
      if (op !== '*' && op !== '/') break;
      this.consume();
      const right = this.parseUnary();
      if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const next = this.peek();
    if (next?.kind === 'op' && next.value === '-') {
      this.consume();
      return -this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const token = this.consume();
    if (token.kind === 'number') {
      return Number(token.value);
    }
    if (token.kind === 'ident') {
      const val = getNestedValue(this.record, token.value);
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error(`Field "${token.value}" is not a finite number`);
      }
      return val;
    }
    if (token.kind === 'lparen') {
      const val = this.parseAdditive();
      const closing = this.consume();
      if (closing.kind !== 'rparen') throw new Error('Missing closing parenthesis');
      return val;
    }
    throw new Error(`Invalid token "${token.value}"`);
  }

  isAtEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  consumeComparator(): string {
    const token = this.consume();
    if (token.kind !== 'cmp') {
      throw new Error(`Expected comparison operator, got "${token.value}"`);
    }
    return token.value;
  }
}

const COMPARATORS: Readonly<Record<string, (a: number, b: number, tol: number) => boolean>> = {
  '===': (a, b, tol) => Math.abs(a - b) <= tol,
  '==': (a, b, tol) => Math.abs(a - b) <= tol,
  '!==': (a, b, tol) => Math.abs(a - b) > tol,
  '!=': (a, b, tol) => Math.abs(a - b) > tol,
  '<=': (a, b, tol) => a <= b + tol,
  '>=': (a, b, tol) => a >= b - tol,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b
};

export function evaluateSafeBooleanExpression(
  expression: string,
  record: Readonly<Record<string, unknown>>,
  tolerance = 1e-6
):
  | { readonly ok: true; readonly passed: boolean; readonly detail: string }
  | { readonly ok: false; readonly error: string } {
  const tokens = tokenize(expression);
  if (typeof tokens === 'string') {
    return { ok: false, error: tokens };
  }
  try {
    const parser = new ExpressionParser(tokens, record);
    const left = parser.parseAdditive();
    const cmp = parser.consumeComparator();
    const right = parser.parseAdditive();
    if (!parser.isAtEnd()) {
      return { ok: false, error: 'Unexpected trailing tokens in expression' };
    }
    const fn = COMPARATORS[cmp];
    if (!fn) {
      return { ok: false, error: `Unsupported comparator "${cmp}"` };
    }
    const passed = fn(left, right, tolerance);
    return {
      ok: true,
      passed,
      detail: `${Number(left.toFixed(6))} ${cmp} ${Number(right.toFixed(6))}`
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
