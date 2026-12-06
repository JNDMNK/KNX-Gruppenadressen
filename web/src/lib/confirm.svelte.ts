export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

class ConfirmState {
  pending = $state<Pending | null>(null);

  ask(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      this.pending = { ...opts, resolve };
    });
  }

  answer(ok: boolean): void {
    this.pending?.resolve(ok);
    this.pending = null;
  }
}

export const confirmState = new ConfirmState();
/** Bestätigungsdialog anzeigen; liefert true bei Bestätigung. */
export const confirmDialog = (opts: ConfirmOptions) => confirmState.ask(opts);
