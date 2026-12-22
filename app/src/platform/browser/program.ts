/** What runs behind a simulated terminal: the pretend shell, or the pretend Claude Code. */
export interface Program {
  readonly atPrompt: boolean;
  start(): void;
  dispose(): void;
  write(data: string): void;
  submit(text: string): void;
  insert(text: string): void;
}
