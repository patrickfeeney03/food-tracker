<script lang="ts">
  import FeedbackBanner from "./FeedbackBanner.svelte";
  import { inputLimits } from "$lib/nutrition/input-limits";
  import {
    editEnergyTarget,
    macroFields,
    macroPercentages,
    macrosMatchEnergy,
    maxMacroGrams,
    scaleMacrosToEnergy,
    totalMacroKcal,
    type EnergyTargets,
  } from "$lib/nutrition/macro-balance";
  import NutrientInput from "./NutrientInput.svelte";

  export type NutritionGoalFieldName =
    | "effectiveFrom"
    | "targetEnergyKcal"
    | "targetProteinG"
    | "targetCarbsG"
    | "targetFatG";

  export type NutritionGoalFormValues = Record<NutritionGoalFieldName, string>;
  export type NutritionGoalFormErrors = Partial<
    Record<NutritionGoalFieldName | "form", string[]>
  >;

  let {
    values,
    errors = {},
    submitLabel,
    targetsLegend = "Daily targets",
    maxEffectiveDate,
  }: {
    values: NutritionGoalFormValues;
    errors?: NutritionGoalFormErrors;
    submitLabel: string;
    targetsLegend?: string;
    maxEffectiveDate?: string;
  } = $props();

  const macroDisplay = {
    targetProteinG: { label: "Protein", color: "var(--app-accent)" },
    targetCarbsG: { label: "Carbohydrates", color: "var(--app-orange)" },
    targetFatG: { label: "Fat", color: "var(--app-purple)" },
  } as const;

  // `base` is how things stood before the current field was edited. Every keystroke starts from
  // it, so typing "2500" does not squash the macros on the way through "2".
  type Draft = {
    targets: EnergyTargets;
    editing: keyof EnergyTargets | null;
    base: EnergyTargets;
  };

  function startDraft(targets: EnergyTargets): Draft {
    const synced = macrosMatchEnergy(targets) ? targets : scaleMacrosToEnergy(targets);
    return { targets: synced, editing: null, base: synced };
  }

  let draft = $derived(startDraft(values));
  let targets = $derived(draft.targets);
  let percentages = $derived(macroPercentages(targets));
  let wasOutOfSync = $derived(!macrosMatchEnergy(values));

  function edit(name: keyof EnergyTargets, value: string) {
    const base = draft.editing === name ? draft.base : draft.targets;
    draft = { targets: editEnergyTarget(base, name, value), editing: name, base };
  }
</script>

<form method="POST" class="flex flex-1 flex-col">
  {#if errors.form}
    <FeedbackBanner class="mb-5" message={errors.form[0]} tone="danger" />
  {/if}

  <div class="space-y-5">
    <div class="space-y-1.5">
      <label
        for="effectiveFrom"
        class="text-[10px] font-bold uppercase tracking-[0.03em] text-[var(--app-muted)]"
      >Effective date</label>
      <input
        id="effectiveFrom"
        name="effectiveFrom"
        type="date"
        value={values.effectiveFrom}
        max={maxEffectiveDate}
        required
        aria-invalid={errors.effectiveFrom ? "true" : undefined}
        aria-describedby={errors.effectiveFrom ? "effectiveFrom-error" : undefined}
        class="!min-h-12 !rounded-[12px] !border-[var(--app-border)]
          !bg-[var(--app-panel)] !px-3.5 !text-sm !font-semibold !text-[var(--app-text)]
          !shadow-none focus:!border-[var(--app-accent)] focus:!ring-[var(--app-accent)]/15"
      />
      {#if errors.effectiveFrom}
        <p id="effectiveFrom-error" role="alert">{errors.effectiveFrom[0]}</p>
      {/if}
    </div>

    <fieldset>
      <legend
        class="mb-2 text-[10px] font-bold uppercase tracking-[0.03em] text-[var(--app-muted)]"
      >{targetsLegend}</legend>
      <NutrientInput
        id="targetEnergyKcal"
        label="Calories"
        unit="kcal"
        max={inputLimits.goal.targetEnergyKcal.max}
        value={targets.targetEnergyKcal}
        required
        error={errors.targetEnergyKcal?.[0]}
        onvaluechange={(value) => edit("targetEnergyKcal", value)}
      />

      <div
        class="mb-3 mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-[var(--app-track)]"
        aria-hidden="true"
      >
        {#each macroFields as { name } (name)}
          <div
            class="transition-[width] duration-200 motion-reduce:transition-none"
            style:width={`${percentages[name]}%`}
            style:background={macroDisplay[name].color}
          ></div>
        {/each}
      </div>

      <div class="grid grid-cols-3 gap-2">
        {#each macroFields as { name } (name)}
          <div>
            <NutrientInput
              id={name}
              label={macroDisplay[name].label}
              unit="g"
              max={Math.min(inputLimits.goal[name].max, maxMacroGrams(targets, name))}
              value={targets[name]}
              required
              error={errors[name]?.[0]}
              onvaluechange={(value) => edit(name, value)}
            />
            <p
              class="mt-1.5 flex items-center gap-1.5 pl-1 text-[12px] font-semibold
                text-[var(--app-muted)]"
            >
              <span
                class="size-2 rounded-full"
                style:background={macroDisplay[name].color}
                aria-hidden="true"
              ></span>
              <span data-testid={`${name}-percent`}>{percentages[name]}%</span>
            </p>
          </div>
        {/each}
      </div>

      <p class="mt-3 text-xs leading-5 text-[var(--app-muted)]">
        {#if wasOutOfSync && draft.editing === null}
          These macros added up to {Math.round(totalMacroKcal(values))} kcal, so they were scaled
          to match your calories. Save to keep the change.
        {:else}
          Changing calories scales all macros. Changing protein or fat adjusts carbs; changing
          carbs adjusts fat.
        {/if}
      </p>
    </fieldset>
  </div>

  <button
    type="submit"
    class="mt-auto flex min-h-[52px] w-full items-center justify-center rounded-[12px]
      bg-[var(--app-accent)] px-4 text-sm font-bold text-white shadow-sm transition
      hover:bg-[var(--app-accent-hover)] focus-visible:outline-2
      focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]"
  >{submitLabel}</button>
</form>
