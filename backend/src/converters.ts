import { Rule, RuleGroup, isRuleGroup, ESQuery, BoolQuery } from './types';
import { AppError, ErrorCode } from './errors';
import { logger } from './logger';

// SQL 操作符映射
const sqlOperatorMap: Record<string, string> = {
  '=': '=',
  '!=': '!=',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
  'contains': 'LIKE',
  'not_contains': 'NOT LIKE',
  'starts_with': 'LIKE',
  'ends_with': 'LIKE',
  'is_null': 'IS NULL',
  'is_not_null': 'IS NOT NULL',
  'in': 'IN',
  'not_in': 'NOT IN',
  'between': 'BETWEEN'
};

// SQL 转义（防止 SQL 注入）
function escapeSQL(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/"/g, '\\"')
    .replace(/\x00/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z');
}

// 格式化值
function formatValue(value: unknown): string {
  if (typeof value === 'string') {
    return `'${escapeSQL(value)}'`;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new AppError(ErrorCode.INVALID_VALUE, '数值必须是有限数');
    }
    return String(value);
  }
  return String(value);
}

// 转换单个规则为 SQL 条件
function ruleToSQL(rule: Rule): string {
  const { field, operator, value } = rule;
  
  // 验证字段名（只允许字母数字下划线）
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名包含非法字符');
  }
  
  switch (operator) {
    case 'is_null':
      return `${field} IS NULL`;
    case 'is_not_null':
      return `${field} IS NOT NULL`;
    case 'contains':
      return `${field} LIKE '%${escapeSQL(String(value))}%'`;
    case 'not_contains':
      return `${field} NOT LIKE '%${escapeSQL(String(value))}%'`;
    case 'starts_with':
      return `${field} LIKE '${escapeSQL(String(value))}%'`;
    case 'ends_with':
      return `${field} LIKE '%${escapeSQL(String(value))}'`;
    case 'in':
    case 'not_in': {
      const values = Array.isArray(value) ? value : [value];
      if (values.length === 0) {
        throw new AppError(ErrorCode.INVALID_VALUE, 'in/not_in 值列表不能为空');
      }
      const formatted = values.map(v => formatValue(v)).join(', ');
      return `${field} ${operator === 'in' ? 'IN' : 'NOT IN'} (${formatted})`;
    }
    case 'between': {
      const [min, max] = Array.isArray(value) ? value : [value, value];
      return `${field} BETWEEN ${formatValue(min)} AND ${formatValue(max)}`;
    }
    default: {
      const sqlOp = sqlOperatorMap[operator] || operator;
      return `${field} ${sqlOp} ${formatValue(value)}`;
    }
  }
}

// 递归转换规则组为 SQL
function groupToSQL(group: RuleGroup): string {
  if (group.rules.length === 0) {
    return '1=1';
  }

  const conditions = group.rules.map(rule => {
    if (isRuleGroup(rule)) {
      return `(${groupToSQL(rule)})`;
    }
    return ruleToSQL(rule);
  });

  const combinator = group.combinator.toUpperCase();
  return conditions.join(` ${combinator} `);
}

// 导出：转换为 SQL
export function convertToSQL(group: RuleGroup, tableName = 'users'): string {
  try {
    // 验证表名
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
      throw new AppError(ErrorCode.INVALID_FIELD, '表名包含非法字符');
    }
    
    const whereClause = groupToSQL(group);
    return `SELECT * FROM ${tableName} WHERE ${whereClause}`;
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('SQL conversion error', { error });
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, String(error));
  }
}

// 转换单个规则为 ES 查询
function ruleToES(rule: Rule): ESQuery {
  const { field, operator, value } = rule;

  switch (operator) {
    case '=':
      return { term: { [field]: value } };
    case '!=':
      return { bool: { must_not: [{ term: { [field]: value } }] } };
    case 'contains':
      return { match: { [field]: value } };
    case 'not_contains':
      return { bool: { must_not: [{ match: { [field]: value } }] } };
    case 'starts_with':
      return { wildcard: { [field]: { value: `${value}*` } } };
    case 'ends_with':
      return { wildcard: { [field]: { value: `*${value}` } } };
    case '>':
      return { range: { [field]: { gt: value } } };
    case '>=':
      return { range: { [field]: { gte: value } } };
    case '<':
      return { range: { [field]: { lt: value } } };
    case '<=':
      return { range: { [field]: { lte: value } } };
    case 'in': {
      const values = Array.isArray(value) ? value : [value];
      return { terms: { [field]: values } };
    }
    case 'not_in': {
      const values = Array.isArray(value) ? value : [value];
      return { bool: { must_not: [{ terms: { [field]: values } }] } };
    }
    case 'between': {
      const [min, max] = Array.isArray(value) ? value : [value, value];
      return { range: { [field]: { gte: min, lte: max } } };
    }
    case 'is_null':
      return { bool: { must_not: [{ exists: { field } }] } };
    case 'is_not_null':
      return { exists: { field } };
    default:
      return { term: { [field]: value } };
  }
}

// 递归转换规则组为 ES DSL
function groupToES(group: RuleGroup): ESQuery {
  if (group.rules.length === 0) {
    return { match_all: {} } as unknown as ESQuery;
  }

  const queries = group.rules.map(rule => {
    if (isRuleGroup(rule)) {
      return groupToES(rule);
    }
    return ruleToES(rule);
  });

  const boolQuery: BoolQuery = {};
  
  if (group.combinator === 'and') {
    boolQuery.must = queries;
  } else {
    boolQuery.should = queries;
    boolQuery.minimum_should_match = 1;
  }

  return { bool: boolQuery };
}

// 导出：转换为 ES DSL
export function convertToES(group: RuleGroup): { query: ESQuery } {
  try {
    return { query: groupToES(group) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('ES conversion error', { error });
    throw new AppError(ErrorCode.ES_CONVERSION_ERROR, String(error));
  }
}
