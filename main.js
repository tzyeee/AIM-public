import App from './App.vue'

import AimLineChart from './components/aim-line-chart/aim-line-chart.vue'

import {
  createSSRApp
} from 'vue'

export function createApp() {
  const app = createSSRApp(App)

  app.component(
    'aim-line-chart',
    AimLineChart
  )

  return { app }
}