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
import { createFieldConfigStore, FieldConfigStore, ConfigLoadError } from './config-store';
import { normalizeQuery, NormalizationError, countNodes, getMaxDepth } from './normalizer';
import {
  validateQueryOrThrow,
  createValidationContext,
  ValidationError,
} from './validator';
import { convertToSQL, convertToSQLString, SQLConversionError } from './sql-emitter';
import { convertToES, ESConversionError } from './es-emitter';
import { cloneAST } from './ast';

export {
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
  isRuleGroup,
  ESQuery,
  BoolQuery,
} from './types';

export {
  createFieldConfigStore,
  FieldConfigStore,
  ConfigLoadError,
} from './config-store';

export {
  normalizeQuery,
  NormalizationError,
  countNodes,
  getMaxDepth,
} from './normalizer';

export {
  validateQuery,
  validateQueryOrThrow,
  createValidationContext,
  ValidationError,
} from './validator';

export {
  convertToSQL,
  convertToSQLString,
  SQLConversionError,
} from './sql-emitter';

export {
  convertToES,
  ESConversionError,
} from './es-emitter';

export {
  traverseAST,
  mapAST,
  cloneAST,
  flattenRules,
  collectNodes,
  NodeInfo,
} from './ast';

export interface QueryEngine {
  getConfig(): FieldsConfigData;
  getFields(): FieldConfig[];
  getOperators(): OperatorConfig[];
  reloadConfig(): void;
  processAndConvertToSQL(input: unknown, options?: { tableName?: string }): SQLResult;
  processAndConvertToES(input: unknown): ESResult;
  validateAndNormalize(input: unknown): {
    ast: RuleGroup;
    totalNodes: number;
    maxDepth: number;
  };
  close(): void;
}

export interface CreateQueryEngineOptions {
  configPath?: string;
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void;
    error: (msg: string, meta?: Record<string, unknown>) => void;
    warn: (msg: string, meta?: Record<string, unknown>) => void;
    debug: (msg: string, meta?: Record<string, unknown>) => void;
  };
  queryOptions?: Partial<QueryEngineOptions>;
  watchConfig?: boolean;
}

export function createQueryEngine(options: CreateQueryEngineOptions = {}): QueryEngine {
  const logger = options.logger || {
    info: () => {},
    error: () => {},
    warn: () => {},
    debug: () => {},
  };

  const store = createFieldConfigStore(options.configPath, logger);
  const queryOptions: QueryEngineOptions = {
    ...DEFAULT_OPTIONS,
    ...options.queryOptions,
  };

  if (options.watchConfig) {
    (store as unknown as { startWatching: () => void }).startWatching();
  }

  function validateAndNormalize(input: unknown): {
    ast: RuleGroup;
    totalNodes: number;
    maxDepth: number;
  } {
    const ast = normalizeQuery(input, { allowEmptyGroup: false });

    const ctx = createValidationContext(
      store.getFieldMap(),
      store.getOperatorMap(),
      queryOptions
    );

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
    const clonedAst = cloneAST(ast);
    return convertToSQL(clonedAst, {
      tableName: convertOptions?.tableName,
    });
  }

  function processAndConvertToES(input: unknown): ESResult {
    const { ast } = validateAndNormalize(input);
    const clonedAst = cloneAST(ast);
    return convertToES(clonedAst);
  }

  return {
    getConfig: () => store.getConfig(),
    getFields: () => store.getFields(),
    getOperators: () => store.getOperators(),
    reloadConfig: () => store.reload(),
    processAndConvertToSQL,
    processAndConvertToES,
    validateAndNormalize,
    close: () => store.close(),
  };
}

export const QueryErrors = {
  NormalizationError,
  ValidationError,
  SQLConversionError,
  ESConversionError,
  ConfigLoadError,
};
