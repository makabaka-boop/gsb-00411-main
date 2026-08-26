import { convertToSQL, convertToES } from '../converters';
import { RuleGroup } from '../types';

describe('convertToSQL', () => {
  it('应将简单等于条件转换为 SQL', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE username = 'test'");
  });

  it('应将 AND 组合多条件转换为 SQL', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
      ],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE username LIKE '%test%' AND age > 18");
  });

  it('应将 OR 组合转换为 SQL', () => {
    const query: RuleGroup = {
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE status = 'active' OR status = 'inactive'");
  });

  it('应处理 is_null 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: '' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE email IS NULL');
  });

  it('应处理 is_not_null 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: '' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE email IS NOT NULL');
  });

  it('应处理 in 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE status IN ('active', 'inactive')");
  });

  it('应处理 between 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18, 30] }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE age BETWEEN 18 AND 30');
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
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE age > 18 AND (status = 'active' OR status = 'inactive')");
  });

  it('应处理 starts_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'starts_with', value: 'admin' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE username LIKE 'admin%'");
  });

  it('应处理 ends_with 操作符', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'ends_with', value: '@test.com' }],
    };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe("SELECT * FROM users WHERE email LIKE '%@test.com'");
  });

  it('空规则组应返回 1=1', () => {
    const query: RuleGroup = { combinator: 'and', rules: [] };
    const sql = convertToSQL(query, 'users');
    expect(sql).toBe('SELECT * FROM users WHERE 1=1');
  });

  it('应对 SQL 注入字符进行转义', () => {
    const query: RuleGroup = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: "test'; DROP TABLE users; --" }],
    };
    const sql = convertToSQL(query, 'users');
    // 单引号被转义为两个单引号，注入语句被包裹在字符串值内，不会被执行
    expect(sql).toContain("''");
    expect(sql).toBe("SELECT * FROM users WHERE username = 'test''; DROP TABLE users; --'");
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

  it('空规则组应返回 match_all', () => {
    const query: RuleGroup = { combinator: 'and', rules: [] };
    const result = convertToES(query);
    expect(result.query).toEqual({ match_all: {} });
  });
});
