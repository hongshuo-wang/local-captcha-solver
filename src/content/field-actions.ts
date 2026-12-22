import type { WorkflowResult } from '../core/types';
import type { pageStatusText, UiLocale } from '../platform/i18n';
import type { SnapshotField } from './dom-snapshot';
import { fillEmptyField, fillPlaceholderField, isEligibleField, replaceField, type TextFieldElement } from './field-fill';
import { clearWorkflowStatus, showWorkflowStatus, type StatusAction } from './status-ui';

interface FieldContext {
  text: typeof pageStatusText[UiLocale];
  avoid: HTMLImageElement;
  isCurrent: () => boolean;
  onDismiss: () => void;
  recordActivity: (outcome: string, reason: string) => void;
}

type Filled = Extract<WorkflowResult, { state: 'filled' }>;

export function showFilledStatus(result: Filled, element: TextFieldElement, context: FieldContext, source: 'automatic' | 'explicit' | 'confirmed'): void {
  const { text, avoid, onDismiss, isCurrent, recordActivity } = context;
  if (!isCurrent() || !element.isConnected || element.value !== result.fillValue) return;
  const previous = result.previousValue;
  const actions: StatusAction[] = [];
  if (previous !== undefined) actions.push({
    label: text.undo,
    onClick() {
      if (element.value !== result.fillValue || replaceField(element, previous).state !== 'filled') return false;
      onDismiss();
      recordActivity('skipped', 'user_undid_replacement');
      return true;
    },
    failureMessage: text.fieldChanged,
  });
  showWorkflowStatus(result, element, { actions, automatic: source === 'automatic', confirmed: source === 'confirmed', avoid, onDismiss, isCurrent });
}

function selectField(choices: readonly SnapshotField[], signal: AbortSignal, context: FieldContext): Promise<SnapshotField | undefined> {
  if (!choices.length) return Promise.resolve(undefined);
  return new Promise(resolve => {
    const previous = choices.map(({ element }) => ({ element, outline: element.style.outline, outlineOffset: element.style.outlineOffset }));
    for (const { element } of previous) {
      element.style.outline = '2px solid Highlight';
      element.style.outlineOffset = '2px';
    }
    const finish = (selected?: SnapshotField) => {
      document.removeEventListener('click', choose, true);
      document.removeEventListener('keydown', cancel, true);
      document.removeEventListener('input', edit, true);
      signal.removeEventListener('abort', abandon);
      for (const { element, outline, outlineOffset } of previous) Object.assign(element.style, { outline, outlineOffset });
      resolve(selected);
    };
    const choose = (event: Event) => {
      const selected = choices.find(({ element }) => element === event.target);
      if (selected) {
        event.preventDefault();
        event.stopPropagation();
      }
      finish(selected);
    };
    const abandon = () => finish();
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') finish(); };
    const edit = (event: Event) => {
      if (!event.isTrusted || !choices.some(({ element }) => element === event.target)) return;
      context.onDismiss();
      clearWorkflowStatus(context.avoid);
    };
    signal.addEventListener('abort', abandon);
    document.addEventListener('click', choose, true);
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('input', edit, true);
  });
}

function replaces({ field }: SnapshotField): boolean {
  return field.value !== '' && field.value !== field.placeholderValue;
}

export function fieldAction(result: Extract<WorkflowResult, { state: 'needs_confirmation' | 'no_field' }>,
  fields: readonly SnapshotField[], context: FieldContext): StatusAction | undefined {
  const { text, isCurrent, recordActivity } = context;
  const { fillValue, displayText, candidateId } = result;
  if (!fillValue) return;
  const choices = result.state === 'no_field' ? fields : fields.filter(item => result.fieldIds.includes(item.id));
  if (!choices.length) return;
  const single = result.state === 'needs_confirmation' && result.fieldIds.length === 1 ? choices[0] : undefined;
  return {
    label: !single ? text.chooseField : replaces(single) ? text.replace : text.fill,
    kind: 'primary',
    failureMessage: single ? text.fieldChanged : text.noSelection,
    async onClick(signal) {
      const selected = single ?? await selectField(choices.filter(item => item.element.isConnected && isEligibleField(item.element)), signal, context);
      if (signal.aborted || !isCurrent()) return false;
      if (!selected) {
        recordActivity('skipped', 'field_selection_uncompleted');
        return false;
      }
      const { element, field: { value } } = selected;
      const replacing = replaces(selected);
      const filled = element.value === value && (replacing ? replaceField(element, fillValue)
        : value ? fillPlaceholderField(element, fillValue, value) : fillEmptyField(element, fillValue)).state === 'filled';
      if (!filled) {
        recordActivity('failed', 'field_changed');
        return false;
      }
      if (!single) element.focus({ preventScroll: true });
      recordActivity('filled', !single ? 'user_selected_field' : replacing ? 'user_replaced_field' : 'user_confirmed_fill');
      if (!signal.aborted) showFilledStatus({ state: 'filled', candidateId, displayText, fillValue, fieldId: selected.id,
        ...(replacing && value !== fillValue ? { previousValue: value } : {}),
      }, element, context, 'confirmed');
      return true;
    },
  };
}
