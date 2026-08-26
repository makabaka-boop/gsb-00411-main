import { normalizeInput } from '../query/normalizer';
import { AppError, ErrorCode } from '../errors';

function expectError(fn: () => unknown, code: ErrorCode, pathPrefix?: string): AppError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    const appError = err as AppError;
    expect(appError.code).toBe(code);
    if (pathPrefix !== undefined) {
      expect(appError.path).toBeDefined();
      expect(appError.path!.startsWith(pathPrefix)).toBe(true);
    }
    return appError;
  }
  throw new Error('预期抛出 AppError 但未抛出');
}

describe('normalizer 输入规范化', () => {
  it('应将合法输入转换为冻结的规范化树', () => {
    const raw = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { combinator: 'or', rules: [{ field: 'age', operator: '>', value: 18 }] },
      ],
    };
    const normalized = normalizeInput(raw);

    expect(normalized.combinator).toBe('and');
    expect(normalized.rules).toHaveLength(2);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(Object.isFrozen(normalized.rules)).toBe(true);
    expect(Object.isFrozen(normalized.rules[0])).toBe(true);
  });

  it('不得修改原始输入对象', () => {
    const raw = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: '<b>x</b>' },
        { field: 'tags', operator: 'in', value: ['a', 'b'] },
      ],
    };
    const snapshot = JSON.parse(JSON.stringify(raw));
    normalizeInput(raw);
    expect(raw).toEqual(snapshot);
  });

  it('应对字符串做 XSS 清理（剥离 script 标签与内容）', () => {
    const normalized = normalizeInput({
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: '<script>alert(1)</script>abc' }],
    });
    const cond = normalized.rules[0] as { value: unknown };
    expect(String(cond.value)).not.toContain('<script>');
    expect(String(cond.value)).not.toContain('alert');
    expect(String(cond.value)).toContain('abc');
  });

  it('应拒绝危险对象键 __proto__ / constructor / prototype', () => {
    const raw = JSON.parse(
      '{"combinator":"and","rules":[{"field":"username","operator":"=","value":"x","__proto__":{"polluted":true}}]}'
    );
    const err = expectError(() => normalizeInput(raw), ErrorCode.INVALID_INPUT, '$.rules[0]');
    expect(err.details).toContain('__proto__');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('应拒绝非对象输入（null/数组/字符串/数字）', () => {
    expectError(() => normalizeInput(null), ErrorCode.INVALID_QUERY_STRUCTURE, '$');
    expectError(() => normalizeInput([]), ErrorCode.INVALID_QUERY_STRUCTURE, '$');
    expectError(() => normalizeInput('x'), ErrorCode.INVALID_QUERY_STRUCTURE, '$');
    expectError(() => normalizeInput(42), ErrorCode.INVALID_QUERY_STRUCTURE, '$');
  });

  it('应拒绝根节点为条件对象（缺少 rules）', () => {
    expectError(
      () => normalizeInput({ field: 'username', operator: '=', value: 'x' }),
      ErrorCode.INVALID_QUERY_STRUCTURE,
      '$'
    );
  });

  it('应拒绝 rules 不是数组', () => {
    expectError(
      () => normalizeInput({ combinator: 'and', rules: {} }),
      ErrorCode.INVALID_QUERY_STRUCTURE,
      '$.rules'
    );
  });

  it('应拒绝 combinator 不是字符串', () => {
    expectError(
      () => normalizeInput({ combinator: 123, rules: [] }),
      ErrorCode.INVALID_COMBINATOR,
      '$.combinator'
    );
  });

  it('应拒绝 field/operator 缺失或为空', () => {
    expectError(
      () => normalizeInput({ combinator: 'and', rules: [{ operator: '=', value: 'x' }] }),
      ErrorCode.INVALID_FIELD,
      '$.rules[0].field'
    );
    expectError(
      () => normalizeInput({ combinator: 'and', rules: [{ field: 'username', value: 'x' }] }),
      ErrorCode.INVALID_OPERATOR,
      '$.rules[0].operator'
    );
  });

  it('应拒绝布尔/对象/函数类型的值', () => {
    expectError(
      () => normalizeInput({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: true }] }),
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectError(
      () => normalizeInput({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: { a: 1 } }] }),
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝数组中包含对象元素', () => {
    expectError(
      () => normalizeInput({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: ['a', { b: 1 }] }] }),
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value[1]'
    );
  });

  it('应接受 null 值与标量数组（语义校验留给 validator）', () => {
    const normalized = normalizeInput({
      combinator: 'and',
      rules: [
        { field: 'email', operator: 'is_null', value: null },
        { field: 'level', operator: 'in', value: [1, 2, 3] },
      ],
    });
    expect((normalized.rules[0] as { value: unknown }).value).toBeNull();
    expect((normalized.rules[1] as { value: unknown }).value).toEqual([1, 2, 3]);
  });

  it('应能指出深层节点的错误路径', () => {
    const err = expectError(
      () =>
        normalizeInput({
          combinator: 'and',
          rules: [
            {
              combinator: 'or',
              rules: [{ combinator: 'and', rules: [{ field: 'username', operator: '=', value: { bad: true } }] }],
            },
          ],
        }),
      ErrorCode.INVALID_VALUE
    );
    expect(err.path).toBe('$.rules[0].rules[0].rules[0].value');
  });
});
