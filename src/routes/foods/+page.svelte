<script lang="ts">
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { ResolvedPathname } from '$app/types';
  import BarcodeScanner from '$lib/components/BarcodeScanner.svelte';
  import type { FoodResultView } from '$lib/components/foods/FoodResultList.svelte';
  import TrackerFoodSearchScreen from '$lib/components/tracker/TrackerFoodSearchScreen.svelte';
  import type { BatchResult } from '$lib/components/batches/types';
  import type { MealShortcutResult } from '$lib/components/meal-shortcuts/types';
  import {
    CATALOGUE_RESULT_LIMIT,
    filterCatalogueFoods,
    mapFoodResults
  } from '$lib/components/tracker/selectors';
  import { todayInDublin } from '$lib/date';
  import { isUnmodifiedPrimaryClick, withHash, withQuery } from '$lib/navigation';
  import type { MealSlot } from '$lib/nutrition/constants';
  import {
    consumePendingFoodLogReturn,
    readFoodsCanPopToDiary,
    rememberFoodsCanPopToDiary
  } from '$lib/nutrition/food-log-navigation';
  import { replayLatestFoodPortion } from '$lib/nutrition/latest-food-portion';
  import { destinationSchema } from '$lib/nutrition/navigation-context';
  import { logFoodInputSchema } from '$lib/nutrition/portion-input';
  import { queueDiaryLog } from '$lib/offline/sync';
  import {
    OFFLINE_CAPABILITY_MESSAGE,
    refreshTrackerSnapshot,
    reloadTrackerStore
  } from '$lib/tracker/tracker-service';
  import { isFoodLogPath } from '$lib/tracker/routes';
  import { useTrackerStore } from '$lib/tracker/tracker-store.svelte';
  import { onDestroy } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';

  const tracker = useTrackerStore();
  const searchDrafts = new SvelteMap<string, string>();
  let scannerOpen = $state(false);
  let foodQueryDraft = $state(
    page.url.searchParams.get('q') ?? page.url.searchParams.get('barcode') ?? ''
  );
  let queueError = $state<string | null>(null);
  let pendingFoodId = $state<string | null>(null);
  let catalogueShortcuts = $state<MealShortcutResult[]>([]);
  let activeBatches = $state<BatchResult[]>([]);
  let recentBatches = $state<BatchResult[]>([]);
  let shortcutsReady = $state(false);
  let shortcutLoadRequest = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchRevision = 0;
  let canPopToDiary = $state(readFoodsCanPopToDiary());

  let destination = $derived.by(() => {
    const result = destinationSchema.safeParse({
      date: page.url.searchParams.get('date'),
      mealSlot: page.url.searchParams.get('mealSlot')
    });
    return result.success
      ? result.data
      : { date: todayInDublin(), mealSlot: 'breakfast' as MealSlot };
  });
  let selectedDate = $derived(destination.date);
  let destinationMealSlot = $derived(destination.mealSlot);
  let activeTab = $derived.by((): 'foods' | 'shortcuts' =>
    page.url.searchParams.get('tab') === 'shortcuts' ? 'shortcuts' : 'foods'
  );
  let foodQuery = $derived(foodQueryDraft);
  let catalogueFoods = $derived(tracker.cache?.foods ?? []);
  let foodResults = $derived(
    mapFoodResults(filterCatalogueFoods(catalogueFoods, foodQuery))
  );
  let shortcutResults = $derived.by(() => {
    const query = foodQuery.trim().toLocaleLowerCase();
    const matches = query === ''
      ? catalogueShortcuts
      : catalogueShortcuts.filter((shortcut) =>
          shortcut.name.toLocaleLowerCase().includes(query)
        );

    return (query === ''
      ? matches
      : [...matches].sort((left, right) => left.name.localeCompare(right.name))
    ).slice(0, CATALOGUE_RESULT_LIMIT);
  });

  function clearFoodSearchHref(): ResolvedPathname {
    return resolve(withQuery('/foods', {
      date: selectedDate,
      mealSlot: destinationMealSlot,
      tab: activeTab
    }));
  }

  async function clearFoodSearch(): Promise<void> {
    foodQueryDraft = '';
    searchRevision += 1;
    clearTimeout(searchTimer);
    await goto(clearFoodSearchHref(), {
      replaceState: true,
      noScroll: true
    });
  }

  function foodHref(foodId: string): string {
    return resolve(withQuery(`/foods/${foodId}/log`, {
      date: selectedDate,
      mealSlot: destinationMealSlot,
      q: foodQuery.trim() || undefined
    }));
  }

  function editFoodHref(foodId: string): string | null {
    return tracker.isOffline
      ? null
      : resolve(withQuery(`/foods/${foodId}/edit`, {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          q: foodQuery.trim() || undefined
        }));
  }

  /** Create Food redirects with created=1 after adding to the diary, created=saved otherwise. */
  function createdState(value: string | null): 'logged' | 'saved' | null {
    if (value === '1') return 'logged';
    if (value === 'saved') return 'saved';
    return null;
  }

  function catalogueTabHref(tab: 'foods' | 'shortcuts'): string {
    return resolve(withQuery('/foods', {
      date: selectedDate,
      mealSlot: destinationMealSlot,
      tab,
      q: foodQuery.trim() || undefined
    }));
  }

  function editShortcutHref(shortcutId: string): string | null {
    return tracker.isOffline
      ? null
      : resolve(withQuery(`/meal-shortcuts/${shortcutId}/edit`, {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          q: foodQuery.trim() || undefined
        }));
  }

  function applyShortcutHref(shortcutId: string): string | null {
    return tracker.isOffline
      ? null
      : resolve(`/meal-shortcuts/${shortcutId}/apply`);
  }

  function editBatchHref(batchId: string): string | null {
    return tracker.isOffline
      ? null
      : resolve(withQuery(`/batches/${batchId}/edit`, {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          q: foodQuery.trim() || undefined
        }));
  }

  function cookAgainHref(batchId: string): string | null {
    return tracker.isOffline
      ? null
      : resolve(withQuery('/batches/new', {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          from: batchId
        }));
  }

  let newBatchHref = $derived(
    tracker.isOffline
      ? null
      : resolve(withQuery('/batches/new', {
          date: selectedDate,
          mealSlot: destinationMealSlot
        }))
  );

  async function loadShortcuts(): Promise<void> {
    if (tracker.isOffline) {
      return;
    }

    const requestId = ++shortcutLoadRequest;

    try {
      const headers = { accept: 'application/json' };
      const [response, batchResponse] = await Promise.all([
        fetch(resolve('/api/tracker/meal-shortcuts'), { headers }),
        fetch(resolve('/api/tracker/batches'), { headers })
      ]);
      if (!response.ok || !batchResponse.ok) {
        throw new Error('Meal shortcuts request failed');
      }

      const payload = await response.json() as {
        shortcuts?: MealShortcutResult[];
      };
      const batchPayload = await batchResponse.json() as {
        active?: BatchResult[];
        recent?: BatchResult[];
      };
      if (requestId !== shortcutLoadRequest) {
        return;
      }

      catalogueShortcuts = Array.isArray(payload.shortcuts)
        ? payload.shortcuts
        : [];
      activeBatches = Array.isArray(batchPayload.active) ? batchPayload.active : [];
      recentBatches = Array.isArray(batchPayload.recent) ? batchPayload.recent : [];
      shortcutsReady = true;
      if (queueError === 'Meal shortcuts could not be loaded.') {
        queueError = null;
      }
    } catch {
      if (requestId === shortcutLoadRequest) {
        queueError = 'Meal shortcuts could not be loaded.';
        shortcutsReady = true;
      }
    }
  }

  async function quickAdd(foodResult: FoodResultView): Promise<void> {
    if (pendingFoodId !== null) {
      return;
    }

    const food = tracker.cache?.foods.find((item) => item.id === foodResult.id);
    const replay = food?.latestUse == null
      ? null
      : replayLatestFoodPortion(food, food.latestUse);

    if (food === undefined || replay === null) {
      queueError = 'Choose an amount for this food before using Quick Add.';
      return;
    }

    const userId = tracker.cache?.user.id;
    if (userId === undefined) {
      queueError = 'This change could not be saved on this device.';
      return;
    }

    pendingFoodId = food.id;
    queueError = null;

    try {
      const clientMutationId = crypto.randomUUID();
      await queueDiaryLog(
        userId,
        food.id,
        logFoodInputSchema.parse({
          clientMutationId,
          portionKind: replay.portionKind,
          portionCount: replay.portionCount,
          diaryDate: selectedDate,
          mealSlot: destinationMealSlot
        })
      );
      await clearFoodSearch();
      await reloadTrackerStore(tracker);
    } catch {
      queueError = 'This change could not be saved on this device.';
    } finally {
      pendingFoodId = null;
    }
  }

  function updateFoodSearch(value: string): void {
    foodQueryDraft = value;
    const revision = ++searchRevision;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (revision !== searchRevision) return;

      const target = resolve(withQuery('/foods', {
        date: selectedDate,
        mealSlot: destinationMealSlot,
        tab: activeTab,
        q: value.trim() || undefined
      }));
      const targetUrl = new URL(target, window.location.origin);
      searchDrafts.set(targetUrl.href, value);
      void goto(target, {
        replaceState: true,
        keepFocus: true,
        noScroll: true
      });
    }, 150);
  }

  function handleBarcode(barcode: string): void {
    scannerOpen = false;
    const matchingFood = catalogueFoods.find((food) => food.barcode === barcode);
    const target = matchingFood === undefined
      ? resolve(withQuery('/foods/new', {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          barcode
        }))
      : resolve(withQuery('/foods', {
          date: selectedDate,
          mealSlot: destinationMealSlot,
          q: barcode
        }));
    void goto(target, { replaceState: true });
  }

  function handleBackToDiary(event: MouseEvent): void {
    if (
      !canPopToDiary ||
      window.history.length <= 1 ||
      !isUnmodifiedPrimaryClick(event)
    ) {
      return;
    }

    event.preventDefault();
    rememberFoodsCanPopToDiary(false);
    history.back();
  }

  afterNavigate(({ from, to }) => {
    if (to === null) return;

    if (to.url.pathname === '/') {
      rememberFoodsCanPopToDiary(false);
      canPopToDiary = false;
    }

    if (to.url.pathname === '/foods') {
      if (from?.url.pathname === '/') {
        const fromDate = from.url.searchParams.get('date') ?? todayInDublin();
        canPopToDiary = fromDate === selectedDate;
        rememberFoodsCanPopToDiary(canPopToDiary);
      } else if (
        from === null ||
        (from.url.pathname !== '/foods' && !isFoodLogPath(from.url.pathname))
      ) {
        canPopToDiary = false;
        rememberFoodsCanPopToDiary(false);
      } else {
        canPopToDiary = readFoodsCanPopToDiary();
      }
    }

    const pendingReturn = to.url.pathname === '/foods' &&
      from !== null &&
      isFoodLogPath(from.url.pathname)
      ? consumePendingFoodLogReturn()
      : null;

    const savedDraft = searchDrafts.get(to.url.href);
    foodQueryDraft = savedDraft ??
      to.url.searchParams.get('q') ??
      to.url.searchParams.get('barcode') ??
      '';

    if (pendingReturn !== null) {
      foodQueryDraft = '';
      searchRevision += 1;
      clearTimeout(searchTimer);
      // The return target was resolved before it was stored by the local log flow.
      // eslint-disable-next-line svelte/no-navigation-without-resolve
      void goto(pendingReturn, {
        replaceState: true,
        noScroll: true
      }).catch(() => {});
    }
  });

  $effect(() => {
    const shouldRefresh = ['added', 'created', 'saved', 'archived']
      .some((parameter) => page.url.searchParams.has(parameter));

    if (shouldRefresh && !tracker.isOffline) {
      void refreshTrackerSnapshot(tracker, selectedDate).catch(() => {});
    }
  });

  $effect(() => {
    if (tracker.isOffline || activeTab !== 'shortcuts') {
      return;
    }

    void loadShortcuts();
  });

  // A search update firing after a link was tapped would cancel that navigation.
  beforeNavigate(({ from, to }) => {
    if (to?.route.id !== from?.route.id) clearTimeout(searchTimer);
  });

  onDestroy(() => clearTimeout(searchTimer));
