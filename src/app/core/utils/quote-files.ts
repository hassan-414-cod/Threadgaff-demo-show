/**
 * Files uploaded as a quotation (a PDF, Word file or picture made outside the admin). The quotations
 * themselves are kept in this browser (Sales desk store); their files are too big for that, so they are
 * kept in the browser's file database (IndexedDB), one per quotation, under the quotation's id.
 */

const DB = 'tg_sales_files';
const STORE = 'quotation_files';

export interface QuoteFileRecord {
  name: string;
  type: string;
  size: number;
  blob: Blob;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser cannot keep files.'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open the file store.'));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error || req.error || new Error('The file store failed.'));
      tx.onabort = () => reject(tx.error || new Error('The file store failed.'));
    });
  } finally {
    db.close();
  }
}

export function saveQuoteFile(quotationId: string, file: QuoteFileRecord): Promise<unknown> {
  return run('readwrite', (s) => s.put(file, quotationId));
}

export async function getQuoteFile(quotationId: string): Promise<QuoteFileRecord | null> {
  const r = await run<QuoteFileRecord | undefined>('readonly', (s) => s.get(quotationId) as IDBRequest<QuoteFileRecord | undefined>);
  return r && r.blob ? r : null;
}

export function deleteQuoteFile(quotationId: string): Promise<unknown> {
  return run('readwrite', (s) => s.delete(quotationId));
}

/** The kinds of file accepted as a quotation. */
export const QUOTE_FILE_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.odt,.ods,.rtf,.txt,.csv,.png,.jpg,.jpeg,.webp,application/pdf,image/*';

/** At most 25 MB per file. */
export const QUOTE_FILE_MAX = 25 * 1024 * 1024;
