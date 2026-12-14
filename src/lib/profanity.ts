// Keep this modest, transparent list aligned with the Edge Function. It is a basic filter,
// not a substitute for community moderation.
const blocked = ["fuck", "shit", "bitch", "asshole", "cunt", "motherfucker"];
export function containsProfanity(value: string) {
  const normalized = value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/g, " ");
  return blocked.some((word) =>
    new RegExp(`(^|\\s)${word}(?=\\s|$)`, "i").test(normalized),
  );
}
