export class DataError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}
