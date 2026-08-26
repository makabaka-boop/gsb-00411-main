import { describe, it, expect } from 'vitest';
import { convertToBackendFormat, isQueryValid, countRules } from '../utils/converter';
import { createClientQueryEngine, normalizeQuery, ValidationError, NormalizationError } from '../query-engine';
import { validTestCases, invalidTestCases, fieldsConfig } from '@shared/contract-cases';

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
    expect(result.rules[0]).toEqual({ field: 'email', operator: 'is_null', value: null });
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
        { identifier: 'email', operator: 'eq', value: '', level: 0 },
      ],
    };
    expect(countRules(query)).toBe(2);
  });

  it('空查询应返回 0', () => {
    expect(countRules(null)).toBe(0);
  });
});

describe('前端查询引擎', () => {
  const engine = createClientQueryEngine({
    fields: fieldsConfig.fields,
    operators: fieldsConfig.operators,
  });

  describe('跨端共享契约测试 - 前端', () => {
    it.each(validTestCases)('$name', (testCase) => {
      if (testCase.expected.valid) {
        const sqlResult = engine.processAndConvertToSQL(testCase.input, { tableName: 'users' });
        const esResult = engine.processAndConvertToES(testCase.input);

        if (testCase.expected.sql) {
          expect(sqlResult.sql).toBe(testCase.expected.sql);
        }
        if (testCase.expected.sqlParams) {
          expect(sqlResult.params).toEqual(testCase.expected.sqlParams);
        }
        if (testCase.expected.esQuery) {
          expect(esResult.query).toEqual(testCase.expected.esQuery);
        }
      }
    });
  });

  describe('无效输入校验', () => {
    it('应拒绝未知字段', () => {
      expect(() =>
        engine.processAndConvertToSQL({
          combinator: 'and',
          rules: [{ field: 'nonexistent', operator: '=', value: 'x' }],
        })
      ).toThrow();
    });

    it('应拒绝未知操作符', () => {
      expect(() =>
        engine.processAndConvertToSQL({
          combinator: 'and',
          rules: [{ field: 'username', operator: 'UNKNOWN', value: 'x' }],
        })
      ).toThrow();
    });

    it('应拒绝类型不匹配', () => {
      expect(() =>
        engine.processAndConvertToSQL({
          combinator: 'and',
          rules: [{ field: 'username', operator: '>', value: 5 }],
        })
      ).toThrow(/OPERATOR_TYPE_MISMATCH|不支持/);
    });

    it('应拒绝空条件组', () => {
      expect(() =>
        engine.processAndConvertToSQL({
          combinator: 'and',
          rules: [],
        })
      ).toThrow(/EMPTY_CONDITION_GROUP|空/);
    });

    it('应拒绝非有限数值', () => {
      expect(() =>
        engine.processAndConvertToSQL({
          combinator: 'and',
          rules: [{ field: 'age', operator: '=', value: NaN }],
        })
      ).toThrow();
    });
  });

  describe('SQL 参数化', () => {
    it('应生成参数化 SQL 和有序参数', () => {
      const result = engine.processAndConvertToSQL({
        combinator: 'and',
        rules: [
          { field: 'username', operator: '=', value: 'test' },
          { field: 'age', operator: '>', value: 18 },
        ],
      });
      expect(result.sql).toContain('$1');
      expect(result.sql).toContain('$2');
      expect(result.params).toEqual(['test', 18]);
    });

    it('SQL 注入应通过参数化处理', () => {
      const result = engine.processAndConvertToSQL({
        combinator: 'and',
        rules: [
          { field: 'username', operator: '=', value: "'; DROP TABLE users; --" },
        ],
      });
      expect(result.sql).not.toContain('DROP TABLE');
      expect(result.params).toContain("'; DROP TABLE users; --");
    });

    it('重复转换结果应稳定', () => {
      const input = {
        combinator: 'and',
        rules: [
          { field: 'username', operator: 'contains', value: 'test' },
          { field: 'age', operator: '>', value: 18 },
          {
            combinator: 'or',
            rules: [
              { field: 'status', operator: '=', value: 'active' },
              { field: 'level', operator: 'in', value: [1, 2, 3] },
            ],
          },
        ],
      };
      const r1 = engine.processAndConvertToSQL(input);
      const r2 = engine.processAndConvertToSQL(input);
      const r3 = engine.processAndConvertToSQL(input);
      expect(r1).toEqual(r2);
      expect(r2).toEqual(r3);
    });
  });

  describe('ES 转换', () => {
    it('应正确生成 ES bool query', () => {
      const result = engine.processAndConvertToES({
        combinator: 'and',
        rules: [
          { field: 'status', operator: '=', value: 'active' },
          { field: 'age', operator: '>', value: 18 },
        ],
      });
      expect(result.query).toHaveProperty('bool.must');
    });
  });

  describe('Normalizer', () => {
    it('应检测危险对象键', () => {
      try {
        normalizeQuery({
          combinator: 'and',
          rules: [
            {
              field: 'username',
              operator: '=',
              value: 'test',
              __proto__: { polluted: true },
            },
          ],
        });
        throw new Error('应该抛出错误');
      } catch (err) {
        expect(err).toBeInstanceOf(NormalizationError);
        expect((err as NormalizationError).code).toBe('DANGEROUS_KEY');
      }
    });

    it('应深拷贝输入', () => {
      const input = {
        combinator: 'and',
        rules: [{ field: 'username', operator: '=', value: 'test' }],
      };
      const ast = normalizeQuery(input);
      (ast.rules[0] as any).field = 'hacked';
      expect((input.rules[0] as any).field).toBe('username');
    });
  });

  describe('多层混合条件', () => {
    it('应正确处理多层 AND/OR 嵌套', () => {
      const result = engine.processAndConvertToSQL({
        combinator: 'and',
        rules: [
          { field: 'age', operator: '>', value: 18 },
          {
            combinator: 'or',
            rules: [
              { field: 'status', operator: '=', value: 'active' },
              {
                combinator: 'and',
                rules: [
                  { field: 'balance', operator: '>=', value: 100 },
                  { field: 'level', operator: 'in', value: [1, 2, 3] },
                ],
              },
            ],
          },
        ],
      });
      expect(result.sql).toContain('AND');
      expect(result.sql).toContain('OR');
      expect(result.params).toHaveLength(6);
    });
  });

  describe('数组和空值', () => {
    it('应正确处理 in 数组', () => {
      const result = engine.processAndConvertToSQL({
        combinator: 'and',
        rules: [
          { field: 'status', operator: 'in', value: ['active', 'inactive'] },
        ],
      });
      expect(result.params).toEqual(['active', 'inactive']);
    });

    it('应正确处理 is_null', () => {
      const result = engine.processAndConvertToSQL({
        combinator: 'and',
        rules: [
          { field: 'email', operator: 'is_null', value: null },
        ],
      });
      expect(result.sql).toContain('IS NULL');
      expect(result.params).toEqual([]);
    });
  });
});
