import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { convertToBackendFormat } from '../utils/converter';

interface ContractCase {
  name: string;
  frontendInput: unknown;
  ast: unknown;
  sql: string;
  params: unknown[];
  es: unknown;
}

// 跨端共享契约样例：本测试验证 frontendInput→ast，后端测试验证同一 ast→sql/params/es
const contractsUrl = new URL('../../../shared/contracts/expression-cases.json', import.meta.url);
const contracts = JSON.parse(readFileSync(fileURLToPath(contractsUrl), 'utf-8')) as { cases: ContractCase[] };

describe('跨端共享契约：前端组件输出 → 后端 AST', () => {
  it('契约样例非空', () => {
    expect(contracts.cases.length).toBeGreaterThan(0);
  });

  for (const contractCase of contracts.cases) {
    it(`[${contractCase.name}] 前端转换结果应与契约 AST 完全一致`, () => {
      expect(convertToBackendFormat(contractCase.frontendInput)).toEqual(contractCase.ast);
    });
  }
});
