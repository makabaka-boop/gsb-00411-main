import { analyzeQuery } from '../pipeline';
import { convertToSQL } from '../sql';
import { AppError, ErrorCode } from '../../errors';
import { testConfig, testLimits } from './fixtures';

function toSQL(input: unknown, tableName = 'users') {
  const { ast } = analyzeQuery(input, { configData: testConfig, limits: testLimits });
  return convertToSQL(ast, tableName);
}

describe('convertToSQL：占位符与参数', () => {
  it('等值条件只生成占位符，值进入 params', () => {
    const result = toSQL({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'test' }] });
    expect(result).toEqual({ sql: 'SELECT * FROM users WHERE username = ?', params: ['test'] });
  });

  it('多层混合条件的参数顺序按深度优先确定', () => {
    const result = toSQL({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'adm' },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            { combinator: 'and', rules: [{ field: 'age', operator: '>=', value: 18 }, { field: 'age', operator: '<=', value: 30 }] },
          ],
        },
      ],
    });
    expect(result.sql).toBe('SELECT * FROM users WHERE username LIKE ? AND (status = ? OR (age >= ? AND age <= ?))');
    expect(result.params).toEqual(['%adm%', 'active', 18, 30]);
  });

  it('LIKE 族操作符的通配符包裹在参数内而非 SQL 内', () => {
    const result = toSQL({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'a' },
        { field: 'username', operator: 'not_contains', value: 'b' },
        { field: 'username', operator: 'starts_with', value: 'c' },
        { field: 'username', operator: 'ends_with', value: 'd' },
      ],
    });
    expect(result.sql).toBe('SELECT * FROM users WHERE username LIKE ? AND username NOT LIKE ? AND username LIKE ? AND username LIKE ?');
    expect(result.params).toEqual(['%a%', '%b%', 'c%', '%d']);
  });

  it('in/not_in 展开为等数量占位符', () => {
    const result = toSQL({
      combinator: 'and',
      rules: [
        { field: 'status', operator: 'in', value: ['active', 'banned'] },
        { field: 'status', operator: 'not_in', value: ['inactive'] },
      ],
    });
    expect(result.sql).toBe('SELECT * FROM users WHERE status IN (?, ?) AND status NOT IN (?)');
    expect(result.params).toEqual(['active', 'banned', 'inactive']);
  });

  it('between 生成两个占位符', () => {
    const result = toSQL({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [18, 30] }] });
    expect(result).toEqual({ sql: 'SELECT * FROM users WHERE age BETWEEN ? AND ?', params: [18, 30] });
  });

  it('is_null/is_not_null 不产生参数', () => {
    const result = toSQL({
      combinator: 'or',
      rules: [{ field: 'email', operator: 'is_null', value: '' }, { field: 'email', operator: 'is_not_null', value: '' }],
    });
    expect(result).toEqual({ sql: 'SELECT * FROM users WHERE email IS NULL OR email IS NOT NULL', params: [] });
  });

  it('数值字符串在 AST 阶段归一化为 number 参数', () => {
    const result = toSQL({ combinator: 'and', rules: [{ field: 'age', operator: '>', value: '18' }] });
    expect(result.params).toEqual([18]);
  });
});

describe('convertToSQL：注入安全与稳定性', () => {
  it('注入字符串原样进入参数，绝不拼接进 SQL', () => {
    const injected = "test'; DROP TABLE users; --";
    const result = toSQL({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: injected }] });
    expect(result.sql).toBe('SELECT * FROM users WHERE username = ?');
    expect(result.sql).not.toContain('DROP');
    expect(result.params).toEqual([injected]);
  });

  it('包含占位符样式的值也不会破坏占位符序列', () => {
    const result = toSQL({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'a?b' }, { field: 'age', operator: '=', value: 1 }] });
    expect(result.sql).toBe('SELECT * FROM users WHERE username = ? AND age = ?');
    expect(result.params).toEqual(['a?b', 1]);
  });

  it('同一棵树重复转换结果稳定且不共享 params 引用', () => {
    const input = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'x' },
        { combinator: 'or', rules: [{ field: 'age', operator: '>=', value: 18 }, { field: 'status', operator: 'in', value: ['active', 'banned'] }] },
      ],
    };
    const first = toSQL(input);
    const second = toSQL(input);
    expect(second).toEqual(first);
    expect(second.params).not.toBe(first.params);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('非法表名应拒绝', () => {
    try {
      toSQL({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'x' }] }, 'users; DROP TABLE users');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(ErrorCode.INVALID_FIELD);
    }
  });
});
