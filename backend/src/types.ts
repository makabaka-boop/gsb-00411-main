export interface Rule {
  field: string;
  operator: string;
  value: string | number | string[] | number[];
}

export interface RuleGroup {
  combinator: 'and' | 'or';
  rules: (Rule | RuleGroup)[];
}

export function isRuleGroup(rule: Rule | RuleGroup): rule is RuleGroup {
  return 'combinator' in rule && 'rules' in rule;
}

export type ESQuery = 
  | { term: Record<string, unknown> }
  | { terms: Record<string, unknown[]> }
  | { match: Record<string, unknown> }
  | { wildcard: Record<string, unknown> }
  | { range: Record<string, unknown> }
  | { exists: { field: string } }
  | { bool: BoolQuery };

export interface BoolQuery {
  must?: ESQuery[];
  should?: ESQuery[];
  must_not?: ESQuery[];
  minimum_should_match?: number;
}

// SQL 转换结果：语句只包含占位符，参数按确定顺序单独返回
export type SqlParam = string | number;

export interface SqlResult {
  sql: string;
  params: SqlParam[];
}

// 字段值联合类型
export type FieldValue = string | number | string[] | number[];

// 树形 AST 节点（转换阶段的不可变中间表示）
export interface AstRuleNode {
  type: 'rule';
  field: string;
  operator: string;
  value: FieldValue;
  path: string;
}

export interface AstGroupNode {
  type: 'group';
  combinator: 'and' | 'or';
  children: AstNode[];
  path: string;
}

export type AstNode = AstRuleNode | AstGroupNode;

export function isAstGroup(node: AstNode): node is AstGroupNode {
  return node.type === 'group';
}
