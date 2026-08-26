import { toAst } from './ast';
import { ConfigSnapshot } from './fields-store';
import { normalizeInput } from './normalizer';
import { renderEs } from './es-renderer';
import { renderSql } from './sql-renderer';
import { EsResult, QueryLimits, SqlResult, TypedGroupNode } from './types';
import { validateAst } from './validator';

export interface PipelineOptions {
  readonly snapshot: ConfigSnapshot;
  readonly limits: QueryLimits;
}

/**
 * 表达式转换链路：
 *   未知 JSON 输入
 *   -> normalizeInput  输入规范化（危险键/形状/XSS，不可变）
 *   -> toAst           树形 AST 转换（kind 标签、冻结）
 *   -> validateAst     类型与操作符校验 + 值形状校验/纠正（字段配置驱动）
 *   -> render*         SQL / Elasticsearch 输出
 *
 * 每个阶段都是纯函数，前一阶段的产物不可变，后一阶段永不修改上游数据。
 */
export function buildTypedAst(raw: unknown, options: PipelineOptions): TypedGroupNode {
  const normalized = normalizeInput(raw);
  const ast = toAst(normalized);
  return validateAst(ast, options.snapshot, options.limits);
}

export function convertToSql(
  raw: unknown,
  options: PipelineOptions & { readonly tableName: string }
): SqlResult {
  const typed = buildTypedAst(raw, options);
  return renderSql(typed, options.tableName);
}

export function convertToEs(raw: unknown, options: PipelineOptions): EsResult {
  const typed = buildTypedAst(raw, options);
  return renderEs(typed);
}
