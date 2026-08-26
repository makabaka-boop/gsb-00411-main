// 对外入口：保持既有调用方式（App.vue 与各测试均从这里导入），
// 实现已拆分为 normalize（输入规范化）、ast（树形 AST 转换）、validate（完整性校验）三个模块。
export { normalizeQuery } from './query/normalize';
export type { QueryBuilderOutput, QueryBuilderOutputObject, QueryBuilderRule } from './query/normalize';
export { convertToBackendFormat } from './query/ast';
export type { BackendRule, BackendRuleGroup } from './query/ast';
export { isQueryValid, countRules } from './query/validate';
