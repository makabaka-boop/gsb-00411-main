import { ESQuery, BoolQuery } from '../types';
import { ASTNode, ConditionNode, GroupNode, ScalarValue } from './ast';
import { AppError, ErrorCode } from '../errors';
import { logger } from '../logger';

function conditionToES(node: ConditionNode): ESQuery {
  const { field, operator, value } = node;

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
    case 'in':
      return { terms: { [field]: [...(value as readonly ScalarValue[])] } };
    case 'not_in':
      return { bool: { must_not: [{ terms: { [field]: [...(value as readonly ScalarValue[])] } }] } };
    case 'between': {
      const [min, max] = value as readonly ScalarValue[];
      return { range: { [field]: { gte: min, lte: max } } };
    }
    case 'is_null':
      return { bool: { must_not: [{ exists: { field } }] } };
    case 'is_not_null':
      return { exists: { field } };
    default:
      throw new AppError(ErrorCode.ES_CONVERSION_ERROR, `无法转换操作符: ${operator}`);
  }
}

function nodeToES(node: ASTNode): ESQuery {
  if (node.kind === 'condition') {
    return conditionToES(node);
  }

  const queries = node.children.map(nodeToES);
  const boolQuery: BoolQuery = {};

  if (node.combinator === 'and') {
    boolQuery.must = queries;
  } else {
    boolQuery.should = queries;
    boolQuery.minimum_should_match = 1;
  }

  return { bool: boolQuery };
}

/**
 * 将 AST 转换为 Elasticsearch bool query。
 * 纯函数，同一棵树重复转换结果完全一致。
 */
export function convertToES(root: GroupNode): { query: ESQuery } {
  try {
    return { query: nodeToES(root) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('ES conversion error', { error });
    throw new AppError(ErrorCode.ES_CONVERSION_ERROR, String(error));
  }
}
