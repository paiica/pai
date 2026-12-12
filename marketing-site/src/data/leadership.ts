// Shared shape the LeadershipProfileCard component renders. The roster
// itself is admin-managed (see /leadership in the admin panel, backed by
// the LeadershipMember model) — this file no longer holds hardcoded people.

export type LeadershipMember = {
  name: string;
  title: string;
  description: string;
  responsibilities: string[];
  initials: string;
  imageUrl?: string;
  linkedin?: string;
};

// Skips abbreviated honorifics ("Dr.", "Mr.", ...) so "Dr. Zahid Hussain"
// initials to "ZH", not "DZ".
export function initialsFor(name: string): string {
  return name
    .split(" ")
    .filter((part) => part && !part.endsWith("."))
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
