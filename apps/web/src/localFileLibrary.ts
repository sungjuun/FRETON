type FileInfo = { name: string; sha256: string }

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function committed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error('저장소 변경을 완료하지 못했습니다.'))
  })
}

export function localFileLibrary<T extends FileInfo>(database: string, catalog: string) {
  async function transaction(mode: IDBTransactionMode, stores: string[]) {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(catalog, { keyPath: 'sha256' })
      request.result.createObjectStore('files')
    }
    const db = await result(request)
    try {
      return db.transaction(stores, mode)
    } finally {
      // Closing waits for the active transaction to finish.
      db.close()
    }
  }

  return {
    async list(): Promise<T[]> {
      const tx = await transaction('readonly', [catalog])
      const entries: T[] = await result(tx.objectStore(catalog).getAll())
      return entries.sort(
        (a, b) => a.name.localeCompare(b.name, 'ko') || a.sha256.localeCompare(b.sha256),
      )
    },
    async add(info: T, blob: Blob) {
      const tx = await transaction('readwrite', [catalog, 'files'])
      const entries = tx.objectStore(catalog)
      const existing = entries.getKey(info.sha256)
      existing.onsuccess = () => {
        if (existing.result === undefined) {
          entries.add(info)
          tx.objectStore('files').add(blob, info.sha256)
        }
      }
      await committed(tx)
      return { sha256: info.sha256, added: existing.result === undefined }
    },
    async read(info: T, missingMessage: string) {
      const tx = await transaction('readonly', ['files'])
      const blob: unknown = await result(tx.objectStore('files').get(info.sha256))
      if (!(blob instanceof Blob)) throw Error(missingMessage)
      return new File([blob], info.name, { type: blob.type })
    },
    async remove(sha256: string) {
      const tx = await transaction('readwrite', [catalog, 'files'])
      tx.objectStore(catalog).delete(sha256)
      tx.objectStore('files').delete(sha256)
      await committed(tx)
    },
  }
}
