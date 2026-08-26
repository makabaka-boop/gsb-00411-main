<script setup lang="ts">
import { ref, computed } from 'vue';

const props = defineProps<{
  sql: string;
  params?: ReadonlyArray<string | number>;
  esQuery: object | null;
}>();

const activeTab = ref<'sql' | 'es'>('sql');
const copied = ref(false);

const formattedES = computed(() =>
  props.esQuery ? JSON.stringify(props.esQuery, null, 2) : ''
);

async function copyToClipboard(text: string) {
  if (!text) return;
  await navigator.clipboard.writeText(text);
  copied.value = true;
  setTimeout(() => copied.value = false, 2000);
}
</script>

<template>
  <div class="result-panel">
    <div class="tabs-bar">
      <div class="tabs">
        <button :class="['tab', { active: activeTab === 'sql' }]" @click="activeTab = 'sql'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <ellipse cx="12" cy="5" rx="9" ry="3"/>
            <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
          </svg>
          SQL
        </button>
        <button :class="['tab', { active: activeTab === 'es' }]" @click="activeTab = 'es'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/>
          </svg>
          ES DSL
        </button>
      </div>
    </div>

    <div class="code-wrapper">
      <div class="code-block">
        <div class="code-header">
          <div class="code-lang">
            <span class="lang-dot"></span>
            {{ activeTab === 'sql' ? 'SQL' : 'JSON' }}
          </div>
          <button
            class="copy-btn"
            @click="copyToClipboard(activeTab === 'sql' ? sql : formattedES)"
            :disabled="!(activeTab === 'sql' ? sql : formattedES)">
            <svg v-if="!copied" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2"/>
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20 6L9 17l-5-5"/>
            </svg>
            {{ copied ? '已复制' : '复制' }}
          </button>
        </div>
        <div class="code-body">
          <pre v-if="activeTab === 'sql'"><code>{{ sql || '-- 添加查询条件后自动生成 SQL 语句' }}</code></pre>
          <pre v-else><code>{{ formattedES || '// 添加查询条件后自动生成 ES DSL' }}</code></pre>
        </div>
        <div v-if="activeTab === 'sql' && params && params.length" class="params-block">
          <div class="params-title">绑定参数（与 $n 占位符顺序一致，用户值不进入 SQL 文本）</div>
          <div class="params-list">
            <span v-for="(p, i) in params" :key="i" class="param-chip">
              <b>${{ i + 1 }}</b>
              <span class="param-value">{{ typeof p === 'string' ? `"${p}"` : p }}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.result-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.tabs-bar {
  padding: 14px 18px;
  border-bottom: 1px solid var(--border, #e2e8f0);
}

.tabs {
  display: inline-flex;
  background: var(--bg-elevated, #f1f5f9);
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  padding: 3px;
}

.tab {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  background: transparent;
  border: none;
  border-radius: 6px;
  color: var(--text-muted, #94a3b8);
  cursor: pointer;
  transition: all 0.15s;
}

.tab svg { width: 15px; height: 15px; }

.tab:hover { color: var(--text-secondary, #475569); }

.tab.active {
  background: var(--bg-card, #fff);
  color: var(--text-primary, #0f172a);
  box-shadow: 0 1px 3px rgba(0,0,0,0.1);
}

.code-wrapper { padding: 16px; flex: 1; display: flex; flex-direction: column; }

.code-block {
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 10px;
  overflow: hidden;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: #1e293b;
  border-bottom: 1px solid #334155;
}

.code-lang {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: #94a3b8;
}

.lang-dot {
  width: 7px;
  height: 7px;
  background: #22c55e;
  border-radius: 50%;
}

.copy-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  background: #334155;
  border: 1px solid #475569;
  border-radius: 6px;
  color: #cbd5e1;
  cursor: pointer;
  transition: all 0.15s;
}

.copy-btn svg { width: 13px; height: 13px; }

.copy-btn:hover:not(:disabled) {
  background: #475569;
  color: #f1f5f9;
}

.copy-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.code-body {
  padding: 18px;
  overflow: auto;
  min-height: 180px;
  flex: 1;
}

pre { margin: 0; }

code {
  font-family: 'SF Mono', 'Fira Code', 'JetBrains Mono', Consolas, monospace;
  font-size: 13px;
  line-height: 1.8;
  color: #a5f3fc;
  white-space: pre-wrap;
  word-break: break-word;
}

.params-block {
  padding: 12px 16px;
  border-top: 1px solid #334155;
  background: #0f172a;
}

.params-title {
  font-size: 11px;
  font-weight: 700;
  color: #94a3b8;
  letter-spacing: 0.5px;
  margin-bottom: 8px;
}

.params-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.param-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 6px;
  font-size: 12px;
  color: #e2e8f0;
}

.param-chip b {
  color: #67e8f9;
  font-weight: 700;
}

.param-value {
  font-family: 'SF Mono', 'Fira Code', Consolas, monospace;
  word-break: break-all;
}

@media (max-width: 640px) {
  .tabs-bar { padding: 12px 14px; }
  .tabs { width: 100%; display: flex; }
  .tab { flex: 1; justify-content: center; padding: 8px 12px; }
  .code-wrapper { padding: 12px; }
  .code-body { padding: 14px; min-height: 140px; }
  code { font-size: 12px; }
}
</style>
