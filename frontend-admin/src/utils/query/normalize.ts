import {
  LevelOperator,
  QueryBuilderOutput,
  QueryBuilderOutputObject,
  QueryBuilderRule,
} from './types';

function asLevelOperators(value: unknown): LevelOperator[] {
  return Array.isArray(value) ? (value as LevelOperator[]) : [];
}

function asRules(value: unknown): QueryBuilderRule[] {
  return Array.isArray(value) ? (value as QueryBuilderRule[]) : [];
}

/**
 * 输入规范化：兼容组件的对象格式 / 数组格式 / 空输出，
 * 统一为 { levelOperators, rules } 结构。不修改原始输入。
 */
export function normalizeQuery(query: QueryBuilderOutput): QueryBuilderOutputObject {
  if (!query || typeof query !== 'object') {
    return { levelOperators: [], rules: [] };
  }

  if (Array.isArray(query)) {
    return { levelOperators: [], rules: [...query] as QueryBuilderRule[] };
  }

  const obj = query as Record<string, unknown>;
  return {
    levelOperators: asLevelOperators(obj.levelOperators),
    rules: asRules(obj.rules),
  };
}
