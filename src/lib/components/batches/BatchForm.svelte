<script lang="ts">
  import { beforeNavigate, goto } from "$app/navigation";
  import BottomSubmitBar from "$lib/components/BottomSubmitBar.svelte";
  import MealShortcutEditor from "$lib/components/meal-shortcuts/MealShortcutEditor.svelte";
  import type { MealShortcutEditorItem } from "$lib/components/meal-shortcuts/types";
  import { shiftDate } from "$lib/date";
  import { previewBatchPortion, suggestBatchName } from "$lib/nutrition/batch";
  import type { MealSlot } from "$lib/nutrition/constants";
  import { inputLimits } from "$lib/nutrition/input-limits";
  import { untrack } from "svelte";
  import { BatchAutosave, type BatchContent, type SavedBatch } from "./batch-autosave.svelte";
  import BatchPortionsField from "./BatchPortionsField.svelte";
  import BatchScheduleFields from "./BatchScheduleFields.svelte";
  import type { BatchPickerFood } from "./types";

  let {
    values,
    foods,
    saved = null,
    clientMutationId,
    onsaved,
  }: {
    values: {
      name: string;
      portionCount: number;
      startDate: string;
      scheduleMealSlot: string;
      items: MealShortcutEditorItem[];
    };
    foods: readonly BatchPickerFood[];
    saved?: SavedBatch | null;
    clientMutationId?: string;
    onsaved?: (saved: SavedBatch) => void;
  } = $props();

  let name = $state(untrack(() => values.name));
  let items = $state<MealShortcutEditorItem[]>(untrack(() => values.items));
  let portionCount = $state<number>(untrack(() => values.portionCount));
  let logMode = $state<"next-days" | "hold">("hold");
  let startDate = $state(untrack(() => values.startDate));
  let mealSlot = $state<MealSlot>(untrack(() => values.scheduleMealSlot as MealSlot));
  let leaveWithoutSaving = $state(false);
  let loggedPortions = $state.raw(untrack(() => saved?.loggedPortions ?? []));

  let minPortions = $derived(Math.max(1, loggedPortions.length));
  let countValid = $derived(
    Number.isInteger(portionCount) &&
      portionCount >= minPortions &&
      portionCount <= inputLimits.batch.portionCount.max,
  );
  let suggestedName = $derived(suggestBatchName(items));
  let preview = $derived(previewBatchPortion(items, foods, portionCount));
  let content = $derived.by((): BatchContent | null => {
    const batchName = name.trim() || suggestedName;
    const valid =
      batchName !== "" &&
      countValid &&
      items.length > 0 &&
      items.every(
        (item) =>
          !item.blocked &&
          item.foodId !== null &&
          /^\d+(?:\.\d{1,3})?$/.test(item.amount.trim()) &&
          Number(item.amount) > 0 &&
          Number(item.amount) <= inputLimits.mealShortcut.amount.max,
      );
    return valid
      ? {
          name: batchName,
          portionCount,
          items: items.map(({ foodId, amount }) => ({ foodId, amount: amount.trim() })),
        }
      : null;
  });

  const autosave = untrack(
    () =>
      new BatchAutosave({
        readContent: () => content,
        saved,
        clientMutationId,
        onsaved: (latest) => {
          loggedPortions = latest.loggedPortions;
          leaveWithoutSaving = false;
          onsaved?.(latest);
        },
      }),
  );

  beforeNavigate(async (navigation) => {
    if (navigation.willUnload || navigation.to === null || !autosave.unsaved || leaveWithoutSaving) return;
    navigation.cancel();
    if (!(await autosave.save())) {
      leaveWithoutSaving = true;
    } else if (navigation.type === "popstate") {
      history.go(navigation.delta);
    } else {
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- the URL comes from a navigation
      await goto(navigation.to.url);
    }
  });

  async function addToDiary() {
    if (!(await autosave.save({ startDate, mealSlot }))) return;
    logMode = "hold";
    const lastPortion = loggedPortions.at(-1);
    if (lastPortion) startDate = shiftDate(lastPortion.diaryDate, 1);
  }

  function saveWhenHidden() {
    if (document.visibilityState === "hidden" && autosave.unsaved) void autosave.save();
  }
</script>

<svelte:window ononline={() => autosave.error && autosave.save()} />
<svelte:document onvisibilitychange={saveWhenHidden} />

<form
  class="flex flex-1 flex-col"
  onsubmit={(event) => {
    event.preventDefault();
    void autosave.save();
  }}
>
  <MealShortcutEditor
    bind:name
    bind:items
    availableFoods={foods}
    {suggestedName}
    nameLabel="Batch name"
    amountLabel="Total amount"
    addLabel="+ Add ingredient"
    emptyMessage="Add each ingredient as you weigh it."
    itemsHint="Enter the total raw weight of each ingredient."
  />

  <BatchPortionsField bind:portionCount min={minPortions} {preview} />

  <BatchScheduleFields
    {loggedPortions}
    remainingCount={countValid ? portionCount - loggedPortions.length : 0}
    bind:logMode
    bind:startDate
    bind:mealSlot
    onadd={addToDiary}
    addDisabled={content === null || startDate === "" || autosave.saving}
  />

  {#if autosave.saved === null && !autosave.changed && content !== null}
    <BottomSubmitBar label="Save batch" busy={autosave.saving} />
  {:else}
    <div
      class="fixed inset-x-0 bottom-0 z-10 flex min-h-12 items-center justify-center gap-3
        bg-[var(--app-surface)] px-3 pb-[env(safe-area-inset-bottom)] text-[13px] font-semibold
        sm:absolute sm:px-8"
    >
      {#if autosave.error}
        <p role="alert" class="text-[var(--app-danger-text)]">
          {autosave.error}
          {#if leaveWithoutSaving}Go back again to leave without saving.{/if}
        </p>
        <button
          type="button"
          onclick={() => autosave.save()}
          class="min-h-11 rounded-lg px-2 font-bold text-[var(--app-accent)] focus-visible:outline-2
            focus-visible:outline-offset-1 focus-visible:outline-[var(--app-accent)]"
        >Retry</button>
      {:else}
        <p role="status" class="text-[var(--app-muted)]">
          {#if autosave.unsaved}
            Saving…
          {:else if items.length > 0 && content === null}
            Not saved yet. Check the amounts and portions.
          {:else if autosave.saved !== null}
            Saved
          {/if}
        </p>
      {/if}
    </div>
  {/if}
</form>
