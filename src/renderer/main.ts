import { createApp } from 'vue'
import 'tdesign-vue-next/es/style/index.css'
import { Alert } from 'tdesign-vue-next/es/alert'
import { Button } from 'tdesign-vue-next/es/button'
import { Card } from 'tdesign-vue-next/es/card'
import { Descriptions, DescriptionsItem } from 'tdesign-vue-next/es/descriptions'
import { Dialog } from 'tdesign-vue-next/es/dialog'
import { Empty } from 'tdesign-vue-next/es/empty'
import { Form, FormItem } from 'tdesign-vue-next/es/form'
import { Col, Row } from 'tdesign-vue-next/es/grid'
import { Input } from 'tdesign-vue-next/es/input'
import { InputNumber } from 'tdesign-vue-next/es/input-number'
import { Loading } from 'tdesign-vue-next/es/loading'
import { Option, Select } from 'tdesign-vue-next/es/select'
import { Switch } from 'tdesign-vue-next/es/switch'
import { Table } from 'tdesign-vue-next/es/table'
import { Tag } from 'tdesign-vue-next/es/tag'
import { Textarea } from 'tdesign-vue-next/es/textarea'
import App from './App.vue'
import './styles.css'

const app = createApp(App)
for (const component of [
  Alert, Button, Card, Col, Descriptions, DescriptionsItem, Dialog, Empty, Form,
  FormItem, Input, InputNumber, Loading, Option, Row, Select,
  Switch, Table, Tag, Textarea,
]) app.use(component)
app.mount('#root')
