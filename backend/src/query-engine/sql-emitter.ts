import { RuleGroup, Rule, SQLResult, isRuleGroup } from './types';

export class SQLConversionError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message);
    this.name = 'SQLConversionError';
  }
}

const NO_VALUE_OPERATORS = new Set(['is_null', 'is_not_null']);

interface SQLBuildContext {
  params: Array<string | number | null>;
  tableName: string;
}

function validateIdentifier(name: string, kind: string): void {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new SQLConversionError(`${kind}包含非法字符: ${name}`);
  }
}

function addParam(ctx: SQLBuildContext, value: string | number | null): string {
  ctx.params.push(value);
  return `$${ctx.params.length}`;
}

function ruleToSQL(rule: Rule, ctx: SQLBuildContext): string {
  const { field, operator, value } = rule;

  validateIdentifier(field, '字段名');

  if (NO_VALUE_OPERATORS.has(operator)) {
    switch (operator) {
      case 'is_null':
        return `"${field}" IS NULL`;
      case 'is_not_null':
        return `"${field}" IS NOT NULL`;
      default:
        throw new SQLConversionError(`未知的无值操作符: ${operator}`);
    }
  }

  switch (operator) {
    case '=':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const placeholder = addParam(ctx, normalizeScalar(value));
      return `"${field}" ${operator} ${placeholder}`;
    }

    case 'contains': {
      if (typeof value !== 'string') {
        throw new SQLConversionError('contains 操作符需要字符串值');
      }
      const placeholder = addParam(ctx, `%${value}%`);
      return `"${field}" LIKE ${placeholder}`;
    }

    case 'not_contains': {
      if (typeof value !== 'string') {
        throw new SQLConversionError('not_contains 操作符需要字符串值');
      }
      const placeholder = addParam(ctx, `%${value}%`);
      return `"${field}" NOT LIKE ${placeholder}`;
    }

    case 'starts_with': {
      if (typeof value !== 'string') {
        throw new SQLConversionError('starts_with 操作符需要字符串值');
      }
      const placeholder = addParam(ctx, `${value}%`);
      return `"${field}" LIKE ${placeholder}`;
    }

    case 'ends_with': {
      if (typeof value !== 'string') {
        throw new SQLConversionError('ends_with 操作符需要字符串值');
      }
      const placeholder = addParam(ctx, `%${value}`);
      return `"${field}" LIKE ${placeholder}`;
    }

    case 'in':
    case 'not_in': {
      if (!Array.isArray(value)) {
        throw new SQLConversionError(`${operator} 操作符需要数组值`);
      }
      if (value.length === 0) {
        throw new SQLConversionError(`${operator} 值列表不能为空`);
      }
      const placeholders = value.map(v => addParam(ctx, normalizeScalar(v)));
      const sqlOp = operator === 'in' ? 'IN' : 'NOT IN';
      return `"${field}" ${sqlOp} (${placeholders.join(', ')})`;
    }

    case 'between': {
      if (!Array.isArray(value) || value.length !== 2) {
        throw new SQLConversionError('between 操作符需要两个值的数组');
      }
      const min = addParam(ctx, normalizeScalar(value[0]));
      const max = addParam(ctx, normalizeScalar(value[1]));
      return `"${field}" BETWEEN ${min} AND ${max}`;
    }

    default:
      throw new SQLConversionError(`不支持的 SQL 操作符: ${operator}`);
  }
}

function normalizeScalar(value: unknown): string | number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new SQLConversionError('数值必须是有限数');
    }
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  return String(value);
}

function groupToSQL(group: RuleGroup, ctx: SQLBuildContext): string {
  const parts: string[] = [];

  for (const node of group.rules) {
    if (isRuleGroup(node)) {
      parts.push(`(${groupToSQL(node, ctx)})`);
    } else {
      parts.push(ruleToSQL(node, ctx));
    }
  }

  if (parts.length === 0) {
    return '1=1';
  }

  const combinator = group.combinator.toUpperCase();
  return parts.join(` ${combinator} `);
}

export interface ConvertSQLOptions {
  tableName?: string;
}

export function convertToSQL(
  group: RuleGroup,
  options: ConvertSQLOptions = {}
): SQLResult {
  const tableName = options.tableName || 'users';
  validateIdentifier(tableName, '表名');

  const ctx: SQLBuildContext = {
    params: [],
    tableName,
  };

  const whereClause = groupToSQL(group, ctx);
  const sql = `SELECT * FROM "${tableName}" WHERE ${whereClause}`;

  return {
    sql,
    params: [...ctx.params],
  };
}

export function convertToSQLString(
  group: RuleGroup,
  options: ConvertSQLOptions = {}
): string {
  return convertToSQL(group, options).sql;
}
