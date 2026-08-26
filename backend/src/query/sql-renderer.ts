import { AppError, ErrorCode } from '../errors';
import { SqlResult, TypedConditionNode, TypedGroupNode } from './types';

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const LIKE_ESCAPE_CHAR = '\\';

// 比较类操作符白名单（直接拼接为 SQL 操作符，值全部走占位符）
const COMPARISON_OPERATORS = new Set(['=', '!=', '<', '<=', '>', '>=']);

// LIKE 通配符转义：用户输入中的 \ % _ 不再具有通配含义
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `${LIKE_ESCAPE_CHAR}${ch}`);
}

// 参数收集上下文：按深度优先、组内顺序累积，保证参数顺序确定
class SqlBuildContext {
  private readonly collected: Array<string | number> = [];

  push(value: string | number): string {
    this.collected.push(value);
    return `$${this.collected.length}`;
  }

  getParams(): Array<string | number> {
    return this.collected.slice();
  }
}

function renderCondition(node: TypedConditionNode, ctx: SqlBuildContext): string {
  const { field, operator, value } = node;

  if (!IDENTIFIER_PATTERN.test(field)) {
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, `字段名包含非法字符: ${field}`, 400);
  }

  switch (operator) {
    case 'is_null':
      return `${field} IS NULL`;
    case 'is_not_null':
      return `${field} IS NOT NULL`;
    case 'contains':
      return `${field} LIKE ${ctx.push(`%${escapeLike(value as string)}%`)} ESCAPE '${LIKE_ESCAPE_CHAR}'`;
    case 'not_contains':
      return `${field} NOT LIKE ${ctx.push(`%${escapeLike(value as string)}%`)} ESCAPE '${LIKE_ESCAPE_CHAR}'`;
    case 'starts_with':
      return `${field} LIKE ${ctx.push(`${escapeLike(value as string)}%`)} ESCAPE '${LIKE_ESCAPE_CHAR}'`;
    case 'ends_with':
      return `${field} LIKE ${ctx.push(`%${escapeLike(value as string)}`)} ESCAPE '${LIKE_ESCAPE_CHAR}'`;
    case 'in':
    case 'not_in': {
      const list = value as Array<string | number>;
      const placeholders = list.map((item) => ctx.push(item)).join(', ');
      return `${field} ${operator === 'in' ? 'IN' : 'NOT IN'} (${placeholders})`;
    }
    case 'between': {
      const [min, max] = value as [string | number, string | number];
      return `${field} BETWEEN ${ctx.push(min)} AND ${ctx.push(max)}`;
    }
    default: {
      if (!COMPARISON_OPERATORS.has(operator)) {
        throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, `无法渲染的操作符: ${operator}`, 400);
      }
      return `${field} ${operator} ${ctx.push(value as string | number)}`;
    }
  }
}

function renderGroup(node: TypedGroupNode, ctx: SqlBuildContext): string {
  // 防御性分支：空条件组已在类型校验阶段拒绝（EMPTY_QUERY）
  if (node.children.length === 0) return '1=1';

  const parts = node.children.map((child) =>
    child.kind === 'group'
      ? `(${renderGroup(child, ctx)})`
      : renderCondition(child, ctx)
  );

  return parts.join(node.combinator === 'and' ? ' AND ' : ' OR ');
}

/**
 * SQL 输出：所有用户值只以 $n 占位符出现，参数按遍历顺序确定排列；
 * 纯函数，同一棵树重复转换结果稳定。
 */
export function renderSql(root: TypedGroupNode, tableName: string): SqlResult {
  try {
    if (!IDENTIFIER_PATTERN.test(tableName)) {
      throw new AppError(ErrorCode.INVALID_FIELD, '表名包含非法字符', 400);
    }
    const ctx = new SqlBuildContext();
    const whereClause = renderGroup(root, ctx);
    return Object.freeze({
      sql: `SELECT * FROM ${tableName} WHERE ${whereClause}`,
      params: Object.freeze(ctx.getParams()),
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, String(error), 500);
  }
}
