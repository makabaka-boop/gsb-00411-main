import { Rule, RuleGroup, isRuleGroup } from '../types';
import { AppError, ErrorCode } from '../errors';
import { FieldConfig, FieldsConfigData, OperatorConfig } from '../fields-loader';

export interface QueryLimits {
  maxDepth: number;
  maxRulesPerGroup: number;
  maxNodes: number;
}

export const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'] as const;

const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];
const FIELD_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

interface ValidateContext {
  fieldMap: Map<string, FieldConfig>;
  operatorMap: Map<string, OperatorConfig>;
  limits: QueryLimits;
  nodes: number;
}

/**
 * 校验规范化后的查询树。
 * 除结构、深度、单组规则数外，还按字段类型校验操作符与值形状，
 * 限制节点总数，拒绝空条件组、危险对象键与非有限数值；
 * 所有错误均携带出错节点路径（JSONPath 风格，如 $.rules[1].rules[0]）。
 */
export function validateQuery(group: unknown, configData: FieldsConfigData, limits: QueryLimits): void {
  const ctx: ValidateContext = {
    fieldMap: new Map(configData.fields.map(f => [f.name, f])),
    operatorMap: new Map(configData.operators.map(o => [o.name, o])),
    limits,
    nodes: 0,
  };
  validateGroup(group, '$', 0, ctx);
}

function countNode(ctx: ValidateContext, path: string): void {
  ctx.nodes += 1;
  if (ctx.nodes > ctx.limits.maxNodes) {
    throw new AppError(ErrorCode.TOO_MANY_RULES, `查询节点总数超过上限: ${ctx.limits.maxNodes}`, 400, path);
  }
}

function checkDangerousKeys(obj: object, path: string): void {
  for (const key of Object.keys(obj)) {
    if ((DANGEROUS_KEYS as readonly string[]).includes(key)) {
      throw new AppError(ErrorCode.INVALID_INPUT, `包含危险对象键: ${key}`, 400, path);
    }
  }
}

function validateGroup(group: unknown, path: string, depth: number, ctx: ValidateContext): void {
  if (!group || typeof group !== 'object' || Array.isArray(group)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '条件组必须是对象', 400, path);
  }
  checkDangerousKeys(group, path);

  if (depth > ctx.limits.maxDepth) {
    throw new AppError(ErrorCode.QUERY_TOO_DEEP, `最大嵌套深度: ${ctx.limits.maxDepth}`, 400, path);
  }
  countNode(ctx, path);

  const g = group as RuleGroup;
  if (!g.combinator || !['and', 'or'].includes(g.combinator)) {
    throw new AppError(ErrorCode.INVALID_COMBINATOR, undefined, 400, path);
  }
  if (!Array.isArray(g.rules)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, 'rules 必须是数组', 400, path);
  }
  if (g.rules.length === 0) {
    throw new AppError(ErrorCode.EMPTY_QUERY, '条件组不能为空', 400, path);
  }
  if (g.rules.length > ctx.limits.maxRulesPerGroup) {
    throw new AppError(ErrorCode.TOO_MANY_RULES, `单组最多 ${ctx.limits.maxRulesPerGroup} 条规则`, 400, path);
  }

  g.rules.forEach((rule, index) => {
    const childPath = `${path}.rules[${index}]`;
    if (rule && typeof rule === 'object' && !Array.isArray(rule) && isRuleGroup(rule)) {
      validateGroup(rule, childPath, depth + 1, ctx);
    } else {
      validateRule(rule, childPath, ctx);
    }
  });
}

function validateRule(rule: unknown, path: string, ctx: ValidateContext): void {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '规则必须是对象', 400, path);
  }
  checkDangerousKeys(rule, path);
  countNode(ctx, path);

  const r = rule as Rule;

  if (!r.field || typeof r.field !== 'string') {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名不能为空', 400, path);
  }
  if (!FIELD_NAME_PATTERN.test(r.field)) {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名包含非法字符', 400, path);
  }
  const fieldDef = ctx.fieldMap.get(r.field);
  if (!fieldDef) {
    throw new AppError(ErrorCode.INVALID_FIELD, `不支持的字段: ${r.field}`, 400, path);
  }

  const operatorDef = r.operator ? ctx.operatorMap.get(r.operator) : undefined;
  if (!operatorDef) {
    throw new AppError(ErrorCode.INVALID_OPERATOR, `不支持的操作符: ${r.operator}`, 400, path);
  }
  if (!operatorDef.types.includes(fieldDef.type)) {
    throw new AppError(ErrorCode.INVALID_OPERATOR, `字段 ${r.field}(${fieldDef.type}) 不支持操作符 ${r.operator}`, 400, path);
  }

  validateValueShape(r, fieldDef, path);
}

// 按操作符与字段类型校验值形状
function validateValueShape(rule: Rule, fieldDef: FieldConfig, path: string): void {
  if (NO_VALUE_OPERATORS.includes(rule.operator)) return;

  const value: unknown = rule.value;
  if (value === undefined || value === null) {
    throw new AppError(ErrorCode.INVALID_VALUE, '字段值不能为空', 400, path);
  }

  if (rule.operator === 'between') {
    if (!Array.isArray(value) || value.length !== 2) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'between 操作符需要两个值', 400, path);
    }
    value.forEach(v => validateScalar(v, fieldDef, rule.field, path));
    return;
  }

  if (rule.operator === 'in' || rule.operator === 'not_in') {
    if (!Array.isArray(value)) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'in/not_in 操作符需要数组值', 400, path);
    }
    if (value.length === 0) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'in/not_in 值列表不能为空', 400, path);
    }
    value.forEach(v => validateScalar(v, fieldDef, rule.field, path));
    return;
  }

  if (Array.isArray(value)) {
    throw new AppError(ErrorCode.INVALID_VALUE, `操作符 ${rule.operator} 不接受数组值`, 400, path);
  }
  validateScalar(value, fieldDef, rule.field, path);
}

function validateScalar(value: unknown, fieldDef: FieldConfig, fieldName: string, path: string): void {
  const fail = (details: string): never => {
    throw new AppError(ErrorCode.INVALID_VALUE, details, 400, path);
  };

  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') {
    fail(`字段 ${fieldName} 的值形状无效`);
  }

  switch (fieldDef.type) {
    case 'number': {
      // 接受有限数值或可无损转换的数值字符串，拒绝 NaN/Infinity
      if (typeof value === 'string' && value.trim() === '') {
        fail(`字段 ${fieldName} 需要有限数值`);
      }
      const num = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(num)) {
        fail(`字段 ${fieldName} 需要有限数值`);
      }
      break;
    }
    case 'select': {
      const options = fieldDef.options?.map(o => o.value) ?? [];
      if (typeof value !== 'string' || !options.includes(value)) {
        fail(`字段 ${fieldName} 的值必须是预定义选项之一`);
      }
      break;
    }
    case 'date': {
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
        fail(`字段 ${fieldName} 需要有效的日期字符串`);
      }
      break;
    }
    default: {
      // text 及其他类型：字符串或有限数值
      if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
        fail(`字段 ${fieldName} 需要字符串或有限数值`);
      }
    }
  }
}
