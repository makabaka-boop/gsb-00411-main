import { convertToSQL, convertToSQLWithParams, convertToES } from '../converters';
import { RuleGroup } from '../types';

describe('convertToSQL', () => {
  it('应将简单等于条件转换为参数化 SQL', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "username" = $1');
    expect(result.params).toEqual(['test']);
  });

  it('应将 AND 组合多条件转换为参数化 SQL', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
      ],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "username" LIKE $1 AND "age" > $2');
    expect(result.params).toEqual(['%test%', 18]);
  });

  it('应将 OR 组合转换为参数化 SQL', () => {
    const query: RuleGroup = {
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "status" = $1 OR "status" = $2');
    expect(result.params).toEqual(['active', 'inactive']);
  });

  it('应处理 is_null 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: null }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "email" IS NULL');
    expect(result.params).toEqual([]);
  });

  it('应处理 is_not_null 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: null }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "email" IS NOT NULL');
    expect(result.params).toEqual([]);
  });

  it('应处理 in 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "status" IN ($1, $2)');
    expect(result.params).toEqual(['active', 'inactive']);
  });

  it('应处理 between 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18, 30] }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "age" BETWEEN $1 AND $2');
    expect(result.params).toEqual([18, 30]);
  });

  it('应处理嵌套规则组', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            { field: 'status', operator: '=', value: 'inactive' },
          ],
        },
      ],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "age" > $1 AND ("status" = $2 OR "status" = $3)');
    expect(result.params).toEqual([18, 'active', 'inactive']);
  });

  it('应处理 starts_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'starts_with', value: 'admin' }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "username" LIKE $1');
    expect(result.params).toEqual(['admin%']);
  });

  it('应处理 ends_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'ends_with', value: '@test.com' }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "email" LIKE $1');
    expect(result.params).toEqual(['%@test.com']);
  });

  it('SQL 注入值应通过参数化安全处理', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: "'; DROP TABLE users; --" }],
    };
    const result = convertToSQLWithParams(query, 'users');
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "username" = $1');
    expect(result.params).toEqual(["'; DROP TABLE users; --"]);
  });

  it('同一棵树重复转换结果必须稳定', () => {
    const query: RuleGroup = {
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
    const result1 = convertToSQLWithParams(query, 'users');
    const result2 = convertToSQLWithParams(query, 'users');
    const result3 = convertToSQLWithParams(query, 'users');
    expect(result1).toEqual(result2);
    expect(result2).toEqual(result3);
  });

  it('convertToSQL 应返回字符串格式', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(typeof sql).toBe('string');
    expect(sql).toContain('SELECT * FROM');
    expect(sql).toContain('$1');
  });
});

describe('convertToES', () => {
  it('应将等于条件转换为 term 查询', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: '=', value: 'active' }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ term: { status: 'active' } }] },
    });
  });

  it('应将不等于转换为 must_not', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: '!=', value: 'banned' }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ bool: { must_not: [{ term: { status: 'banned' } }] } }] },
    });
  });

  it('应将 OR 组合转换为 should 查询', () => {
    const query: RuleGroup = {
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: {
        should: [
          { term: { status: 'active' } },
          { term: { status: 'inactive' } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('应将范围操作符转换为 range 查询', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'age', operator: '>', value: 18 }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ range: { age: { gt: 18 } } }] },
    });
  });

  it('应将 contains 转换为 match 查询', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'contains', value: 'test' }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ match: { username: 'test' } }] },
    });
  });

  it('应将 in 转换为 terms 查询', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ terms: { status: ['active', 'inactive'] } }] },
    });
  });

  it('应将 between 转换为 range gte/lte 查询', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18, 30] }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ range: { age: { gte: 18, lte: 30 } } }] },
    });
  });

  it('应将 is_null 转换为 must_not exists', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: null }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ bool: { must_not: [{ exists: { field: 'email' } }] } }] },
    });
  });

  it('应将 is_not_null 转换为 exists', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: null }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ exists: { field: 'email' } }] },
    });
  });

  it('同一棵树 ES 转换结果必须稳定', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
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
    const result1 = convertToES(query);
    const result2 = convertToES(query);
    expect(result1).toEqual(result2);
  });
});
