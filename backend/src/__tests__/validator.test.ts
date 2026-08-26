import { readFileSync } from 'fs';
import { resolve } from 'path';
import { AppError, ErrorCode } from '../errors';
import { normalizeInput } from '../query/normalizer';
import { toAst } from '../query/ast';
import { validateAst } from '../query/validator';
import { ConfigSnapshot, FieldConfigStore } from '../query/fields-store';
import { QueryLimits } from '../query/types';

const REAL_CONFIG = JSON.parse(
  readFileSync(resolve(__dirname, '../../fields-config.json'), 'utf-8')
);

function makeSnapshot(config: unknown = REAL_CONFIG): ConfigSnapshot {
  const store = new FieldConfigStore({
    filePath: 'fields-config.json',
    reader: () => JSON.stringify(config),
  });
  return store.load();
}

const DEFAULT_LIMITS: QueryLimits = { maxDepth: 10, maxNodes: 200, maxRulesPerGroup: 50 };

function validate(raw: unknown, limits: QueryLimits = DEFAULT_LIMITS, snapshot?: ConfigSnapshot) {
  const ast = toAst(normalizeInput(raw));
  return validateAst(ast, snapshot ?? makeSnapshot(), limits);
}

function expectValidateError(raw: unknown, code: ErrorCode, path?: string): AppError {
  try {
    validate(raw);
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    const appError = err as AppError;
    expect(appError.code).toBe(code);
    if (path !== undefined) expect(appError.path).toBe(path);
    return appError;
  }
  throw new Error('预期抛出 AppError 但未抛出');
}

// 构造 n 层嵌套组（最内层为 age 条件），最深组深度为 n
function nestedGroup(n: number): Record<string, unknown> {
  let node: Record<string, unknown> = {
    combinator: 'and',
    rules: [{ field: 'age', operator: '>', value: 1 }],
  };
  for (let i = 0; i < n; i++) {
    node = { combinator: 'and', rules: [node] };
  }
  return node;
}

describe('validator 类型与操作符校验', () => {
  it('应拒绝未知字段并指出 field 路径', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'not_exist', operator: '=', value: 'x' }] },
      ErrorCode.INVALID_FIELD,
      '$.rules[0].field'
    );
  });

  it('应拒绝未知操作符并指出 operator 路径', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'username', operator: 'regex', value: 'x' }] },
      ErrorCode.INVALID_OPERATOR,
      '$.rules[0].operator'
    );
  });

  it('应按字段类型拒绝不兼容的操作符（number 字段用 contains）', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: 'contains', value: '1' }] },
      ErrorCode.INVALID_OPERATOR,
      '$.rules[0].operator'
    );
  });

  it('应拒绝非法组合器', () => {
    expectValidateError(
      { combinator: 'xor', rules: [{ field: 'username', operator: '=', value: 'x' }] },
      ErrorCode.INVALID_COMBINATOR,
      '$.combinator'
    );
  });

  it('应拒绝嵌套过深（含路径）', () => {
    const ok = nestedGroup(10);
    expect(() => validate(ok)).not.toThrow();
    expectValidateError(nestedGroup(11), ErrorCode.QUERY_TOO_DEEP);
  });

  it('应拒绝节点总数超限（默认上限 200，先于单组规则数检查）', () => {
    // 1 个根组 + 210 个条件 = 211 个节点
    const rules = Array.from({ length: 210 }, (_, i) => ({
      field: 'username',
      operator: '=',
      value: `u${i}`,
    }));
    expectValidateError(
      { combinator: 'and', rules },
      ErrorCode.TOO_MANY_NODES,
      '$'
    );
  });

  it('节点总数限制应为可配置', () => {
    const raw = {
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: 'a' },
        { field: 'age', operator: '>', value: 1 },
      ],
    };
    expect(() => validate(raw, { maxDepth: 10, maxNodes: 2, maxRulesPerGroup: 50 })).toThrow();
    expect(() => validate(raw, { maxDepth: 10, maxNodes: 3, maxRulesPerGroup: 50 })).not.toThrow();
  });

  it('应拒绝空条件组（根组与嵌套组）', () => {
    expectValidateError({ combinator: 'and', rules: [] }, ErrorCode.EMPTY_QUERY, '$');
    expectValidateError(
      { combinator: 'and', rules: [{ combinator: 'or', rules: [] }] },
      ErrorCode.EMPTY_QUERY,
      '$.rules[0]'
    );
  });

  it('应拒绝单组规则数超限', () => {
    const rules = Array.from({ length: 60 }, () => ({
      field: 'username',
      operator: '=',
      value: 'x',
    }));
    expectValidateError({ combinator: 'and', rules }, ErrorCode.TOO_MANY_RULES, '$');
  });

  it('应拒绝非有限数值（NaN / Infinity）', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: '>', value: NaN }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: '>', value: Infinity }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝数字字段的非数字字符串', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: '>', value: 'abc' }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应将数字字段的数字字符串纠正为 number', () => {
    const typed = validate({
      combinator: 'and',
      rules: [{ field: 'age', operator: '>', value: '18' }],
    });
    const cond = typed.children[0] as { value: unknown };
    expect(cond.value).toBe(18);
    expect(typeof cond.value).toBe('number');
  });

  it('应拒绝 select 字段的非枚举值', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'ghost' }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝 in/not_in 的非数组值与空数组', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'status', operator: 'in', value: 'active' }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'status', operator: 'in', value: [] }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝 select in 数组中的非法枚举项并指出下标路径', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'status', operator: 'in', value: ['active', 'ghost'] }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝 between 值形状错误（非数组/长度不为 2/最小值大于最大值）', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [1, 2, 3] }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: 'between', value: 18 }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [30, 18] }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应拒绝标量操作符收到 null/数组值', () => {
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'username', operator: '=', value: null }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
    expectValidateError(
      { combinator: 'and', rules: [{ field: 'username', operator: '=', value: ['a', 'b'] }] },
      ErrorCode.INVALID_VALUE,
      '$.rules[0].value'
    );
  });

  it('应接受 is_null/is_not_null 的空值且不产生值', () => {
    const typed = validate({
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: '' }],
    });
    const cond = typed.children[0] as { value: unknown; fieldType: string };
    expect(cond.value).toBeNull();
    expect(cond.fieldType).toBe('text');
  });

  it('应能指出深层嵌套中的出错节点路径', () => {
    const err = expectValidateError(
      {
        combinator: 'and',
        rules: [
          {
            combinator: 'or',
            rules: [
              { combinator: 'and', rules: [{ field: 'age', operator: 'contains', value: 'x' }] },
            ],
          },
        ],
      },
      ErrorCode.INVALID_OPERATOR
    );
    expect(err.path).toBe('$.rules[0].rules[0].rules[0].operator');
  });

  it('校验产物应为冻结的类型化 AST', () => {
    const typed = validate({
      combinator: 'and',
      rules: [{ field: 'level', operator: 'in', value: [1, 2, 3] }],
    });
    expect(Object.isFrozen(typed)).toBe(true);
    const cond = typed.children[0] as unknown as { value: number[] };
    expect(Object.isFrozen(cond.value)).toBe(true);
    expect(cond.value).toEqual([1, 2, 3]);
  });
});
