import { readFileSync } from 'fs';
import { resolve } from 'path';
import { convertToSql, convertToEs, buildTypedAst } from '../query/pipeline';
import { renderSql } from '../query/sql-renderer';
import { FieldConfigStore, ConfigSnapshot } from '../query/fields-store';
import { QueryLimits } from '../query/types';

const REAL_CONFIG = JSON.parse(
  readFileSync(resolve(__dirname, '../../fields-config.json'), 'utf-8')
);

function makeSnapshot(config: unknown = REAL_CONFIG): ConfigSnapshot {
  const store = new FieldConfigStore({
    filePath: 'fields-config.json',
    reader: () => JSON.stringify(config),
  });
  return store.load();
}

const LIMITS: QueryLimits = { maxDepth: 10, maxNodes: 200, maxRulesPerGroup: 50 };
const SNAPSHOT = makeSnapshot();

function toSql(raw: unknown, tableName = 'users') {
  return convertToSql(raw, { snapshot: SNAPSHOT, limits: LIMITS, tableName });
}

function toEs(raw: unknown) {
  return convertToEs(raw, { snapshot: SNAPSHOT, limits: LIMITS });
}

describe('SQL 渲染器', () => {
  it('所有用户值必须以占位符出现，参数按深度优先顺序确定排列', () => {
    const result = toSql({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
        { field: 'status', operator: 'in', value: ['active', 'banned'] },
      ],
    });

    expect(result.sql).toBe(
      "SELECT * FROM users WHERE username LIKE $1 ESCAPE '\\' AND age > $2 AND status IN ($3, $4)"
    );
    expect(result.params).toEqual(['%test%', 18, 'active', 'banned']);
    expect(result.sql).not.toContain('test');
    expect(result.sql).not.toContain('active');
  });

  it('LIKE 通配符 % _ 与反斜杠必须被转义为绑定参数', () => {
    const result = toSql({
      combinator: 'and',
      rules: [{ field: 'username', operator: 'contains', value: '100%' }],
    });
    expect(result.sql).toBe("SELECT * FROM users WHERE username LIKE $1 ESCAPE '\\'");
    expect(result.params).toEqual(['%100\\%%']);
  });

  it('SQL 注入输入只能出现在参数中，绝不拼接进 SQL 文本', () => {
    const injection = "'; DROP TABLE users; --";
    const result = toSql({
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: injection },
        { field: 'email', operator: 'ends_with', value: '@x.com' },
      ],
    });

    expect(result.sql).not.toContain('DROP');
    expect(result.sql).not.toContain('--');
    expect(result.sql).not.toContain(injection);
    expect(result.params[0]).toBe(injection);
    expect(result.sql).toBe("SELECT * FROM users WHERE username = $1 AND email LIKE $2 ESCAPE '\\'");
    expect(result.params).toEqual([injection, '%@x.com']);
  });

  it('is_null/is_not_null 不产生参数', () => {
    const result = toSql({
      combinator: 'and',
      rules: [
        { field: 'email', operator: 'is_null', value: '' },
        { field: 'username', operator: '=', value: 'a' },
      ],
    });
    expect(result.sql).toBe('SELECT * FROM users WHERE email IS NULL AND username = $1');
    expect(result.params).toEqual(['a']);
  });

  it('嵌套组使用括号包裹且参数顺序与遍历顺序一致', () => {
    const result = toSql({
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>=', value: 18 },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            {
              combinator: 'and',
              rules: [
                { field: 'email', operator: 'is_not_null', value: '' },
                { field: 'tags', operator: 'contains', value: 'vip' },
              ],
            },
          ],
        },
      ],
    });
    expect(result.sql).toBe(
      "SELECT * FROM users WHERE age >= $1 AND (status = $2 OR (email IS NOT NULL AND tags LIKE $3 ESCAPE '\\'))"
    );
    expect(result.params).toEqual([18, 'active', '%vip%']);
  });

  it('同一棵树重复转换结果必须稳定（纯函数、无隐藏状态）', () => {
    const raw = {
      combinator: 'or',
      rules: [
        { field: 'username', operator: 'starts_with', value: 'admin' },
        { field: 'age', operator: 'between', value: ['18', '30'] },
      ],
    };
    const first = toSql(raw);
    const second = toSql(raw);
    expect(second).toEqual(first);
    expect(second.sql).toBe(first.sql);
    expect(second.params).toEqual(first.params);
    // 渲染结果不可变
    expect(Object.isFrozen(first.params)).toBe(true);
    expect(() => {
      (first.params as Array<string | number>).push('x');
    }).toThrow();
  });

  it('占位符数量必须与参数数量一致', () => {
    const result = toSql({
      combinator: 'and',
      rules: [
        { field: 'status', operator: 'in', value: ['active', 'inactive', 'banned'] },
        { field: 'level', operator: 'not_in', value: [1, 5] },
        { field: 'age', operator: 'between', value: [18, 30] },
      ],
    });
    const placeholders = result.sql.match(/\$\d+/g) ?? [];
    expect(placeholders).toHaveLength(result.params.length);
    expect(result.params).toEqual(['active', 'inactive', 'banned', 1, 5, 18, 30]);
  });

  it('非法表名应被拒绝', () => {
    const typed = buildTypedAst(
      { combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'x' }] },
      { snapshot: SNAPSHOT, limits: LIMITS }
    );
    expect(() => renderSql(typed, 'users; DROP TABLE users')).toThrow();
  });
});

describe('Elasticsearch 渲染器', () => {
  it('AND 组渲染为 bool.must，OR 组渲染为 bool.should + minimum_should_match', () => {
    const andResult = toEs({
      combinator: 'and',
      rules: [{ field: 'status', operator: '=', value: 'active' }],
    });
    expect(andResult.query).toEqual({
      bool: { must: [{ term: { status: 'active' } }] },
    });

    const orResult = toEs({
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    });
    expect(orResult.query).toEqual({
      bool: {
        should: [{ term: { status: 'active' } }, { term: { status: 'inactive' } }],
        minimum_should_match: 1,
      },
    });
  });

  it('各类操作符应渲染为对应 ES 子句', () => {
    const result = toEs({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'bob' },
        { field: 'age', operator: '>=', value: 18 },
        { field: 'level', operator: 'in', value: [1, 2, 3] },
        { field: 'email', operator: 'is_null', value: '' },
        { field: 'created_at', operator: 'between', value: ['2024-01-01', '2024-12-31'] },
      ],
    });
    expect(result.query).toEqual({
      bool: {
        must: [
          { match: { username: 'bob' } },
          { range: { age: { gte: 18 } } },
          { terms: { level: [1, 2, 3] } },
          { bool: { must_not: [{ exists: { field: 'email' } }] } },
          { range: { created_at: { gte: '2024-01-01', lte: '2024-12-31' } } },
        ],
      },
    });
  });

  it('同一棵树重复转换 ES 结果稳定且不可变', () => {
    const raw = {
      combinator: 'and',
      rules: [
        { field: 'tags', operator: 'not_contains', value: 'temp' },
        { field: 'username', operator: 'ends_with', value: '@x.com' },
      ],
    };
    const first = toEs(raw);
    const second = toEs(raw);
    expect(second).toEqual(first);
    expect(Object.isFrozen(first.query)).toBe(true);
  });
});
