import { Linkedin } from "lucide-react";
import type { LeadershipMember } from "@/data/leadership";
import { cn } from "@/lib/utils";

type Props = {
  member: LeadershipMember;
  /**
   * "spotlight" — Founder & President, full-width, dark institutional card.
   * "distinguished" — Chairman / Managing Director, wider horizontal card
   * that outranks the standard grid without matching the Founder's weight.
   * "standard" — the regular grid card used for every other member.
   */
  variant?: "spotlight" | "distinguished" | "standard";
};

function Avatar({ member, size, tone }: { member: LeadershipMember; size: string; tone: "light" | "dark" }) {
  if (member.imageUrl) {
    return (
      <img
        src={member.imageUrl}
        alt={member.name}
        className={cn(size, "rounded-2xl object-cover flex-shrink-0")}
      />
    );
  }
  return (
    <div
      className={cn(
        size,
        "rounded-2xl flex items-center justify-center font-display font-black flex-shrink-0",
        tone === "dark" ? "bg-teal-500 text-ink-900" : "bg-teal-600 text-white"
      )}
    >
      {member.initials}
    </div>
  );
}

export default function LeadershipProfileCard({ member, variant = "standard" }: Props) {
  if (variant === "spotlight") {
    return (
      <div className="bg-hero-dark rounded-3xl p-8 sm:p-10 shadow-card-hover">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <Avatar member={member} size="w-24 h-24 text-2xl" tone="dark" />
          <div className="flex-1">
            {member.name ? (
              <>
                <span className="badge-dark mb-3">{member.title}</span>
                <h3 className="font-display font-black text-white text-2xl sm:text-3xl mb-1">{member.name}</h3>
              </>
            ) : (
              // No individual name on file (or withheld from public display) —
              // the title itself carries the heading instead of floating a
              // small badge above an empty line.
              <h3 className="font-display font-black text-white text-2xl sm:text-3xl mb-1">{member.title}</h3>
            )}
            <p className="text-white/90 leading-relaxed max-w-2xl mt-4">{member.description}</p>
            {member.linkedin && (
              <a
                href={member.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-teal-300 hover:text-teal-200 text-sm font-semibold mt-4 transition-colors"
              >
                <Linkedin size={15} /> LinkedIn
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "distinguished") {
    return (
      <div className="card-base p-7 sm:p-8 border-2 border-teal-500">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
          <Avatar member={member} size="w-20 h-20 text-xl" tone="light" />
          <div className="flex-1">
            <h3 className="font-display font-bold text-ink-900 text-xl mb-0.5">{member.name}</h3>
            <p className="text-teal-700 font-semibold text-sm mb-3">{member.title}</p>
            <p className="text-ink-900/80 text-sm leading-relaxed">{member.description}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 mt-5 pt-5 border-t border-sand-200">
          {member.responsibilities.map((item) => (
            <div key={item} className="flex items-start gap-2 text-sm text-ink-900/80">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-500 mt-1.5 flex-shrink-0" />
              {item}
            </div>
          ))}
        </div>
        {member.linkedin && (
          <a
            href={member.linkedin}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-teal-700 hover:text-teal-600 text-sm font-semibold mt-4 transition-colors"
          >
            <Linkedin size={15} /> LinkedIn
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="card-hover p-6">
      <div className="flex items-center gap-4 mb-4">
        <Avatar member={member} size="w-14 h-14 text-sm" tone="light" />
        <div>
          <h3 className="font-display font-bold text-ink-900 text-base leading-snug">{member.name}</h3>
          <p className="text-teal-700 font-semibold text-xs mt-0.5 leading-snug">{member.title}</p>
        </div>
      </div>
      <p className="text-sm text-ink-900/80 leading-relaxed mb-4">{member.description}</p>
      <div className="space-y-1.5">
        {member.responsibilities.map((item) => (
          <div key={item} className="flex items-start gap-2 text-xs text-ink-900/70">
            <span className="w-1 h-1 rounded-full bg-teal-500 mt-1.5 flex-shrink-0" />
            {item}
          </div>
        ))}
      </div>
      {member.linkedin && (
        <a
          href={member.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-teal-700 hover:text-teal-600 text-xs font-semibold mt-4 transition-colors"
        >
          <Linkedin size={13} /> LinkedIn
        </a>
      )}
    </div>
  );
}
