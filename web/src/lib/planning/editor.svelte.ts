import {
  checkPlan,
  generatePlan,
  type PlanCheck,
  type Plan,
  type PlanResult,
  type PlanSaved,
  type ProjectDetail,
} from '@ga-planer/shared';
import { ApiFailure, api } from '$lib/api';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';

const HISTORY_LIMIT = 200;
const SAVE_DELAY = 700;
const COALESCE_MS = 1200;

/**
 * Zustand der Planungsansicht: Plan, berechnete Adressen, Rückgängig/Wiederholen und
 * automatisches Speichern (mit Revisionsprüfung gegen paralleles Überschreiben).
 */
export class PlanEditor {
  project = $state<ProjectDetail>(null!);
  plan = $state<Plan>(null!);
  revision = $state(0);
  saveState = $state<SaveState>('saved');
  saveError = $state('');
  // raw: Einträge bleiben einfache Objekte (keine Proxys), die Listen werden nur ersetzt
  private past = $state.raw<Plan[]>([]);
  private future = $state.raw<Plan[]>([]);
  /**
   * Das einfache Objekt, aus dem `plan` zuletzt gesetzt wurde, solange es noch nicht
   * geändert wurde. Svelte schreibt Änderungen nicht in das Original zurück; bis zur
   * ersten Änderung ist es also gleich dem Plan und lässt sich ohne Proxys lesen.
   */
  private raw: Plan | null = null;
  private lastKey = '';
  private lastAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;

  /** Zählt Änderungen über change(); alle Änderungen am Plan laufen darüber */
  private version = $state(0);
  /**
   * Gruppenadressen. Direkt nach dem Laden (und nach Rückgängig/Wiederholen) wird das
   * einfache Objekt gelesen: bei großen Projekten (20.000 Adressen) um ein Vielfaches
   * schneller als über die reaktiven Proxys.
   */
  readonly result: PlanResult = $derived.by(() => {
    const plan = this.plan;
    void this.version;
    const raw = this.raw;
    return raw ? generatePlan(raw) : generatePlan(plan);
  });
  /**
   * Plan zum Auswerten (Listen, Prüfungen, Stückliste): solange unverändert das einfache
   * Objekt, sonst der reaktive Plan. Reagiert auf jede Änderung. Nicht zum Ändern.
   */
  get readPlan(): Plan {
    const plan = this.plan;
    void this.version;
    return this.raw ?? plan;
  }
  /** Plausibilitätsprüfung (Statuszeile und Adressliste teilen sich das Ergebnis) */
  readonly checks: PlanCheck[] = $derived(checkPlan(this.readPlan, this.result));
  readonly readOnly = $derived(this.project.access === 'read');
  readonly canUndo = $derived(this.past.length > 0);
  readonly canRedo = $derived(this.future.length > 0);

  /** Berechnet einen beliebigen Plan (z. B. ohne ein bestimmtes Override) */
  compute(plan: Plan): PlanResult {
    return generatePlan(plan);
  }

  constructor(project: ProjectDetail) {
    this.project = project;
    this.raw = project.plan;
    this.plan = project.plan;
    this.revision = project.revision;
  }

  /**
   * Ändert den Plan. Aufeinanderfolgende Änderungen mit gleichem `coalesce`-Schlüssel
   * (z. B. Tippen in einem Feld) werden zu einem Rückgängig-Schritt zusammengefasst.
   */
  change(fn: (draft: Plan) => void, coalesce?: string): void {
    if (this.readOnly) return;
    const now = Date.now();
    const merge =
      coalesce !== undefined && coalesce === this.lastKey && now - this.lastAt < COALESCE_MS;
    if (!merge) {
      // unveränderter Stand: das Original taugt als Rückgängig-Schritt, Kopie unnötig
      const before = this.raw ?? ($state.snapshot(this.plan) as Plan);
      this.past = [...this.past.slice(-HISTORY_LIMIT + 1), before];
    }
    this.lastKey = coalesce ?? '';
    this.lastAt = now;
    this.future = [];
    this.raw = null;
    fn(this.plan);
    this.version++;
    this.scheduleSave();
  }

  /**
   * Übernimmt einen vom Server gelieferten Stand (z. B. nach dem Wiederherstellen einer
   * Version). Der bisherige Plan bleibt als Rückgängig-Schritt erhalten.
   */
  replace(project: ProjectDetail): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.past = [
      ...this.past.slice(-HISTORY_LIMIT + 1),
      this.raw ?? ($state.snapshot(this.plan) as Plan),
    ];
    this.future = [];
    this.lastKey = '';
    this.project = project;
    this.raw = project.plan;
    this.plan = project.plan;
    this.revision = project.revision;
    this.saveState = 'saved';
  }

  undo(): void {
    const prev = this.past.at(-1);
    if (!prev || this.readOnly) return;
    this.future = [...this.future, this.raw ?? ($state.snapshot(this.plan) as Plan)];
    this.past = this.past.slice(0, -1);
    this.raw = prev;
    this.plan = prev;
    this.lastKey = '';
    this.scheduleSave();
  }

  redo(): void {
    const next = this.future.at(-1);
    if (!next || this.readOnly) return;
    this.past = [...this.past, this.raw ?? ($state.snapshot(this.plan) as Plan)];
    this.future = this.future.slice(0, -1);
    this.raw = next;
    this.plan = next;
    this.lastKey = '';
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveState === 'conflict') return;
    this.saveState = 'pending';
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), SAVE_DELAY);
  }

  /** Speichert sofort (z. B. vor dem Verlassen der Seite). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      await this.save();
    }
    await this.inflight;
  }

  get dirty(): boolean {
    return (
      this.saveState === 'pending' || this.saveState === 'saving' || this.saveState === 'error'
    );
  }

  async save(): Promise<void> {
    this.timer = null;
    if (this.inflight) await this.inflight;
    if (this.saveState === 'conflict' || this.readOnly) return;
    const body = { revision: this.revision, plan: this.raw ?? $state.snapshot(this.plan) };
    this.saveState = 'saving';
    this.inflight = (async () => {
      try {
        const res = await api<PlanSaved>('PUT', `/api/projects/${this.project.id}/plan`, body);
        this.revision = res.revision;
        this.project.addressCount = res.addressCount;
        this.project.conflictCount = res.conflictCount;
        this.project.updatedAt = res.updatedAt;
        // Während des Speicherns geändert? Dann ist bereits ein neuer Timer gesetzt.
        if (this.saveState === 'saving') this.saveState = this.timer ? 'pending' : 'saved';
        this.saveError = '';
      } catch (e) {
        if (e instanceof ApiFailure && e.code === 'plan_conflict') this.saveState = 'conflict';
        else {
          this.saveState = 'error';
          this.saveError = e instanceof ApiFailure ? e.userMessage : '';
          // erneut versuchen
          this.timer = setTimeout(() => void this.save(), 5000);
        }
      } finally {
        this.inflight = null;
      }
    })();
    await this.inflight;
  }
}
