import type {
  BuilderInput,
  BuilderRule,
} from '../../../shared/contract-cases';

/**
 * 前端规范化层
 * ------------------------------------------------------------------
 * 职责：把 vue3-advanced-query-builder 可能返回的多种形态
 * （对象 / 数组 / 空值）统一成确定的 { levelOperators, rules } 结构。
 *
 * 不可变性：不修改入参，返回全新对象。
 */

export type QueryBuilderRule = BuilderRule;
export type NormalizedBuilderQuery = BuilderInput;

// 组件输出可能是对象格式或数组格式
type QueryBuilderOutput = BuilderInput | BuilderRule[] | unknown;

export function normalizeBuilderQuery(query: QueryBuilderOutput): NormalizedBuilderQuery {
  if (!query || typeof query !== 'object') {
    return { levelOperators: [], rules: [] };
  }
  if (Array.isArray(query)) {
    return { levelOperators: [], rules: query as BuilderRule[] };
  }
  const obj = query as Partial<BuilderInput>;
  return {
    levelOperators: Array.isArray(obj.levelOperators) ? obj.levelOperators : [],
    rules: Array.isArray(obj.rules) ? obj.rules : [],
  };
}
