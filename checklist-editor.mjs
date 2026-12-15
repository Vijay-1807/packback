import { ChecklistError, createChecklist, maxItems } from "./checklists.mjs";

export function bindChecklistEditor(saveChecklist) {
  const dialog = document.querySelector("#checklist-dialog");
  const form = document.querySelector("#checklist-form");
  const rows = document.querySelector("#builder-rows");
  const name = document.querySelector("#builder-name");
  const reference = document.querySelector("#builder-reference");
  const total = document.querySelector("#builder-total");
  const errorText = document.querySelector("#builder-error");
  const template = document.querySelector("#builder-row-template");
  const add = document.querySelector("#add-checklist-row");
  let editing = null;
  let dirty = false;
  let invalid = null;

  function clearError() {
    errorText.hidden = true;
    invalid?.removeAttribute("aria-invalid");
    invalid?.removeAttribute("aria-describedby");
    invalid = null;
  }

  function updateRows() {
    const units = [...rows.querySelectorAll('[data-field="item-quantity"]')].reduce(
      (sum, field) => sum + (Number.isInteger(field.valueAsNumber) && field.valueAsNumber > 0 ? field.valueAsNumber : 0), 0,
    );
    total.textContent = `${rows.children.length} item ${rows.children.length === 1 ? "type" : "types"} · ${units} expected ${units === 1 ? "unit" : "units"}`;
    add.disabled = rows.children.length >= maxItems;
    [...rows.children].forEach((row, index) => {
      row.querySelector("[data-row-number]").textContent = index + 1;
      const remove = row.querySelector(".remove-builder-row");
      remove.setAttribute("aria-label", `Remove item ${index + 1}`);
      remove.disabled = rows.children.length === 1;
    });
  }

  function insert(item = { name: "", expected: 1 }, focus = false) {
    const row = template.content.firstElementChild.cloneNode(true);
    const label = row.querySelector('[data-field="item-name"]');
    label.value = item.name;
    row.querySelector('[data-field="item-quantity"]').value = item.expected;
    row.querySelector('[data-field="item-alias"]').value = item.aliasText ?? "";
    row.querySelector(".remove-builder-row").addEventListener("click", () => {
      const focusRow = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      dirty = true;
      clearError();
      updateRows();
      focusRow?.querySelector('[data-field="item-name"]').focus();
    });
    rows.append(row);
    if (focus) label.focus();
  }

  function close() {
    if (!dirty || window.confirm("Discard the unsaved checklist edits?")) dialog.close();
  }

  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    close();
  });
  document.querySelector("#close-builder").addEventListener("click", close);
  document.querySelector("#cancel-builder").addEventListener("click", close);
  add.addEventListener("click", () => {
    if (rows.children.length >= maxItems) return;
    dirty = true;
    clearError();
    insert(undefined, true);
    updateRows();
  });
  form.addEventListener("input", () => {
    dirty = true;
    clearError();
    updateRows();
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    clearError();
    const items = [...rows.children].map(row => ({
      name: row.querySelector('[data-field="item-name"]').value,
      expected: row.querySelector('[data-field="item-quantity"]').value,
      aliasText: row.querySelector('[data-field="item-alias"]').value,
    }));
    try {
      const checklist = createChecklist({
        id: editing?.id ?? crypto.randomUUID(), name: name.value, reference: reference.value, items,
      });
      if (saveChecklist(checklist)) dialog.close();
    } catch (error) {
      errorText.textContent = error instanceof ChecklistError ? error.message
        : "PackBack couldn’t save this checklist to browser storage. Your edits are still here.";
      errorText.hidden = false;
      if (error instanceof ChecklistError) {
        invalid = error.field === "name" ? name
          : rows.children[error.index]?.querySelector(`[data-field="${error.field}"]`) ?? add;
        invalid.setAttribute("aria-invalid", "true");
        invalid.setAttribute("aria-describedby", errorText.id);
        invalid.focus();
      }
    }
  });

  return checklist => {
    editing = checklist;
    dirty = false;
    clearError();
    name.value = checklist?.name ?? "";
    reference.value = checklist?.reference ?? "";
    rows.replaceChildren();
    for (const item of checklist?.items ?? [undefined]) insert(item);
    document.querySelector("#builder-title").textContent = checklist ? "Edit checklist" : "Create checklist";
    updateRows();
    dialog.showModal();
    name.focus();
  };
}
