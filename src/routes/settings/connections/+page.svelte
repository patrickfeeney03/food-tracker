<script lang="ts">
  import { resolve } from '$app/paths';
  import AppPageShell from '$lib/components/AppPageShell.svelte';
  import BackPageHeader from '$lib/components/BackPageHeader.svelte';
  import FeedbackBanner from '$lib/components/FeedbackBanner.svelte';
  import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
  import { formatDate } from '$lib/nutrition/format';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head>
  <title>AI Connections | Calorie Tracker</title>
  <meta name="description" content="Connect AI apps to Calorie Tracker and manage their access." />
</svelte:head>

<AppPageShell class="px-4 pb-8 pt-4 sm:px-7 sm:py-8">
  <BackPageHeader
    href={resolve('/settings')}
    backLabel="Back to settings"
    title="AI connections"
    description="Let an AI app use your foods, diary and targets, and remove access you no longer want."
  />

  {#if data.disconnected}
    <FeedbackBanner class="mb-5" message="App disconnected." />
  {/if}

  {#if form?.disconnectError}
    <p
      class="mb-5 rounded-xl border border-[var(--app-danger-border)] bg-[var(--app-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--app-danger-text)]"
      role="alert"
    >
      {form.disconnectError}
    </p>
  {/if}

  <div class="space-y-7">
    <SettingsSection headingId="connect-heading" title="Connect an app">
      <div class="px-4 py-4">
        <p class="text-sm text-[var(--app-muted)]">
          In Claude, open Settings → Connectors → Add custom connector and paste this URL. Then sign
          in and choose Allow. The app can edit your data only if you allow it.
        </p>
        <p
          class="mt-3 select-all break-all rounded-lg border border-[var(--app-border)] px-3 py-2 font-mono text-sm text-[var(--app-text)]"
        >
          {data.connectorUrl}
        </p>
      </div>
    </SettingsSection>

    <SettingsSection headingId="apps-heading" title="Connected apps">
      {#if data.connections === null}
        <p class="px-4 py-3 text-sm text-[var(--app-muted)]">
          AI connections are not available in the development server. Run the built Worker to use
          them.
        </p>
      {:else if data.connections.length === 0}
        <p class="px-4 py-3 text-sm text-[var(--app-muted)]">No apps are connected.</p>
      {:else}
        <ul class="divide-y divide-[var(--app-border)]">
          {#each data.connections as connection (connection.id)}
            <li class="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0">
                <h3 class="break-words text-sm font-semibold text-[var(--app-text)]">
                  {connection.name}
                </h3>
                <p class="mt-0.5 text-xs text-[var(--app-muted)]">
                  {connection.canEdit ? 'Can edit' : 'Read only'} · Connected {formatDate(connection.connectedOn)}
                </p>
              </div>

              <form method="POST" action="?/disconnect" class="shrink-0">
                <input type="hidden" name="connectionId" value={connection.id} />
                <button
                  type="submit"
                  class="inline-flex min-h-11 w-full items-center justify-center rounded-lg
                    bg-[var(--app-danger-bg)] px-3 text-sm font-semibold
                    text-[var(--app-danger-text)] transition hover:bg-[var(--app-panel)]
                    focus-visible:outline-2 focus-visible:outline-offset-2
                    focus-visible:outline-[var(--app-danger-text)] sm:w-auto"
                >
                  Disconnect
                </button>
              </form>
            </li>
          {/each}
        </ul>
      {/if}
    </SettingsSection>
  </div>
</AppPageShell>
