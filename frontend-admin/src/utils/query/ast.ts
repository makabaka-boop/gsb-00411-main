import { operatorMapping } from '../../config';
import { normalizeQuery, QueryBuilderOutput, QueryBuilderRule } from './normalize';

export interface BackendRule {
  field: string;
  operator: string;
  value: string | number | string[] | number[];
}

export interface BackendRuleGroup {
  combinator: 'and' | 'or';
  rules: (BackendRule | BackendRuleGroup)[];
}

// 不需要值的操作符
const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

/**
 * 树形 AST 转换：将规范化后的组件输出转换为后端 API 的规则树。
 * 纯函数，同一输入重复转换结果一致。
 */
export function convertToBackendFormat(query: QueryBuilderOutput): BackendRuleGroup {
  const normalized = normalizeQuery(query);

  const topLevelOperator = normalized.levelOperators.find(op => op.level === 0);
  const combinator = (topLevelOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
  const rules = convertRules(normalized.rules, normalized.levelOperators);

  return { combinator, rules };
}

/**
 * 递归转换规则列表
 */
function convertRules(
  rules: QueryBuilderRule[],
  levelOperators: Array<{ identifier: string; level: number }>
): (BackendRule | BackendRuleGroup)[] {
  const result: (BackendRule | BackendRuleGroup)[] = [];

  for (const rule of rules) {
    // 组件特性：所有规则都可能带 isGroup: true
    // 判断是否为真正的嵌套组：isGroup 且有非空 children
    const isRealGroup = rule.isGroup && rule.children && rule.children.length > 0;

    if (isRealGroup) {
      // 该规则自身可能同时携带条件
      const selfRule = buildBackendRule(rule);
      if (selfRule) {
        result.push(selfRule);
      }

      // 再处理子规则组
      const groupOperator = levelOperators.find(op => op.level === rule.level + 1);
      const groupCombinator = (groupOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
      const childRules = convertRules(rule.children as QueryBuilderRule[], levelOperators);

      if (childRules.length > 0) {
        result.push({ combinator: groupCombinator, rules: childRules });
      }
    } else {
      const backendRule = buildBackendRule(rule);
      if (backendRule) {
        result.push(backendRule);
      }
    }
  }

  return result;
}

/**
 * 转换单条规则；信息不完整（缺字段/操作符/必填值）时返回 null
 */
function buildBackendRule(rule: QueryBuilderRule): BackendRule | null {
  if (!rule.identifier || !rule.operator) {
    return null;
  }

  const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
  if (needsValue && (rule.value === undefined || rule.value === null || rule.value === '')) {
    return null;
  }

  const backendOperator = operatorMapping[rule.operator] || rule.operator;
  let value: string | number | string[] | number[] = rule.value;

  // in 操作符：逗号分隔字符串转数组
  if (rule.operator === 'in' && typeof value === 'string') {
    const parts = value.split(',').map(v => v.trim()).filter(v => v);
    if (parts.length === 0) return null;
    value = parts;
  }

  // between 操作符：逗号分隔字符串转二元数组
  if (rule.operator === 'between' && typeof value === 'string') {
    const parts = value.split(',').map(v => v.trim()).filter(v => v);
    if (parts.length !== 2) return null;
    value = parts;
  }

  return {
    field: rule.identifier,
    operator: backendOperator,
    value: needsValue ? value : '',
  };
}
