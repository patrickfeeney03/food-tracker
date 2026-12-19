<script lang="ts">
  import { resolve } from "$app/paths";
  import AppPageShell from "$lib/components/AppPageShell.svelte";
  import BackPageHeader from "$lib/components/BackPageHeader.svelte";
  import type { SavedBatch } from "$lib/components/batches/batch-autosave.svelte";
  import BatchForm from "$lib/components/batches/BatchForm.svelte";
  import { withQuery } from "$lib/navigation";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let context = $derived(data.context);

  // SvelteKit's replaceState would reopen an empty new batch on browser Back, so keep its state and swap the URL.
  function showSavedUrl({ batchId }: SavedBatch) {
    history.replaceState(history.state, "", resolve(withQuery(`/batches/${batchId}/edit`, {
      date: context.date,
      mealSlot: context.mealSlot,
      q: context.q || undefined,
    })));
  }
</script>

<svelte:head>
  <title>New batch | Calorie Tracker</title>
</svelte:head>

<AppPageShell class="relative flex flex-col overflow-hidden" size="wide">
  <div class="flex flex-1 flex-col px-3 pb-28 pt-5 sm:px-8 sm:pt-8">
    <BackPageHeader
      href={resolve(withQuery("/foods", {
        date: context.date,
        mealSlot: context.mealSlot,
        q: context.q || undefined,
        tab: "shortcuts",
      }))}
      backLabel="Back to meal shortcuts"
      title="New batch"
      description="Weigh each ingredient as you cook. Changes save automatically."
    />

    <BatchForm
      values={data.values}
      foods={data.foods}
      clientMutationId={data.values.clientMutationId}
      onsaved={showSavedUrl}
    />
  </div>
</AppPageShell>
