import { AstGroupNode, AstRuleNode, ESQuery, BoolQuery, isAstGroup } from '../types';
import { AppError, ErrorCode } from '../errors';

/**
 * Elasticsearch 输出模块
 * ------------------------------------------------------------------
 * 职责：把不可变 AST 转成 Elasticsearch bool query DSL。
 *
 * 契约：纯函数，同一棵 AST 重复转换结果稳定；返回字段沿用 { query }。
 */

function ruleToEs(rule: AstRuleNode): ESQuery {
  const { field, operator, value } = rule;

  switch (operator) {
    case '=':
      return { term: { [field]: value } };
    case '!=':
      return { bool: { must_not: [{ term: { [field]: value } }] } };
    case 'contains':
      return { match: { [field]: value } };
    case 'not_contains':
      return { bool: { must_not: [{ match: { [field]: value } }] } };
    case 'starts_with':
      return { wildcard: { [field]: { value: `${value}*` } } };
    case 'ends_with':
      return { wildcard: { [field]: { value: `*${value}` } } };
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
      return { bool: { must_not: [{ terms: { [field]: values } }] } };
    }
    case 'between': {
      const [min, max] = Array.isArray(value) ? value : [value, value];
      return { range: { [field]: { gte: min, lte: max } } };
    }
    case 'is_null':
      return { bool: { must_not: [{ exists: { field } }] } };
    case 'is_not_null':
      return { exists: { field } };
    default:
      throw new AppError(ErrorCode.ES_CONVERSION_ERROR, `未知操作符: ${operator}`, 400, rule.path);
  }
}

function groupToEs(group: AstGroupNode): ESQuery {
  const queries = group.children.map((child) =>
    isAstGroup(child) ? groupToEs(child) : ruleToEs(child)
  );

  const boolQuery: BoolQuery = {};
  if (group.combinator === 'and') {
    boolQuery.must = queries;
  } else {
    boolQuery.should = queries;
    boolQuery.minimum_should_match = 1;
  }
  return { bool: boolQuery };
}

/** 将 AST 转换为 Elasticsearch DSL。 */
export function astToEs(ast: AstGroupNode): { query: ESQuery } {
  return { query: groupToEs(ast) };
}