</script>

<svelte:head>
  <title>Add food | Calorie Tracker</title>
</svelte:head>

<TrackerFoodSearchScreen
  {selectedDate}
  {destinationMealSlot}
  isOffline={tracker.isOffline}
  {foodQuery}
  {queueError}
  created={createdState(page.url.searchParams.get('created'))}
  shortcutArchived={page.url.searchParams.get('shortcutArchived') === '1'}
  batchArchived={page.url.searchParams.get('batchArchived') === '1'}
  {activeTab}
  foodsTabHref={catalogueTabHref('foods')}
  shortcutsTabHref={catalogueTabHref('shortcuts')}
  foodsCatalogueReady={tracker.cache !== null}
  {foodResults}
  {shortcutsReady}
  {shortcutResults}
  offlineCapabilityMessage={OFFLINE_CAPABILITY_MESSAGE}
  backHref={withHash(
    resolve(withQuery('/', { date: selectedDate })),
    destinationMealSlot
  ) as ResolvedPathname}
  clearHref={clearFoodSearchHref()}
  createFoodHref={resolve(withQuery('/foods/new', {
    date: selectedDate,
    mealSlot: destinationMealSlot
  }))}
  untrackedFoodHref={resolve(withQuery('/diary/untracked/new', {
    date: selectedDate,
    mealSlot: destinationMealSlot,
    name: foodQuery.trim() || undefined
  }))}
  estimateHref={resolve(withQuery('/diary/estimate/new', {
    date: selectedDate,
    mealSlot: destinationMealSlot,
    name: foodQuery.trim() || undefined
  }))}
  onSearchInput={updateFoodSearch}
  onOpenScanner={() => (scannerOpen = true)}
  onBack={handleBackToDiary}
  actions={{ foodHref, editHref: editFoodHref, quickAdd, pendingFoodId }}
  {editShortcutHref}
  {applyShortcutHref}
  {activeBatches}
  {recentBatches}
  {editBatchHref}
  applyBatchHref={applyShortcutHref}
  {newBatchHref}
  {cookAgainHref}
/>

{#if scannerOpen}
  <BarcodeScanner onscan={handleBarcode} onclose={() => (scannerOpen = false)} />
{/if}
