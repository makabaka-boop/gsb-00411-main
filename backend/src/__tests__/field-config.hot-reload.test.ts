import { writeFileSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  reloadFieldConfig,
  getSnapshot,
  __resetForTest,
} from '../query/field-config';

/**
 * 配置热更新 & 并发读取
 * ------------------------------------------------------------------
 * 验证：
 *  - 加载失败时不污染上一份有效配置；
 *  - 并发读取始终看到某一份完整快照（原子替换），不会看到半更新态。
 */

describe('field-config 热更新与并发', () => {
  let dir: string;
  let configPath: string;
  const originalEnv = process.env.FIELDS_CONFIG_PATH;

  const validConfig = {
    fields: [{ name: 'username', label: '用户名', type: 'text' }],
    operators: [{ name: '=', label: '等于', types: ['text'] }],
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fields-cfg-'));
    configPath = join(dir, 'fields-config.json');
    process.env.FIELDS_CONFIG_PATH = configPath;
    __resetForTest();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    __resetForTest();
    if (originalEnv === undefined) {
      delete process.env.FIELDS_CONFIG_PATH;
    } else {
      process.env.FIELDS_CONFIG_PATH = originalEnv;
    }
  });

  it('应加载合法配置', () => {
    writeFileSync(configPath, JSON.stringify(validConfig));
    const snap = reloadFieldConfig();
    expect(snap.fieldTypeByName.get('username')).toBe('text');
  });

  it('加载失败时保留上一份有效配置', () => {
    writeFileSync(configPath, JSON.stringify(validConfig));
    reloadFieldConfig();
    const good = getSnapshot();
    expect(good.fields).toHaveLength(1);

    // 写入损坏的 JSON 并热更新
    writeFileSync(configPath, '{ this is not valid json');
    const afterBad = reloadFieldConfig();
    // 仍是上一份有效快照，未被污染
    expect(afterBad).toBe(good);
    expect(afterBad.fields).toHaveLength(1);
    expect(afterBad.fieldTypeByName.get('username')).toBe('text');
  });

  it('结构非法（缺 operators）时也不污染旧配置', () => {
    writeFileSync(configPath, JSON.stringify(validConfig));
    reloadFieldConfig();
    const good = getSnapshot();

    writeFileSync(configPath, JSON.stringify({ fields: [] })); // 缺 operators
    const after = reloadFieldConfig();
    expect(after).toBe(good);
    expect(after.fields).toHaveLength(1);
  });

  it('并发读取永远看到完整快照（切换期间无半更新态）', async () => {
    writeFileSync(configPath, JSON.stringify(validConfig));
    reloadFieldConfig();

    const secondConfig = {
      fields: [
        { name: 'username', label: '用户名', type: 'text' },
        { name: 'age', label: '年龄', type: 'number' },
      ],
      operators: [
        { name: '=', label: '等于', types: ['text', 'number'] },
        { name: '>', label: '大于', types: ['number'] },
      ],
    };

    // 并发读取者：反复取快照并断言其内部一致性
    const reader = async () => {
      for (let i = 0; i < 200; i++) {
        const snap = getSnapshot();
        // 快照自洽：每个字段都能在 fieldTypeByName 中找到，无中间态
        for (const f of snap.fields) {
          expect(snap.fieldTypeByName.get(f.name)).toBe(f.type);
        }
        // 字段数只可能是 1（第一份）或 2（第二份），绝不会是半更新
        expect([1, 2]).toContain(snap.fields.length);
        await Promise.resolve();
      }
    };

    // 并发写入者：反复在两份配置间切换并热更新
    const writer = async () => {
      for (let i = 0; i < 50; i++) {
        writeFileSync(configPath, JSON.stringify(i % 2 === 0 ? secondConfig : validConfig));
        reloadFieldConfig();
        await Promise.resolve();
      }
    };

    await Promise.all([reader(), reader(), writer()]);
  });
});
