<script lang="ts">
  import { resolve } from "$app/paths";
  import EstimateFields from "$lib/components/EstimateFields.svelte";
  import DiaryDestinationFields from "$lib/components/amount-adjuster/DiaryDestinationFields.svelte";
  import NutritionPreview from "$lib/components/amount-adjuster/NutritionPreview.svelte";
  import PortionBasisSelector from "$lib/components/amount-adjuster/PortionBasisSelector.svelte";
  import PortionQuantityField from "$lib/components/amount-adjuster/PortionQuantityField.svelte";
  import BottomSubmitBar from "$lib/components/BottomSubmitBar.svelte";
  import AppPageShell from "$lib/components/AppPageShell.svelte";
  import BackPageHeader from "$lib/components/BackPageHeader.svelte";
  import UntrackedEntryFields from "$lib/components/UntrackedEntryFields.svelte";
  import { withQuery } from "$lib/navigation";
  import { mealNames, type MealSlot, type PortionKind } from "$lib/nutrition/constants";
  import { formatTime } from "$lib/nutrition/format";
  import {
    formatStoredValue,
    parsePortionCountToMilli,
    resolvePortionAmount,
    scaleNutritionValue,
  } from "$lib/nutrition/math";
  import { untrack } from "svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  type FieldErrors = Partial<
    Record<
      | "name" | "portionKind" | "portionCount" | "diaryDate" | "mealSlot"
      | "amount" | "energyKcal" | "proteinG" | "carbsG" | "fatG",
      string[]
    >
  >;

  let values = $derived(form?.values ?? data.values);
  let errors = $derived((form?.errors ?? {}) as FieldErrors);
  let portionKind = $state<PortionKind>(
    untrack(() => ("portionKind" in values ? (values.portionKind as PortionKind) : "hundred")),
  );
  let portionCount = $state(
    untrack(() => ("portionCount" in values ? values.portionCount : "1")),
  );
  let diaryDate = $state(untrack(() => values.diaryDate));
  let mealSlot = $state<MealSlot>(untrack(() => values.mealSlot as MealSlot));

  let estimate = $derived(
    form?.values && "energyKcal" in form.values ? form.values : data.estimate,
  );

  let displayUnit = $derived<"g" | "ml">(data.entry.amountUnit === "mg" ? "g" : "ml");
  let selectedPortion = $derived(
    data.portionOptions.find((option) => option.kind === portionKind),
  );

  let preview = $derived.by(() => {
    if (selectedPortion === undefined) return null;

    try {
      const resolvedAmount = resolvePortionAmount(
        BigInt(selectedPortion.amount),
        parsePortionCountToMilli(String(portionCount)),
      );
      const basisAmount = BigInt(data.entry.basisAmount);

      return {
        resolvedAmount,
        energyMkcal: scaleNutritionValue(
          BigInt(data.entry.energyMkcalPerBasis),
          resolvedAmount,
          basisAmount,
        ),
        proteinMg: scaleNutritionValue(
          BigInt(data.entry.proteinMgPerBasis),
          resolvedAmount,
          basisAmount,
        ),
        carbsMg: scaleNutritionValue(
          BigInt(data.entry.carbsMgPerBasis),
          resolvedAmount,
          basisAmount,
        ),
        fatMg: scaleNutritionValue(
          BigInt(data.entry.fatMgPerBasis),
          resolvedAmount,
          basisAmount,
        ),
      };
    } catch {
      return null;
    }
  });

</script>

<svelte:head>
  <title>Edit {data.entry.foodName} | Calorie Tracker</title>
</svelte:head>

