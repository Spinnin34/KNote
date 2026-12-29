<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowRight, Check, FilePlus2, Plus } from '@lucide/vue';
import RibbedGlass from '@/components/home/RibbedGlass.vue';
import Button from '@/components/ui/Button.vue';
import Icon from '@/components/ui/Icon.vue';
import { pageIconOptions } from '@/domain/workspace/page-icons';
import { PAGE_TYPE_LABELS } from '@/domain/workspace/constants';
import { STARTERS, buildStarter, type StarterId } from '@/domain/workspace/starters';

const { first = false, busy = false } = defineProps<{
  /** Someone new also gets the choice of starting with nothing. */
  first?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{ pick: [id: StarterId | null] }>();

type Choice = StarterId | 'empty';
const choice = ref<Choice>(first ? 'empty' : 'personal');
const starter = computed(() => STARTERS.find((item) => item.id === choice.value) ?? null);
const contents = computed(() => {
  if (!starter.value) return [];
  return buildStarter(starter.value.id).pages.filter((page) => page.type !== 'folder').map((page) => ({
    id: page.id, title: page.title, type: PAGE_TYPE_LABELS[page.type],
    icon: pageIconOptions.find((option) => option.id === page.icon)?.icon,
  }));
});
const options = computed(() => [
  ...(first ? [{ id: 'empty' as Choice, label: 'Empezar sin nada', hint: 'Un espacio en blanco', cover: '' }] : []),
  ...STARTERS,
]);
</script>

<template>
  <div class="starter-frame"><div class="starter">
    <fieldset class="starter-options">
      <legend class="sr-only">Elige una plantilla</legend>
      <label v-for="option in options" :key="option.id" :data-checked="choice === option.id || undefined">
        <input v-model="choice" type="radio" name="knote-starter" :value="option.id" class="sr-only">
        <span class="starter-thumb" :style="option.cover ? { backgroundImage: `url('${option.cover}')` } : undefined"><Icon v-if="!option.cover" :icon="FilePlus2" size="sm" /></span>
        <span class="starter-name"><strong>{{ option.label }}</strong><small>{{ option.hint }}</small></span>
        <Icon v-if="choice === option.id" :icon="Check" size="sm" class="starter-check" />
      </label>
    </fieldset>

    <div class="starter-preview" aria-live="polite">
      <template v-if="starter">
        <div class="starter-cover" :style="{ backgroundImage: `url('${starter.cover}')` }" />
        <div class="starter-body">
          <h3>{{ starter.label }}</h3>
          <p>{{ starter.description }}</p>
          <ul>
            <li v-for="page in contents" :key="page.id"><Icon v-if="page.icon" :icon="page.icon" size="sm" /><span>{{ page.title }}</span><small>{{ page.type }}</small></li>
          </ul>
          <Button variant="solid" size="md" :prefix-icon="Plus" :loading="busy" @click="emit('pick', starter.id)">Usar esta plantilla</Button>
        </div>
      </template>
      <template v-else>
        <div class="starter-cover"><RibbedGlass /></div>
        <div class="starter-body">
          <h3>Tu espacio, en blanco</h3>
          <p>Sin páginas ni tareas de ejemplo. Escribe tu primera idea cuando quieras; las plantillas seguirán en el botón «Plantillas».</p>
          <Button variant="solid" size="md" :suffix-icon="ArrowRight" :loading="busy" @click="emit('pick', null)">Empezar sin nada</Button>
        </div>
      </template>
    </div>
  </div></div>
</template>

<style scoped>
.starter { display: grid; grid-template-columns: minmax(0, 1fr); overflow: hidden; border: 1px solid var(--knote-hairline); border-radius: 1.1rem; }
.starter-frame { container-type: inline-size; }
.starter-options { min-width: 0; margin: 0; padding: .5rem; border: 0; }
label { position: relative; display: flex; min-height: 3.6rem; align-items: center; gap: .8rem; padding: .4rem .7rem .4rem .45rem; border-radius: .75rem; cursor: pointer; transition: background-color var(--knote-dur-fast) ease; }
label:hover { background: var(--knote-hover-wash); }
label[data-checked] { background: var(--knote-hover-wash-strong); }
label:has(input:focus-visible) { outline: 2px solid var(--balsa-role-focus-ring); outline-offset: -2px; }
.starter-thumb { display: grid; width: 3.5rem; height: 2.7rem; flex: none; place-items: center; border-radius: .5rem; background: color-mix(in oklab, var(--balsa-role-foreground) 7%, transparent) center / cover; }
.starter-name { display: grid; min-width: 0; flex: 1; gap: .1rem; }
strong { font-size: .92rem; font-weight: 580; }
small { color: var(--balsa-role-secondary); font-size: .78rem; }
.starter-check { flex: none; color: var(--knote-red); }
.starter-preview { display: flex; min-width: 0; flex-direction: column; border-top: 1px solid var(--knote-hairline); }
.starter-cover { position: relative; isolation: isolate; overflow: hidden; height: 9.5rem; flex: none; background: center / cover; }
.starter-body { display: flex; flex: 1; flex-direction: column; align-items: flex-start; padding: 1.3rem 1.4rem 1.4rem; }
h3 { margin: 0; font-size: 1.45rem; font-weight: 600; letter-spacing: -.035em; line-height: 1.15; }
p { max-width: 34rem; margin: .5rem 0 1.2rem; color: var(--balsa-role-secondary); font-size: .92rem; line-height: 1.55; }
ul { display: grid; width: 100%; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: 0 1.5rem; margin: 0 0 1.3rem; padding: 0; list-style: none; }
li { display: flex; min-width: 0; align-items: center; gap: .6rem; padding: .5rem 0; border-top: 1px solid var(--knote-hairline); font-size: .87rem; }
li svg { flex: none; color: var(--knote-icon); }
li span { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container (min-width: 40rem) {
  .starter { min-height: 27rem; grid-template-columns: minmax(15rem, .72fr) minmax(0, 1.4fr); }
  .starter-options { border-right: 1px solid var(--knote-hairline); }
  .starter-preview { border-top: 0; }
}
</style>
