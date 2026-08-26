// 兼容门面：转换链路拆分为
//   query/normalize.ts  输入规范化（对象/数组/空输出统一形态）
//   query/transform.ts  树形转换（规则树 -> 后端线格式，完整性判定与计数）
// 本文件仅做组合与不可变输出，历史导出名与调用方式保持不变。
import { normalizeQuery } from './query/normalize';
import {
  convertRules,
  countCompleteRules,
  hasCompleteRule,
  resolveCombinator,
} from './query/transform';
import type { BackendRuleGroup, QueryBuilderOutput } from './query/types';

export type {
  QueryBuilderRule,
  QueryBuilderOutputObject,
  BackendRule,
  BackendRuleGroup,
} from './query/types';

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
  } else {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * 将 vue3-advanced-query-builder 的输出转换为后端 API 格式。
 * 输出深度冻结：发送前不会被意外修改。
 */
export function convertToBackendFormat(query: QueryBuilderOutput): BackendRuleGroup {
  const normalized = normalizeQuery(query);
  const combinator = resolveCombinator(normalized.levelOperators, 0);
  const rules = convertRules(normalized.rules, normalized.levelOperators);
  return deepFreeze({ combinator, rules });
}

/**
 * 检查查询是否有效（至少有一个完整的规则）
 */
export function isQueryValid(query: QueryBuilderOutput): boolean {
  const normalized = normalizeQuery(query);
  if (normalized.rules.length === 0) return false;
  return hasCompleteRule(normalized.rules);
}

/**
 * 统计完整规则数量
 */
export function countRules(query: QueryBuilderOutput): number {
  const normalized = normalizeQuery(query);
  return countCompleteRules(normalized.rules);
}
