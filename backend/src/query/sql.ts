import { AstGroupNode, AstNode, AstRuleNode, SqlParam, SqlResult, isAstGroup } from '../types';
import { AppError, ErrorCode } from '../errors';

/**
 * SQL 输出模块
 * ------------------------------------------------------------------
 * 职责：把不可变 AST 转成参数化 SQL。
 *
 * 契约：
 *  - 语句中只出现 `?` 占位符，绝不内联任何用户值；
 *  - params 数组按从左到右、深度优先的确定顺序排列；
 *  - 纯函数：同一棵 AST 重复转换，sql 与 params 完全一致。
 */

const FIELD_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// 简单比较操作符 -> SQL 运算符
const COMPARISON_OPS: Record<string, string> = {
  '=': '=',
  '!=': '!=',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
};

function assertFieldName(field: string, path: string): void {
  if (!FIELD_NAME_RE.test(field)) {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名包含非法字符', 400, path);
  }
}

function ruleToSql(rule: AstRuleNode, params: SqlParam[]): string {
  const { field, operator, value, path } = rule;
  assertFieldName(field, path);

  switch (operator) {
    case 'is_null':
      return `${field} IS NULL`;
    case 'is_not_null':
      return `${field} IS NOT NULL`;
    case 'contains':
      params.push(`%${String(value)}%`);
      return `${field} LIKE ?`;
    case 'not_contains':
      params.push(`%${String(value)}%`);
      return `${field} NOT LIKE ?`;
    case 'starts_with':
      params.push(`${String(value)}%`);
      return `${field} LIKE ?`;
    case 'ends_with':
      params.push(`%${String(value)}`);
      return `${field} LIKE ?`;
    case 'in':
    case 'not_in': {
      const values = Array.isArray(value) ? value : [value];
      const placeholders = values.map((v) => {
        params.push(v as SqlParam);
        return '?';
      });
      return `${field} ${operator === 'in' ? 'IN' : 'NOT IN'} (${placeholders.join(', ')})`;
    }
    case 'between': {
      const [min, max] = Array.isArray(value) ? value : [value, value];
      params.push(min as SqlParam, max as SqlParam);
      return `${field} BETWEEN ? AND ?`;
    }
    default: {
      const sqlOp = COMPARISON_OPS[operator];
      if (!sqlOp) {
        throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, `未知操作符: ${operator}`, 400, path);
      }
      params.push(value as SqlParam);
      return `${field} ${sqlOp} ?`;
    }
  }
}

function groupToSql(group: AstGroupNode, params: SqlParam[]): string {
  const parts = group.children.map((child: AstNode) =>
    isAstGroup(child) ? `(${groupToSql(child, params)})` : ruleToSql(child, params)
  );
  const combinator = group.combinator.toUpperCase();
  return parts.join(` ${combinator} `);
}

/**
 * 将 AST 转换为参数化 SQL。
 * @param table 目标表名（默认 users）；仅允许合法标识符。
 */
export function astToSql(ast: AstGroupNode, table = 'users'): SqlResult {
  if (!FIELD_NAME_RE.test(table)) {
    throw new AppError(ErrorCode.INVALID_FIELD, '表名包含非法字符', 400, 'root');
  }
  const params: SqlParam[] = [];
  const whereClause = groupToSql(ast, params);
  return {
    sql: `SELECT * FROM ${table} WHERE ${whereClause}`,
    params,
  };
}
