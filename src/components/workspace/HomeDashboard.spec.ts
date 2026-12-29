import { mount } from '@vue/test-utils';
import { FileText } from '@lucide/vue';
import { describe, expect, it } from 'vitest';
import HomeDashboard from '@/components/workspace/HomeDashboard.vue';
import type { WorkspacePage } from '@/domain/workspace/types';

const project: WorkspacePage = {
  id: 'project-new',
  title: 'Proyecto nuevo',
  type: 'board',
  parentId: null,
  content: '',
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
  entries: [],
};

const recentFolder: WorkspacePage = {
  ...project,
  id: 'folder-work',
  title: 'Trabajo',
  type: 'folder',
};

function mountDashboard() {
  return mount(HomeDashboard, {
    props: {
      dateLabel: 'sábado, 31 de octubre',
      greeting: 'Buenos días',
      todayDoneCount: 0,
      todayTasks: [{ id: 'today-1', title: 'Revisar el espacio', done: false, group: 'Trabajo' }],
      pages: [{ ...project, parentId: recentFolder.id }, recentFolder],
      focusProject: project,
      projectCompletion: 0,
      pageIcon: () => FileText,
      pageIconStyle: () => ({}),
      pageTypeLabel: (type: string) => type,
      formatRelative: () => 'hace un momento',
      quickCapture: '',
    },
  });
}

describe('HomeDashboard', () => {
  it('uses workspace data instead of personal or sample names', () => {
    const wrapper = mountDashboard();

    expect(wrapper.text()).toContain('Buenos días');
    expect(wrapper.text()).toContain('Proyecto nuevo');
    expect(wrapper.text()).not.toContain('Ahmed');
    expect(wrapper.text()).not.toContain('BiteCraft');
    expect(wrapper.text()).not.toContain('Abyss Ideas');
  });

  it('navigates to the supplied recent folder and project', async () => {
    const wrapper = mountDashboard();

    await wrapper.get('a[href="#folder-work"]').trigger('click');
    await wrapper.get('a[href="#project-new"]').trigger('click');

    expect(wrapper.emitted('select-page')).toEqual([['folder-work'], ['project-new']]);
  });

  it('keeps quick capture available when the workspace is empty', async () => {
    const wrapper = mountDashboard();
    await wrapper.setProps({ todayTasks: [], pages: [], focusProject: null });
    expect(wrapper.text()).toContain('No tienes tareas para hoy');
    expect(wrapper.text()).toContain('crea tu primera página');
    await wrapper.get('.knote-home-heading button').trigger('click');
    expect(wrapper.emitted('create-page')).toHaveLength(1);
    expect(wrapper.find('#quick-capture').exists()).toBe(true);
  });

  it('lets someone new start with nothing or with a template', async () => {
    const wrapper = mountDashboard();
    expect(wrapper.find('.starter').exists()).toBe(false);
    await wrapper.setProps({ firstTime: true, todayTasks: [], pages: [], focusProject: null });
    expect(wrapper.find('.knote-dashboard-grid').exists()).toBe(false);
    await wrapper.get('.starter-body button').trigger('click');
    await wrapper.get('input[value="viaje"]').setValue();
    expect(wrapper.get('.starter-preview').text()).toContain('Itinerario');
    await wrapper.get('.starter-body button').trigger('click');
    expect(wrapper.emitted('pick-starter')).toEqual([[null], ['viaje']]);
  });

  it('only captures nonempty ideas on a deliberate Enter', async () => {
    const wrapper = mountDashboard();
    const input = wrapper.get('#quick-capture');
    await input.trigger('keydown', { key: 'Enter' });
    await wrapper.setProps({ quickCapture: 'Revisar el borrador' });
    await input.trigger('keydown', { key: 'Enter', isComposing: true });
    await input.trigger('keydown', { key: 'Enter', repeat: true });
    expect(wrapper.emitted('capture-quick-note')).toBeUndefined();
    await input.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('capture-quick-note')).toHaveLength(1);
  });

  it('filters favorites and emits changes without opening the page', async () => {
    const wrapper = mountDashboard();
    await wrapper.get('.knote-home-star').trigger('click');
    expect(wrapper.emitted('toggle-favorite')?.[0]?.[0]).toMatchObject({ id: project.id });
    expect(wrapper.emitted('select-page')).toBeUndefined();
    await wrapper.findAll('[role="tab"]')[1].trigger('click');
    expect(wrapper.text()).toContain('Marca una página');
    await wrapper.setProps({ pages: [project, { ...recentFolder, favorite: true }] });
    expect(wrapper.get('.knote-recent-list').text()).toContain('Trabajo');
    expect(wrapper.get('.knote-recent-list').text()).not.toContain('Proyecto nuevo');
  });

  it('adds a trimmed task once and lets the user remove a task', async () => {
    const wrapper = mountDashboard();
    const input = wrapper.get('#today-task');
    await input.setValue('   ');
    await input.trigger('keydown', { key: 'Enter' });
    await input.setValue('  Preparar la reunión  ');
    await input.trigger('keydown', { key: 'Enter', isComposing: true });
    await input.trigger('keydown', { key: 'Enter' });
    await input.trigger('keydown', { key: 'Enter', repeat: true });
    expect(wrapper.emitted('add-today-task')).toEqual([['Preparar la reunión']]);
    expect((input.element as HTMLInputElement).value).toBe('');
    await wrapper.get('.knote-remove-task').trigger('click');
    expect(wrapper.emitted('remove-today-task')).toEqual([['today-1']]);
  });

  it('emits a task update without mutating a prop', async () => {
    const wrapper = mountDashboard();

    await wrapper.get('input[type="checkbox"]').setValue(true);

    expect(wrapper.emitted('today-task-changed')).toEqual([['today-1', true]]);
    expect(wrapper.props('todayTasks')[0]?.done).toBe(false);
  });
});
