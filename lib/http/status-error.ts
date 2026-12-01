/** Error de una respuesta HTTP que conserva el código para decidir si reintentar. */
export class HttpStatusError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "HttpStatusError"
    this.status = status
  }
}

export function httpStatusOf(error: unknown): number | null {
  return error instanceof HttpStatusError ? error.status : null
}
