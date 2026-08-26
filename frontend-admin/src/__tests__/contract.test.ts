import { describe, it, expect } from 'vitest';
import { convertToBackendFormat, isQueryValid, countRules } from '../utils/converter';
// 与后端测试共用同一份契约文件（shared/contracts/query-contracts.json）
import contractRaw from '../../../shared/contracts/query-contracts.json';

interface ContractCase {
  id: string;
  description: string;
  builderOutput: unknown;
  ruleGroup: unknown;
}

const contract = contractRaw as { version: number; cases: ContractCase[] };

describe('跨端共享契约（前端侧）', () => {
  it.each(contract.cases)('$id: $description', (c) => {
    expect(convertToBackendFormat(c.builderOutput)).toEqual(c.ruleGroup);
  });

  it('所有契约样例都应被判定为有效查询且规则数 >= 1', () => {
    for (const c of contract.cases) {
      expect(isQueryValid(c.builderOutput)).toBe(true);
      expect(countRules(c.builderOutput)).toBeGreaterThanOrEqual(1);
    }
  });

  it('转换结果应不可变（冻结），且不修改组件原始输出', () => {
    const c = contract.cases.find((item) => item.id === 'nested-mixed')!;
    const raw = JSON.parse(JSON.stringify(c.builderOutput));
    const before = JSON.stringify(raw);

    const result = convertToBackendFormat(raw);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.rules)).toBe(true);
    expect(() => {
      (result.rules as Array<unknown>).push({});
    }).toThrow();

    // 输入保持原样
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('同一输入重复转换结果稳定', () => {
    for (const c of contract.cases) {
      const first = convertToBackendFormat(c.builderOutput);
      const second = convertToBackendFormat(c.builderOutput);
      expect(second).toEqual(first);
    }
  });
});
