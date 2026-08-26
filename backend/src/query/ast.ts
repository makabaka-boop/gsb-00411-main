import { Rule, RuleGroup, isRuleGroup } from '../types';
import { AppError, ErrorCode } from '../errors';
import { FieldConfig, FieldsConfigData } from '../fields-loader';

export type ScalarValue = string | number;
export type ASTValue = ScalarValue | readonly ScalarValue[] | null;

export interface ConditionNode {
  readonly kind: 'condition';
  readonly path: string;
  readonly field: string;
  readonly fieldType: string;
  readonly operator: string;
  readonly value: ASTValue;
}

export interface GroupNode {
  readonly kind: 'group';
  readonly path: string;
  readonly combinator: 'and' | 'or';
  readonly children: readonly ASTNode[];
}

export type ASTNode = ConditionNode | GroupNode;

const NO_VALUE_OPERATORS = ['is_null', 'is_not_null'];

/**
 * 将校验通过的规则树转换为不可变 AST：
 * 节点按字段类型完成值归一化（数值字段强制转为 number），并冻结整棵树。
 * 假定输入已通过 validateQuery；防御性地拒绝空条件组与未知字段。
 */
export function toAST(group: RuleGroup, configData: FieldsConfigData): GroupNode {
  const fieldMap = new Map(configData.fields.map(f => [f.name, f]));
  return buildGroup(group, '$', fieldMap);
}

function buildGroup(group: RuleGroup, path: string, fieldMap: Map<string, FieldConfig>): GroupNode {
  if (!Array.isArray(group.rules) || group.rules.length === 0) {
    throw new AppError(ErrorCode.EMPTY_QUERY, '条件组不能为空', 400, path);
  }
  const children: ASTNode[] = group.rules.map((rule, index) => {
    const childPath = `${path}.rules[${index}]`;
    if (isRuleGroup(rule)) {
      return buildGroup(rule, childPath, fieldMap);
    }
    return buildCondition(rule, childPath, fieldMap);
  });
  return Object.freeze({ kind: 'group', path, combinator: group.combinator, children: Object.freeze(children) });
}

function buildCondition(rule: Rule, path: string, fieldMap: Map<string, FieldConfig>): ConditionNode {
  const fieldDef = fieldMap.get(rule.field);
  if (!fieldDef) {
    throw new AppError(ErrorCode.INVALID_FIELD, `不支持的字段: ${rule.field}`, 400, path);
  }
  return Object.freeze({
    kind: 'condition',
    path,
    field: rule.field,
    fieldType: fieldDef.type,
    operator: rule.operator,
    value: coerceValue(rule, fieldDef),
  });
}

function coerceValue(rule: Rule, fieldDef: FieldConfig): ASTValue {
  if (NO_VALUE_OPERATORS.includes(rule.operator)) return null;
  if (Array.isArray(rule.value)) {
    return Object.freeze(rule.value.map(v => coerceScalar(v, fieldDef)));
  }
  return coerceScalar(rule.value, fieldDef);
}

function coerceScalar(value: unknown, fieldDef: FieldConfig): ScalarValue {
  if (fieldDef.type === 'number') {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) {
      throw new AppError(ErrorCode.INVALID_VALUE, '数值必须是有限数');
    }
    return num;
  }
  return typeof value === 'string' ? value : String(value);
}
