<script lang="ts">
  import { onMount } from 'svelte';
  import type { CompanyView, InvitationView } from '@ga-planer/shared';
  import InvitationList from '$lib/components/InvitationList.svelte';
  import InviteForm from '$lib/components/InviteForm.svelte';
  import { apiGet, errorMessage } from '$lib/api';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  let invitations = $state<InvitationView[]>([]);
  let companies = $state<CompanyView[]>([]);
  let filter = $state<'open' | 'all'>('open');
  let error = $state('');

  const shown = $derived(
    filter === 'all'
      ? invitations
      : invitations.filter((i) => i.status === 'open' || i.status === 'expired'),
  );

  async function load() {
    try {
      [invitations, companies] = await Promise.all([
        apiGet<InvitationView[]>('/api/admin/invitations'),
        apiGet<CompanyView[]>('/api/admin/companies'),
      ]);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);
</script>

<svelte:head><title>{t('admin.invitations')} · {t('app.name')}</title></svelte:head>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if !session.mailConfigured}<div class="alert alert-warning">
    {t('admin.notConfigured')} <a href="/admin/email">{t('admin.email')}</a>
  </div>{/if}

<section class="card stack">
  <h2>{t('admin.inviteUser')}</h2>
  <InviteForm url="/api/admin/invitations" mode="admin" {companies} oninvited={load} />
</section>

<section class="card stack">
  <div class="page-head">
    <h2>{t('admin.invitations')}</h2>
    <select bind:value={filter} style="width:auto" aria-label="Filter">
      <option value="open">{t('admin.filterOpen')}</option>
      <option value="all">{t('admin.filterAll')}</option>
    </select>
  </div>
  <InvitationList
    invitations={shown}
    baseUrl="/api/admin/invitations"
    showCompany
    onchange={load}
  />
</section>
