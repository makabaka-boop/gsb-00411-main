// 查询构建组件输出的数据形态
export interface QueryBuilderRule {
  identifier: string;
  operator: string;
  value: string | number;
  level: number;
  isGroup?: boolean;
  children?: QueryBuilderRule[];
}

// 组件输出可能是对象格式或数组格式
export interface QueryBuilderOutputObject {
  levelOperators: Array<{ identifier: string; level: number }>;
  rules: QueryBuilderRule[];
}

export type QueryBuilderOutput = QueryBuilderOutputObject | QueryBuilderRule[] | any;

/**
 * 输入规范化：把组件的多种输出形态统一为对象格式。
 * 不修改入参，始终返回新对象。
 */
export function normalizeQuery(query: QueryBuilderOutput): QueryBuilderOutputObject {
  // 空值或非对象
  if (!query || typeof query !== 'object') {
    return { levelOperators: [], rules: [] };
  }

  // 数组格式（组件可能直接返回规则数组）
  if (Array.isArray(query)) {
    return { levelOperators: [], rules: query };
  }

  // 对象格式
  return {
    levelOperators: Array.isArray(query.levelOperators) ? query.levelOperators : [],
    rules: Array.isArray(query.rules) ? query.rules : [],
  };
}
