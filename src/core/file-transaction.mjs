import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export function atomicWrite(file, content, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(temp, content, { flag: 'wx', mode })
    fs.renameSync(temp, file)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}

export function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object; aborting safe merge.`)
  }
  return value
}

export class FileTransaction {
  constructor() {
    this.originals = new Map()
    this.pending = new Map()
    this.applied = []
    this.createdDirs = []
  }

  capture(file) {
    if (!this.originals.has(file)) {
      const exists = fs.existsSync(file)
      this.originals.set(file, exists ? { content: fs.readFileSync(file), mode: fs.statSync(file).mode } : null)
    }
    return this.originals.get(file)
  }

  exists(file) {
    return this.pending.has(file) ? this.pending.get(file) !== null : Boolean(this.capture(file))
  }

  read(file) {
    const content = this.pending.has(file) ? this.pending.get(file) : this.capture(file)?.content
    return content == null ? '' : content.toString('utf8')
  }

  write(file, content, backup = true) {
    const original = this.capture(file)
    if (backup && original && !this.pending.has(`${file}.bak-deliverables`)) {
      this.write(`${file}.bak-deliverables`, original.content, false)
    }
    this.pending.set(file, Buffer.from(content))
  }

  remove(file, backup = true) {
    if (!this.exists(file)) return
    const original = this.capture(file)
    if (!original) {
      this.pending.delete(file)
      return
    }
    if (backup) this.write(`${file}.bak-deliverables`, original.content, false)
    this.pending.set(file, null)
  }

  commit() {
    for (const [file, original] of this.originals) {
      const current = fs.existsSync(file) ? fs.readFileSync(file) : null
      if (Boolean(current) !== Boolean(original) || (current && !current.equals(original.content))) {
        throw new Error(`Configuration changed during update: ${file}`)
      }
    }
    try {
      for (const [file, content] of this.pending) {
        const missing = []
        for (let dir = path.dirname(file); !fs.existsSync(dir); dir = path.dirname(dir)) missing.push(dir)
        for (const dir of missing.reverse()) {
          fs.mkdirSync(dir)
          this.createdDirs.push(dir)
        }
        if (content === null) fs.unlinkSync(file)
        else atomicWrite(file, content, this.originals.get(file)?.mode)
        this.applied.push(file)
      }
    } catch (error) {
      try { this.rollback() } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], `${error.message}; rollback incomplete: ${rollbackError.message}`)
      }
      throw error
    }
  }

  rollback() {
    const errors = []
    for (const file of [...this.applied].reverse()) {
      try {
        const expected = this.pending.get(file)
        const current = fs.existsSync(file) ? fs.readFileSync(file) : null
        if (Boolean(current) !== Boolean(expected) || (current && !current.equals(expected))) {
          throw new Error(`Cannot restore externally changed file: ${file}`)
        }
        const original = this.originals.get(file)
        if (original) atomicWrite(file, original.content, original.mode)
        else if (fs.existsSync(file)) fs.unlinkSync(file)
      } catch (error) { errors.push(error) }
    }
    this.applied = []
    for (const dir of [...this.createdDirs].reverse()) {
      try { if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir) }
      catch (error) { errors.push(error) }
    }
    this.createdDirs = []
    if (errors.length) throw new AggregateError(errors, errors.map((e) => e.message).join('; '))
  }
}
