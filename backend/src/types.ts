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
