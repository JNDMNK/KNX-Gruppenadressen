<script lang="ts">
  import type { CompanyView, InvitationCreated } from '@ga-planer/shared';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import InviteResult from './InviteResult.svelte';

  let {
    url,
    mode,
    companies = [],
    fixedCompanyId = null,
    oninvited,
  }: {
    url: string;
    /** company: Firmen-Admin (nur Firmenrolle); admin: Server-Admin (Firma + Rolle wählbar) */
    mode: 'company' | 'admin';
    companies?: CompanyView[];
    fixedCompanyId?: string | null;
    oninvited: () => void;
  } = $props();

  let email = $state('');
  let role = $state<'user' | 'superadmin'>('user');
  let companyId = $state<string>('');
  let companyRole = $state<'member' | 'admin'>('member');
  let result = $state<InvitationCreated | null>(null);
  let error = $state('');
  let busy = $state(false);

  const effectiveCompany = $derived(fixedCompanyId ?? (companyId || null));

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    result = null;
    busy = true;
    try {
      const body =
        mode === 'company'
          ? { email, companyRole }
          : {
              email,
              role,
              companyId: effectiveCompany,
              companyRole: effectiveCompany ? companyRole : null,
            };
      result = await apiPost<InvitationCreated>(url, body);
      email = '';
      oninvited();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={submit}>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  <div class="form-row">
    <label>
      {t('fields.email')}
      <input
        bind:value={email}
        type="email"
        required
        autocomplete="off"
        placeholder="name@firma.de"
      />
    </label>
    {#if mode === 'admin'}
      <label>
        {t('roles.role')}
        <select bind:value={role}>
          <option value="user">{t('roles.user')}</option>
          <option value="superadmin">{t('roles.superadmin')}</option>
        </select>
      </label>
      {#if fixedCompanyId === null}
        <label>
          {t('admin.company')}
          <select bind:value={companyId}>
            <option value="">{t('admin.noCompany')}</option>
            {#each companies as c (c.id)}
              <option value={c.id}>{c.name}</option>
            {/each}
          </select>
        </label>
      {/if}
    {/if}
    {#if mode === 'company' || effectiveCompany}
      <label>
        {t('roles.role')} ({t('company.company')})
        <select bind:value={companyRole}>
          <option value="member">{t('roles.member')}</option>
          <option value="admin">{t('roles.companyAdmin')}</option>
        </select>
      </label>
    {/if}
    <div>
      <button class="btn btn-primary" type="submit" disabled={busy}>{t('invite.invite')}</button>
    </div>
  </div>
  {#if result}<InviteResult {result} onclose={() => (result = null)} />{/if}
</form>
