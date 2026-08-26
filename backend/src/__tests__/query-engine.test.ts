import {
  createFieldConfigStore,
  normalizeQuery,
  NormalizationError,
  validateQueryOrThrow,
  createValidationContext,
  ValidationError,
  convertToSQL,
  convertToES,
  countNodes,
  getMaxDepth,
  cloneAST,
} from '../query-engine';
import { resolve } from 'path';

const configPath = resolve(__dirname, '../../fields-config.json');

function createTestStore() {
  return createFieldConfigStore(configPath, {
    info: () => {},
    error: () => {},
    warn: () => {},
  });
}

describe('FieldConfigStore', () => {
  let store: ReturnType<typeof createTestStore>;

  beforeEach(() => {
    store = createTestStore();
  });

  afterEach(() => {
    store.close();
  });

  it('应正确加载字段配置', () => {
    const fields = store.getFields();
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.find(f => f.name === 'username')).toBeDefined();
    expect(fields.find(f => f.name === 'age')).toBeDefined();
  });

  it('应正确加载操作符配置', () => {
    const operators = store.getOperators();
    expect(operators.length).toBeGreaterThan(0);
    expect(operators.find(op => op.name === '=')).toBeDefined();
    expect(operators.find(op => op.name === 'contains')).toBeDefined();
  });

  it('应返回字段和操作符的 Map', () => {
    const fieldMap = store.getFieldMap();
    expect(fieldMap.get('username')?.type).toBe('text');
    expect(fieldMap.get('age')?.type).toBe('number');

    const opMap = store.getOperatorMap();
    expect(opMap.get('=')?.types).toContain('text');
    expect(opMap.get('>')?.types).toContain('number');
  });

  it('配置加载失败时应保留空配置（初始加载）', () => {
    const badStore = createFieldConfigStore('/nonexistent/path.json', {
      info: () => {},
      error: () => {},
      warn: () => {},
    });
    expect(badStore.getFields()).toEqual([]);
    expect(badStore.getOperators()).toEqual([]);
    badStore.close();
  });

  it('reload 失败时应保留上一份有效配置', () => {
    const fieldsBefore = store.getFields();
    const operatorsBefore = store.getOperators();
    expect(fieldsBefore.length).toBeGreaterThan(0);

    const originalRead = require('fs').readFileSync;
    require('fs').readFileSync = () => {
      throw new Error('模拟文件读取失败');
    };

    store.reload();

    require('fs').readFileSync = originalRead;

    expect(store.getFields()).toEqual(fieldsBefore);
    expect(store.getOperators()).toEqual(operatorsBefore);
  });

  it('getConfig 应返回配置副本，修改不影响内部状态', () => {
    const config1 = store.getConfig();
    config1.fields.push({ name: 'hacked', label: 'Hacked', type: 'text' });

    const config2 = store.getConfig();
    expect(config2.fields.find(f => f.name === 'hacked')).toBeUndefined();
  });
});

