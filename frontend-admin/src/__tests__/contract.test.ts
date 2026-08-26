import { describe, it, expect } from 'vitest';
import { convertToBackendFormat } from '../utils/converter';
import { contractCases } from '../../../shared/contract-cases';

/**
 * 前端侧跨端契约一致性
 * ------------------------------------------------------------------
 * 断言：convertToBackendFormat(builderInput) 深度等于共享样例的 backendQuery。
 * 与后端 contract.test.ts 共用同一数据集，保证端到端语义一致。
 */

describe('跨端共享契约（前端）', () => {
  for (const c of contractCases) {
    it(`前端转换: ${c.name}`, () => {
      const result = convertToBackendFormat(c.builderInput);
      expect(result).toEqual(c.backendQuery);
    });
  }
});
