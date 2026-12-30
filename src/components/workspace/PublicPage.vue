<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowLeft, RotateCw } from '@lucide/vue';
import KnoteMark from '@/components/KnoteMark.vue';
import Button from '@/components/ui/Button.vue';
import Badge from '@/components/ui/Badge.vue';
import Link from '@/components/ui/Link.vue';
import { PAGE_TYPE_LABELS } from '@/domain/workspace/constants';
import { normalizePages } from '@/domain/workspace/normalizers';
import type { PageType, WorkspacePage } from '@/domain/workspace/types';
import PublicContent from '@/components/document/PublicContent.vue';
import { renderPublicContent } from '@/lib/public-content';
import { setStartupSplash } from '@/lib/startup-splash';
import PublicEntries from './PublicEntries.vue';

const PublicWhiteboard = defineAsyncComponent(() => import('./PublicWhiteboard.vue'));
const PublicCode = defineAsyncComponent(() => import('./PublicCode.vue'));

interface PublicChild { title: string; type: PageType; url: string | null }
const token = window.location.pathname.split('/').filter(Boolean)[1] ?? '';
const page = ref<WorkspacePage | null>(null);
const children = ref<PublicChild[]>([]);
const html = ref('');
const loading = ref(true);
const failure = ref<'missing' | 'unavailable' | null>(null);
const isWhiteboard = computed(() => page.value?.type === 'whiteboard');
const pageTitle = computed(() => page.value?.title.trim() || 'Sin título');
let originalTitle = '';
let pendingRequest: AbortController | undefined;

async function load(): Promise<void> {
  if (pendingRequest) return;
  const request = new AbortController();
  pendingRequest = request;
  loading.value = true;
  failure.value = null;
  try {
    const response = await fetch(`/api/public/${encodeURIComponent(token)}`, {
      cache: 'no-store', credentials: 'omit', signal: request.signal,
    });
    if (request.signal.aborted) return;
    if (!response.ok) {
      failure.value = response.status === 404 ? 'missing' : 'unavailable';
      return;
    }
    const data = await response.json() as Record<string, unknown> & { children?: PublicChild[] };
    if (request.signal.aborted) return;
    const [published] = normalizePages([data]);
    if (!published) throw new Error('Invalid page');
    children.value = data.children ?? [];
    html.value = published.content && !['code', 'whiteboard'].includes(published.type) ? renderPublicContent(published.content, token) : '';
    page.value = published;
    document.title = `${pageTitle.value} · KNote`;
  } catch {
    if (!request.signal.aborted) failure.value = 'unavailable';
  } finally {
    pendingRequest = undefined;
    loading.value = false;
    setStartupSplash(false);
  }
}

function openWorkspace(): void { window.location.assign('/'); }

onMounted(() => {
  originalTitle = document.title;
  let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
  if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.append(robots); }
  robots.content = 'noindex, nofollow, noarchive';
  void load();
});
onBeforeUnmount(() => {
  pendingRequest?.abort();
  document.title = originalTitle;
});
</script>

<template>
  <main class="knote-public-page" :class="{ 'knote-public-page--board': isWhiteboard }">
    <header class="knote-public-topbar">
      <a href="/" class="knote-public-brand" aria-label="KNote">
        <KnoteMark /><strong>KNote</strong>
      </a>
      <strong v-if="isWhiteboard" class="knote-public-board-title">{{ pageTitle }}</strong>
      <span class="knote-public-readonly">Solo lectura</span>
    </header>

    <div v-if="loading" class="knote-public-message" role="status">Cargando página…</div>
    <section v-else-if="failure" class="knote-public-message knote-public-message--error" role="alert">
      <h1>{{ failure === 'missing' ? 'Página no disponible' : 'No se pudo cargar la página' }}</h1>
      <p>{{ failure === 'missing'
        ? 'El enlace puede ser incorrecto o la página puede haber vuelto a ser privada.'
        : 'La conexión con KNote falló. Puedes volver a intentar abrir este enlace.' }}</p>
      <Button v-if="failure === 'unavailable'" variant="solid" color="primary" size="sm" :prefix-icon="RotateCw" @click="load">Reintentar</Button>
      <Button v-else variant="soft" color="neutral" size="sm" :prefix-icon="ArrowLeft" @click="openWorkspace">Abrir KNote</Button>
    </section>
    <PublicWhiteboard v-else-if="page && isWhiteboard" :content="page.content" :title="pageTitle" :token="token" @invalid="failure = 'unavailable'" />
    <article v-else-if="page" class="knote-public-document" :class="{ 'knote-public-document--wide': page.type === 'board' || page.type === 'database' }">
      <img v-if="page.banner?.startsWith('knote-asset:')" class="knote-public-banner" :src="`/api/public/${encodeURIComponent(token)}/assets/${encodeURIComponent(page.banner.slice('knote-asset:'.length))}`" alt="" />
      <h1>{{ pageTitle }}</h1>
      <PublicCode v-if="page.type === 'code'" :code="page.content" />
      <PublicContent v-if="html" :key="token" :html="html" :token="token" />
      <ul v-if="page.type === 'folder'" class="knote-folder-list" aria-label="Páginas de la carpeta">
        <li v-for="(child, index) in children" :key="index">
          <Link v-if="child.url" :href="child.url" variant="text" size="md">{{ child.title || 'Sin título' }}</Link>
          <span v-else class="knote-public-private-child">{{ child.title || 'Sin título' }} <small>Privada</small></span>
          <Badge variant="outline" color="secondary" size="sm">{{ PAGE_TYPE_LABELS[child.type] }}</Badge>
        </li>
        <li v-if="!children.length" class="knote-empty-row">Esta carpeta está vacía.</li>
      </ul>
      <PublicEntries v-else-if="['board', 'database', 'tasks'].includes(page.type)" :page="page" :token="token" />
      <footer>Publicado con KNote</footer>
    </article>
  </main>
</template>
