import { AUTO_FILL_CONFIDENCE_MAX_PERCENT, AUTO_FILL_CONFIDENCE_MIN_PERCENT } from '../core/confidence-policy';

/** The automatic-fill confidence control, shared by Settings and the setup guide. */
export function confidenceControlMarkup(id: string, percent: number): string {
  return `<span class="range-control"><input id="${id}" type="range" min="${AUTO_FILL_CONFIDENCE_MIN_PERCENT}" max="${AUTO_FILL_CONFIDENCE_MAX_PERCENT}" step="1" value="${percent}" aria-valuetext="${percent}%" /><output for="${id}">${percent}%</output></span>`;
}

export function bindConfidenceControl(root: ParentNode, id: string, commit: (percent: number) => void): void {
  const input = root.querySelector<HTMLInputElement>(`#${id}`);
  if (input === null) return;
  const output = root.querySelector<HTMLOutputElement>(`output[for="${id}"]`);
  input.addEventListener('input', () => {
    const label = `${input.value}%`;
    input.setAttribute('aria-valuetext', label);
    if (output !== null) output.textContent = label;
  });
  input.addEventListener('change', () => commit(Number(input.value)));
}

/** A confidence threshold only matters while automatic filling is on. */
export function syncConfidenceDependency(root: ParentNode, autoFillId: string, confidenceId: string): void {
  const toggle = root.querySelector<HTMLInputElement>(`#${autoFillId}`);
  const input = root.querySelector<HTMLInputElement>(`#${confidenceId}`);
  if (toggle === null || input === null) return;
  input.disabled = !toggle.checked;
}

export function bindConfidenceDependency(root: ParentNode, autoFillId: string, confidenceId: string): void {
  root.querySelector<HTMLInputElement>(`#${autoFillId}`)
    ?.addEventListener('change', () => syncConfidenceDependency(root, autoFillId, confidenceId));
  syncConfidenceDependency(root, autoFillId, confidenceId);
}
