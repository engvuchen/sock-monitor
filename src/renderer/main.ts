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
import { Aside, Content, Header, Layout } from 'tdesign-vue-next/es/layout'
import { Loading } from 'tdesign-vue-next/es/loading'
import { Menu, MenuItem } from 'tdesign-vue-next/es/menu'
import { Option, Select } from 'tdesign-vue-next/es/select'
import { Statistic } from 'tdesign-vue-next/es/statistic'
import { Switch } from 'tdesign-vue-next/es/switch'
import { Table } from 'tdesign-vue-next/es/table'
import { Tag } from 'tdesign-vue-next/es/tag'
import { Textarea } from 'tdesign-vue-next/es/textarea'
import App from './App.vue'
import './styles.css'

const app = createApp(App)
for (const component of [
  Alert, Aside, Button, Card, Col, Content, Descriptions, DescriptionsItem, Dialog, Empty, Form,
  FormItem, Header, Input, InputNumber, Layout, Loading, Menu, MenuItem, Option, Row, Select,
  Statistic, Switch, Table, Tag, Textarea,
]) app.use(component)
app.mount('#root')
