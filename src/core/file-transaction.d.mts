export function atomicWrite(file: string, content: string | Uint8Array, mode?: number): void
export function requireObject(value: unknown, label: string): Record<string, unknown>
export class FileTransaction {
  exists(file: string): boolean
  read(file: string): string
  write(file: string, content: string | Uint8Array, backup?: boolean): void
  remove(file: string, backup?: boolean): void
  commit(): void
  rollback(): void
}
