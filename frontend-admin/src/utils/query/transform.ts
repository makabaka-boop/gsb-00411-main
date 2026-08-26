import { operatorMapping } from '../../config';
import {
  BackendRule,
  BackendRuleGroup,
  LevelOperator,
  QueryBuilderRule,
} from './types';

// 不需要值的操作符
export const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

export type Combinator = 'and' | 'or';

// 按层级解析组合器：levelOperators 中找不到时默认 and
export function resolveCombinator(levelOperators: LevelOperator[], level: number): Combinator {
  const found = levelOperators.find((op) => op.level === level);
  return (found?.identifier?.toLowerCase() || 'and') as Combinator;
}

function needsValue(operator: string): boolean {
  return !NO_VALUE_OPERATORS.includes(operator);
}

function isComplete(rule: QueryBuilderRule): boolean {
  if (!(rule.identifier && rule.operator)) return false;
  if (!needsValue(rule.operator)) return true;
  return rule.value !== undefined && rule.value !== null && rule.value !== '';
}

// 将单条组件规则转换为后端条件（调用方保证规则完整）；返回 null 表示值形状不完整应跳过
function transformRule(rule: QueryBuilderRule): BackendRule | null {
  const backendOperator = operatorMapping[rule.operator] || rule.operator;
  const requireValue = needsValue(rule.operator);

  if (!requireValue) {
    return { field: rule.identifier, operator: backendOperator, value: '' };
  }

  if (rule.value === undefined || rule.value === null || rule.value === '') {
    return null;
  }

  let value: BackendRule['value'] = rule.value;

  if (rule.operator === 'in') {
    if (typeof value === 'string') {
      const parts = value.split(',').map((v) => v.trim()).filter((v) => v);
      if (parts.length === 0) return null;
      value = parts;
    }
  } else if (rule.operator === 'between') {
    if (typeof value === 'string') {
      const parts = value.split(',').map((v) => v.trim()).filter((v) => v);
      if (parts.length !== 2) return null;
      value = parts;
    }
  }

  return { field: rule.identifier, operator: backendOperator, value };
}

/**
 * 树形转换：递归把组件规则树转换为后端线格式。
 * - isGroup 且有非空 children 的节点产出条件组（组自身若带完整条件则一并产出）；
 * - 完整规则产出条件；值缺失/形状不对的规则跳过；
 * - 纯函数，不修改输入。
 */
export function convertRules(
  rules: QueryBuilderRule[],
  levelOperators: LevelOperator[]
): (BackendRule | BackendRuleGroup)[] {
  const result: (BackendRule | BackendRuleGroup)[] = [];

  for (const rule of rules) {
    const isRealGroup = Boolean(rule.isGroup && rule.children && rule.children.length > 0);

    if (isRealGroup) {
      // 组节点自身携带的完整条件先输出（保留组件原有宽松行为）
      if (rule.identifier && rule.operator) {
        const requireValue = needsValue(rule.operator);
        if (!requireValue || (rule.value !== undefined && rule.value !== null && rule.value !== '')) {
          const backendOperator = operatorMapping[rule.operator] || rule.operator;
          let value: BackendRule['value'] = rule.value;
          if (rule.operator === 'in' && typeof value === 'string') {
            const parts = value.split(',').map((v) => v.trim()).filter((v) => v);
            if (parts.length > 0) value = parts;
          }
          if (rule.operator === 'between' && typeof value === 'string') {
            const parts = value.split(',').map((v) => v.trim()).filter((v) => v);
            if (parts.length === 2) value = parts;
          }
          result.push({ field: rule.identifier, operator: backendOperator, value: requireValue ? value : '' });
        }
      }

      const childRules = convertRules(rule.children!, levelOperators);
      if (childRules.length > 0) {
        result.push({ combinator: resolveCombinator(levelOperators, rule.level + 1), rules: childRules });
      }
    } else if (rule.identifier && rule.operator) {
      const transformed = transformRule(rule);
      if (transformed) result.push(transformed);
    }
  }

  return result;
}

// 是否存在至少一条完整规则（用于提交前校验）
export function hasCompleteRule(rules: QueryBuilderRule[]): boolean {
  for (const rule of rules) {
    if (isComplete(rule)) return true;
    if (rule.isGroup && rule.children && hasCompleteRule(rule.children)) return true;
  }
  return false;
}

// 统计完整规则数量
export function countCompleteRules(rules: QueryBuilderRule[]): number {
  let count = 0;
  for (const rule of rules) {
    if (isComplete(rule)) count++;
    if (rule.isGroup && rule.children) count += countCompleteRules(rule.children);
  }
  return count;
}
