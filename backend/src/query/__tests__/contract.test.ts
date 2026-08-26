import { readFileSync } from 'fs';
import { resolve } from 'path';
import { analyzeQuery } from '../pipeline';
import { convertToSQL } from '../sql';
import { convertToES } from '../es';
import { loadFieldsConfig } from '../../fields-loader';

interface ContractCase {
  name: string;
  frontendInput: unknown;
  ast: unknown;
  sql: string;
  params: unknown[];
  es: unknown;
}

// 跨端共享契约样例：前端测试用 frontendInput→ast 部分，本测试用 ast→sql/params/es 部分
const contracts = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../shared/contracts/expression-cases.json'), 'utf-8')
) as { cases: ContractCase[] };

describe('跨端共享契约：后端 AST → SQL/ES', () => {
  // 使用仓库真实字段配置，证明契约与交付配置一致
  const configData = loadFieldsConfig();

  it('契约样例非空', () => {
    expect(contracts.cases.length).toBeGreaterThan(0);
  });

  for (const contractCase of contracts.cases) {
    it(`[${contractCase.name}] SQL 与参数应匹配契约`, () => {
      const { ast } = analyzeQuery(contractCase.ast, { configData });
      expect(convertToSQL(ast, 'users')).toEqual({ sql: contractCase.sql, params: contractCase.params });
    });

    it(`[${contractCase.name}] ES DSL 应匹配契约`, () => {
      const { ast } = analyzeQuery(contractCase.ast, { configData });
      expect(convertToES(ast)).toEqual(contractCase.es);
    });
  }
});
