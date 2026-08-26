import { RuleGroup, SqlResult, ESQuery } from './types';
import { AppError, ErrorCode } from './errors';
import { logger } from './logger';
import { buildAst } from './query/ast';
import { astToSql } from './query/sql';
import { astToEs } from './query/es';

/**
 * 兼容门面：保留 convertToSQL / convertToES 的对外语义，
 * 内部统一走「RuleGroup -> AST -> 输出」链路。
 *
 * 注意：convertToSQL 现在返回 { sql, params }，其中 sql 只含占位符，
 * params 按确定顺序给出（占位符化改造）。ES 返回结构保持 { query }。
 */

// 导出：转换为参数化 SQL
export function convertToSQL(group: RuleGroup, tableName = 'users'): SqlResult {
  try {
    const ast = buildAst(group);
    return astToSql(ast, tableName);
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('SQL conversion error', { error });
    throw new AppError(ErrorCode.SQL_CONVERSION_ERROR, String(error));
  }
}

// 导出：转换为 ES DSL
export function convertToES(group: RuleGroup): { query: ESQuery } {
  try {
    const ast = buildAst(group);
    return astToEs(ast);
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('ES conversion error', { error });
    throw new AppError(ErrorCode.ES_CONVERSION_ERROR, String(error));
  }
}
