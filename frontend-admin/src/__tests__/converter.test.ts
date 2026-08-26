import { describe, it, expect } from 'vitest';
import { convertToBackendFormat, isQueryValid, countRules } from '../utils/converter';

describe('convertToBackendFormat', () => {
  it('应将简单规则转换为后端格式', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: 'test', level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result).toEqual({
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    });
  });

  it('应将 OR 组合转换正确', () => {
    const query = {
      levelOperators: [{ identifier: 'OR', level: 0 }],
      rules: [
        { identifier: 'status', operator: 'eq', value: 'active', level: 0 },
        { identifier: 'status', operator: 'eq', value: 'inactive', level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.combinator).toBe('or');
    expect(result.rules).toHaveLength(2);
  });

  it('应跳过没有值的规则（非 is_null 类型）', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: '', level: 0 },
        { identifier: 'age', operator: 'gt', value: 18, level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]).toEqual({ field: 'age', operator: '>', value: 18 });
  });

  it('应保留 is_null 操作符（不需要值）', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'email', operator: 'is_null', value: '', level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]).toEqual({ field: 'email', operator: 'is_null', value: '' });
  });

  it('应将 in 操作符的逗号分隔值转为数组', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'status', operator: 'in', value: 'active,inactive,banned', level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.rules[0]).toEqual({
      field: 'status',
      operator: 'in',
      value: ['active', 'inactive', 'banned'],
    });
  });

  it('应将 between 操作符的逗号分隔值转为数组', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'age', operator: 'between', value: '18,30', level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.rules[0]).toEqual({
      field: 'age',
      operator: 'between',
      value: ['18', '30'],
    });
  });

  it('应处理嵌套组', () => {
    const query = {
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
    };
    const result = convertToBackendFormat(query);
    expect(result.rules).toHaveLength(1);
    const group = result.rules[0] as any;
    expect(group.combinator).toBe('or');
    expect(group.rules).toHaveLength(2);
  });

  it('应处理空查询', () => {
    const result = convertToBackendFormat(null);
    expect(result).toEqual({ combinator: 'and', rules: [] });
  });

  it('应处理数组格式输入', () => {
    const query = [
      { identifier: 'username', operator: 'eq', value: 'test', level: 0 },
    ];
    const result = convertToBackendFormat(query);
    expect(result.rules).toHaveLength(1);
  });

  it('应处理三层混合嵌套', () => {
    const query = {
      levelOperators: [
        { identifier: 'AND', level: 0 },
        { identifier: 'OR', level: 1 },
        { identifier: 'AND', level: 2 },
      ],
      rules: [
        { identifier: 'username', operator: 'contains', value: 'adm', level: 0 },
        {
          isGroup: true,
          level: 0,
          children: [
            { identifier: 'status', operator: 'eq', value: 'active', level: 1 },
            {
              isGroup: true,
              level: 1,
              children: [
                { identifier: 'age', operator: 'gte', value: 18, level: 2 },
                { identifier: 'age', operator: 'lte', value: 30, level: 2 },
              ],
            },
          ],
        },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result).toEqual({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'adm' },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            {
              combinator: 'and',
              rules: [
                { field: 'age', operator: '>=', value: 18 },
                { field: 'age', operator: '<=', value: 30 },
              ],
            },
          ],
        },
      ],
    });
  });

  it('特殊字符值应原样透传（由后端负责参数化）', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: "x'; DROP TABLE users; --", level: 0 },
      ],
    };
    const result = convertToBackendFormat(query);
    expect(result.rules[0]).toEqual({
      field: 'username',
      operator: '=',
      value: "x'; DROP TABLE users; --",
    });
  });

  it('同一输入重复转换结果稳定', () => {
    const query = {
      levelOperators: [{ identifier: 'OR', level: 0 }],
      rules: [
        { identifier: 'status', operator: 'in', value: 'active,banned', level: 0 },
        { identifier: 'email', operator: 'is_null', value: '', level: 0 },
      ],
    };
    const first = convertToBackendFormat(query);
    const second = convertToBackendFormat(query);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe('isQueryValid', () => {
  it('有完整规则时应返回 true', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: 'test', level: 0 },
      ],
    };
    expect(isQueryValid(query)).toBe(true);
  });

  it('空规则时应返回 false', () => {
    const query = { levelOperators: [], rules: [] };
    expect(isQueryValid(query)).toBe(false);
  });

  it('只有不完整规则时应返回 false', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: '', level: 0 },
      ],
    };
    expect(isQueryValid(query)).toBe(false);
  });

  it('is_null 操作符不需要值也应返回 true', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'email', operator: 'is_null', value: '', level: 0 },
      ],
    };
    expect(isQueryValid(query)).toBe(true);
  });
});

describe('countRules', () => {
  it('应正确计数完整规则', () => {
    const query = {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [
        { identifier: 'username', operator: 'eq', value: 'test', level: 0 },
        { identifier: 'age', operator: 'gt', value: 18, level: 0 },
        { identifier: 'email', operator: 'eq', value: '', level: 0 }, // 不完整，不计数
      ],
    };
    expect(countRules(query)).toBe(2);
  });

  it('空查询应返回 0', () => {
    expect(countRules(null)).toBe(0);
  });
});
