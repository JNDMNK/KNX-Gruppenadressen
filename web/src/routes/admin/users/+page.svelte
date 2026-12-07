<script lang="ts">
  import { onMount } from 'svelte';
  import type { CompanyView, UserView } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '$lib/api';
  import { confirmDialog } from '$lib/confirm.svelte';
  import { formatDateTime, mfaLabel, roleLabel } from '$lib/format';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  let users = $state<UserView[]>([]);
  let companies = $state<CompanyView[]>([]);
  let query = $state('');
  let error = $state('');
  let msg = $state('');

  // Bearbeiten
  let editing = $state<UserView | null>(null);
  let eName = $state('');
  let eRole = $state<'user' | 'superadmin'>('user');
  let eCompanyId = $state('');
  let eCompanyRole = $state<'member' | 'admin'>('member');

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.name, u.email, u.companyName ?? ''].some((v) => v.toLowerCase().includes(q)),
    );
  });

  async function load() {
    try {
      [users, companies] = await Promise.all([
        apiGet<UserView[]>('/api/admin/users'),
        apiGet<CompanyView[]>('/api/admin/companies'),
      ]);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  function startEdit(u: UserView) {
    editing = u;
    eName = u.name;
    eRole = u.role;
    eCompanyId = u.companyId ?? '';
    eCompanyRole = u.companyRole ?? 'member';
    msg = error = '';
  }

  async function saveEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!editing) return;
    error = msg = '';
    try {
      await apiPatch(`/api/admin/users/${editing.id}`, {
        name: eName,
        role: eRole,
        companyId: eCompanyId || null,
        companyRole: eCompanyId ? eCompanyRole : null,
      });
      if (editing.id === session.user?.id) await session.refresh();
      editing = null;
      msg = t('common.saved');
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function toggleDisabled(u: UserView) {
    if (!u.disabled) {
      const ok = await confirmDialog({
        title: t('admin.disable'),
        message: t('admin.disableConfirm', { name: u.name }),
        confirmLabel: t('admin.disable'),
        danger: true,
      });
      if (!ok) return;
    }
    error = msg = '';
    try {
      await apiPatch(`/api/admin/users/${u.id}`, { disabled: !u.disabled });
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function unlock(u: UserView) {
    error = msg = '';
    try {
      await apiPost(`/api/admin/users/${u.id}/unlock`);
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function reset2fa(u: UserView) {
    const ok = await confirmDialog({
      title: t('security.reset2fa'),
      message: t('security.reset2faConfirm', { name: u.name }),
      confirmLabel: t('security.reset2fa'),
      danger: true,
    });
    if (!ok) return;
    error = msg = '';
    try {
      await apiPost(`/api/admin/users/${u.id}/reset-2fa`);
      msg = t('security.reset2faDone');
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function remove(u: UserView) {
    const ok = await confirmDialog({
      title: t('admin.deleteUser'),
      message: t('admin.deleteUserConfirm', { name: u.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    error = msg = '';
    try {
      await apiDelete(`/api/admin/users/${u.id}`);
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }
</script>

<svelte:head><title>{t('admin.users')} · {t('app.name')}</title></svelte:head>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}

{#if editing}
  <section class="card stack">
    <h2>{t('admin.editUser')}: {editing.email}</h2>
    <form class="stack" onsubmit={saveEdit}>
      <div class="form-row">
        <label>
          {t('fields.name')}
          <input bind:value={eName} required maxlength="100" />
        </label>
        <label>
          {t('roles.role')}
          <select bind:value={eRole} disabled={editing.id === session.user?.id}>
            <option value="user">{t('roles.user')}</option>
            <option value="superadmin">{t('roles.superadmin')}</option>
          </select>
        </label>
        <label>
          {t('admin.company')}
          <select bind:value={eCompanyId}>
            <option value="">{t('admin.noCompany')}</option>
            {#each companies as c (c.id)}
              <option value={c.id}>{c.name}</option>
            {/each}
          </select>
        </label>
        {#if eCompanyId}
          <label>
            {t('roles.role')} ({t('company.company')})
            <select bind:value={eCompanyRole}>
              <option value="member">{t('roles.member')}</option>
              <option value="admin">{t('roles.companyAdmin')}</option>
            </select>
          </label>
        {/if}
      </div>
      <div class="row">
        <button class="btn btn-primary" type="submit">{t('common.save')}</button>
        <button class="btn" type="button" onclick={() => (editing = null)}
          >{t('common.cancel')}</button
        >
      </div>
    </form>
  </section>
{/if}

<section class="card stack">
  <div class="page-head">
    <h2>{t('admin.users')} ({users.length})</h2>
    <input
      type="search"
      bind:value={query}
      placeholder={t('admin.search')}
      style="max-width:280px"
      aria-label={t('admin.search')}
    />
  </div>
  <div class="table-wrap">
    <table class="data">
      <thead>
        <tr>
          <th>{t('fields.name')}</th>
          <th>{t('admin.company')}</th>
          <th>{t('roles.role')}</th>
          <th>{t('admin.status')}</th>
          <th>{t('security.mfaColumn')}</th>
          <th>{t('company.lastLogin')}</th>
          <th><span class="sr-only">{t('common.actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each filtered as u (u.id)}
          <tr>
            <td data-label={t('fields.name')}>
              <div class="who">
                <strong
                  >{u.name}{#if u.id === session.user?.id}{' '}<span class="muted"
                      >({t('company.you')})</span
                    >{/if}</strong
                >
                <span class="muted">{u.email}</span>
              </div>
            </td>
            <td data-label={t('admin.company')}>{u.companyName ?? '–'}</td>
            <td data-label={t('roles.role')}>
              <span
                class="badge {u.role === 'superadmin' || u.companyRole === 'admin'
                  ? 'badge-green'
                  : ''}">{roleLabel(u.role, u.companyRole)}</span
              >
            </td>
            <td data-label={t('admin.status')}>
              {#if u.disabled}
                <span class="badge badge-red">{t('admin.disabled')}</span>
              {:else if u.lockedUntil}
                <span class="badge badge-warn">{t('admin.locked')}</span>
              {:else}
                <span class="badge">{t('admin.active')}</span>
              {/if}
            </td>
            <td data-label={t('security.mfaColumn')}>{mfaLabel(u)}</td>
            <td data-label={t('company.lastLogin')}>{formatDateTime(u.lastLoginAt)}</td>
            <td class="actions">
              <button class="btn btn-sm" type="button" onclick={() => startEdit(u)}
                >{t('common.edit')}</button
              >
              {#if u.lockedUntil}
                <button class="btn btn-sm" type="button" onclick={() => unlock(u)}
                  >{t('admin.unlock')}</button
                >
              {/if}
              {#if u.id !== session.user?.id && (u.totpEnabled || u.passkeyCount > 0)}
                <button class="btn btn-sm" type="button" onclick={() => reset2fa(u)}
                  >{t('security.reset2fa')}</button
                >
              {/if}
              {#if u.id !== session.user?.id}
                <button class="btn btn-sm" type="button" onclick={() => toggleDisabled(u)}>
                  {u.disabled ? t('admin.enable') : t('admin.disable')}
                </button>
                <button class="btn btn-sm btn-danger" type="button" onclick={() => remove(u)}
                  >{t('common.delete')}</button
                >
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .who {
    display: flex;
    flex-direction: column;
  }
  @media (max-width: 760px) {
    .who {
      align-items: flex-end;
      text-align: right;
    }
  }
</style>
