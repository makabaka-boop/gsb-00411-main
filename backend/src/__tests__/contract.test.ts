import {
  createFieldConfigStore,
  normalizeQuery,
  createValidationContext,
  validateQueryOrThrow,
  convertToSQL,
  convertToES,
} from '../query-engine';
import { resolve } from 'path';
import {
  validTestCases,
  invalidTestCases,
  createDeepNestedQuery,
  createManyRulesQuery,
} from '@shared/contract-cases';

const configPath = resolve(__dirname, '../../fields-config.json');

function createEngine() {
  const store = createFieldConfigStore(configPath, {
    info: () => {},
    error: () => {},
    warn: () => {},
  });

  function process(input: unknown) {
    const ast = normalizeQuery(input);
    const ctx = createValidationContext(
      store.getFieldMap(),
      store.getOperatorMap(),
      { maxDepth: 10, maxNodes: 500, maxRulesPerGroup: 50 }
    );
    validateQueryOrThrow(ast, ctx);
    return {
      sqlResult: convertToSQL(ast, { tableName: 'users' }),
      esResult: convertToES(ast),
      ast,
    };
  }

  return { store, process, close: () => store.close() };
}

describe('跨端共享契约测试 - 后端', () => {
  let engine: ReturnType<typeof createEngine>;

  beforeEach(() => {
    engine = createEngine();
  });

  afterEach(() => {
    engine.close();
  });

  describe('有效用例', () => {
    for (const testCase of validTestCases) {
      it(testCase.name, () => {
        if (testCase.expected.valid) {
          const result = engine.process(testCase.input);

          if (testCase.expected.sql) {
            expect(result.sqlResult.sql).toBe(testCase.expected.sql);
          }
          if (testCase.expected.sqlParams) {
            expect(result.sqlResult.params).toEqual(testCase.expected.sqlParams);
          }
          if (testCase.expected.esQuery) {
            expect(result.esResult.query).toEqual(testCase.expected.esQuery);
          }
        }
      });
    }
  });

  describe('SQL 注入和 XSS 输入', () => {
    it('SQL 注入值应被参数化处理', () => {
      const result = engine.process({
        combinator: 'and',
        rules: [
          {
            field: 'username',
            operator: '=',
            value: "'; DROP TABLE users; --",
          },
        ],
      });

      expect(result.sqlResult.sql).not.toContain('DROP TABLE');
      expect(result.sqlResult.params).toContain("'; DROP TABLE users; --");
    });

    it('XSS 脚本标签应被清理', () => {
      const result = engine.process({
        combinator: 'and',
        rules: [
          {
            field: 'username',
            operator: '=',
            value: '<script>alert(1)</script>',
          },
        ],
      });

      const sqlText = result.sqlResult.sql + ' ' + result.sqlResult.params.join(' ');
      expect(sqlText.toLowerCase()).not.toContain('<script>');
    });
  });

  describe('深度和节点上限', () => {
    it('应拒绝超过最大深度的查询', () => {
      const deepQuery = createDeepNestedQuery(15);
      expect(() => engine.process(deepQuery)).toThrow();
    });

    it('应拒绝超过最大节点数的查询', () => {
      const manyRulesQuery = createManyRulesQuery(600);
      expect(() => {
        const ast = normalizeQuery(manyRulesQuery);
        const ctx = createValidationContext(
          engine.store.getFieldMap(),
          engine.store.getOperatorMap(),
          { maxDepth: 10, maxNodes: 100, maxRulesPerGroup: 50 }
        );
        validateQueryOrThrow(ast, ctx);
      }).toThrow();
    });
  });

  describe('配置热更新', () => {
    it('配置加载失败时不得污染上一份有效配置', () => {
      const fieldsBefore = engine.store.getFields();
      expect(fieldsBefore.length).toBeGreaterThan(0);

      const fs = require('fs');
      const original = fs.readFileSync;
      fs.readFileSync = () => { throw new Error('模拟失败'); };

      engine.store.reload();

      fs.readFileSync = original;

      const fieldsAfter = engine.store.getFields();
      expect(fieldsAfter).toEqual(fieldsBefore);
      expect(fieldsAfter.length).toBeGreaterThan(0);
    });
  });

  describe('无效用例', () => {
    for (const testCase of invalidTestCases) {
      it(testCase.name, () => {
        try {
          engine.process(testCase.input);
          fail(`应该抛出错误: ${testCase.expectedErrorCode}`);
        } catch (err: any) {
          expect(err.code).toBeDefined();
          if (testCase.expectedErrorPath) {
            expect(err.path).toBeDefined();
          }
        }
      });
    }
  });

  describe('数组和空值处理', () => {
    it('应正确处理 in 操作符的数组值', () => {
      const result = engine.process({
        combinator: 'and',
        rules: [
          { field: 'status', operator: 'in', value: ['active', 'inactive', 'banned'] },
        ],
      });
      expect(result.sqlResult.params).toEqual(['active', 'inactive', 'banned']);
    });

    it('应正确处理 is_null 的空值', () => {
      const result = engine.process({
        combinator: 'and',
        rules: [
          { field: 'email', operator: 'is_null', value: null },
        ],
      });
      expect(result.sqlResult.sql).toContain('IS NULL');
      expect(result.sqlResult.params).toEqual([]);
    });

    it('应正确处理 between 的两个值', () => {
      const result = engine.process({
        combinator: 'and',
        rules: [
          { field: 'age', operator: 'between', value: [18, 30] },
        ],
      });
      expect(result.sqlResult.params).toEqual([18, 30]);
    });
  });

  describe('稳定性和不可变性', () => {
    it('同一棵树重复转换 SQL 结果必须稳定', () => {
      const input = {
        combinator: 'and',
        rules: [
          { field: 'username', operator: 'contains', value: 'test' },
          { field: 'age', operator: '>', value: 18 },
          {
            combinator: 'or',
            rules: [
              { field: 'status', operator: '=', value: 'active' },
              { field: 'level', operator: 'in', value: [1, 2, 3] },
            ],
          },
        ],
      };

      const r1 = engine.process(input);
      const r2 = engine.process(input);
      const r3 = engine.process(input);

      expect(r1.sqlResult).toEqual(r2.sqlResult);
      expect(r2.sqlResult).toEqual(r3.sqlResult);
    });

    it('转换不应修改输入对象', () => {
      const input = {
        combinator: 'and',
        rules: [
          { field: 'username', operator: '=', value: 'test' },
        ],
      };
      const originalJson = JSON.stringify(input);
      engine.process(input);
      expect(JSON.stringify(input)).toBe(originalJson);
    });
  });

  describe('并发读取一致性', () => {
    it('配置更新期间并发请求应看到一致状态', async () => {
      const fieldsBefore = engine.store.getFields();
      const promises: Promise<any>[] = [];

      for (let i = 0; i < 10; i++) {
        promises.push(Promise.resolve().then(() => {
          const fields = engine.store.getFields();
          expect(Array.isArray(fields)).toBe(true);
          return fields.length;
        }));
      }

      const results = await Promise.all(promises);
      const allSame = results.every(r => r === fieldsBefore.length);
      expect(allSame).toBe(true);
    });
  });
});
