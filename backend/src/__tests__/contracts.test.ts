
import { convertToSql, convertToEs } from '../query/pipeline';
import { FieldConfigStore } from '../query/fields-store';
import { QueryLimits } from '../query/types';

// 与前端测试共用同一份契约文件（shared/contracts/query-contracts.json）
// 使用运行时 require 读取，避免跨目录 JSON 导入的编译约束
const contract = require('../../../shared/contracts/query-contracts.json') as {
  table: string;
  cases: Array<{
    id: string;
    description: string;
    ruleGroup: unknown;
    expect: {
      sql: string;
      params: Array<string | number>;
      es: Record<string, unknown>;
    };
  }>;
};

const store = new FieldConfigStore({
  filePath: 'fields-config.json',
  reader: () => JSON.stringify(require('../../fields-config.json')),
});
const snapshot = store.load();
const limits: QueryLimits = { maxDepth: 10, maxNodes: 200, maxRulesPerGroup: 50 };

describe('跨端共享契约（后端侧）', () => {
  it.each(contract.cases)('$id: $description', (c) => {
    const sqlResult = convertToSql(c.ruleGroup, {
      snapshot,
      limits,
      tableName: contract.table,
    });
    expect(sqlResult.sql).toBe(c.expect.sql);
    expect(sqlResult.params).toEqual(c.expect.params);

    const esResult = convertToEs(c.ruleGroup, { snapshot, limits });
    expect(esResult.query).toEqual(c.expect.es);
  });

  it('所有用例重复转换结果必须稳定', () => {
    for (const c of contract.cases) {
      const sql1 = convertToSql(c.ruleGroup, { snapshot, limits, tableName: contract.table });
      const sql2 = convertToSql(c.ruleGroup, { snapshot, limits, tableName: contract.table });
      expect(sql2).toEqual(sql1);

      const es1 = convertToEs(c.ruleGroup, { snapshot, limits });
      const es2 = convertToEs(c.ruleGroup, { snapshot, limits });
      expect(es2).toEqual(es1);
    }
  });

  it('injection-inputs: SQL 文本不得包含任何用户字面量', () => {
    const injectionCase = contract.cases.find((c) => c.id === 'injection-inputs')!;
    const result = convertToSql(injectionCase.ruleGroup, {
      snapshot,
      limits,
      tableName: contract.table,
    });
    expect(result.sql).not.toContain('DROP');
    expect(result.sql).not.toContain('100%');
    expect(result.sql).not.toContain("';");
    // 用户值全部在参数中
    expect(result.params).toContain("'; DROP TABLE users; --");
    expect(result.params).toContain('%100\\%%');
    // 占位符与参数一一对应
    const placeholders = result.sql.match(/\$\d+/g) ?? [];
    expect(placeholders).toHaveLength(result.params.length);
  });
});