<AppPageShell class="relative flex flex-col overflow-hidden" size="wide">
  <BackPageHeader
    href={resolve(withQuery("/", { date: data.entry.diaryDate }))}
    backLabel="Back to diary"
    title="Edit entry"
    description={`${mealNames[data.entry.mealSlot]} · ${data.entry.diaryDate}`}
    class="flex items-start gap-3 px-3 pb-5 pt-5 sm:px-8 sm:pt-8"
    linkClass="-ml-1 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-[var(--app-text)] transition hover:bg-[var(--app-panel-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]"
    titleClass="text-[18px] font-bold leading-6 tracking-[-0.02em]"
    descriptionClass="mt-0.5 text-[11px] leading-4 text-[var(--app-muted)]"
  />

  <form id="delete-entry-form" method="POST" action="?/delete"></form>

  <form
    method="POST"
    action={data.entry.untracked ? "?/saveUntracked" : estimate ? "?/saveEstimate" : "?/save"}
    class="flex flex-1 flex-col px-3 pb-28 sm:px-8"
  >
    <div class="mx-auto w-full max-w-xl flex-1">
      <section class="mb-6 min-w-0">
        <h2
          class="min-w-0 max-w-full truncate text-[21px] font-extrabold leading-tight tracking-[-0.025em]"
        >
          {data.entry.foodName}
        </h2>
        <p class="mt-1 text-[12px] text-[var(--app-muted)]">
          {data.entry.untracked ? "Untracked" : (data.entry.foodBrand ?? "Custom food")}
        </p>
      </section>

      {#if data.entry.untracked}
        <UntrackedEntryFields
          name={"name" in values ? values.name : data.values.name}
          bind:diaryDate
          bind:mealSlot
          nameError={errors.name?.[0]}
          diaryDateError={errors.diaryDate?.[0]}
          mealSlotError={errors.mealSlot?.[0]}
          loggedAt={formatTime(data.entry.loggedAt)}
        />
      {:else if estimate}
        <EstimateFields
          values={estimate}
          {errors}
          amountUnit={data.estimate?.amount ? displayUnit : undefined}
          bind:diaryDate
          bind:mealSlot
          loggedAt={formatTime(data.entry.loggedAt)}
        />
      {:else}
        <div class="mb-6">
          <PortionBasisSelector
            options={data.portionOptions}
            bind:portionKind
            error={errors.portionKind?.[0]}
          />
        </div>

        <div class="mb-5">
          <PortionQuantityField
            bind:portionCount
            portionLabel={selectedPortion?.label}
            resolvedAmount={preview
              ? `${formatStoredValue(preview.resolvedAmount, 1)} ${displayUnit}`
              : "—"}
            error={errors.portionCount?.[0]}
          />
        </div>

        <div class="mb-7">
          <NutritionPreview {preview} />
        </div>

        <DiaryDestinationFields
          bind:diaryDate
          bind:mealSlot
          diaryDateError={errors.diaryDate?.[0]}
          mealSlotError={errors.mealSlot?.[0]}
          loggedAt={formatTime(data.entry.loggedAt)}
        />
      {/if}

      <section
        aria-labelledby="delete-entry-heading"
        class="mt-8 border-t border-[var(--app-border)] pt-6"
      >
        <h2
          id="delete-entry-heading"
          class="text-sm font-bold text-[var(--app-danger-strong)]"
        >
          Delete entry
        </h2>
        <p class="mt-1 text-xs leading-5 text-[var(--app-muted)]">
          Remove this entry from the diary. You can undo it from the next
          screen.
        </p>
        <button
          type="submit"
          form="delete-entry-form"
          class="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border
              border-[var(--app-danger-border)] bg-[var(--app-panel)] px-4 text-sm font-bold
              text-[var(--app-danger-text)] transition hover:bg-[var(--app-danger-bg)]
              focus-visible:outline-2 focus-visible:outline-offset-2
              focus-visible:outline-[var(--app-danger-text)] sm:w-auto"
          >Delete entry</button
        >
      </section>
    </div>

    <BottomSubmitBar
      label="Save changes"
      disabled={!data.entry.untracked && !estimate && preview === null}
    />
  </form>
</AppPageShell>
