import { operatorMapping } from '../config';
import { createClientQueryEngine } from '../query-engine';
import { fieldsConfig } from '@shared/contract-cases';

interface QueryBuilderRule {
  identifier: string;
  operator: string;
  value: string | number;
  level: number;
  isGroup?: boolean;
  children?: QueryBuilderRule[];
}

interface QueryBuilderOutputObject {
  levelOperators: Array<{ identifier: string; level: number }>;
  rules: QueryBuilderRule[];
}

type QueryBuilderOutput = QueryBuilderOutputObject | QueryBuilderRule[] | any;

interface BackendRule {
  field: string;
  operator: string;
  value: string | number | string[] | number[] | null;
}

interface BackendRuleGroup {
  combinator: 'and' | 'or';
  rules: (BackendRule | BackendRuleGroup)[];
}

const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

const engine = createClientQueryEngine({
  fields: fieldsConfig.fields,
  operators: fieldsConfig.operators,
});

function normalizeQuery(query: QueryBuilderOutput): QueryBuilderOutputObject {
  if (!query || typeof query !== 'object') {
    return { levelOperators: [], rules: [] };
  }

  if (Array.isArray(query)) {
    return { levelOperators: [], rules: query };
  }

  return {
    levelOperators: Array.isArray(query.levelOperators) ? query.levelOperators : [],
    rules: Array.isArray(query.rules) ? query.rules : []
  };
}

function convertRules(
  rules: QueryBuilderRule[],
  levelOperators: Array<{ identifier: string; level: number }>
): (BackendRule | BackendRuleGroup)[] {
  const result: (BackendRule | BackendRuleGroup)[] = [];

  for (const rule of rules) {
    const isRealGroup = rule.isGroup && rule.children && rule.children.length > 0;

    if (isRealGroup) {
      if (rule.identifier && rule.operator) {
        const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);
        if (!needsValue || (rule.value !== undefined && rule.value !== null && rule.value !== '')) {
          const backendOperator = operatorMapping[rule.operator] || rule.operator;
          let value: string | number | string[] | number[] | null = rule.value;
          if (rule.operator === 'in' && typeof value === 'string') {
            const parts = value.split(',').map(v => v.trim()).filter(v => v);
            if (parts.length > 0) value = parts;
          }
          if (rule.operator === 'between' && typeof value === 'string') {
            const parts = value.split(',').map(v => v.trim()).filter(v => v);
            if (parts.length === 2) value = parts;
          }
          result.push({
            field: rule.identifier,
            operator: backendOperator,
            value: needsValue ? value : null
          });
        }
      }

      const groupOperator = levelOperators.find(op => op.level === rule.level + 1);
      const groupCombinator = (groupOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
      const childRules = convertRules(rule.children!, levelOperators);

      if (childRules.length > 0) {
        result.push({ combinator: groupCombinator, rules: childRules });
      }
    } else if (rule.identifier && rule.operator) {
      const backendOperator = operatorMapping[rule.operator] || rule.operator;
      const needsValue = !NO_VALUE_OPERATORS.includes(rule.operator);

      if (needsValue && (rule.value === undefined || rule.value === null || rule.value === '')) {
        continue;
      }

      let value: string | number | string[] | number[] | null = rule.value;

      if (rule.operator === 'in' && typeof value === 'string') {
        const parts = value.split(',').map(v => v.trim()).filter(v => v);
        if (parts.length === 0) continue;
        value = parts;
      }

      if (rule.operator === 'between' && typeof value === 'string') {
        const parts = value.split(',').map(v => v.trim()).filter(v => v);
        if (parts.length !== 2) continue;
        value = parts;
      }

      result.push({
        field: rule.identifier,
        operator: backendOperator,
        value: needsValue ? value : null
      });
    }
  }

  return result;
}

export function convertToBackendFormat(query: QueryBuilderOutput): BackendRuleGroup {
  const normalized = normalizeQuery(query);

  const topLevelOperator = normalized.levelOperators.find(op => op.level === 0);
  const combinator = (topLevelOperator?.identifier?.toLowerCase() || 'and') as 'and' | 'or';
  const rules = convertRules(normalized.rules, normalized.levelOperators);

  return { combinator, rules };
}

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

export function convertQueryToSQL(query: QueryBuilderOutput, tableName?: string) {
  const backendFormat = convertToBackendFormat(query);
  return engine.processAndConvertToSQL(backendFormat, { tableName });
}

export function convertQueryToES(query: QueryBuilderOutput) {
  const backendFormat = convertToBackendFormat(query);
  return engine.processAndConvertToES(backendFormat);
}

export function validateBackendQuery(query: unknown) {
  try {
    return engine.validateAndNormalize(query);
  } catch (err) {
    return null;
  }
}

export { createClientQueryEngine };