describe('Normalizer', () => {
  it('应规范化简单查询', () => {
    const ast = normalizeQuery({
      combinator: 'AND',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    });
    expect(ast.combinator).toBe('and');
    expect(ast.rules).toHaveLength(1);
  });

  it('应拒绝空条件组', () => {
    expect(() => normalizeQuery({ combinator: 'and', rules: [] })).toThrow(NormalizationError);
  });

  it('应检测危险对象键 __proto__', () => {
    try {
      normalizeQuery({
        combinator: 'and',
        rules: [
          {
            field: 'username',
            operator: '=',
            value: 'test',
            __proto__: { polluted: true },
          },
        ],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(NormalizationError);
      expect((err as NormalizationError).code).toBe('DANGEROUS_KEY');
    }
  });

  it('应检测危险对象键 constructor', () => {
    try {
      normalizeQuery({
        combinator: 'and',
        rules: [
          {
            field: 'username',
            operator: '=',
            value: 'test',
            constructor: { polluted: true },
          },
        ],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(NormalizationError);
      expect((err as NormalizationError).code).toBe('DANGEROUS_KEY');
    }
  });

  it('应拒绝非有限数值 NaN', () => {
    try {
      normalizeQuery({
        combinator: 'and',
        rules: [{ field: 'age', operator: '=', value: NaN }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(NormalizationError);
      expect((err as NormalizationError).code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('应拒绝非有限数值 Infinity', () => {
    try {
      normalizeQuery({
        combinator: 'and',
        rules: [{ field: 'age', operator: '=', value: Infinity }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(NormalizationError);
      expect((err as NormalizationError).code).toBe('NON_FINITE_NUMBER');
    }
  });

  it('应深拷贝输入，不修改原始对象', () => {
    const input = {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    };
    const ast = normalizeQuery(input);
    (ast.rules[0] as any).field = 'hacked';
    expect((input.rules[0] as any).field).toBe('username');
  });

  it('应正确计算节点数和深度', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            {
              combinator: 'and',
              rules: [{ field: 'level', operator: '=', value: 1 }],
            },
          ],
        },
      ],
    });
    expect(countNodes(ast)).toBe(6);
    expect(getMaxDepth(ast)).toBe(2);
  });
});

describe('Validator', () => {
  let store: ReturnType<typeof createTestStore>;

  beforeEach(() => {
    store = createTestStore();
  });

  afterEach(() => {
    store.close();
  });

  function validate(input: unknown, options?: { maxDepth?: number; maxNodes?: number; maxRulesPerGroup?: number }) {
    const ast = normalizeQuery(input);
    const ctx = createValidationContext(
      store.getFieldMap(),
      store.getOperatorMap(),
      {
        maxDepth: options?.maxDepth ?? 10,
        maxNodes: options?.maxNodes ?? 500,
        maxRulesPerGroup: options?.maxRulesPerGroup ?? 50,
      }
    );
    return validateQueryOrThrow(ast, ctx);
  }

  it('应接受有效查询', () => {
    expect(() =>
      validate({
        combinator: 'and',
        rules: [{ field: 'username', operator: '=', value: 'test' }],
      })
    ).not.toThrow();
  });

  it('应拒绝未知字段', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'nonexistent', operator: '=', value: 'x' }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('UNKNOWN_FIELD');
      expect((err as ValidationError).path).toContain('field');
    }
  });

  it('应拒绝未知操作符', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'username', operator: 'UNKNOWN', value: 'x' }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('UNKNOWN_OPERATOR');
    }
  });

  it('应拒绝字段类型不匹配的操作符', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'username', operator: '>', value: 5 }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('OPERATOR_TYPE_MISMATCH');
    }
  });

  it('应拒绝数字字段的字符串值', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'age', operator: '=', value: 'not-a-number' }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('TYPE_MISMATCH');
    }
  });

  it('应拒绝无效的 select 选项', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'status', operator: '=', value: 'invalid-option' }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('INVALID_OPTION');
    }
  });

  it('应拒绝过深嵌套', () => {
    const deepQuery = createDeepNestedQuery(15);
    try {
      validate(deepQuery, { maxDepth: 5 });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('QUERY_TOO_DEEP');
    }
  });

  it('应拒绝超过节点总数限制', () => {
    const manyRules = [];
    for (let i = 0; i < 100; i++) {
      manyRules.push({ field: 'username', operator: '=', value: `v${i}` });
    }
    try {
      validate(
        { combinator: 'and', rules: manyRules },
        { maxNodes: 10, maxRulesPerGroup: 200 }
      );
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('TOO_MANY_NODES');
    }
  });

  it('应拒绝空的 in 值列表', () => {
    try {
      validate({
        combinator: 'and',
        rules: [{ field: 'status', operator: 'in', value: [] }],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('EMPTY_VALUE_LIST');
    }
  });

  it('应拒绝 between 只有一个值', () => {
    expect(() => validate({
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18] }],
    })).toThrow();
  });

  it('错误路径应指向出错节点', () => {
    try {
      validate({
        combinator: 'and',
        rules: [
          { field: 'age', operator: '>', value: 18 },
          {
            combinator: 'or',
            rules: [
              { field: 'status', operator: '=', value: 'active' },
              { field: 'nonexistent', operator: '=', value: 'x' },
            ],
          },
        ],
      });
      fail('应抛出错误');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).path).toBe('rules[1].rules[1].field');
    }
  });
});

describe('SQL Emitter', () => {
  it('应生成参数化 SQL 和有序参数', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
        { field: 'status', operator: 'in', value: ['active', 'inactive'] },
      ],
    });

    const result = convertToSQL(ast, { tableName: 'users' });
    expect(result.sql).toContain('$1');
    expect(result.sql).toContain('$2');
    expect(result.sql).toContain('$3');
    expect(result.sql).toContain('$4');
    expect(result.params).toEqual(['test', 18, 'active', 'inactive']);
  });

  it('参数顺序应按树的遍历顺序确定', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            { field: 'status', operator: '=', value: 'banned' },
          ],
        },
      ],
    });

    const result = convertToSQL(ast);
    expect(result.params).toEqual([18, 'active', 'banned']);
  });

  it('重复转换应产生相同结果', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: 'between', value: [18, 30] },
      ],
    });

    const result1 = convertToSQL(ast);
    const result2 = convertToSQL(ast);
    expect(result1).toEqual(result2);
  });
});

describe('ES Emitter', () => {
  it('应正确生成 ES DSL', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'age', operator: '>', value: 18 },
      ],
    });

    const result = convertToES(ast);
    expect(result.query).toHaveProperty('bool.must');
    expect((result.query as any).bool.must).toHaveLength(2);
  });
});

describe('AST utilities', () => {
  it('cloneAST 应创建深拷贝', () => {
    const ast = normalizeQuery({
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: 'test' },
        {
          combinator: 'or',
          rules: [{ field: 'age', operator: '>', value: 18 }],
        },
      ],
    });

    const cloned = cloneAST(ast);
    (cloned.rules[0] as any).field = 'hacked';
    expect((ast.rules[0] as any).field).toBe('username');
  });
});

function createDeepNestedQuery(depth: number): unknown {
  if (depth <= 0) {
    return {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'deep' }],
    };
  }
  return {
    combinator: 'and',
    rules: [createDeepNestedQuery(depth - 1)],
  };
}
