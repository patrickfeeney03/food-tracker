<script lang="ts">
  import { formatStoredValue } from "$lib/nutrition/math";
  import type { MealShortcutPickerFood } from "./types";

  let {
    mode,
    foods,
    onChoose,
    onCancel,
  }: {
    mode: "add" | "replace";
    foods: readonly MealShortcutPickerFood[];
    onChoose: (food: MealShortcutPickerFood) => void;
    onCancel: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let query = $state("");
  let filteredFoods = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase("en-IE");
    if (normalized === "") return foods;

    return foods.filter((food) =>
      `${food.name} ${food.brand ?? ""}`.toLocaleLowerCase("en-IE").includes(normalized),
    );
  });

  // Safari doesn't support closedby, so it needs the outside click handled here.
  function closeOnOutsideClick(event: MouseEvent) {
    if ("closedBy" in HTMLDialogElement.prototype || event.target !== dialog) return;

    const { top, right, bottom, left } = dialog.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < left || x > right || y < top || y > bottom) dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  {@attach (node) => node.showModal()}
  closedby="any"
  onclick={closeOnOutsideClick}
  onclose={onCancel}
  aria-labelledby="food-picker-heading"
  class="fixed inset-0 h-dvh max-h-none w-full max-w-none flex-col overflow-hidden overscroll-contain
    bg-[var(--app-surface)] px-3 pb-[env(safe-area-inset-bottom)]
    pt-[calc(0.75rem+env(safe-area-inset-top))] text-[var(--app-text)] backdrop:overflow-hidden
    backdrop:overscroll-contain backdrop:bg-black/60 open:flex sm:m-auto sm:h-[min(80dvh,40rem)]
    sm:max-w-lg sm:rounded-[26px] sm:p-5"
>
  <div class="flex items-center justify-between gap-3">
    <h1 id="food-picker-heading" class="text-base font-bold">
      {mode === "add" ? "Add food" : "Replace food"}
    </h1>
    <button
      type="button"
      onclick={() => dialog.close()}
      class="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-bold
        text-[var(--app-muted)] focus-visible:outline-2 focus-visible:outline-offset-1
        focus-visible:outline-[var(--app-accent)]"
    >Close</button>
  </div>

  <label for="shortcut-food-search" class="sr-only">Search active foods</label>
  <input
    id="shortcut-food-search"
    type="search"
    bind:value={query}
    autofocus
    onkeydown={(event) => {
      // Enter would otherwise submit the form around this dialog.
      if (event.key === "Enter") event.preventDefault();
    }}
    placeholder="Search active foods"
    autocomplete="off"
    class="mt-2 !min-h-11 !rounded-lg !border-[var(--app-border)] !text-sm !shadow-none
      focus:!border-[var(--app-accent)] focus:!ring-[var(--app-accent)]/15"
  />

  {#if filteredFoods.length === 0}
    <p class="py-5 text-center text-sm text-[var(--app-muted)]">No active foods match.</p>
  {:else}
    <ul class="mt-2 grid min-h-0 flex-1 content-start gap-1 overflow-y-auto overscroll-contain" aria-label="Active foods">
      {#each filteredFoods as food (food.id)}
        <li>
          <button
            type="button"
            onclick={() => onChoose(food)}
            class="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3
              py-2 text-left hover:bg-[var(--app-panel-hover)] focus-visible:outline-2
              focus-visible:outline-offset-1 focus-visible:outline-[var(--app-accent)]"
          >
            <span class="min-w-0">
              <span class="block truncate text-sm font-semibold">{food.name}</span>
              {#if food.brand}
                <span class="block truncate text-[11px] text-[var(--app-muted)]">
                  {food.brand}
                </span>
              {/if}
            </span>
            <span class="shrink-0 text-xs font-medium text-[var(--app-muted)]">
              {formatStoredValue(BigInt(food.suggestedAmount), 3)}
              {food.amountUnit === "mg" ? "g" : "ml"}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</dialog>
