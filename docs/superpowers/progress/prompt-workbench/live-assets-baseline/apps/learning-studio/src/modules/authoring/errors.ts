import type { AuthoringErrorCode } from "../../shared/api-contracts.js";

export class AuthoringError extends Error {
  constructor(
    readonly status: number,
    readonly code: AuthoringErrorCode,
    message?: string
  ) {
    super(message ?? code);
    this.name = "AuthoringError";
  }
}
