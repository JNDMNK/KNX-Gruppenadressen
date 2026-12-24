<script lang="ts">
  import { onMount } from 'svelte';
  import type { CompanyView, InvitationView, UserView } from '@ga-planer/shared';
  import ActionMenu, { type ActionItem } from '#lib/components/ActionMenu.svelte';
  import InvitationList from '#lib/components/InvitationList.svelte';
  import InviteForm from '#lib/components/InviteForm.svelte';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime, mfaLabel, roleLabel } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let users = $state<UserView[]>([]);
  let companies = $state<CompanyView[]>([]);
  let invitations = $state<InvitationView[]>([]);
  let invFilter = $state<'open' | 'all'>('open');
  let inviteOpen = $state(false);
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

  const shownInvitations = $derived(
    invFilter === 'all'
      ? invitations
      : invitations.filter((i) => i.status === 'open' || i.status === 'expired'),
  );

  async function load() {
    try {
      [users, companies, invitations] = await Promise.all([
        apiGet<UserView[]>('/api/admin/users'),
        apiGet<CompanyView[]>('/api/admin/companies'),
        apiGet<InvitationView[]>('/api/admin/invitations'),
      ]);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(() => {
    void load();
    if (location.hash === '#invite') inviteOpen = true;
  });

  /** Aktionen im Menü „⋯“ (Bearbeiten steht als eigener Knopf daneben) */
  function actions(u: UserView): ActionItem[] {
    const out: ActionItem[] = [];
    if (u.lockedUntil) out.push({ label: t('admin.unlock'), onclick: () => unlock(u) });
    if (u.id !== session.user?.id && (u.totpEnabled || u.passkeyCount > 0))
      out.push({ label: t('security.reset2fa'), onclick: () => reset2fa(u) });
    if (u.id !== session.user?.id) {
      out.push({
        label: u.disabled ? t('admin.enable') : t('admin.disable'),
        onclick: () => toggleDisabled(u),
      });
      out.push({ label: t('common.delete'), onclick: () => remove(u), danger: true });
    }
    return out;
  }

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
        <button class="btn" type="button" onclick={() => (editing = null)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  </section>
{/if}

<section class="card stack">
  <div class="page-head">
    <h2>{t('admin.users')} ({users.length})</h2>
    <div class="row headacts">
      <input
        type="search"
        bind:value={query}
        placeholder={t('admin.search')}
        aria-label={t('admin.search')}
      />
      <button
        class="btn btn-primary"
        type="button"
        onclick={() => {
          inviteOpen = true;
          setTimeout(() => document.getElementById('invite')?.scrollIntoView({ block: 'start' }));
        }}
      >
        {t('admin.inviteButton')}
      </button>
    </div>
  </div>

  <div class="table-wrap desk">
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
            <td>
              <div class="who">
                <strong>{u.name}{@render you(u)}</strong>
                <span class="muted">{u.email}</span>
              </div>
            </td>
            <td>{u.companyName ?? '–'}</td>
            <td>{@render role(u)}</td>
            <td>{@render status(u)}</td>
            <td>{mfaLabel(u)}</td>
            <td>{formatDateTime(u.lastLoginAt)}</td>
            <td class="acts">{@render acts(u)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <ul class="ulist mob">
    {#each filtered as u (u.id)}
      <li>
        <div class="uinfo">
          <strong>{u.name}{@render you(u)}</strong>
          <span class="muted small">{u.email}</span>
          <span class="muted small">
            {u.companyName ?? t('admin.noCompany')} · {t('company.lastLogin')}: {formatDateTime(
              u.lastLoginAt,
            )}
          </span>
          <span class="badges">{@render role(u)}{@render status(u)}</span>
        </div>
        <div class="acts">{@render acts(u)}</div>
      </li>
    {/each}
  </ul>
  {#if !filtered.length}<p class="muted">{t('admin.noMatches')}</p>{/if}
</section>

<section class="card stack" id="invite">
  <div class="page-head">
    <h2>{t('admin.invitations')}</h2>
    <select bind:value={invFilter} style="width:auto" aria-label={t('admin.invitationFilter')}>
      <option value="open">{t('admin.filterOpen')}</option>
      <option value="all">{t('admin.filterAll')}</option>
    </select>
  </div>
  {#if !session.mailConfigured}<div class="alert alert-warning">
      {t('admin.notConfigured')} <a href="/admin/email">{t('admin.email')}</a>
    </div>{/if}
  {#if inviteOpen}
    <div class="invite">
      <h3>{t('admin.inviteUser')}</h3>
      <InviteForm url="/api/admin/invitations" mode="admin" {companies} oninvited={load} />
    </div>
  {/if}
  <InvitationList
    invitations={shownInvitations}
    baseUrl="/api/admin/invitations"
    showCompany
    onchange={load}
  />
</section>

{#snippet you(u: UserView)}
  {#if u.id === session.user?.id}{' '}<span class="muted">({t('company.you')})</span>{/if}
{/snippet}

{#snippet role(u: UserView)}
  <span class="badge {u.role === 'superadmin' || u.companyRole === 'admin' ? 'badge-green' : ''}">
    {roleLabel(u.role, u.companyRole)}
  </span>
{/snippet}

{#snippet status(u: UserView)}
  {#if u.disabled}
    <span class="badge badge-red">{t('admin.disabled')}</span>
  {:else if u.lockedUntil}
    <span class="badge badge-warn">{t('admin.locked')}</span>
  {:else}
    <span class="badge">{t('admin.active')}</span>
  {/if}
{/snippet}

{#snippet acts(u: UserView)}
  <button class="btn btn-sm" type="button" onclick={() => startEdit(u)}>{t('common.edit')}</button>
  <ActionMenu items={actions(u)} label={t('admin.userActions', { name: u.name })} />
{/snippet}

<style>
  .who {
    display: flex;
    flex-direction: column;
  }
  .headacts {
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .headacts input {
    width: 16rem;
    max-width: 100%;
  }
  .acts {
    display: flex;
    gap: 0.3rem;
    justify-content: flex-end;
    align-items: center;
    white-space: nowrap;
  }
  .ulist {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .ulist li {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    justify-content: space-between;
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--border);
  }
  .uinfo {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .badges {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
    margin-top: 0.2rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .invite {
    padding: 0.75rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .invite h3 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }
  .mob {
    display: none;
  }
  @media (max-width: 760px) {
    .ulist li {
      flex-direction: column;
      align-items: stretch;
    }
    .ulist .acts {
      justify-content: flex-start;
    }
    .desk {
      display: none;
    }
    .mob {
      display: block;
    }
    .headacts,
    .headacts input {
      width: 100%;
    }
  }
</style>
