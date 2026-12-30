export const DEFAULT_BOOK_ID = 'deemo';
export const OTHER_BOOK_ID = 'other';

function directBookCounts(manifest) {
  const counts = new Map((manifest?.books ?? []).map(book => [book.id, 0]));
  for (const song of manifest?.songs ?? []) {
    for (const id of new Set(Array.isArray(song.books) ? song.books : [])) {
      if (counts.has(id)) counts.set(id, counts.get(id) + 1);
    }
  }
  return counts;
}

/**
 * Books that contain only one song are folded into the virtual/declared
 * "その他" collection. Deemo remains a dedicated collection even if its
 * size changes. Membership is computed dynamically, so adding a singleton
 * author Book later does not require editing every song by hand.
 */
function buildBookView(manifest) {
  const sourceBooks = Array.isArray(manifest?.books) ? manifest.books : [];
  const songs = Array.isArray(manifest?.songs) ? manifest.songs : [];
  const counts = directBookCounts(manifest);
  const singletonIds = new Set(sourceBooks
    .filter(book => book.id !== DEFAULT_BOOK_ID && book.id !== OTHER_BOOK_ID && counts.get(book.id) === 1)
    .map(book => book.id));

  const songsByBook = new Map(sourceBooks.map(book => [book.id, []]));
  if (!songsByBook.has(OTHER_BOOK_ID)) songsByBook.set(OTHER_BOOK_ID, []);
  for (const song of songs) {
    const effectiveIds = new Set((Array.isArray(song.books) ? song.books : [])
      .map(id => singletonIds.has(id) ? OTHER_BOOK_ID : id));
    if (effectiveIds.size === 0) effectiveIds.add(OTHER_BOOK_ID);
    for (const id of effectiveIds) {
      if (!songsByBook.has(id)) songsByBook.set(id, []);
      songsByBook.get(id).push(song);
    }
  }

  const bookMap = new Map(sourceBooks.map(book => [book.id, book]));
  if (songsByBook.get(OTHER_BOOK_ID)?.length) {
    bookMap.set(OTHER_BOOK_ID, bookMap.get(OTHER_BOOK_ID) ?? {
      id: OTHER_BOOK_ID, title: 'その他', subtitle: 'OTHER COLLECTION'
    });
  }

  const entries = [...bookMap.values()]
    .filter(book => !singletonIds.has(book.id) && (songsByBook.get(book.id)?.length ?? 0) > 0)
    .map(book => ({ ...book, count: songsByBook.get(book.id).length }));

  const deemo = entries.find(book => book.id === DEFAULT_BOOK_ID);
  const remaining = entries.filter(book => book.id !== DEFAULT_BOOK_ID)
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'ja'));
  return { entries: [...(deemo ? [deemo] : []), ...remaining], songsByBook };
}

/** Return the catalog entries visible in the selected Book. */
export function getSongsForBook(manifest, bookId = DEFAULT_BOOK_ID) {
  const view = buildBookView(manifest);
  return [...(view.songsByBook.get(bookId) ?? [])];
}

/** Build the ordered Book menu: Deemo first, then collection size descending. */
export function getBookEntries(manifest) {
  return buildBookView(manifest).entries;
}

/** Validate catalog references independently of the UI. */
export function validateBookCatalog(manifest) {
  const errors = [];
  if (!Array.isArray(manifest?.books)) return ['books must be an array'];
  if (!Array.isArray(manifest?.songs)) return ['songs must be an array'];
  const ids = new Set();
  for (const book of manifest.books) {
    if (!book?.id || !book?.title) errors.push('each Book needs id and title');
    if (ids.has(book.id)) errors.push(`duplicate Book id: ${book.id}`);
    ids.add(book.id);
  }
  for (const song of manifest.songs) {
    if (!Array.isArray(song.books) || song.books.length === 0) {
      errors.push(`${song.id}: at least one Book assignment is required`);
      continue;
    }
    const assigned = new Set();
    for (const id of song.books) {
      if (!ids.has(id)) errors.push(`${song.id}: unknown Book id ${id}`);
      if (assigned.has(id)) errors.push(`${song.id}: duplicate Book assignment ${id}`);
      assigned.add(id);
    }
  }
  return errors;
}
