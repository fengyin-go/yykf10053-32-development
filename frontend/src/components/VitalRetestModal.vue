<template>
  <div v-if="row" class="modal-backdrop" :data-testid="mode === 'retest' ? 'retest-modal' : 'resume-modal'">
    <form class="modal" @submit.prevent="submit">
      <h3>{{ mode === 'retest' ? `登记复测：${row['体征编号']}` : `恢复半条草稿：${row['体征编号']}` }}</h3>
      <p class="modal-tip">
        <template v-if="mode === 'retest'">
          复测作为第二次独立书写事实保存，不覆盖 14:10 等先前已报出的值、时间和人员；达到严重差异阈值会自动转入「复测核对」。
        </template>
        <template v-else>
          按原编号继续办理，第一次书写时刻保留；补齐必填后转为「待确认」。
        </template>
      </p>

      <template v-if="mode === 'retest'">
        <label class="create-field">
          <span>心率读数（复测）</span>
          <input v-model="form['心率读数']" data-testid="retest-心率读数" required />
        </label>
        <label class="create-field">
          <span>血氧浓度（复测）</span>
          <input v-model="form['血氧浓度']" data-testid="retest-血氧浓度" required />
        </label>
        <label class="create-field">
          <span>实测时间（复测，如 14:15）</span>
          <input v-model="form['测量时间']" data-testid="retest-测量时间" required />
        </label>
        <label class="create-field">
          <span>复测/补报人员</span>
          <input v-model="form['负责人']" data-testid="retest-负责人" placeholder="中断期间补报新读数的人" />
        </label>
        <label class="create-field">
          <span>附注</span>
          <input v-model="form['附注']" data-testid="retest-附注" placeholder="如：电话中断返回后登记" />
        </label>
      </template>

      <template v-else>
        <label v-for="field in resumeFields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="form[field]" :data-testid="`resume-${field}`" :required="resumeRequired.includes(field)" />
        </label>
      </template>

      <div class="page-actions">
        <button class="btn" type="button" @click="emit('close')">取消</button>
        <button class="btn primary" type="submit" :data-testid="mode === 'retest' ? 'retest-submit' : 'resume-submit'">
          {{ mode === 'retest' ? '保存复测事实' : '补齐并继续办理' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { reactive, watch } from 'vue'

import type { EntryRow } from '@/data/types'
import { EDITABLE_FIELDS, REQUIRED_FIELDS } from '@/domain/vital'

const props = defineProps<{
  row: EntryRow | null
  mode: 'retest' | 'resume'
  open: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit', row: EntryRow, values: Record<string, string>): void
}>()

const resumeFields = EDITABLE_FIELDS
const resumeRequired = REQUIRED_FIELDS

const form = reactive<Record<string, string>>({
  心率读数: '',
  血氧浓度: '',
  测量时间: '',
  负责人: '',
  附注: '',
  体征编号: '',
})

watch(
  () => [props.open, props.row],
  () => {
    if (!props.open || !props.row) return
    if (props.mode === 'resume') {
      for (const field of resumeFields) {
        form[field] = String(props.row[field] ?? '')
      }
    } else {
      form['心率读数'] = ''
      form['血氧浓度'] = ''
      form['测量时间'] = ''
      form['负责人'] = ''
      form['附注'] = ''
    }
  },
  { immediate: true },
)

function submit() {
  if (!props.row) return
  emit('submit', props.row, { ...form })
}
</script>
