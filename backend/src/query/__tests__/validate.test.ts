import { validateQuery } from '../validate';
import { AppError, ErrorCode } from '../../errors';
import { testConfig, testLimits } from './fixtures';

function expectValidationError(input: unknown, code: ErrorCode): AppError {
  try {
    validateQuery(input, testConfig, testLimits);
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
    return err as AppError;
  }
  throw new Error(`应抛出错误码 ${code}`);
}

const validRule = { field: 'username', operator: '=', value: 'test' };

describe('validateQuery：结构与逻辑符', () => {
  it('有效的多层嵌套查询应通过', () => {
    expect(() => validateQuery({
      combinator: 'and',
      rules: [
        validRule,
        { combinator: 'or', rules: [{ field: 'age', operator: '>=', value: 18 }, { field: 'status', operator: '=', value: 'active' }] },
      ],
    }, testConfig, testLimits)).not.toThrow();
  });

  it('未知字段应拒绝并指出节点路径', () => {
    const err = expectValidationError({ combinator: 'and', rules: [{ field: 'unknown', operator: '=', value: 'x' }] }, ErrorCode.INVALID_FIELD);
    expect(err.toJSON().error.details).toContain('$.rules[0]');
  });

  it('字段名为空或含非法字符应拒绝', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: '', operator: '=', value: 'x' }] }, ErrorCode.INVALID_FIELD);
    expectValidationError({ combinator: 'and', rules: [{ field: 'user;DROP', operator: '=', value: 'x' }] }, ErrorCode.INVALID_FIELD);
  });

  it('非法逻辑符应拒绝', () => {
    const err = expectValidationError({ combinator: 'xor', rules: [validRule] }, ErrorCode.INVALID_COMBINATOR);
    expect(err.toJSON().error.details).toContain('$');
  });

  it('rules 非数组应拒绝', () => {
    expectValidationError({ combinator: 'and', rules: 'x' }, ErrorCode.INVALID_QUERY_STRUCTURE);
  });

  it('嵌套错误应携带完整节点路径', () => {
    const err = expectValidationError({
      combinator: 'and',
      rules: [
        validRule,
        { combinator: 'or', rules: [{ field: 'bad_field', operator: '=', value: 'x' }] },
      ],
    }, ErrorCode.INVALID_FIELD);
    expect(err.toJSON().error.details).toContain('$.rules[1].rules[0]');
  });
});

describe('validateQuery：深度与规模限制', () => {
  it('超过最大嵌套深度应拒绝', () => {
    let group: unknown = { combinator: 'and', rules: [validRule] };
    for (let i = 0; i < 4; i++) group = { combinator: 'and', rules: [group] };
    expectValidationError(group, ErrorCode.QUERY_TOO_DEEP);
  });

  it('单组规则数超限应拒绝', () => {
    const rules = Array.from({ length: 6 }, () => ({ ...validRule }));
    expectValidationError({ combinator: 'and', rules }, ErrorCode.TOO_MANY_RULES);
  });

  it('节点总数超限应拒绝（跨组累计）', () => {
    // 1 根 + 4 子组 + 4×5 规则 = 25 个节点 > 上限 20，且单组均未超 5 条
    const group = {
      combinator: 'and',
      rules: Array.from({ length: 4 }, () => ({
        combinator: 'or',
        rules: Array.from({ length: 5 }, () => ({ ...validRule })),
      })),
    };
    const err = expectValidationError(group, ErrorCode.TOO_MANY_RULES);
    expect(err.message).toBeDefined();
  });

  it('空条件组应拒绝（根组与嵌套组）', () => {
    expectValidationError({ combinator: 'and', rules: [] }, ErrorCode.EMPTY_QUERY);
    const err = expectValidationError({ combinator: 'and', rules: [validRule, { combinator: 'or', rules: [] }] }, ErrorCode.EMPTY_QUERY);
    expect(err.toJSON().error.details).toContain('$.rules[1]');
  });
});

describe('validateQuery：操作符与字段类型匹配', () => {
  it('未知操作符应拒绝', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'username', operator: 'REGEXP', value: 'x' }] }, ErrorCode.INVALID_OPERATOR);
  });

  it('操作符不适用于字段类型应拒绝', () => {
    const err = expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: 'contains', value: 'x' }] }, ErrorCode.INVALID_OPERATOR);
    expect(err.details).toContain('age');
  });

  it('between/in 不允许用于 text 字段', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'username', operator: 'between', value: ['a', 'b'] }] }, ErrorCode.INVALID_OPERATOR);
  });
});

describe('validateQuery：值形状', () => {
  it('number 字段拒绝非有限数值', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: NaN }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: Infinity }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: 'abc' }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: '' }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: '1e999' }] }, ErrorCode.INVALID_VALUE);
  });

  it('number 字段接受数值与数值字符串', () => {
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: '18' }] }, testConfig, testLimits)).not.toThrow();
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: 18 }] }, testConfig, testLimits)).not.toThrow();
  });

  it('between 必须是两个值且形状合法', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [18] }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: 18 }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [18, 'x'] }] }, ErrorCode.INVALID_VALUE);
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: ['18', 30] }] }, testConfig, testLimits)).not.toThrow();
  });

  it('in/not_in 必须是非空数组', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: 'active' }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: [] }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'status', operator: 'not_in', value: [null] }] }, ErrorCode.INVALID_VALUE);
  });

  it('select 字段值必须在预定义选项内', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'deleted' }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: ['active', 'deleted'] }] }, ErrorCode.INVALID_VALUE);
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: ['active', 'banned'] }] }, testConfig, testLimits)).not.toThrow();
  });

  it('date 字段必须是有效日期字符串', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'created_at', operator: '>=', value: 'not-a-date' }] }, ErrorCode.INVALID_VALUE);
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'created_at', operator: 'between', value: ['2024-01-01', '2024-12-31'] }] }, testConfig, testLimits)).not.toThrow();
  });

  it('对象值与布尔值应拒绝', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: { $gt: '' } }] }, ErrorCode.INVALID_VALUE);
    expectValidationError({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: true }] }, ErrorCode.INVALID_VALUE);
  });

  it('需要值的操作符值为 null/undefined 应拒绝；is_null 族不需要值', () => {
    expectValidationError({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: null }] }, ErrorCode.INVALID_VALUE);
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'email', operator: 'is_null', value: '' }] }, testConfig, testLimits)).not.toThrow();
    expect(() => validateQuery({ combinator: 'and', rules: [{ field: 'age', operator: 'is_not_null' }] }, testConfig, testLimits)).not.toThrow();
  });
});

describe('validateQuery：危险对象键', () => {
  it.each(['__proto__', 'constructor', 'prototype'])('包含危险键 %s 应拒绝', (key) => {
    const rule = JSON.parse(`{"field":"username","operator":"=","value":"x","${key}":{"a":1}}`);
    const err = expectValidationError({ combinator: 'and', rules: [rule] }, ErrorCode.INVALID_INPUT);
    expect(err.toJSON().error.details).toContain('$.rules[0]');
  });

  it('条件组上的危险键同样应拒绝', () => {
    const group = JSON.parse(`{"combinator":"and","rules":[{"field":"username","operator":"=","value":"x"}],"__proto__":{"a":1}}`);
    expectValidationError(group, ErrorCode.INVALID_INPUT);
  });
});
