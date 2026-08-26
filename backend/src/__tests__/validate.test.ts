import { normalizeQuery } from '../query/normalize';
import { validateQuery, ValidationLimits } from '../query/validate';
import { buildSnapshot, FieldConfigSnapshot } from '../query/field-config';
import { AppError, ErrorCode } from '../errors';

const snapshot: FieldConfigSnapshot = buildSnapshot({
  fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'email', label: '邮箱', type: 'text' },
    { name: 'age', label: '年龄', type: 'number' },
    {
      name: 'status',
      label: '状态',
      type: 'select',
      options: [
        { value: 'active', label: '活跃' },
        { value: 'inactive', label: '未激活' },
        { value: 'banned', label: '已封禁' },
      ],
    },
  ],
  operators: [
    { name: '=', label: '等于', types: ['text', 'number', 'select'] },
    { name: '!=', label: '不等于', types: ['text', 'number', 'select'] },
    { name: '>', label: '大于', types: ['number'] },
    { name: 'contains', label: '包含', types: ['text'] },
    { name: 'is_null', label: '为空', types: ['text', 'number', 'select'] },
    { name: 'in', label: '在列表', types: ['text', 'number', 'select'] },
    { name: 'not_in', label: '不在列表', types: ['text', 'number', 'select'] },
    { name: 'between', label: '介于', types: ['number'] },
  ],
});

const limits: ValidationLimits = { maxDepth: 3, maxRulesPerGroup: 5, maxTotalNodes: 20 };

function run(input: unknown, l: ValidationLimits = limits) {
  return validateQuery(normalizeQuery(input), snapshot, l);
}

function expectCode(fn: () => unknown, code: ErrorCode, path?: string) {
  try {
    fn();
    throw new Error('expected to throw');
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (path !== undefined) expect((e as AppError).path).toBe(path);
  }
}

describe('validateQuery 基础校验', () => {
  it('合法查询返回冻结的 RuleGroup', () => {
    const out = run({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'x' }] });
    expect(out.combinator).toBe('and');
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.rules)).toBe(true);
  });

  it('拒绝未知字段', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'bad', operator: '=', value: 'x' }] }),
      ErrorCode.INVALID_FIELD,
      'root.rules[0]'
    );
  });

  it('拒绝非法逻辑符', () => {
    expectCode(
      () => run({ combinator: 'xor', rules: [{ field: 'username', operator: '=', value: 'x' }] }),
      ErrorCode.INVALID_COMBINATOR,
      'root'
    );
  });

  it('拒绝未知操作符', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'username', operator: 'NOPE', value: 'x' }] }),
      ErrorCode.INVALID_OPERATOR
    );
  });
});

describe('validateQuery 类型-操作符匹配', () => {
  it('text 字段不允许 > 操作符', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'username', operator: '>', value: 'x' }] }),
      ErrorCode.INVALID_OPERATOR
    );
  });

  it('number 字段不允许 contains 操作符', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'age', operator: 'contains', value: 'x' }] }),
      ErrorCode.INVALID_OPERATOR
    );
  });

  it('number 字段的值必须是有限数值', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: 'abc' }] }),
      ErrorCode.INVALID_VALUE
    );
  });
});

describe('validateQuery 值形状', () => {
  it('in 操作符需要非空数组', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: 'active' }] }),
      ErrorCode.INVALID_VALUE
    );
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: [] }] }),
      ErrorCode.INVALID_VALUE
    );
  });

  it('between 需要长度为 2 的数组', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [1] }] }),
      ErrorCode.INVALID_VALUE
    );
    const ok = run({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: [1, 2] }] });
    expect((ok.rules[0] as any).value).toEqual([1, 2]);
  });

  it('标量操作符不接受数组值', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: ['a', 'b'] }] }),
      ErrorCode.INVALID_VALUE
    );
  });

  it('select 字段值必须在选项枚举内', () => {
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'ghost' }] }),
      ErrorCode.INVALID_VALUE
    );
    const ok = run({ combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'active' }] });
    expect((ok.rules[0] as any).value).toBe('active');
  });

  it('拒绝非有限数值', () => {
    // JSON 无法直接表达 Infinity，构造已规范化对象结构测试
    expectCode(
      () => run({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: Number.POSITIVE_INFINITY }] }),
      ErrorCode.INVALID_VALUE
    );
  });

  it('无值操作符 is_null 不需要值', () => {
    const out = run({ combinator: 'and', rules: [{ field: 'email', operator: 'is_null' }] });
    expect((out.rules[0] as any).value).toBe('');
  });
});

describe('validateQuery 限制', () => {
  it('拒绝空条件组', () => {
    expectCode(() => run({ combinator: 'and', rules: [] }), ErrorCode.EMPTY_QUERY, 'root');
  });

  it('拒绝嵌套空条件组并给出路径', () => {
    expectCode(
      () =>
        run({
          combinator: 'and',
          rules: [{ field: 'age', operator: '=', value: 1 }, { combinator: 'or', rules: [] }],
        }),
      ErrorCode.EMPTY_QUERY,
      'root.rules[1]'
    );
  });

  it('超深嵌套被拒绝', () => {
    // maxDepth=3
    const deep: any = { combinator: 'and', rules: [{ field: 'age', operator: '=', value: 1 }] };
    let node = deep;
    for (let i = 0; i < 5; i++) {
      node.rules.push({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: 1 }] });
      node = node.rules[node.rules.length - 1];
    }
    expectCode(() => run(deep), ErrorCode.QUERY_TOO_DEEP);
  });

  it('单组规则过多被拒绝', () => {
    const rules = Array.from({ length: 6 }, () => ({ field: 'age', operator: '=', value: 1 }));
    expectCode(() => run({ combinator: 'and', rules }), ErrorCode.TOO_MANY_RULES, 'root');
  });

  it('节点总数超限被拒绝', () => {
    // maxTotalNodes=20，构造大量节点
    const rules = Array.from({ length: 5 }, () => ({
      combinator: 'and',
      rules: Array.from({ length: 5 }, () => ({ field: 'age', operator: '=', value: 1 })),
    }));
    expectCode(() => run({ combinator: 'and', rules }), ErrorCode.TOO_MANY_NODES);
  });
});

describe('validateQuery 净化与不可变', () => {
  it('对字符串值做 XSS 净化', () => {
    const out = run({
      combinator: 'and',
      rules: [{ field: 'username', operator: 'contains', value: '<script>alert(1)</script>hi' }],
    });
    expect((out.rules[0] as any).value).not.toContain('<script>');
  });

  it('不修改传入的规范化对象', () => {
    const normalized = normalizeQuery({
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'x' }],
    });
    const before = JSON.stringify(normalized);
    validateQuery(normalized, snapshot, limits);
    expect(JSON.stringify(normalized)).toBe(before);
  });
});
