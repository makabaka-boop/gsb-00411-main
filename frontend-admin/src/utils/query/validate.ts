import { normalizeQuery, QueryBuilderOutput, QueryBuilderRule } from './normalize';

// 不需要值的操作符
const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

/**
 * 前端完整性校验：查询是否至少包含一条可提交的有效规则
 */
export function isQueryValid(query: QueryBuilderOutput): boolean {
  const normalized = normalizeQuery(query);

  if (normalized.rules.length === 0) {
    return false;
  }

  return hasCompleteRule(normalized.rules);
}

function hasCompleteRule(rules: QueryBuilderRule[]): boolean {
  for (const rule of rules) {
    if (rule.identifier && rule.operator) {
      const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
      if (!needsValue) return true;
      if (rule.value !== undefined && rule.value !== null && rule.value !== '') return true;
    }
    if (rule.isGroup && rule.children) {
      if (hasCompleteRule(rule.children)) return true;
    }
  }
  return false;
}

/**
 * 统计完整规则数量
 */
export function countRules(query: QueryBuilderOutput): number {
  const normalized = normalizeQuery(query);
  return countCompleteRules(normalized.rules);
}

function countCompleteRules(rules: QueryBuilderRule[]): number {
  let count = 0;
  for (const rule of rules) {
    if (rule.identifier && rule.operator) {
      const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
      if (!needsValue || (rule.value !== undefined && rule.value !== null && rule.value !== '')) {
        count++;
      }
    }
    if (rule.isGroup && rule.children) {
      count += countCompleteRules(rule.children);
    }
  }
  return count;
}
