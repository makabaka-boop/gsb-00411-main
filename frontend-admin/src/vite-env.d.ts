/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

// vue3-advanced-query-builder 未随包提供类型声明，这里声明为 Vue 插件（app.use 安装）
declare module 'vue3-advanced-query-builder' {
  import type { Plugin } from 'vue'
  const AdvancedQueryBuilder: Plugin
  export default AdvancedQueryBuilder
}
