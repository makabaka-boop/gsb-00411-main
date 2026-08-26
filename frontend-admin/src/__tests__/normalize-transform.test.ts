import { describe, it, expect } from 'vitest';
import { normalizeBuilderQuery } from '../utils/normalize';
import { transformToBackend } from '../utils/transform';

/**
 * 前端 normalize + transform 分层单测
 */

describe('normalizeBuilderQuery', () => {
  it('空值归一为空结构', () => {
    expect(normalizeBuilderQuery(null)).toEqual({ levelOperators: [], rules: [] });
    expect(normalizeBuilderQuery(undefined)).toEqual({ levelOperators: [], rules: [] });
  });

  it('数组输入归一为 rules', () => {
    const out = normalizeBuilderQuery([{ identifier: 'a', operator: 'eq', value: 'x', level: 0 }]);
    expect(out.levelOperators).toEqual([]);
    expect(out.rules).toHaveLength(1);
  });

  it('对象输入保留 levelOperators 与 rules', () => {
    const out = normalizeBuilderQuery({
      levelOperators: [{ identifier: 'OR', level: 0 }],
      rules: [{ identifier: 'a', operator: 'eq', value: 'x', level: 0 }],
    });
    expect(out.levelOperators[0].identifier).toBe('OR');
    expect(out.rules).toHaveLength(1);
  });

  it('缺字段时补默认空数组', () => {
    const out = normalizeBuilderQuery({} as any);
    expect(out).toEqual({ levelOperators: [], rules: [] });
  });
});

describe('transformToBackend', () => {
  it('跳过没有值的规则（非 is_null）', () => {
    const result = transformToBackend({
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: '', level: 0 },
        { identifier: 'age', operator: 'gt', value: 18, level: 0 },
      ],
    });
    expect(result.rules).toEqual([{ field: 'age', operator: '>', value: 18 }]);
  });

  it('保留 is_null（无需值）', () => {
    const result = transformToBackend({
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'email', operator: 'is_null', value: '', level: 0 }],
    });
    expect(result.rules[0]).toEqual({ field: 'email', operator: 'is_null', value: '' });
  });

  it('in 逗号分隔转数组', () => {
    const result = transformToBackend({
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'status', operator: 'in', value: 'a,b,c', level: 0 }],
    });
    expect(result.rules[0]).toEqual({ field: 'status', operator: 'in', value: ['a', 'b', 'c'] });
  });

  it('between 需恰好两个值，否则跳过', () => {
    const ok = transformToBackend({
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'age', operator: 'between', value: '18,30', level: 0 }],
    });
    expect(ok.rules[0]).toEqual({ field: 'age', operator: 'between', value: ['18', '30'] });

    const skipped = transformToBackend({
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'age', operator: 'between', value: '18', level: 0 }],
    });
    expect(skipped.rules).toHaveLength(0);
  });

  it('嵌套组保留组合器', () => {
    const result = transformToBackend({
      levelOperators: [
        { identifier: 'AND', level: 0 },
        { identifier: 'OR', level: 1 },
      ],
      rules: [
        {
          isGroup: true,
          level: 0,
          children: [
            { identifier: 'status', operator: 'eq', value: 'active', level: 1 },
            { identifier: 'status', operator: 'eq', value: 'inactive', level: 1 },
          ],
        },
      ],
    });
    const group = result.rules[0] as any;
    expect(group.combinator).toBe('or');
    expect(group.rules).toHaveLength(2);
  });
});
