import {
  checkPlan,
  generatePlan,
  PLAN_KEYS,
  diffPart,
  sameValue,
  type PartDiff,
  type PlanCheck,
  type Plan,
  type PlanResult,
  type PlanSaved,
  type ProjectDetail,
} from '@ga-planer/shared';
import { session } from '#lib/session.svelte.ts';
import { ApiFailure, api } from '#lib/api.ts';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';

const HISTORY_LIMIT = 200;
const SAVE_DELAY = 700;
const COALESCE_MS = 1200;
const KEYS = new Set<string | symbol>(PLAN_KEYS);

/** Angefasste Einträge eines Bestandteils seit der letzten Kopie ('all': ganz ersetzt) */
type Marks = Set<string> | 'all';
type Parts = Partial<Record<keyof Plan, unknown>>;

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;
const INDEX = /^(0|[1-9]\d*)$/;

/**
 * Neue einfache Kopie eines Bestandteils: nicht angefasste Einträge werden aus der
 * vorigen Kopie übernommen (dasselbe Objekt), angefasste neu kopiert und, wenn inhaltlich
 * gleich, wieder durch den alten Eintrag ersetzt. So bleiben Rückgängig-Schritte klein und
 * beim Speichern lassen sich die geänderten Einträge am Objekt erkennen.
 */
