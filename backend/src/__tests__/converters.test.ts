import { convertToSQL, convertToES } from '../converters';
import { RuleGroup } from '../types';

describe('convertToSQL（占位符参数化）', () => {
  it('应将简单等于条件转换为占位符 SQL', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE username = ?');
    expect(params).toEqual(['test']);
  });

  it('应将 AND 组合多条件转换为占位符 SQL 并保持参数顺序', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
      ],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE username LIKE ? AND age > ?');
    expect(params).toEqual(['%test%', 18]);
  });

  it('应将 OR 组合转换为占位符 SQL', () => {
    const query: RuleGroup = {
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE status = ? OR status = ?');
    expect(params).toEqual(['active', 'inactive']);
  });

  it('应处理 is_null 操作符（无参数）', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: '' }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE email IS NULL');
    expect(params).toEqual([]);
  });

  it('应处理 is_not_null 操作符（无参数）', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: '' }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE email IS NOT NULL');
    expect(params).toEqual([]);
  });

  it('应处理 in 操作符（多占位符）', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE status IN (?, ?)');
    expect(params).toEqual(['active', 'inactive']);
  });

  it('应处理 between 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18, 30] }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE age BETWEEN ? AND ?');
    expect(params).toEqual([18, 30]);
  });

  it('应处理嵌套规则组并保持参数顺序', () => {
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
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE age > ? AND (status = ? OR status = ?)');
    expect(params).toEqual([18, 'active', 'inactive']);
  });

  it('应处理 starts_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'starts_with', value: 'admin' }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE username LIKE ?');
    expect(params).toEqual(['admin%']);
  });

  it('应处理 ends_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'ends_with', value: '@test.com' }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE email LIKE ?');
    expect(params).toEqual(['%@test.com']);
  });

  it('注入字符不进入 SQL 语句，只作为占位符参数', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: "test'; DROP TABLE users; --" }],
    };
    const { sql, params } = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE username = ?');
    expect(sql).not.toContain('DROP');
    expect(params).toEqual(["test'; DROP TABLE users; --"]);
  });

  it('同一棵树重复转换结果稳定', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
        { field: 'age', operator: 'between', value: [1, 2] },
        { field: 'status', operator: 'in', value: ['a', 'b'] },
      ],
    };
    const a = convertToSQL(query, 'users');
    const b = convertToSQL(query, 'users');
    expect(a).toEqual(b);
  });

  it('应拒绝非法表名', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'x' }],
    };
    expect(() => convertToSQL(query, 'users; DROP TABLE x')).toThrow();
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
      rules: [{ field: 'email', operator: 'is_null', value: '' }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ bool: { must_not: [{ exists: { field: 'email' } }] } }] },
    });
  });

  it('应将 is_not_null 转换为 exists', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: '' }],
    };
    const result = convertToES(query);
    expect(result.query).toEqual({
      bool: { must: [{ exists: { field: 'email' } }] },
    });
  });

  it('同一棵树重复转换结果稳定', () => {
    const query: RuleGroup = {
      combinator: 'or',
      rules: [
        { field: 'age', operator: '>=', value: 1 },
        { field: 'status', operator: 'in', value: ['a', 'b'] },
      ],
    };
    expect(convertToES(query)).toEqual(convertToES(query));
  });
});
