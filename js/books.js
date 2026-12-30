export const ALL_SONGS_BOOK_ID = 'all';

/** Return the catalog entries visible in the selected Book. */
export function getSongsForBook(manifest, bookId = ALL_SONGS_BOOK_ID) {
  const songs = Array.isArray(manifest?.songs) ? manifest.songs : [];
  if (bookId === ALL_SONGS_BOOK_ID) return [...songs];
  return songs.filter(song => Array.isArray(song.books) && song.books.includes(bookId));
}

/** Build display entries, including the virtual All Songs collection. */
export function getBookEntries(manifest) {
  const books = Array.isArray(manifest?.books) ? manifest.books : [];
  return [
    { id: ALL_SONGS_BOOK_ID, title: 'All Songs', subtitle: 'COMPLETE COLLECTION', count: (manifest?.songs ?? []).length },
    ...books.map(book => ({
      ...book,
      count: getSongsForBook(manifest, book.id).length
    }))
  ];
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
