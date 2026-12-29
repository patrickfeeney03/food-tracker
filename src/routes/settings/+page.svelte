<script lang="ts">
  import { resolve } from '$app/paths';
  import AppPageShell from '$lib/components/AppPageShell.svelte';
  import BackPageHeader from '$lib/components/BackPageHeader.svelte';
  import FeedbackBanner from '$lib/components/FeedbackBanner.svelte';
  import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
  import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
  import { formatGrams, formatKcal } from '$lib/nutrition/format';
  import {
    applyPwaUpdate,
    pwaApplyingUpdate,
    pwaIsOnline,
    pwaNeedRefresh,
    pwaServiceWorkerStatus,
    type PwaServiceWorkerStatus
  } from '$lib/pwa';
  import { handleOfflineAwareSignOut } from '$lib/offline/sign-out';
  import type { PageProps } from './$types';

  const serviceWorkerStatusLabels: Record<PwaServiceWorkerStatus, string> = {
    checking: 'Checking service worker…',
    installing: 'Setting up offline support…',
    'reload-required': 'Reload once to finish setup',
    ready: 'Active · this app is controlled',
    unsupported: 'Unavailable in this browser',
    error: 'Setup failed · reopen while online'
  };

  let { data, form }: PageProps = $props();
  let isSigningOut = $state(false);

  let goalSummary = $derived(
    data.currentGoal === null
      ? 'No current targets'
      : `${formatKcal(data.currentGoal.targetEnergyMkcal)} kcal · P ${formatGrams(data.currentGoal.targetProteinMg, 0)} g · C ${formatGrams(data.currentGoal.targetCarbsMg, 0)} g · F ${formatGrams(data.currentGoal.targetFatMg, 0)} g`
  );

  let themeLabel = $derived(
    data.theme === 'system'
      ? 'Use system setting'
      : data.theme === 'dark'
        ? 'Always use dark mode'
        : 'Always use light mode'
  );

  async function handleSignOut(event: SubmitEvent) {
    if (isSigningOut) {
      return;
    }

    isSigningOut = true;
    const result = await handleOfflineAwareSignOut(event);

    if (result === 'cancelled') {
      isSigningOut = false;
    }
  }
</script>

<svelte:head>
  <title>Settings | Calorie Tracker</title>
  <meta
    name="description"
    content="Manage your Calorie Tracker goals, account, data, and appearance."
  />
</svelte:head>