function copyPart(base: unknown, cur: unknown, marks: Marks | undefined): unknown {
  let changed = false;
  const keep = (v: unknown, old: unknown) => {
    if (sameValue(v, old)) return old;
    changed = true;
    return v;
  };
  if (Array.isArray(base) && Array.isArray(cur)) {
    const out = new Array<unknown>(cur.length);
    for (let i = 0; i < cur.length; i++) {
      if (i < base.length && marks !== 'all' && !marks?.has(String(i))) out[i] = base[i];
      else out[i] = keep($state.snapshot(cur[i]), base[i]);
    }
    // nichts geändert: der alte Stand bleibt (auch als Objekt)
    return changed || cur.length !== base.length ? out : base;
  }
  if (isObject(base) && isObject(cur) && !Array.isArray(base) && !Array.isArray(cur)) {
    const b = base as Record<string, unknown>;
    const c = cur as Record<string, unknown>;
    let out: Record<string, unknown>;
    if (marks === 'all' || !marks) {
      out = {};
      for (const k of Object.keys(c)) out[k] = keep($state.snapshot(c[k]), b[k]);
      if (Object.keys(b).length !== Object.keys(out).length) changed = true;
    } else {
      out = { ...b };
      for (const k of marks) {
        if (Object.hasOwn(c, k)) out[k] = keep($state.snapshot(c[k]), b[k]);
        else if (Object.hasOwn(out, k)) {
          delete out[k];
          changed = true;
        }
      }
    }
    return changed ? out : base;
  }
  return $state.snapshot(cur);
}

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
  /**
   * Einfache Kopie je Bestandteil des Plans (Räume, Funktionen, eigene Adressen …), gültig
   * bis der Bestandteil in change() berührt wird. Rückgängig-Schritte und das Speichern
   * kopieren so nur, was sich geändert hat, und teilen sich den Rest.
   */
  private plain: Parts = {};
  /** Seit der letzten Kopie angefasste Einträge je Bestandteil */
  private marks = new Map<keyof Plan, Marks>();
  /** Stand der Bestandteile beim letzten Speichern (Vergleich per Objekt) */
  private saved: Parts = {};
  private lastKey = '';
  private lastAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;

  /** Zählt Änderungen über change(); alle Änderungen am Plan laufen darüber */
  private version = $state(0);
  /**
   * Gruppenadressen, berechnet aus der einfachen Kopie des Plans: bei großen Projekten
   * (20.000 Adressen) um ein Vielfaches schneller als über die reaktiven Proxys.
   */
  readonly result: PlanResult = $derived.by(() => generatePlan(this.readPlan));
  /**
   * Plan zum Auswerten (Listen, Prüfungen, Stückliste) als einfaches Objekt: nach einer
   * Änderung werden nur die angefassten Einträge neu kopiert, der Rest wird geteilt.
   * Reagiert auf jede Änderung. Nicht zum Ändern.
   */
  get readPlan(): Plan {
    void this.plan;
    void this.version;
    return this.snapshot();
  }
  /** Plausibilitätsprüfung (Statuszeile und Adressliste teilen sich das Ergebnis) */
  readonly checks: PlanCheck[] = $derived(checkPlan(this.readPlan, this.result));
  /** Nur lesen: Freigabe „lesen“ oder abgelaufene Lizenz */
  readonly readOnly = $derived(
    this.project.access === 'read' || Boolean(session.user?.license.expired),
  );
  readonly canUndo = $derived(this.past.length > 0);
  readonly canRedo = $derived(this.future.length > 0);

  /** Berechnet einen beliebigen Plan (z. B. ohne ein bestimmtes Override) */
  compute(plan: Plan): PlanResult {
    return generatePlan(plan);
  }

  constructor(project: ProjectDetail) {
    this.project = project;
    this.set(project.plan);
    this.saved = { ...project.plan };
    this.revision = project.revision;
  }

  /** Setzt den Plan auf ein einfaches Objekt (Laden, Rückgängig, Wiederholen) */
  private set(plan: Plan): void {
    this.raw = plan;
    this.plain = { ...plan };
    this.marks.clear();
    this.plan = plan;
  }

  /** Einfache Kopie eines Bestandteils (nur kopiert, wenn er seit dem letzten Mal berührt wurde) */
  private part<K extends keyof Plan>(key: K): Plan[K] {
    const marks = this.marks.get(key);
    if (marks || !(key in this.plain)) {
      this.plain[key] = copyPart(this.plain[key], this.plan[key], marks ?? 'all');
      this.marks.delete(key);
    }
    return this.plain[key] as Plan[K];
  }

  private mark(key: keyof Plan, sub: string | null): void {
    const m = this.marks.get(key);
    if (m === 'all') return;
    if (sub === null) this.marks.set(key, 'all');
    else if (m) m.add(sub);
    else this.marks.set(key, new Set([sub]));
  }

  /** Einfache Kopie des ganzen Plans; unveränderte Bestandteile werden geteilt */
  private snapshot(): Plan {
    if (this.raw && !this.marks.size) return this.raw;
    const out = {} as Record<keyof Plan, unknown>;
    for (const k of PLAN_KEYS) out[k] = this.part(k);
    const plan = out as Plan;
    // ab jetzt wieder ohne Proxys lesbar (bis zur nächsten Änderung)
    this.raw = plan;
    return plan;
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
      const before = this.snapshot();
      this.past = [...this.past.slice(-HISTORY_LIMIT + 1), before];
    }
    this.lastKey = coalesce ?? '';
    this.lastAt = now;
    this.future = [];
    this.raw = null;
    // Welche Einträge fn anfasst: nur diese müssen später neu kopiert werden
    const draft = this.draft();
    try {
      fn(draft);
    } finally {
      this.version++;
      this.scheduleSave();
    }
  }

  /**
   * Der Plan für change(), mit Buchführung: Lesen oder Schreiben eines Eintrags (Listen-
   * position oder Schlüssel) markiert ihn, Ersetzen eines ganzen Bestandteils diesen.
   * Die Einträge selbst sind die normalen reaktiven Objekte (Vergleiche per === stimmen).
   */
  private draft(): Plan {
    const plan = this.plan;
    const wrappers = new Map<keyof Plan, { target: object; proxy: object }>();
    const wrap = (key: keyof Plan, value: object): object => {
      const hit = wrappers.get(key);
      if (hit?.target === value) return hit.proxy;
      const isArray = Array.isArray(value);
      const note = (sub: string | symbol) => {
        if (typeof sub !== 'string') return;
        if (isArray ? INDEX.test(sub) : true) this.mark(key, sub);
      };
      const proxy = new Proxy(value, {
        get: (t, sub) => {
          note(sub);
          return (t as Record<string | symbol, unknown>)[sub];
        },
        set: (t, sub, v) => {
          // Länge ändern entfernt oder ergänzt Positionen: die ergänzten sind neu
          note(sub);
          (t as Record<string | symbol, unknown>)[sub] = v;
          return true;
        },
        deleteProperty: (t, sub) => {
          note(sub);
          return delete (t as Record<string | symbol, unknown>)[sub];
        },
      });
      wrappers.set(key, { target: value, proxy });
      return proxy;
    };
    return new Proxy(plan, {
      get: (t, key) => {
        const v = (t as Record<string | symbol, unknown>)[key];
        if (!KEYS.has(key) || !isObject(v)) return v;
        return wrap(key as keyof Plan, v);
      },
      set: (t, key, v) => {
        if (KEYS.has(key)) this.mark(key as keyof Plan, null);
        (t as Record<string | symbol, unknown>)[key] = v;
        return true;
      },
      deleteProperty: (t, key) => {
        if (KEYS.has(key)) this.mark(key as keyof Plan, null);
        return delete (t as Record<string | symbol, unknown>)[key];
      },
    });
  }

  /**
   * Übernimmt einen vom Server gelieferten Stand (z. B. nach dem Wiederherstellen einer
   * Version). Der bisherige Plan bleibt als Rückgängig-Schritt erhalten.
   */
  replace(project: ProjectDetail): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.past = [...this.past.slice(-HISTORY_LIMIT + 1), this.snapshot()];
    this.future = [];
    this.lastKey = '';
    this.project = project;
    this.set(project.plan);
    this.saved = { ...project.plan };
    this.revision = project.revision;
    this.saveState = 'saved';
  }

  /** Wechselt auf einen Stand aus dem Verlauf; geändert sind die abweichenden Bestandteile */
  private jump(to: Plan): void {
    this.set(to);
    this.lastKey = '';
    this.version++;
    this.scheduleSave();
  }

  undo(): void {
    const prev = this.past.at(-1);
    if (!prev || this.readOnly) return;
    this.future = [...this.future, this.snapshot()];
    this.past = this.past.slice(0, -1);
    this.jump(prev);
  }

  redo(): void {
    const next = this.future.at(-1);
    if (!next || this.readOnly) return;
    this.past = [...this.past, this.snapshot()];
    this.future = this.future.slice(0, -1);
    this.jump(next);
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
    // nur Geändertes senden (bei großen Projekten KB statt MB): unveränderte Einträge
    // sind dasselbe Objekt wie beim letzten Speichern
    const plan = this.snapshot();
    const parts: Parts = {};
    const diffs: Partial<Record<keyof Plan, PartDiff>> = {};
    for (const k of PLAN_KEYS) {
      if (plan[k] === this.saved[k]) continue;
      const d = diffPart(this.saved[k], plan[k]);
      if (d) diffs[k] = d;
      else parts[k] = plan[k];
    }
    if (!Object.keys(parts).length && !Object.keys(diffs).length) {
      // z. B. zurück und wieder vor: nichts zu senden
      this.saveState = 'saved';
      return;
    }
    this.saveState = 'saving';
    this.inflight = (async () => {
      try {
        const res = await api<PlanSaved>('PATCH', `/api/projects/${this.project.id}/plan`, {
          revision: this.revision,
          parts,
          diffs,
        });
        this.saved = { ...plan };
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
