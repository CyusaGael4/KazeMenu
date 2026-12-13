/**
 * Escape regular expression metacharacters in user supplied text.
 * Prevents regex injection and catastrophic backtracking (ReDoS) when a
 * search term is used inside a MongoDB `$regex` query.
 */
const escapeRegex = (value) => String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { escapeRegex };
