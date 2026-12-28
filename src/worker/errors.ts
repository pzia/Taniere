export class DomainError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: unknown) {
    super(400, "validation_error", message, details);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Authentification requise") {
    super(401, "unauthorized", message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "Action interdite") {
    super(403, "forbidden", message);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = "Ressource introuvable") {
    super(404, "not_found", message);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, details?: unknown) {
    super(409, "version_conflict", message, details);
  }
}

export class RateLimitError extends DomainError {
  constructor(message = "Trop de requêtes, veuillez réessayer plus tard") {
    super(429, "rate_limited", message);
  }
}
