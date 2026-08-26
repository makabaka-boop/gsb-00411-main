import { normalizeQuery, isNormalizedGroup } from '../query/normalize';
import { AppError, ErrorCode } from '../errors';

describe('normalizeQuery', () => {
  it('应产出全新对象且不修改入参', () => {
    const input = {
      combinator: 'AND',
      rules: [{ field: 'username', operator: '=', value: 'x' }],
    };
    const out = normalizeQuery(input);
    expect(out).not.toBe(input);
    expect(out.combinator).toBe('and'); // 大小写规范化
    expect((input as any).combinator).toBe('AND'); // 入参未被改动
  });

  it('应统一 combinator 大小写', () => {
    const out = normalizeQuery({ combinator: 'Or', rules: [{ field: 'a', operator: '=', value: 1 }] });
    expect(out.combinator).toBe('or');
  });

  it('规范化产物应使用 null 原型对象', () => {
    const out = normalizeQuery({ combinator: 'and', rules: [{ field: 'a', operator: '=', value: 1 }] });
    expect(Object.getPrototypeOf(out)).toBeNull();
    const rule = out.rules[0];
    expect(Object.getPrototypeOf(rule)).toBeNull();
  });

  it('应拒绝 __proto__ 危险键并给出路径', () => {
    const malicious = JSON.parse('{"combinator":"and","rules":[{"field":"a","operator":"=","value":1,"__proto__":{"x":1}}]}');
    try {
      normalizeQuery(malicious);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe(ErrorCode.DANGEROUS_KEY);
      expect((e as AppError).path).toBe('root.rules[0]');
    }
  });

  it('应拒绝 constructor / prototype 危险键', () => {
    const a = JSON.parse('{"combinator":"and","rules":[],"constructor":1}');
    expect(() => normalizeQuery(a)).toThrow(AppError);
    const b = JSON.parse('{"combinator":"and","rules":[],"prototype":1}');
    expect(() => normalizeQuery(b)).toThrow(AppError);
  });

  it('非对象输入应抛结构错误', () => {
    expect(() => normalizeQuery(null)).toThrow(AppError);
    expect(() => normalizeQuery('x')).toThrow(AppError);
    expect(() => normalizeQuery([1, 2])).toThrow(AppError);
  });

  it('rules 非数组应抛错并带路径', () => {
    try {
      normalizeQuery({ combinator: 'and', rules: 'nope' });
    } catch (e) {
      expect((e as AppError).path).toBe('root');
    }
  });

  it('数组值只允许标量元素', () => {
    expect(() =>
      normalizeQuery({ combinator: 'and', rules: [{ field: 'a', operator: 'in', value: [{ x: 1 }] }] })
    ).toThrow(AppError);
  });

  it('对象类型的 value 应被拒绝', () => {
    expect(() =>
      normalizeQuery({ combinator: 'and', rules: [{ field: 'a', operator: '=', value: { nested: 1 } }] })
    ).toThrow(AppError);
  });

  it('嵌套组应被正确识别', () => {
    const out = normalizeQuery({
      combinator: 'and',
      rules: [{ combinator: 'or', rules: [{ field: 'a', operator: '=', value: 1 }] }],
    });
    expect(isNormalizedGroup(out.rules[0])).toBe(true);
  });
});
