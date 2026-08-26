import {
  RuleGroup,
  SQLResult,
  ESResult,
  FieldConfig,
  OperatorConfig,
  FieldsConfigData,
  QueryEngineOptions,
  DEFAULT_OPTIONS,
} from './types';
import { normalizeQuery, NormalizationError, countNodes, getMaxDepth } from './normalizer';
import {
  validateQueryOrThrow,
  createValidationContext,
  ValidationError,
  buildFieldAndOperatorMaps,
} from './validator';
import { convertToSQL, SQLConversionError } from './sql-emitter';
import { convertToES, ESConversionError } from './es-emitter';

export type {
  RuleGroup,
  Rule,
  ASTNode,
  SQLResult,
  ESResult,
  FieldConfig,
  OperatorConfig,
  FieldsConfigData,
  FieldType,
  QueryEngineOptions,
  ESQuery,
  BoolQuery,
} from './types';

export { isRuleGroup } from './types';

export {
  normalizeQuery,
  NormalizationError,
  countNodes,
  getMaxDepth,
} from './normalizer';

export {
  validateQueryOrThrow,
  createValidationContext,
  ValidationError,
  buildFieldAndOperatorMaps,
} from './validator';

export {
  convertToSQL,
  SQLConversionError,
} from './sql-emitter';

export {
  convertToES,
  ESConversionError,
} from './es-emitter';

export interface ClientQueryEngine {
  processAndConvertToSQL(input: unknown, options?: { tableName?: string }): SQLResult;
  processAndConvertToES(input: unknown): ESResult;
  validateAndNormalize(input: unknown): {
    ast: RuleGroup;
    totalNodes: number;
    maxDepth: number;
  };
}

export interface CreateClientEngineOptions {
  fields: FieldConfig[];
  operators: OperatorConfig[];
  queryOptions?: Partial<QueryEngineOptions>;
}

export function createClientQueryEngine(options: CreateClientEngineOptions): ClientQueryEngine {
  const { fieldMap, operatorMap } = buildFieldAndOperatorMaps({
    fields: options.fields,
    operators: options.operators,
  });

  const queryOptions: QueryEngineOptions = {
    ...DEFAULT_OPTIONS,
    ...options.queryOptions,
  };

  function validateAndNormalize(input: unknown): {
    ast: RuleGroup;
    totalNodes: number;
    maxDepth: number;
  } {
    const ast = normalizeQuery(input, { allowEmptyGroup: false });

    const ctx = createValidationContext(fieldMap, operatorMap, queryOptions);
    const result = validateQueryOrThrow(ast, ctx);

    return {
      ast,
      totalNodes: result.totalNodes,
      maxDepth: result.maxDepth,
    };
  }

  function processAndConvertToSQL(
    input: unknown,
    convertOptions?: { tableName?: string }
  ): SQLResult {
    const { ast } = validateAndNormalize(input);
    return convertToSQL(ast, {
      tableName: convertOptions?.tableName,
    });
  }

  function processAndConvertToES(input: unknown): ESResult {
    const { ast } = validateAndNormalize(input);
    return convertToES(ast);
  }

  return {
    processAndConvertToSQL,
    processAndConvertToES,
    validateAndNormalize,
  };
}

export const ClientQueryErrors = {
  NormalizationError,
  ValidationError,
  SQLConversionError,
  ESConversionError,
};
