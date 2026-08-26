import { createApp } from 'vue'
import AdvancedQueryBuilder from 'vue3-advanced-query-builder'
import App from './App.vue'

const app = createApp(App)
app.use(AdvancedQueryBuilder)
app.mount('#app')
