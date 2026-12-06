export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'gap-theme';

class ThemeState {
  choice = $state<ThemeChoice>('system');

  init(): void {
    const stored = localStorage.getItem(KEY);
    this.choice = stored === 'light' || stored === 'dark' ? stored : 'system';
  }

  set(choice: ThemeChoice): void {
    this.choice = choice;
    if (choice === 'system') {
      localStorage.removeItem(KEY);
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem(KEY, choice);
      document.documentElement.dataset.theme = choice;
    }
  }
}

export const theme = new ThemeState();
