import { ASTNode, ConditionNode, GroupNode, ScalarValue } from './ast';
import { AppError, ErrorCode } from '../errors';
import { logger } from '../logger';

export interface SQLConversionResult {
  sql: string;
  params: ScalarValue[];
}

// 标量比较操作符（contains 族单独处理为 LIKE 占位符）
const scalarOperatorMap: Record<string, string> = {
  '=': '=',
  '!=': '!=',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
};

function conditionToSQL(node: ConditionNode, params: ScalarValue[]): string {
  const { field, operator, value } = node;

  switch (operator) {
    case 'is_null':
      return `${field} IS NULL`;
    case 'is_not_null':
      return `${field} IS NOT NULL`;
    case 'contains':
      params.push(`%${value}%`);
      return `${field} LIKE ?`;
    case 'not_contains':
      params.push(`%${value}%`);
      return `${field} NOT LIKE ?`;
    case 'starts_with':
      params.push(`${value}%`);
      return `${field} LIKE ?`;
    case 'ends_with':
      params.push(`%${value}`);
      return `${field} LIKE ?`;
    case 'in':
    case 'not_in': {
      const values = value as readonly ScalarValue[];
      values.forEach(v => params.push(v));
      const placeholders = values.map(() => '?').join(', ');
      return `${field} ${operator === 'in' ? 'IN' : 'NOT IN'} (${placeholders})`;
    }
    case 'between': {
      const [min, max] = value as readonly ScalarValue[];
      params.push(min, max);
      return `${field} BETWEEN ? AND ?`;
    }
    default: {
      const sqlOp = scalarOperatorMap[operator];
      if (!sqlOp) {
        throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, `无法转换操作符: ${operator}`);
      }
      params.push(value as ScalarValue);
      return `${field} ${sqlOp} ?`;
    }
  }
}

// 深度优先遍历：参数顺序与条件出现顺序一致，结果确定
function nodeToSQL(node: ASTNode, params: ScalarValue[]): string {
  if (node.kind === 'condition') {
    return conditionToSQL(node, params);
  }
  const combinator = node.combinator.toUpperCase();
  return node.children
    .map(child => (child.kind === 'group' ? `(${nodeToSQL(child, params)})` : nodeToSQL(child, params)))
    .join(` ${combinator} `);
}

/**
 * 将 AST 转换为参数化 SQL：只生成占位符，值全部进入 params。
 * 纯函数，同一棵树重复转换结果完全一致。
 */
export function convertToSQL(root: GroupNode, tableName = 'users'): SQLConversionResult {
  try {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
      throw new AppError(ErrorCode.INVALID_FIELD, '表名包含非法字符');
    }
    const params: ScalarValue[] = [];
    const whereClause = nodeToSQL(root, params);
    return { sql: `SELECT * FROM ${tableName} WHERE ${whereClause}`, params };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('SQL conversion error', { error });
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, String(error));
  }
}
