import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import { createPinia } from 'pinia'
import router from './router'
import vuetify from './plugins/vuetify'
import highcharts from './plugins/highcharts'
import { installAuthInterceptor } from './plugins/authInterceptor'
import { useAuthStore } from './stores/auth'

const app=createApp(App)
app.use(createPinia())
app.use(router)
installAuthInterceptor(router, useAuthStore())
app.use(vuetify)
highcharts(app)
app.mount('#app')

// createApp(App).mount('#app')
