<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type { CompanyDetail, UserView } from '@ga-planer/shared';
  import InvitationList from '#lib/components/InvitationList.svelte';
  import InviteForm from '#lib/components/InviteForm.svelte';
  import LicenseEditor from '#lib/components/LicenseEditor.svelte';
  import { apiDelete, apiGet, apiPatch, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime, roleLabel } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';

  const id = $derived(page.params.id ?? '');
  let detail = $state<CompanyDetail | null>(null);
  let error = $state('');
  let msg = $state('');
  let name = $state('');

  async function load() {
    try {
      detail = await apiGet<CompanyDetail>(`/api/admin/companies/${id}`);
      name = detail.company.name;
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  async function update(body: Record<string, unknown>) {
    error = msg = '';
    try {
      await apiPatch(`/api/admin/companies/${id}`, body);
      msg = t('common.saved');
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function setMemberRole(m: UserView, companyRole: 'admin' | 'member') {
    error = '';
    try {
      await apiPatch(`/api/admin/users/${m.id}`, { companyRole });
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function removeMember(m: UserView) {
    const ok = await confirmDialog({
      title: t('company.removeTitle'),
      message: t('company.removeConfirm', { name: m.name }),
      confirmLabel: t('company.remove'),
      danger: true,
    });
    if (!ok) return;
    error = '';
    try {
      await apiPatch(`/api/admin/users/${m.id}`, { companyId: null });
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function remove() {
    if (!detail) return;
    const ok = await confirmDialog({
      title: t('admin.deleteCompany'),
      message: t('admin.deleteCompanyConfirm', { name: detail.company.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/admin/companies/${id}`);
      await goto('/admin/companies');
    } catch (e) {
      error = errorMessage(e);
    }
  }
</script>

<svelte:head>
  <title>{detail?.company.name ?? t('admin.companies')} · {t('app.name')}</title>
</svelte:head>

<a href="/admin/companies">← {t('admin.companies')}</a>
{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}

{#if detail}
  {#if detail.company.adminCount === 0}
    <div class="alert alert-warning">{t('admin.noAdminWarning')}</div>
  {/if}

  <section class="card stack">
    <h2>{t('license.edit')}</h2>
    {#key detail.company.id}
      <LicenseEditor
        companyId={detail.company.id}
        license={detail.company.license}
        members={detail.members.length}
        onsaved={load}
      />
    {/key}
  </section>

  <div class="grid-2">
    <section class="card stack">
      <h2>{t('admin.rename')}</h2>
      <form class="form-row" onsubmit={(e) => (e.preventDefault(), update({ name }))}>
        <label>
          {t('admin.companyName')}
          <input bind:value={name} required maxlength="120" />
        </label>
        <div><button class="btn btn-primary" type="submit">{t('common.save')}</button></div>
      </form>
    </section>

    <section class="card stack">
      <h2>{t('company.settings')}</h2>
      <label class="switch-row">
        <input
          type="checkbox"
          checked={detail.company.enforce2fa}
          onchange={(e) => update({ enforce2fa: e.currentTarget.checked })}
        />
        <span>
          <strong>{t('company.enforce2fa')}</strong><span class="hint">
            {t('company.enforce2faHint')}
          </span>
        </span>
      </label>
      <label class="switch-row">
        <input
          type="checkbox"
          checked={detail.company.onlyCompanyTemplates}
          onchange={(e) => update({ onlyCompanyTemplates: e.currentTarget.checked })}
        />
        <span>
          <strong>{t('company.onlyCompanyTemplates')}</strong><span class="hint">
            {t('company.onlyCompanyTemplatesHint')}
          </span>
        </span>
      </label>
    </section>
  </div>

  <section class="card stack">
    <h2>{t('company.members')} ({detail.members.length})</h2>
    {#if detail.members.length === 0}
      <p class="empty">–</p>
    {:else}
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>{t('fields.name')}</th>
              <th>{t('fields.email')}</th>
              <th>{t('roles.role')}</th>
              <th>{t('company.lastLogin')}</th>
              <th><span class="sr-only">{t('common.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each detail.members as m (m.id)}
              <tr>
                <td data-label={t('fields.name')}><strong>{m.name}</strong></td>
                <td data-label={t('fields.email')}>{m.email}</td>
                <td data-label={t('roles.role')}>
                  <span class="badge {m.companyRole === 'admin' ? 'badge-green' : ''}">
                    {roleLabel('user', m.companyRole)}
                  </span>
                </td>
                <td data-label={t('company.lastLogin')}>{formatDateTime(m.lastLoginAt)}</td>
                <td class="actions">
                  {#if m.companyRole === 'admin'}
                    <button
                      class="btn btn-sm"
                      type="button"
                      onclick={() => setMemberRole(m, 'member')}
                    >
                      {t('company.makeMember')}
                    </button>
                  {:else}
                    <button
                      class="btn btn-sm"
                      type="button"
                      onclick={() => setMemberRole(m, 'admin')}
                    >
                      {t('company.makeAdmin')}
                    </button>
                  {/if}
                  <button
                    class="btn btn-sm btn-danger"
                    type="button"
                    onclick={() => removeMember(m)}
                  >
                    {t('company.remove')}
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>

  <section class="card stack">
    <h2>{t('company.inviteTitle')}</h2>
    <InviteForm url="/api/admin/invitations" mode="admin" fixedCompanyId={id} oninvited={load} />
    <h3>{t('company.invitations')}</h3>
    <InvitationList
      invitations={detail.invitations}
      baseUrl="/api/admin/invitations"
      onchange={load}
    />
  </section>

  <section class="card stack">
    <h2>{t('admin.deleteCompany')}</h2>
    <div>
      <button class="btn btn-danger" type="button" onclick={remove}>
        {t('admin.deleteCompany')}
      </button>
    </div>
  </section>
{/if}
