<script lang="ts">
  import { onMount } from 'svelte';
  import type { CompanyDetail, UserView } from '@ga-planer/shared';
  import InvitationList from '#lib/components/InvitationList.svelte';
  import InviteForm from '#lib/components/InviteForm.svelte';
  import ActionMenu, { type ActionItem } from '#lib/components/ActionMenu.svelte';
  import LicenseCard from '#lib/components/LicenseCard.svelte';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime, mfaLabel, roleLabel } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let detail = $state<CompanyDetail | null>(null);
  let error = $state('');
  let settingsMsg = $state('');

  async function load() {
    try {
      detail = await apiGet<CompanyDetail>('/api/company');
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  async function setRole(m: UserView, companyRole: 'admin' | 'member') {
    error = '';
    try {
      await apiPatch(`/api/company/members/${m.id}`, { companyRole });
      if (m.id === session.user?.id) await session.refresh();
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function remove(m: UserView) {
    const ok = await confirmDialog({
      title: t('company.removeTitle'),
      message: t('company.removeConfirm', { name: m.name }),
      confirmLabel: t('company.remove'),
      danger: true,
    });
    if (!ok) return;
    error = '';
    try {
      await apiDelete(`/api/company/members/${m.id}`);
      if (m.id === session.user?.id) {
        await session.refresh();
        return;
      }
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function saveSetting(
    key: 'enforce2fa' | 'onlyCompanyTemplates',
    value: boolean,
    el?: HTMLInputElement,
  ) {
    settingsMsg = '';
    error = '';
    try {
      const company = await apiPatch<CompanyDetail['company']>('/api/company/settings', {
        [key]: value,
      });
      if (detail) detail.company = company;
      settingsMsg = t('common.saved');
    } catch (e) {
      error = errorMessage(e);
      if (el) el.checked = !value;
      await load();
    }
  }

  let companyName = $state('');
  $effect(() => {
    if (detail) companyName = detail.company.name;
  });

  async function saveName(e: SubmitEvent) {
    e.preventDefault();
    settingsMsg = '';
    error = '';
    try {
      const company = await apiPatch<CompanyDetail['company']>('/api/company/settings', {
        name: companyName,
      });
      if (detail) detail.company = company;
      await session.refresh();
      settingsMsg = t('common.saved');
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function reset2fa(m: UserView) {
    const ok = await confirmDialog({
      title: t('security.reset2fa'),
      message: t('security.reset2faConfirm', { name: m.name }),
      confirmLabel: t('security.reset2fa'),
      danger: true,
    });
    if (!ok) return;
    error = '';
    try {
      await apiPost(`/api/company/members/${m.id}/reset-2fa`);
      settingsMsg = t('security.reset2faDone');
      await load();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  function memberActions(m: UserView): ActionItem[] {
    const out: ActionItem[] = [];
    if (m.id !== session.user?.id && (m.totpEnabled || m.passkeyCount > 0))
      out.push({ label: t('security.reset2fa'), onclick: () => reset2fa(m) });
    out.push(
      m.companyRole === 'admin'
        ? { label: t('company.makeMember'), onclick: () => setRole(m, 'member') }
        : { label: t('company.makeAdmin'), onclick: () => setRole(m, 'admin') },
    );
    out.push({ label: t('company.remove'), onclick: () => remove(m), danger: true });
    return out;
  }
</script>

<svelte:head><title>{t('company.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <h1>
    {t('company.title')}{#if detail}<span class="cname">&nbsp;· {detail.company.name}</span>{/if}
  </h1>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if detail}
    <LicenseCard />

    <section class="card stack">
      <h2>{t('company.members')} ({detail.members.length})</h2>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>{t('fields.name')}</th>
              <th>{t('fields.email')}</th>
              <th>{t('roles.role')}</th>
              <th>{t('security.mfaColumn')}</th>
              <th>{t('company.lastLogin')}</th>
              <th><span class="sr-only">{t('common.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each detail.members as m (m.id)}
              <tr>
                <td data-label={t('fields.name')}>
                  <span>
                    <strong>{m.name}</strong>
                    {#if m.id === session.user?.id}<span class="muted">
                        ({t('company.you')})
                      </span>{/if}
                    {#if m.disabled}<span class="badge badge-red">{t('admin.disabled')}</span>{/if}
                  </span>
                </td>
                <td data-label={t('fields.email')}>{m.email}</td>
                <td data-label={t('roles.role')}>
                  <span class="badge {m.companyRole === 'admin' ? 'badge-green' : ''}">
                    {roleLabel('user', m.companyRole)}
                  </span>
                </td>
                <td data-label={t('security.mfaColumn')}>{mfaLabel(m)}</td>
                <td data-label={t('company.lastLogin')}>{formatDateTime(m.lastLoginAt)}</td>
                <td class="actions">
                  <ActionMenu
                    items={memberActions(m)}
                    label={t('admin.userActions', { name: m.name })}
                  />
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card stack">
      <h2>{t('company.inviteTitle')}</h2>
      <InviteForm url="/api/company/invitations" mode="company" oninvited={load} />
    </section>

    <section class="card stack">
      <h2>{t('company.invitations')} ({detail.invitations.length})</h2>
      <InvitationList
        invitations={detail.invitations}
        baseUrl="/api/company/invitations"
        onchange={load}
      />
    </section>

    <section class="card stack">
      <h2>{t('company.settings')}</h2>
      {#if settingsMsg}<div class="alert alert-success" role="status">{settingsMsg}</div>{/if}
      <form class="row rename" onsubmit={saveName}>
        <label>
          {t('company.nameLabel')}
          <input bind:value={companyName} required maxlength="120" />
        </label>
        <button class="btn" type="submit" disabled={companyName.trim() === detail.company.name}>
          {t('common.save')}
        </button>
      </form>
      <label class="switch-row">
        <input
          type="checkbox"
          checked={detail.company.enforce2fa}
          onchange={(e) => saveSetting('enforce2fa', e.currentTarget.checked, e.currentTarget)}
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
          onchange={(e) =>
            saveSetting('onlyCompanyTemplates', e.currentTarget.checked, e.currentTarget)}
        />
        <span>
          <strong>{t('company.onlyCompanyTemplates')}</strong>
          <span class="hint">{t('company.onlyCompanyTemplatesHint')}</span>
        </span>
      </label>
    </section>
  {:else if !error}
    <p class="muted">{t('common.loading')}</p>
  {/if}
</div>

<style>
  .cname {
    color: var(--text-muted);
    font-weight: 600;
  }
  .rename {
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .rename label {
    flex: 1;
    min-width: 12rem;
  }
</style>
