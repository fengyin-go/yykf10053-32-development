<template>
  <div v-if="open" class="modal-backdrop" data-testid="cite-modal">
    <form class="modal cite-modal" @submit.prevent="submit">
      <h3>引用体征读数{{ report ? `：${report['简报编号']}` : '' }}</h3>
      <p class="modal-tip">
        只能引用非草稿体征（半成品草稿仅列为待核）。受理即生成不可变快照，状态为「待确认」，联确认前不改变体征待办。
      </p>

      <label class="create-field">
        <span>选择体征（展示两次读数事实与核对状态）</span>
        <select v-model="selectedId" data-testid="cite-select" required size="6">
          <option v-for="vital in vitals" :key="String(vital.id)" :value="Number(vital.id)">
            {{ vital['体征编号'] }} ｜ 初次 {{ vital['测量时间'] }} 心率 {{ vital['心率读数'] }}
            ｜ 读数{{ vital['读数次数'] }}次 ｜ 复测 {{ vital['复测时间'] }} ｜ {{ vital.status }}
          </option>
        </select>
      </label>

      <label class="create-field">
        <span>简报受理人</span>
        <input v-model="form['负责人']" data-testid="cite-负责人" />
      </label>
      <label class="create-field">
        <span>附注</span>
        <input v-model="form['附注']" data-testid="cite-附注" placeholder="如：第一次已受理的测量申请，本次引用待联确认" />
      </label>

      <div class="page-actions">
        <button class="btn" type="button" @click="emit('close')">取消</button>
        <button class="btn primary" data-testid="cite-submit" type="submit" :disabled="selectedId === null">
          受理引用（待确认）
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue'

import type { EntryRow } from '@/data/types'

const props = defineProps<{
  open: boolean
  report: EntryRow | null
  vitals: EntryRow[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit', report: EntryRow, vitalId: number, values: Record<string, string>): void
}>()

const selectedId = ref<number | null>(null)
const form = reactive<Record<string, string>>({ 负责人: '', 附注: '' })

watch(
  () => props.open,
  (open) => {
    if (open) {
      selectedId.value = props.vitals.length > 0 ? Number(props.vitals[0].id) : null
      form['负责人'] = String(props.report?.['负责人'] ?? '')
      form['附注'] = ''
    }
  },
)

function submit() {
  if (!props.report || selectedId.value === null) return
  emit('submit', props.report, selectedId.value, { ...form })
}
</script>
