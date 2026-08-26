import { AppError, ErrorCode } from '../errors';
import { EsResult, TypedConditionNode, TypedGroupNode } from './types';

function renderCondition(node: TypedConditionNode): Record<string, unknown> {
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
      return { terms: { [field]: value } };
    case 'not_in':
      return { bool: { must_not: [{ terms: { [field]: value } }] } };
    case 'between': {
      const [min, max] = value as [string | number, string | number];
      return { range: { [field]: { gte: min, lte: max } } };
    }
    case 'is_null':
      return { bool: { must_not: [{ exists: { field } }] } };
    case 'is_not_null':
      return { exists: { field } };
    default:
      throw new AppError(ErrorCode.ES_CONVERSION_ERROR, `无法渲染的操作符: ${operator}`, 400);
  }
}

function renderGroup(node: TypedGroupNode): Record<string, unknown> {
  // 防御性分支：空条件组已在类型校验阶段拒绝（EMPTY_QUERY）
  if (node.children.length === 0) {
    return { match_all: {} };
  }

  const clauses = node.children.map((child) =>
    child.kind === 'group' ? renderGroup(child) : renderCondition(child)
  );

  if (node.combinator === 'and') {
    return { bool: { must: clauses } };
  }
  return { bool: { should: clauses, minimum_should_match: 1 } };
}

/**
 * Elasticsearch 输出：纯函数，键顺序固定，同一棵树重复转换结果稳定。
 */
export function renderEs(root: TypedGroupNode): EsResult {
  try {
    const query = renderGroup(root);
    return Object.freeze({ query: Object.freeze(query) });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ErrorCode.ES_CONVERSION_ERROR, String(error), 500);
  }
}
