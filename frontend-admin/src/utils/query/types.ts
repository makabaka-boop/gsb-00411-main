// 前端查询转换链路的类型定义
// 数据流：组件原始输出 -> NormalizedBuilderOutput（输入规范化）-> BackendRuleGroup（线格式，发送给后端）

export interface QueryBuilderRule {
  identifier: string;
  operator: string;
  value: string | number | Array<string | number>;
  level: number;
  isGroup?: boolean;
  children?: QueryBuilderRule[];
}

export interface LevelOperator {
  identifier: string;
  level: number;
}

// 组件输出可能是对象格式或数组格式
export interface QueryBuilderOutputObject {
  levelOperators: LevelOperator[];
  rules: QueryBuilderRule[];
}

export type QueryBuilderOutput = QueryBuilderOutputObject | QueryBuilderRule[] | unknown;

export interface BackendRule {
  field: string;
  operator: string;
  // 标量或标量数组（in/between 产出数组）；数组元素允许 string|number，与后端规范化输入对齐
  value: string | number | Array<string | number>;
}

export interface BackendRuleGroup {
  combinator: 'and' | 'or';
  rules: (BackendRule | BackendRuleGroup)[];
}
