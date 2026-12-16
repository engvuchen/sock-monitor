import { createApp } from 'vue'
import 'tdesign-vue-next/es/style/index.css'
import { Alert } from 'tdesign-vue-next/es/alert'
import { Button } from 'tdesign-vue-next/es/button'
import { Card } from 'tdesign-vue-next/es/card'
import { Empty } from 'tdesign-vue-next/es/empty'
import { Input } from 'tdesign-vue-next/es/input'
import { Loading } from 'tdesign-vue-next/es/loading'
import { Tag } from 'tdesign-vue-next/es/tag'
import App from './App.vue'
import './tokens.css'
import './styles.css'

const app = createApp(App)
for (const component of [Alert, Button, Card, Empty, Input, Loading, Tag]) app.use(component)
app.mount('#root')
