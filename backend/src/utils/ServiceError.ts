export class ServiceError extends Error {
  constructor(
    readonly status: number,
    readonly details: ({ message: string } | { errorMessage: string }) &
      Record<string, unknown>,
  ) {
    super(String(details.message ?? details.errorMessage));
  }
}
