import { normalizeQuery } from '../normalize';
import { AppError, ErrorCode } from '../../errors';
import { RuleGroup } from '../../types';

// 深冻结工具：若 normalize 试图修改入参会立即抛 TypeError
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.keys(value).forEach(k => deepFreeze((value as Record<string, unknown>)[k]));
    Object.freeze(value);
  }
  return value;
}

describe('normalizeQuery', () => {
  it('应返回新对象且不修改入参（不可变数据流）', () => {
    const input = deepFreeze({
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: 'test' },
        { combinator: 'or', rules: [{ field: 'age', operator: '>', value: 18 }] },
      ],
    });
    const output = normalizeQuery(input);
    expect(output).not.toBe(input);
    expect(output.rules).not.toBe((input as RuleGroup).rules);
    expect(output).toEqual(input);
  });

  it('应清洗字符串值中的 XSS 内容', () => {
    const output = normalizeQuery({
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: '<script>alert(1)</script>' }],
    });
    const rule = output.rules[0] as { value: string };
    expect(rule.value).not.toContain('<');
    expect(rule.value).not.toContain('script');
  });

  it('应递归清洗数组值', () => {
    const output = normalizeQuery({
      combinator: 'and',
      rules: [{ field: 'username', operator: 'in', value: ['<b>a</b>', 'x'] }],
    });
    const rule = output.rules[0] as { value: string[] };
    expect(rule.value).toEqual(['a', 'x']);
  });

  it('数值与空值应原样保留', () => {
    const output = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        { field: 'email', operator: 'is_null', value: '' },
      ],
    });
    expect(output.rules[0]).toMatchObject({ value: 18 });
    expect(output.rules[1]).toMatchObject({ value: '' });
  });

  it.each([null, undefined, 'str', 42, [1, 2]])('非对象输入 %p 应抛 INVALID_QUERY_STRUCTURE', (input) => {
    try {
      normalizeQuery(input);
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(ErrorCode.INVALID_QUERY_STRUCTURE);
    }
  });

  it('畸形子节点应原样拷贝，交由校验器判定', () => {
    const output = normalizeQuery({ combinator: 'and', rules: [null, 'x', {}] } as unknown);
    expect(output.rules).toHaveLength(3);
  });
});
