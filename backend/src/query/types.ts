// 查询表达式链路的核心类型定义
// 数据流：未知 JSON 输入 -> NormalizedTree（结构规范化）-> AstNode（树形 AST）-> TypedAstNode（校验+类型纠正）-> 渲染输出

export type Combinator = 'and' | 'or';

// 字段类型（与 fields-config.json 中的 type 对齐）
export type FieldType = 'text' | 'number' | 'date' | 'select';

// 标量值
export type ScalarValue = string | number | null;

// 规范化后的值（结构正确，但类型语义尚未校验）
export type NormalizedValue = string | number | null | NormalizedValue[];

// 规范化后的条件节点（线格式，结构干净、已冻结）
export interface NormalizedCondition {
  field: string;
  operator: string;
  value: NormalizedValue;
}

// 规范化后的条件组（线格式）
export interface NormalizedGroup {
  combinator: string;
  rules: (NormalizedCondition | NormalizedGroup)[];
}

// AST 节点：条件
export interface ConditionNode {
  readonly kind: 'condition';
  readonly field: string;
  readonly operator: string;
  readonly value: NormalizedValue;
}

// AST 节点：条件组
export interface GroupNode {
  readonly kind: 'group';
  readonly combinator: Combinator;
  readonly children: readonly AstNode[];
}

export type AstNode = ConditionNode | GroupNode;

// 经过类型校验/纠正后的值：标量或同构标量数组（数组冻结，只读）
export type TypedValue = string | number | null | ReadonlyArray<string | number>;

// 校验后的条件节点（值形状与字段类型匹配）
export interface TypedConditionNode {
  readonly kind: 'condition';
  readonly field: string;
  readonly operator: string;
  readonly fieldType: FieldType;
  readonly value: TypedValue;
}

// 校验后的条件组
export interface TypedGroupNode {
  readonly kind: 'group';
  readonly combinator: Combinator;
  readonly children: readonly TypedAstNode[];
}

export type TypedAstNode = TypedConditionNode | TypedGroupNode;

// 查询限制
export interface QueryLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxRulesPerGroup: number;
}

// SQL 渲染结果
export interface SqlResult {
  readonly sql: string;
  readonly params: ReadonlyArray<string | number>;
}

// ES 渲染结果
export interface EsResult {
  readonly query: Record<string, unknown>;
}

// 不需要值的操作符
export const NO_VALUE_OPERATORS: readonly string[] = ['is_null', 'is_not_null'];

// 数组值操作符
export const ARRAY_VALUE_OPERATORS: readonly string[] = ['in', 'not_in'];

// BETWEEN 操作符
export const BETWEEN_OPERATOR = 'between';

export function isNoValueOperator(operator: string): boolean {
  return NO_VALUE_OPERATORS.includes(operator);
}

export function isArrayValueOperator(operator: string): boolean {
  return ARRAY_VALUE_OPERATORS.includes(operator);
}