<AppPageShell class="px-3 py-4 sm:px-6 sm:py-8">
  <div class="w-full">
    <BackPageHeader
      href={resolve('/')}
      backLabel="Back to diary"
      title="Settings"
      class="mb-8 flex min-h-11 items-center gap-3"
      titleClass="text-xl font-bold tracking-tight"
    />

    {#if data.targetsSaved}
      <FeedbackBanner class="mb-5" message="Daily targets saved." />
    {/if}

    <div class="space-y-7">
      <SettingsSection headingId="goals-heading" title="Goals">
        <SettingsRow
          label="Daily targets"
          value={goalSummary}
          route="/settings/goals"
        />
        <SettingsRow
          label="Goal history"
          description="Effective-dated changes"
          route="/settings/goals/history"
          separatorBefore
        />
      </SettingsSection>

      <SettingsSection headingId="account-heading" title="Account & data">
        <SettingsRow
          label="Account"
          value={`${data.user.name} · ${data.user.email}`}
          route="/settings/account"
        />
        <SettingsRow
          label="Active sessions"
          description={`${data.activeSessionCount} ${data.activeSessionCount === 1 ? 'session' : 'sessions'}`}
          route="/settings/sessions"
          separatorBefore
        />
        <SettingsRow
          label="AI connections"
          description="Use your data from an AI app"
          route="/settings/connections"
          separatorBefore
        />
        <SettingsRow
          label="Export data"
          description="Download JSON or CSV"
          route="/settings/export"
          separatorBefore
        />
      </SettingsSection>

      <section aria-labelledby="appearance-heading">
        <h2
          id="appearance-heading"
          class="mb-2 px-0.5 text-[0.6875rem] font-bold uppercase tracking-wide text-[var(--app-muted)]"
        >
          Appearance
        </h2>

        <details class="group rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] shadow-sm">
          <summary
            class="flex min-h-[4.25rem] cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)] [&::-webkit-details-marker]:hidden"
          >
            <div class="min-w-0 flex-1">
              <p class="text-sm font-semibold text-[var(--app-text)]">Dark mode</p>
              <p class="mt-0.5 text-xs text-[var(--app-muted)]">{themeLabel}</p>
            </div>
            <span
              aria-hidden="true"
              class="size-4 shrink-0 rounded-full border-2 border-[var(--app-muted)]
                group-open:border-[var(--app-accent)] group-open:bg-[var(--app-accent)]
                group-open:ring-2 group-open:ring-[var(--app-accent-soft)]"
            ></span>
          </summary>

          <form method="POST" action="?/theme" class="border-t border-[var(--app-border)] p-4">
            <fieldset class="space-y-2">
              <legend class="sr-only">Choose appearance</legend>

              {#each [
                { value: 'system', label: 'System', detail: 'Match this device' },
                { value: 'light', label: 'Light', detail: 'Always use light mode' },
                { value: 'dark', label: 'Dark', detail: 'Always use dark mode' }
              ] as option (option.value)}
                <label
                  class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 transition hover:bg-[var(--app-panel-hover)]"
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={data.theme === option.value}
                    class="!size-4 !min-h-0 !w-4 accent-[var(--app-accent)]"
                  />
                  <span class="min-w-0">
                    <span class="block text-sm font-semibold text-[var(--app-text)]">
                      {option.label}
                    </span>
                    <span class="block text-xs text-[var(--app-muted)]">{option.detail}</span>
                  </span>
                </label>
              {/each}
            </fieldset>

            {#if form?.themeError}
              <p class="mt-3 text-sm font-medium text-[var(--app-danger-text)]" role="alert">
                {form.themeError}
              </p>
            {/if}

            {#if form?.themeSaved}
              <p class="mt-3 text-sm font-medium text-[var(--app-success-text)]" role="status">
                Appearance saved.
              </p>
            {/if}

            <button
              type="submit"
              class="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg
                bg-[var(--app-accent)] px-4 text-sm font-semibold text-white transition
                hover:bg-[var(--app-accent-hover)] focus-visible:outline-2
                focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]"
            >
              Apply appearance
            </button>
          </form>
        </details>
      </section>

      <section aria-labelledby="app-heading">
        <h2
          id="app-heading"
          class="mb-2 px-0.5 text-[0.6875rem] font-bold uppercase tracking-wide text-[var(--app-muted)]"
        >
          App
        </h2>

        <div class="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] shadow-sm">
          <div class="flex min-h-[4.25rem] items-center gap-3 px-4 py-3">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-semibold text-[var(--app-text)]">Network status</p>
              <p class="mt-0.5 text-xs text-[var(--app-muted)]" aria-live="polite">
                {$pwaIsOnline
                  ? 'Online · logging available'
                  : 'Offline · connectivity required to log food'}
              </p>
            </div>
            <span
              aria-hidden="true"
              class={[
                'size-3 shrink-0 rounded-full',
                $pwaIsOnline ? 'bg-[var(--app-green)]' : 'bg-[var(--app-orange)]'
              ]}
            ></span>
          </div>

          <div class="border-t border-[var(--app-border)]">
            <div class="flex min-h-[4.25rem] items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold text-[var(--app-text)]">Offline fallback</p>
                <p class="mt-0.5 text-xs text-[var(--app-muted)]" aria-live="polite">
                  {serviceWorkerStatusLabels[$pwaServiceWorkerStatus]}
                </p>
              </div>
              <span
                aria-hidden="true"
                class={[
                  'size-3 shrink-0 rounded-full',
                  $pwaServiceWorkerStatus === 'ready'
                    ? 'bg-[var(--app-green)]'
                    : 'bg-[var(--app-orange)]'
                ]}
              ></span>
            </div>
          </div>

          <div class="border-t border-[var(--app-border)]">
            <div class="flex min-h-[4.25rem] items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold text-[var(--app-text)]">App update</p>
                <p class="mt-0.5 text-xs text-[var(--app-muted)]" aria-live="polite">
                  {$pwaNeedRefresh
                    ? 'A new version is ready. Update when you are not mid-log.'
                    : 'You are on the latest installed shell.'}
                </p>
              </div>

              {#if $pwaNeedRefresh}
                <button
                  type="button"
                  disabled={$pwaApplyingUpdate}
                  onclick={applyPwaUpdate}
                  class="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg
                    bg-[var(--app-accent)] px-3 text-sm font-semibold text-white transition
                    hover:bg-[var(--app-accent-hover)] focus-visible:outline-2
                    focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]
                    disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {$pwaApplyingUpdate ? 'Updating…' : 'Update'}
                </button>
              {/if}
            </div>
          </div>
        </div>
      </section>
    </div>

    <footer class="mt-8 flex items-center justify-between gap-4 px-0.5 pb-2">
      <p class="text-xs text-[var(--app-muted)]">Version {data.version}</p>

      <form method="POST" action={resolve('/logout')} onsubmit={handleSignOut}>
        <button
          type="submit"
          disabled={isSigningOut}
          class="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm
            font-medium text-[var(--app-danger-text)] transition hover:bg-[var(--app-danger-bg)]
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-[var(--app-danger-text)] disabled:cursor-not-allowed
            disabled:opacity-60"
        >
          {isSigningOut ? 'Signing out…' : 'Sign out'}
        </button>
      </form>
    </footer>
  </div>
</AppPageShell>
