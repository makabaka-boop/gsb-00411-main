import xss from 'xss';
import { RuleGroup, Rule, isRuleGroup } from './types';
import { AppError, ErrorCode } from './errors';
import { config } from './config';
import { logger } from './logger';
import { getValidFieldNames, getValidOperatorNames } from './fields-loader';

// 允许的操作符（从配置加载）
function getValidOperators(): string[] {
  return getValidOperatorNames();
}

// 允许的字段名（从配置加载）
function getValidFields(): string[] {
  return getValidFieldNames();
}

// XSS 过滤配置
const xssOptions = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
};

// 清理字符串值
export function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return xss(value, xssOptions);
  }
  if (Array.isArray(value)) {
    return value.map(v => sanitizeValue(v));
  }
  return value;
}

// 验证单个规则
function validateRule(rule: Rule): void {
  // 验证字段名
  if (!rule.field || typeof rule.field !== 'string') {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名不能为空');
  }
  
  if (!getValidFields().includes(rule.field)) {
    throw new AppError(ErrorCode.INVALID_FIELD, `不支持的字段: ${rule.field}`);
  }

  // 验证操作符
  if (!rule.operator || !getValidOperators().includes(rule.operator)) {
    throw new AppError(ErrorCode.INVALID_OPERATOR, `不支持的操作符: ${rule.operator}`);
  }

  // 验证值（某些操作符不需要值）
  const noValueOperators = ['is_null', 'is_not_null'];
  if (!noValueOperators.includes(rule.operator)) {
    if (rule.value === undefined || rule.value === null) {
      throw new AppError(ErrorCode.INVALID_VALUE, '字段值不能为空');
    }
  }

  // 验证 between 操作符需要数组
  if (rule.operator === 'between') {
    if (!Array.isArray(rule.value) || rule.value.length !== 2) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'between 操作符需要两个值');
    }
  }

  // 验证 in/not_in 操作符需要数组
  if (['in', 'not_in'].includes(rule.operator)) {
    if (!Array.isArray(rule.value)) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'in/not_in 操作符需要数组值');
    }
  }
}

// 递归验证规则组
function validateGroup(group: RuleGroup, depth: number = 0): void {
  // 检查嵌套深度
  if (depth > config.maxQueryDepth) {
    throw new AppError(ErrorCode.QUERY_TOO_DEEP, `最大嵌套深度: ${config.maxQueryDepth}`);
  }

  // 验证组合器
  if (!group.combinator || !['and', 'or'].includes(group.combinator)) {
    throw new AppError(ErrorCode.INVALID_COMBINATOR);
  }

  // 验证规则数组
  if (!Array.isArray(group.rules)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, 'rules 必须是数组');
  }

  // 检查规则数量
  if (group.rules.length > config.maxRulesPerGroup) {
    throw new AppError(ErrorCode.TOO_MANY_RULES, `单组最多 ${config.maxRulesPerGroup} 条规则`);
  }

  // 递归验证每个规则
  for (const rule of group.rules) {
    if (isRuleGroup(rule)) {
      validateGroup(rule, depth + 1);
    } else {
      validateRule(rule);
    }
  }
}

// 清理并验证查询
export function validateAndSanitizeQuery(query: unknown): RuleGroup {
  if (!query || typeof query !== 'object') {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '查询必须是对象');
  }

  const group = query as RuleGroup;
  
  // 验证结构
  validateGroup(group);
  
  // 递归清理值
  sanitizeGroup(group);
  
  logger.debug('Query validated successfully', { rulesCount: countRules(group) });
  
  return group;
}

// 递归清理规则组中的值
function sanitizeGroup(group: RuleGroup): void {
  for (const rule of group.rules) {
    if (isRuleGroup(rule)) {
      sanitizeGroup(rule);
    } else {
      rule.value = sanitizeValue(rule.value) as string | number | string[] | number[];
    }
  }
}

// 统计规则数量
function countRules(group: RuleGroup): number {
  let count = 0;
  for (const rule of group.rules) {
    if (isRuleGroup(rule)) {
      count += countRules(rule);
    } else {
      count++;
    }
  }
  return count;
}
