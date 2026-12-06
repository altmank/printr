/** Thrown by API functions whose implementation hasn't landed yet. `milestone` says when it will. */
export class NotImplementedError extends Error {
  readonly milestone: string;
  constructor(what: string, milestone: string) {
    super(`${what} is not implemented yet (lands in ${milestone})`);
    this.name = 'NotImplementedError';
    this.milestone = milestone;
  }
}
