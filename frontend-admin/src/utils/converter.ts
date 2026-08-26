import { normalizeBuilderQuery, type QueryBuilderRule } from './normalize';
import { transformToBackend, type BackendRule, type BackendRuleGroup } from './transform';

/**
 * 转换器门面
 * ------------------------------------------------------------------
 * 保留原有对外 API（convertToBackendFormat / isQueryValid / countRules），
 * 内部拆分为 normalize（规范化）+ transform（转换）两层，便于独立测试。
 * 调用方（App.vue）无需改动。
 */

export type { BackendRule, BackendRuleGroup };

// 不需要值的操作符
const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

/** 将查询构建器输出转换为后端 API 格式。 */
export function convertToBackendFormat(query: unknown): BackendRuleGroup {
  const normalized = normalizeBuilderQuery(query);
  return transformToBackend(normalized);
}

/** 判断查询是否至少含一条完整规则。 */
export function isQueryValid(query: unknown): boolean {
  const normalized = normalizeBuilderQuery(query);
  if (normalized.rules.length === 0) return false;
  return hasCompleteRule(normalized.rules);
}

function isComplete(rule: QueryBuilderRule): boolean {
  if (!rule.identifier || !rule.operator) return false;
  const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
  if (!needsValue) return true;
  return rule.value !== undefined && rule.value !== null && rule.value !== '';
}

function hasCompleteRule(rules: QueryBuilderRule[]): boolean {
  for (const rule of rules) {
    if (isComplete(rule)) return true;
    if (rule.isGroup && rule.children && hasCompleteRule(rule.children)) return true;
  }
  return false;
}

/** 统计完整规则数量。 */
export function countRules(query: unknown): number {
  const normalized = normalizeBuilderQuery(query);
  return countCompleteRules(normalized.rules);
}

function countCompleteRules(rules: QueryBuilderRule[]): number {
  let count = 0;
  for (const rule of rules) {
    if (isComplete(rule)) count++;
    if (rule.isGroup && rule.children) {
      count += countCompleteRules(rule.children);
    }
  }
  return count;
}
