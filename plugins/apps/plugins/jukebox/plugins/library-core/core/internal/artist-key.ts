/**
 * The key two artist names are the same artist by: lowercase, accents
 * stripped, every run of anything but a letter or digit one space, trimmed —
 * so "Daft Punk", "daft punk" and "Daft-Punk" are one artist, "Beyoncé" and
 * "Beyonce" too. `jukebox_artists.name_key` is unique on it.
 */
export function artistKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
