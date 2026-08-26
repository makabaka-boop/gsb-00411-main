import { RuleGroup, SQLResult, ESResult } from './query-engine/types';
import { convertToSQL as engineConvertToSQL } from './query-engine/sql-emitter';
import { convertToES as engineConvertToES } from './query-engine/es-emitter';
import { AppError, ErrorCode } from './errors';
import { logger } from './logger';
import { mapEngineError } from './compat';

export { SQLResult, ESResult } from './query-engine/types';
export { Rule, RuleGroup, isRuleGroup, ESQuery, BoolQuery } from './query-engine/types';

export function convertToSQLWithParams(
  group: RuleGroup,
  tableName: string = 'users'
): SQLResult {
  try {
    return engineConvertToSQL(group, { tableName });
  } catch (error) {
    throw mapEngineError(error);
  }
}

export function convertToSQL(group: RuleGroup, tableName: string = 'users'): string {
  try {
    const result = engineConvertToSQL(group, { tableName });
    return result.sql;
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('SQL conversion error', { error });
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, String(error));
  }
}

export function convertToES(group: RuleGroup): { query: ESResult['query'] } {
  try {
    const result = engineConvertToES(group);
    return { query: result.query };
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('ES conversion error', { error });
    throw new AppError(ErrorCode.ES_CONVERSION_ERROR, String(error));
  }
}
