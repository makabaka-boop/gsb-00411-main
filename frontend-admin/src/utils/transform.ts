import { operatorMapping } from '../config';
import type { ContractGroup, ContractRule } from '../../../shared/contract-cases';
import type { QueryBuilderRule, NormalizedBuilderQuery } from './normalize';

/**
 * 前端转换层
 * ------------------------------------------------------------------
 * 职责：把规范化后的构建器查询转成后端 RuleGroup 结构。
 * 纯函数：不修改入参，始终产出全新对象树。
 */

export type BackendRule = ContractRule;
export type BackendRuleGroup = ContractGroup;

// 不需要值的操作符
const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

type LevelOperators = NormalizedBuilderQuery['levelOperators'];

/** 将逗号分隔字符串按预期长度拆成数组；不满足则返回 null 表示跳过。 */
function splitByComma(value: string, exactLength?: number): string[] | null {
  const parts = value.split(',').map((v) => v.trim()).filter((v) => v);
  if (exactLength !== undefined) {
    return parts.length === exactLength ? parts : null;
  }
  return parts.length > 0 ? parts : null;
}

/** 尝试把单条规则转成后端 BackendRule；不完整时返回 null。 */
function toBackendRule(rule: QueryBuilderRule): BackendRule | null {
  if (!rule.identifier || !rule.operator) return null;

  const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
  if (needsValue && (rule.value === undefined || rule.value === null || rule.value === '')) {
    return null;
  }

  const backendOperator = operatorMapping[rule.operator] || rule.operator;
  let value: BackendRule['value'] = rule.value as BackendRule['value'];

  if (rule.operator === 'in' && typeof value === 'string') {
    const parts = splitByComma(value);
    if (!parts) return null;
    value = parts;
  }
  if (rule.operator === 'between' && typeof value === 'string') {
    const parts = splitByComma(value, 2);
    if (!parts) return null;
    value = parts;
  }

  return {
    field: rule.identifier,
    operator: backendOperator,
    value: needsValue ? value : '',
  };
}

function transformRules(
  rules: QueryBuilderRule[],
  levelOperators: LevelOperators
): Array<BackendRule | BackendRuleGroup> {
  const result: Array<BackendRule | BackendRuleGroup> = [];

  for (const rule of rules) {
    const isRealGroup = rule.isGroup && rule.children && rule.children.length > 0;

    if (isRealGroup) {
      // 组件特性：分组节点自身也可能承载一条规则
      const selfRule = toBackendRule(rule);
      if (selfRule) result.push(selfRule);

      const groupOperator = levelOperators.find((op) => op.level === rule.level + 1);
      const groupCombinator = (groupOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
      const childRules = transformRules(rule.children!, levelOperators);
      if (childRules.length > 0) {
        result.push({ combinator: groupCombinator, rules: childRules });
      }
    } else {
      const backendRule = toBackendRule(rule);
      if (backendRule) result.push(backendRule);
    }
  }

  return result;
}

export function transformToBackend(normalized: NormalizedBuilderQuery): BackendRuleGroup {
  const topLevelOperator = normalized.levelOperators.find((op) => op.level === 0);
  const combinator = (topLevelOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
  const rules = transformRules(normalized.rules, normalized.levelOperators);
  return { combinator, rules };
}
