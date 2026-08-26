export type FieldType = 'text' | 'number' | 'date' | 'select';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldConfig {
  name: string;
  label: string;
  type: FieldType;
  options?: FieldOption[];
}

export interface OperatorConfig {
  name: string;
  label: string;
  types: FieldType[];
}

export interface FieldsConfigData {
  fields: FieldConfig[];
  operators: OperatorConfig[];
}

export type Combinator = 'and' | 'or';

export interface RawRule {
  field?: unknown;
  operator?: unknown;
  value?: unknown;
  [key: string]: unknown;
}

export interface RawRuleGroup {
  combinator?: unknown;
  rules?: unknown;
  [key: string]: unknown;
}

export type RawQueryNode = RawRule | RawRuleGroup;

export interface Rule {
  field: string;
  operator: string;
  value: string | number | boolean | null | Array<string | number>;
}

export interface RuleGroup {
  combinator: Combinator;
  rules: ASTNode[];
}

export type ASTNode = Rule | RuleGroup;

export interface ValidationError {
  path: string;
  message: string;
  code: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  ast?: RuleGroup;
  totalNodes: number;
  maxDepth: number;
}

export interface SQLResult {
  sql: string;
  params: Array<string | number | null>;
}

export type ESQuery =
  | { term: Record<string, unknown> }
  | { terms: Record<string, unknown[]> }
  | { match: Record<string, unknown> }
  | { wildcard: Record<string, unknown> }
  | { range: Record<string, unknown> }
  | { exists: { field: string } }
  | { match_all: Record<string, never> }
  | { bool: BoolQuery };

export interface BoolQuery {
  must?: ESQuery[];
  should?: ESQuery[];
  must_not?: ESQuery[];
  minimum_should_match?: number;
}

export interface ESResult {
  query: ESQuery;
}

export interface QueryEngineOptions {
  maxDepth: number;
  maxNodes: number;
  maxRulesPerGroup: number;
}

export const DEFAULT_OPTIONS: QueryEngineOptions = {
  maxDepth: 10,
  maxNodes: 500,
  maxRulesPerGroup: 50,
};

export function isRuleGroup(node: ASTNode): node is RuleGroup {
  return 'combinator' in node && 'rules' in node && Array.isArray((node as RuleGroup).rules);
}

export function isRawRuleGroup(node: unknown): node is RawRuleGroup {
  return !!node && typeof node === 'object' && !Array.isArray(node) &&
    ('combinator' in node || 'rules' in node);
}
