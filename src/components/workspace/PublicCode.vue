<script setup lang="ts">
import { computed } from 'vue';
import { pythonLanguage } from '@codemirror/lang-python';
import { classHighlighter, highlightCode } from '@lezer/highlight';

const props = defineProps<{ code: string }>();
const lines = computed(() => {
  const result: { text: string; classes: string }[][] = [[]];
  highlightCode(props.code, pythonLanguage.parser.parse(props.code), classHighlighter,
    (text, classes) => { result.at(-1)!.push({ text, classes }); },
    () => { result.push([]); });
  return result;
});
</script>

<template>
  <pre class="knote-public-code" tabindex="0" aria-label="Código Python"><code><span v-for="(line, index) in lines" :key="index" class="knote-public-code-line"><span v-for="(part, position) in line" :key="position" :class="part.classes">{{ part.text }}</span>{{ '\n' }}</span></code></pre>
</template>

<style>
.knote-public-code {
  margin: 0;
  padding: 1.1rem 0;
  overflow-x: auto;
  border: 1px solid var(--balsa-role-border);
  border-radius: .8rem;
  background: var(--balsa-role-surface);
  color: var(--balsa-role-code-foreground);
  font: .86rem/1.7 var(--balsa-font-mono, "Cascadia Code", Consolas, monospace);
  tab-size: 4;
  counter-reset: line;
}
.knote-public-code-line { display: block; padding-right: 1.1rem; }
.knote-public-code-line::before {
  display: inline-block;
  width: 3.2rem;
  padding-right: 1.1rem;
  color: var(--balsa-role-secondary);
  text-align: right;
  content: counter(line);
  counter-increment: line;
  user-select: none;
}
.knote-public-code .tok-keyword { color: color-mix(in oklab, var(--balsa-role-accent) 68%, var(--balsa-role-code-foreground)); font-weight: 650; }
.knote-public-code :is(.tok-string, .tok-string2) { color: color-mix(in oklab, var(--balsa-role-success) 68%, var(--balsa-role-code-foreground)); }
.knote-public-code :is(.tok-number, .tok-bool) { color: color-mix(in oklab, var(--balsa-role-warning) 72%, var(--balsa-role-code-foreground)); }
.knote-public-code .tok-comment { color: color-mix(in oklab, var(--balsa-role-code-foreground) 65%, transparent); font-style: italic; }
.knote-public-code :is(.tok-definition, .tok-className, .tok-typeName) { color: color-mix(in oklab, var(--balsa-role-accent) 58%, var(--balsa-role-code-foreground)); }
</style>
