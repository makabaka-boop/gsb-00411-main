import {
  RuleGroup,
  Rule,
  ASTNode,
  FieldConfig,
  OperatorConfig,
  QueryEngineOptions,
  DEFAULT_OPTIONS,
  isRuleGroup,
} from './types';
import { countNodes, getMaxDepth } from './normalizer';

export class ValidationError extends Error {
  constructor(
    message: string,
    public path: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface ValidationContext {
  fieldMap: ReadonlyMap<string, FieldConfig>;
  operatorMap: ReadonlyMap<string, OperatorConfig>;
  options: QueryEngineOptions;
}

function validateFieldName(field: string, ctx: ValidationContext, path: string): FieldConfig {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) {
    throw new ValidationError(
      `字段名包含非法字符: ${field}`,
      path,
      'INVALID_FIELD'
    );
  }

  const fieldConfig = ctx.fieldMap.get(field);
  if (!fieldConfig) {
    throw new ValidationError(
      `不支持的字段: ${field}`,
      path,
      'UNKNOWN_FIELD'
    );
  }

  return fieldConfig;
}

function validateOperator(
  operator: string,
  fieldConfig: FieldConfig,
  ctx: ValidationContext,
  path: string
): OperatorConfig {
  const opConfig = ctx.operatorMap.get(operator);
  if (!opConfig) {
    throw new ValidationError(
      `不支持的操作符: ${operator}`,
      path,
      'UNKNOWN_OPERATOR'
    );
  }

  if (!opConfig.types.includes(fieldConfig.type)) {
    throw new ValidationError(
      `字段 ${fieldConfig.name}(${fieldConfig.type}) 不支持操作符 ${operator}`,
      path,
      'OPERATOR_TYPE_MISMATCH'
    );
  }

  return opConfig;
}

function validateValueShape(
  rule: Rule,
  fieldConfig: FieldConfig,
  path: string
): void {
  const { operator, value } = rule;
  const noValueOperators = ['is_null', 'is_not_null'];

  if (noValueOperators.includes(operator)) {
    return;
  }

  if (value === null || value === undefined) {
    throw new ValidationError(
      '字段值不能为空',
      path,
      'INVALID_VALUE'
    );
  }

  switch (operator) {
    case 'between': {
      if (!Array.isArray(value) || value.length !== 2) {
        throw new ValidationError(
          'between 操作符需要包含两个值的数组',
          path,
          'INVALID_VALUE_SHAPE'
        );
      }
      validateScalarValue(value[0], fieldConfig, `${path}[0]`);
      validateScalarValue(value[1], fieldConfig, `${path}[1]`);
      if (typeof value[0] === 'number' && typeof value[1] === 'number') {
        if (value[0] > value[1]) {
          throw new ValidationError(
            'between 的最小值不能大于最大值',
            path,
            'INVALID_VALUE_RANGE'
          );
        }
      }
      break;
    }
    case 'in':
    case 'not_in': {
      if (!Array.isArray(value)) {
        throw new ValidationError(
          `${operator} 操作符需要数组值`,
          path,
          'INVALID_VALUE_SHAPE'
        );
      }
      if (value.length === 0) {
        throw new ValidationError(
          `${operator} 值列表不能为空`,
          path,
          'EMPTY_VALUE_LIST'
        );
      }
      for (let i = 0; i < value.length; i++) {
        validateScalarValue(value[i], fieldConfig, `${path}[${i}]`);
      }
      break;
    }
    case 'contains':
    case 'not_contains':
    case 'starts_with':
    case 'ends_with': {
      if (fieldConfig.type !== 'text') {
        throw new ValidationError(
          `${operator} 操作符仅支持文本字段`,
          path,
          'OPERATOR_TYPE_MISMATCH'
        );
      }
      if (typeof value !== 'string') {
        throw new ValidationError(
          `${operator} 操作符需要字符串值`,
          path,
          'INVALID_VALUE_SHAPE'
        );
      }
      break;
    }
    default: {
      validateScalarValue(value, fieldConfig, path);
    }
  }
}

function validateScalarValue(
  value: unknown,
  fieldConfig: FieldConfig,
  path: string
): void {
  if (value === null || value === undefined) {
    throw new ValidationError(
      '值不能为 null 或 undefined',
      path,
      'INVALID_VALUE'
    );
  }

  if (Array.isArray(value)) {
    throw new ValidationError(
      '此处不接受数组值',
      path,
      'INVALID_VALUE_SHAPE'
    );
  }

  switch (fieldConfig.type) {
    case 'number': {
      if (typeof value !== 'number') {
        throw new ValidationError(
          `数字字段需要数值类型，收到 ${typeof value}`,
          path,
          'TYPE_MISMATCH'
        );
      }
      if (!Number.isFinite(value)) {
        throw new ValidationError(
          '数值必须是有限数',
          path,
          'NON_FINITE_NUMBER'
        );
      }
      break;
    }
    case 'text': {
      if (typeof value !== 'string' && typeof value !== 'number') {
        throw new ValidationError(
          `文本字段需要字符串或数值，收到 ${typeof value}`,
          path,
          'TYPE_MISMATCH'
        );
      }
      break;
    }
    case 'date': {
      if (typeof value !== 'string' && typeof value !== 'number') {
        throw new ValidationError(
          `日期字段需要字符串或时间戳，收到 ${typeof value}`,
          path,
          'TYPE_MISMATCH'
        );
      }
      if (typeof value === 'string' && value.trim() === '') {
        throw new ValidationError(
          '日期字符串不能为空',
          path,
          'INVALID_VALUE'
        );
      }
      break;
    }
    case 'select': {
      if (typeof value !== 'string' && typeof value !== 'number') {
        throw new ValidationError(
          `选择字段需要字符串或数值，收到 ${typeof value}`,
          path,
          'TYPE_MISMATCH'
        );
      }
      if (fieldConfig.options && fieldConfig.options.length > 0) {
        const validValues = new Set(fieldConfig.options.map(o => o.value));
        if (!validValues.has(String(value))) {
          throw new ValidationError(
            `无效的选项值: ${value}`,
            path,
            'INVALID_OPTION'
          );
        }
      }
      break;
    }
  }
}

function validateRule(rule: Rule, ctx: ValidationContext, path: string): void {
  const fieldConfig = validateFieldName(rule.field, ctx, `${path}.field`);
  validateOperator(rule.operator, fieldConfig, ctx, `${path}.operator`);
  validateValueShape(rule, fieldConfig, `${path}.value`);
}

function validateGroup(
  group: RuleGroup,
  ctx: ValidationContext,
  depth: number,
  path: string,
  nodeCount: { value: number }
): void {
  if (depth > ctx.options.maxDepth) {
    throw new ValidationError(
      `查询嵌套层级过深，最大允许 ${ctx.options.maxDepth} 层`,
      path,
      'QUERY_TOO_DEEP'
    );
  }

  if (group.combinator !== 'and' && group.combinator !== 'or') {
    throw new ValidationError(
      `无效的组合器: ${group.combinator}，必须是 and 或 or`,
      path ? `${path}.combinator` : 'combinator',
      'INVALID_COMBINATOR'
    );
  }

  if (!Array.isArray(group.rules)) {
    throw new ValidationError(
      'rules 必须是数组',
      path ? `${path}.rules` : 'rules',
      'INVALID_QUERY_STRUCTURE'
    );
  }

  if (group.rules.length === 0) {
    throw new ValidationError(
      '条件组不能为空',
      path ? `${path}.rules` : 'rules',
      'EMPTY_CONDITION_GROUP'
    );
  }

  if (group.rules.length > ctx.options.maxRulesPerGroup) {
    throw new ValidationError(
      `单个条件组最多 ${ctx.options.maxRulesPerGroup} 条规则`,
      path ? `${path}.rules` : 'rules',
      'TOO_MANY_RULES'
    );
  }

  nodeCount.value += 1;
  if (nodeCount.value > ctx.options.maxNodes) {
    throw new ValidationError(
      `查询节点总数超过限制，最大允许 ${ctx.options.maxNodes} 个节点`,
      path,
      'TOO_MANY_NODES'
    );
  }

  for (let i = 0; i < group.rules.length; i++) {
    const childPath = path ? `${path}.rules[${i}]` : `rules[${i}]`;
    const node = group.rules[i];

    nodeCount.value += 1;
    if (nodeCount.value > ctx.options.maxNodes) {
      throw new ValidationError(
        `查询节点总数超过限制，最大允许 ${ctx.options.maxNodes} 个节点`,
        childPath,
        'TOO_MANY_NODES'
      );
    }

    if (isRuleGroup(node)) {
      validateGroup(node, ctx, depth + 1, childPath, nodeCount);
    } else {
      validateRule(node, ctx, childPath);
    }
  }
}

export interface ValidateResult {
  valid: boolean;
  errors: Array<{ path: string; message: string; code: string }>;
  totalNodes: number;
  maxDepth: number;
}

export function validateQuery(
  ast: RuleGroup,
  ctx: ValidationContext
): ValidateResult {
  const errors: ValidateResult['errors'] = [];
  const nodeCount = { value: 0 };

  try {
    validateGroup(ast, ctx, 0, '', nodeCount);
  } catch (err) {
    if (err instanceof ValidationError) {
      errors.push({
        path: err.path,
        message: err.message,
        code: err.code,
      });
    } else {
      throw err;
    }
  }

  const totalNodes = countNodes(ast);
  const maxDepth = getMaxDepth(ast);

  return {
    valid: errors.length === 0,
    errors,
    totalNodes,
    maxDepth,
  };
}

export function validateQueryOrThrow(
  ast: RuleGroup,
  ctx: ValidationContext
): { totalNodes: number; maxDepth: number } {
  const nodeCount = { value: 0 };
  validateGroup(ast, ctx, 0, '', nodeCount);
  return {
    totalNodes: countNodes(ast),
    maxDepth: getMaxDepth(ast),
  };
}

export function createValidationContext(
  fieldMap: ReadonlyMap<string, FieldConfig>,
  operatorMap: ReadonlyMap<string, OperatorConfig>,
  options: Partial<QueryEngineOptions> = {}
): ValidationContext {
  return {
    fieldMap,
    operatorMap,
    options: { ...DEFAULT_OPTIONS, ...options },
  };
}
