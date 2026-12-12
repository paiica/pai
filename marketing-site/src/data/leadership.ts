// Shared shape the LeadershipProfileCard component renders, plus the roster
// fetch used by both /leadership and /advisory-board. The roster itself is
// admin-managed (see /leadership in the admin panel, backed by the
// LeadershipMember model) — this file holds no hardcoded people.

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

export type LeadershipMember = {
  name: string;
  title: string;
  description: string;
  responsibilities: string[];
  initials: string;
  imageUrl?: string;
  linkedin?: string;
};

export type RosterRow = {
  section: "founder" | "advisory_board" | "executive";
  is_lead: boolean;
  name: string;
  title: string;
  description: string;
  responsibilities: string[];
  image_url: string;
  linkedin_url: string;
};

export async function getRoster(locale: string): Promise<RosterRow[]> {
  try {
    const res = await fetch(`${API}/leadership/public?lang=${locale}`, { next: { revalidate: 30 } });
    if (!res.ok) return [];
    const json = await res.json();
    return json?.data ?? [];
  } catch {
    return [];
  }
}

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

export function toMember(row: RosterRow): LeadershipMember {
  return {
    name: row.name,
    title: row.title,
    description: row.description,
    responsibilities: row.responsibilities,
    // Falls back to the title's initials when a name is blank (e.g. the
    // Founder & President, whose name is withheld from public display) —
    // otherwise the avatar would render an empty circle.
    initials: initialsFor(row.name) || initialsFor(row.title),
    imageUrl: row.image_url || undefined,
    linkedin: row.linkedin_url || undefined,
  };
}
