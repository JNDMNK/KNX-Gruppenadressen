<script lang="ts">
  import type { InvitationCreated, InvitationView } from '@ga-planer/shared';
  import { apiDelete, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime, invitationStatusClass, roleLabel } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import InviteResult from './InviteResult.svelte';

  let {
    invitations,
    baseUrl,
    showCompany = false,
    onchange,
  }: {
    invitations: InvitationView[];
    /** z. B. /api/admin/invitations oder /api/company/invitations */
    baseUrl: string;
    showCompany?: boolean;
    onchange: () => void;
  } = $props();

  let result = $state<InvitationCreated | null>(null);
  let error = $state('');

  async function resend(inv: InvitationView) {
    error = '';
    try {
      result = await apiPost<InvitationCreated>(`${baseUrl}/${inv.id}/resend`);
      onchange();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function revoke(inv: InvitationView) {
    const ok = await confirmDialog({
      title: t('invite.revokeTitle'),
      message: t('invite.revokeConfirm', { email: inv.email }),
      confirmLabel: t('invite.revoke'),
      danger: true,
    });
    if (!ok) return;
    error = '';
    try {
      await apiDelete(`${baseUrl}/${inv.id}`);
      onchange();
    } catch (e) {
      error = errorMessage(e);
    }
  }
</script>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if result}<InviteResult {result} onclose={() => (result = null)} />{/if}

{#if invitations.length === 0}
  <p class="empty">{t('invite.none')}</p>
{:else}
  <div class="table-wrap">
    <table class="data">
      <thead>
        <tr>
          <th>{t('fields.email')}</th>
          {#if showCompany}<th>{t('company.company')}</th>{/if}
          <th>{t('roles.role')}</th>
          <th>{t('invite.status')}</th>
          <th>{t('invite.expires')}</th>
          <th><span class="sr-only">{t('common.actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each invitations as inv (inv.id)}
          <tr>
            <td data-label={t('fields.email')}>{inv.email}</td>
            {#if showCompany}<td data-label={t('company.company')}>
                {inv.companyName ?? t('company.none')}
              </td>{/if}
            <td data-label={t('roles.role')}>{roleLabel(inv.role, inv.companyRole)}</td>
            <td data-label={t('invite.status')}>
              <span class="badge {invitationStatusClass(inv.status)}">
                {t(`invite.statuses.${inv.status}`)}
              </span>
            </td>
            <td data-label={t('invite.expires')}>{formatDateTime(inv.expiresAt)}</td>
            <td class="actions">
              {#if inv.status !== 'accepted'}
                <button class="btn btn-sm" type="button" onclick={() => resend(inv)}>
                  {t('invite.resend')}
                </button>
              {/if}
              {#if inv.status === 'open'}
                <button class="btn btn-sm btn-danger" type="button" onclick={() => revoke(inv)}>
                  {t('invite.revoke')}
                </button>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
