<script lang="ts">
  import type { MealSlot } from "$lib/nutrition/constants";
  import { inputLimits } from "$lib/nutrition/input-limits";
  import NutrientInput from "./NutrientInput.svelte";
  import UntrackedEntryFields from "./UntrackedEntryFields.svelte";

  type NutritionField = "energyKcal" | "proteinG" | "carbsG" | "fatG";
  type FieldName = NutritionField | "name" | "amount" | "diaryDate" | "mealSlot";
  type Values = Record<NutritionField | "name", string> & { amount?: string };

  let {
    values,
    errors = {},
    amountUnit,
    diaryDate = $bindable(),
    mealSlot = $bindable(),
    loggedAt,
  }: {
    values: Values;
    errors?: Partial<Record<FieldName, string[]>>;
    /** Shows the amount, for estimates that have one. */
    amountUnit?: "g" | "ml";
    diaryDate: string;
    mealSlot: MealSlot;
    loggedAt?: string;
  } = $props();

  const limits = inputLimits.food;
  const macros = [
    { name: "proteinG", label: "Protein" },
    { name: "carbsG", label: "Carbs" },
    { name: "fatG", label: "Fat" },
  ] as const;
  const nutritionFields = ["energyKcal", "proteinG", "carbsG", "fatG"] as const;

  // `base` is how things stood before the amount was edited, so every keystroke scales from it.
  let draft = $derived<{ values: Values; base: Values | null }>({ values, base: null });

  function edit(name: NutritionField, value: string) {
    draft = { values: { ...draft.values, [name]: value }, base: null };
  }

  function editAmount(amount: string) {
    const base = draft.base ?? draft.values;
    const next = { ...base, amount };
    const scale = Number(amount) / Number(base.amount);
    if (Number.isFinite(scale) && scale > 0) {
      for (const name of nutritionFields) {
        if (base[name] !== "") next[name] = String(Math.round(Number(base[name]) * scale * 10) / 10);
      }
    }
    draft = { values: next, base };
  }
</script>

<UntrackedEntryFields
  name={values.name}
  bind:diaryDate
  bind:mealSlot
  nameError={errors.name?.[0]}
  diaryDateError={errors.diaryDate?.[0]}
  mealSlotError={errors.mealSlot?.[0]}
  {loggedAt}
>
  <fieldset class="mt-6">
    <legend
      class="mb-2 text-[10px] font-bold uppercase tracking-[0.02em] text-[var(--app-muted)]"
    >Your best guess</legend>
    <div class={["grid gap-2", amountUnit && "grid-cols-2"]}>
      {#if amountUnit}
        <NutrientInput
          id="amount"
          label="Amount"
          unit={amountUnit}
          min="0.001"
          max={limits.servingAmount.max}
          value={draft.values.amount ?? ""}
          required
          error={errors.amount?.[0]}
          onvaluechange={editAmount}
        />
      {/if}
      <NutrientInput
        id="energyKcal"
        label="Calories"
        unit="kcal"
        max={limits.energyKcal.max}
        value={draft.values.energyKcal}
        required
        error={errors.energyKcal?.[0]}
        onvaluechange={(value) => edit("energyKcal", value)}
      />
    </div>
    <div class="mt-2 grid grid-cols-3 gap-2">
      {#each macros as { name, label } (name)}
        <NutrientInput
          id={name}
          {label}
          unit="g"
          max={limits[name].max}
          value={draft.values[name]}
          error={errors[name]?.[0]}
          onvaluechange={(value) => edit(name, value)}
        />
      {/each}
    </div>
    <p class="mt-2 text-xs leading-5 text-[var(--app-muted)]">
      {#if amountUnit}
        Changing the amount scales the rest.
      {/if}
      Macros are optional; blank ones count as 0 g.
    </p>
  </fieldset>
</UntrackedEntryFields>
