import { RuleGroup, Rule, ESQuery, BoolQuery, ESResult, isRuleGroup } from './types';

export class ESConversionError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message);
    this.name = 'ESConversionError';
  }
}

function ruleToES(rule: Rule): ESQuery {
  const { field, operator, value } = rule;

  switch (operator) {
    case '=':
      return { term: { [field]: value } };

    case '!=':
      return {
        bool: {
          must_not: [{ term: { [field]: value } }],
        },
      };

    case 'contains':
      return { match: { [field]: value } };

    case 'not_contains':
      return {
        bool: {
          must_not: [{ match: { [field]: value } }],
        },
      };

    case 'starts_with':
      return {
        wildcard: {
          [field]: { value: `${value}*` },
        },
      };

    case 'ends_with':
      return {
        wildcard: {
          [field]: { value: `*${value}` },
        },
      };

    case '>':
      return { range: { [field]: { gt: value } } };

    case '>=':
      return { range: { [field]: { gte: value } } };

    case '<':
      return { range: { [field]: { lt: value } } };

    case '<=':
      return { range: { [field]: { lte: value } } };

    case 'in': {
      const values = Array.isArray(value) ? value : [value];
      return { terms: { [field]: values } };
    }

    case 'not_in': {
      const values = Array.isArray(value) ? value : [value];
      return {
        bool: {
          must_not: [{ terms: { [field]: values } }],
        },
      };
    }

    case 'between': {
      if (!Array.isArray(value) || value.length !== 2) {
        throw new ESConversionError('between 操作符需要两个值的数组');
      }
      const [min, max] = value;
      return {
        range: {
          [field]: { gte: min, lte: max },
        },
      };
    }

    case 'is_null':
      return {
        bool: {
          must_not: [{ exists: { field } }],
        },
      };

    case 'is_not_null':
      return { exists: { field } };

    default:
      throw new ESConversionError(`不支持的 ES 操作符: ${operator}`);
  }
}

function groupToES(group: RuleGroup): ESQuery {
  if (group.rules.length === 0) {
    return { match_all: {} };
  }

  const queries: ESQuery[] = [];

  for (const node of group.rules) {
    if (isRuleGroup(node)) {
      queries.push(groupToES(node));
    } else {
      queries.push(ruleToES(node));
    }
  }

  const boolQuery: BoolQuery = {};

  if (group.combinator === 'and') {
    boolQuery.must = queries;
  } else {
    boolQuery.should = queries;
    boolQuery.minimum_should_match = 1;
  }

  return { bool: boolQuery };
}

export function convertToES(group: RuleGroup): ESResult {
  const query = groupToES(group);
  return { query };
}
