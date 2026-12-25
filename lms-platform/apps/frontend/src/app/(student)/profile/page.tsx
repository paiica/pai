"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  User, Lock, Bell, CreditCard, FileText, Briefcase,
  GraduationCap, MapPin, Plus, Trash2, ExternalLink,
  Save, Loader2, Eye, EyeOff, Building, Calendar, ChevronDown, ChevronUp, ChevronRight,
  Award, Mail, CheckCircle2, XCircle, ClipboardList, MessageCircleQuestion, Send, Clock,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useCurrencyStore } from "@/store/currency.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r) => r.data ?? r);
}

// ── Types ─────────────────────────────────────────────────────────────────────

type EducationEntry = {
  id: string;
  institution: string;
  degree: string;
  field_of_study: string;
  start_year: string;
  end_year: string;
  is_current: boolean;
};

type ExperienceEntry = {
  id: string;
  title: string;
  company: string;
  location: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  description: string;
};

type AddressEntry = {
  id: string;
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
};

function uid() {
  return Math.random().toString(36).slice(2);
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-base font-display font-bold text-navy-900 mb-5 pb-3 border-b border-slate-100">
      {children}
    </h2>
  );
}

function Field({ label, required, hint, children }: {
  label: string; required?: boolean; hint?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
        {label} {required && <span className="text-red-400">*</span>}
      </label>
      {hint && <p className="text-[11px] text-slate-400 mb-1.5">{hint}</p>}
      {children}
    </div>
  );
}

// onNext, when passed, turns this into a "save, then advance to the next
// subsection" action instead of a plain save — used to chain
// Personal -> Professional -> Education without making the user go find
// and click the next subsection tab themselves.
function SaveBar({ saving, onSave, onNext, nextLabel }: {
  saving: boolean; onSave: () => void | Promise<void>; onNext?: () => void; nextLabel?: string;
}) {
  const t = useTranslations("Profile");

  async function handleClick() {
    await onSave();
    onNext?.();
  }

  return (
    <div className="flex justify-end pt-4 mt-2 border-t border-slate-100">
      <button
        onClick={handleClick}
        disabled={saving}
        className="btn-primary !py-2 !px-5 !text-sm disabled:opacity-60"
      >
        {saving ? <Loader2 size={14} className="animate-spin" /> : onNext ? <ChevronRight size={14} /> : <Save size={14} />}
        {onNext ? nextLabel : t("saveChanges")}
      </button>
    </div>
  );
}

// ── Nav ───────────────────────────────────────────────────────────────────────

const BASIC_SUBSECTION_IDS = ["personal", "professional", "education"] as const;
const BASIC_SUBSECTION_ICONS = { personal: User, professional: Briefcase, education: GraduationCap };

// ── Page ──────────────────────────────────────────────────────────────────────

function ProfilePageContent() {
  const t = useTranslations("Profile");
  const token      = useAuthStore((s) => s.accessToken)!;
  const fetchMe    = useAuthStore((s) => s.fetchMe);
  const authUser   = useAuthStore((s) => s.user);
  const searchParams      = useSearchParams();
  const activeSection     = searchParams.get("tab") || "basic";
  const [activeSubsection, setActiveSubsection] = useState("personal");

  // Handle redirect back from email-change verification link — run once on mount only
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("emailChanged") === "true") {
      toast.success(t("emailUpdatedSuccessfully"));
      fetchMe();
      window.history.replaceState({}, "", "/profile");
    }
    const emailError = params.get("emailError");
    if (emailError) {
      toast.error(decodeURIComponent(emailError));
      window.history.replaceState({}, "", "/profile");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: profileData, mutate } = useSWR(
    token ? ["/users/me/profile", token] : null,
    ([url, t]) => fetcher(url, t),
  );
  const { data: appsData } = useSWR(
    token ? ["/applications/my", token] : null,
    ([url, t]) => fetcher(url, t),
  );

  const profile = profileData?.profile ?? profileData;
  const email   = profileData?.email ?? authUser?.email ?? "";
  const paiId   = profile?.pai_id ?? "—";
  const applications: any[] = Array.isArray(appsData?.data) ? appsData.data : Array.isArray(appsData) ? appsData : [];
  const initials = `${profile?.first_name?.charAt(0) ?? ""}${profile?.last_name?.charAt(0) ?? ""}`.toUpperCase() || "?";

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      <div className="bg-white border-b border-slate-200 px-6 lg:px-10 py-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-navy-800 flex items-center justify-center flex-shrink-0">
            <span className="text-lg font-black text-white">{initials}</span>
          </div>
          <div>
            <h1 className="text-xl font-display font-black text-navy-900">
              {profile?.first_name} {profile?.last_name}
            </h1>
            <p className="text-slate-500 text-sm">{email} · <span className="font-medium text-navy-700">{paiId}</span></p>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 lg:px-8 py-8">
        {/* Section navigation lives in the sidebar's Account accordion now —
            no in-page tab bar here to avoid showing the same five
            destinations in two places at once. */}
        <div className={activeSection !== "basic" ? "hidden" : ""}>
          <BasicSection
            token={token} profile={profile} email={email}
            mutate={mutate} fetchMe={fetchMe}
            activeSubsection={activeSubsection}
            setActiveSubsection={setActiveSubsection}
          />
        </div>
        <div className={activeSection !== "security" ? "hidden" : ""}><SecuritySection token={token} /></div>
        <div className={activeSection !== "comms"    ? "hidden" : ""}><CommsSection token={token} profile={profile} mutate={mutate} /></div>
        <div className={activeSection !== "payment"  ? "hidden" : ""}><PaymentSection /></div>
        <div className={activeSection !== "orders"   ? "hidden" : ""}><OrdersSection /></div>
        <div className={activeSection !== "support"  ? "hidden" : ""}><SupportSection /></div>
      </div>
    </div>
  );
}

// ── Basic Section ─────────────────────────────────────────────────────────────

function BasicSection({ token, profile, email, mutate, fetchMe, activeSubsection, setActiveSubsection }: any) {
  const t = useTranslations("Profile");
  const subsectionLabels: Record<string, string> = {
    personal: t("personal"), professional: t("professional"), education: t("education"),
  };
  return (
    <div>
      <div role="tablist" aria-label={t("profileSubsectionsLabel")} className="flex flex-wrap gap-1 mb-6 border-b border-slate-200">
        {BASIC_SUBSECTION_IDS.map((id) => {
          const Icon = BASIC_SUBSECTION_ICONS[id];
          return (
          <button
            key={id}
            role="tab"
            id={`tab-${id}`}
            aria-selected={activeSubsection === id}
            aria-controls={`panel-${id}`}
            onClick={() => setActiveSubsection(id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-t-lg -mb-px border-b-2 transition-colors ${
              activeSubsection === id
                ? "border-navy-700 text-navy-900 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={12} />
            {subsectionLabels[id]}
          </button>
          );
        })}
      </div>

      <div id="panel-personal" role="tabpanel" aria-labelledby="tab-personal" className={activeSubsection !== "personal" ? "hidden" : ""}><PersonalSubsection token={token} profile={profile} email={email} mutate={mutate} fetchMe={fetchMe} onNext={() => setActiveSubsection("professional")} /></div>
      <div id="panel-professional" role="tabpanel" aria-labelledby="tab-professional" className={activeSubsection !== "professional" ? "hidden" : ""}><ProfessionalSubsection token={token} profile={profile} mutate={mutate} onNext={() => setActiveSubsection("education")} /></div>
      <div id="panel-education" role="tabpanel" aria-labelledby="tab-education" className={activeSubsection !== "education" ? "hidden" : ""}><EducationSubsection token={token} profile={profile} mutate={mutate} /></div>
    </div>
  );
}

// ── Personal ──────────────────────────────────────────────────────────────────

function PersonalSubsection({ token, profile, email, mutate, fetchMe, onNext }: any) {
  const t = useTranslations("Profile");
  const [firstName,   setFirstName]   = useState("");
  const [lastName,    setLastName]    = useState("");
  const [dob,         setDob]         = useState("");
  const [gender,      setGender]      = useState("");
  const [phone,       setPhone]       = useState("");
  const [nationality, setNationality] = useState("");
  const [address,     setAddress]     = useState<Omit<AddressEntry, "id" | "label">>({ line1: "", line2: "", city: "", state: "", zip: "", country: "" });
  const [saving,      setSaving]      = useState(false);

  // Email change state
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newEmail,      setNewEmail]      = useState("");
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [emailSending,  setEmailSending]  = useState(false);
  const [emailSent,     setEmailSent]     = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFirstName(profile.first_name ?? "");
    setLastName( profile.last_name  ?? "");
    setDob(profile.date_of_birth ? profile.date_of_birth.slice(0, 10) : "");
    setGender(profile.gender ?? "");
    setPhone(profile.phone ?? "");
    setNationality(profile.nationality ?? "");
    const raw = profile?.addresses;
    const first = Array.isArray(raw) && raw.length > 0 ? raw[0] : null;
    if (first) setAddress({ line1: first.line1 ?? "", line2: first.line2 ?? "", city: first.city ?? "", state: first.state ?? "", zip: first.zip ?? "", country: first.country ?? "" });
  }, [profile]);

  async function save() {
    setSaving(true);
    try {
      await api.patch<any>("/users/me/profile", {
        first_name:    firstName,
        last_name:     lastName,
        date_of_birth: dob    || null,
        gender:        gender || null,
        country:       address.country || null,
        nationality:   nationality    || null,
        phone:         phone          || null,
        addresses:     [{ id: "primary", label: "Primary", ...address }],
        display_name:  `${firstName} ${lastName}`.trim(),
      }, token);
      await mutate();
      await fetchMe();
      toast.success(t("personalInfoSaved"));
    } catch (err: any) {
      toast.error(err.message ?? t("failedToSave"));
    } finally { setSaving(false); }
  }

  async function sendEmailVerification() {
    if (!newEmail.trim() || !emailChangePassword) return;
    setEmailSending(true);
    try {
      await api.post<any>("/users/me/email-change", { new_email: newEmail.trim(), current_password: emailChangePassword }, token);
      setEmailSent(true);
      toast.success(t("verificationEmailSentTo", { email: newEmail.trim() }));
    } catch (err: any) {
      toast.error(err.message ?? t("failedToSendVerification"));
    } finally { setEmailSending(false); setEmailChangePassword(""); }
  }

  return (
    <div className="space-y-5">
      <SectionTitle>{t("personalInformation")}</SectionTitle>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("firstName")} required>
          <input className="input-base" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </Field>
        <Field label={t("lastName")} required>
          <input className="input-base" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </Field>
      </div>

      {/* Email — shown read-only with a change option */}
      <Field label={t("emailAddress")}>
        <input className="input-base bg-slate-50" value={email} readOnly />
        {!showEmailForm && !emailSent && (
          <button
            type="button"
            onClick={() => setShowEmailForm(true)}
            className="mt-1.5 text-xs font-semibold text-navy-600 hover:text-navy-800 underline underline-offset-2"
          >
            {t("changeEmailAddress")}
          </button>
        )}
        {showEmailForm && !emailSent && (
          <div className="mt-2 space-y-2">
            <div className="flex gap-2">
              <input
                className="input-base flex-1 text-sm"
                type="email"
                placeholder={t("newEmailAddress")}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
              <input
                className="input-base flex-1 text-sm"
                type="password"
                placeholder={t("currentPassword")}
                value={emailChangePassword}
                onChange={(e) => setEmailChangePassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendEmailVerification()}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={sendEmailVerification}
                disabled={emailSending || !newEmail.trim() || !emailChangePassword}
                className="btn-primary !py-2 !px-4 !text-xs disabled:opacity-60 whitespace-nowrap"
              >
                {emailSending ? <Loader2 size={12} className="animate-spin" /> : t("sendVerification")}
              </button>
              <button type="button" onClick={() => { setShowEmailForm(false); setNewEmail(""); setEmailChangePassword(""); }} className="text-xs text-slate-400 hover:text-slate-600 px-2">{t("cancel")}</button>
            </div>
          </div>
        )}
        {emailSent && (
          <p className="mt-1.5 text-xs text-emerald-600 font-medium">
            {t.rich("verificationLinkSentTo", { email: newEmail, strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
        )}
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("phoneNumber")}>
          <input className="input-base" type="tel" placeholder="+1 (555) 000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label={t("dateOfBirth")}>
          <input className="input-base" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
        </Field>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("gender")}>
          <select className="input-base" value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">{t("preferNotToSay")}</option>
            <option value="male">{t("male")}</option>
            <option value="female">{t("female")}</option>
            <option value="non_binary">{t("nonBinary")}</option>
            <option value="other">{t("other")}</option>
          </select>
        </Field>
        <Field label={t("nationality")}>
          <select className="input-base" value={nationality} onChange={(e) => setNationality(e.target.value)}>
            <option value="">{t("selectNationality")}</option>
            {["Canadian","American","British","Australian","Indian","German","French","Emirati","Saudi","Singaporean","Other"].map(n => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </Field>
      </div>

      {/* Primary Address */}
      <div className="pt-2">
        <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5 mb-3"><MapPin size={14} /> {t("primaryAddress")}</h3>
        <div className="border border-slate-200 rounded-xl p-4 space-y-3">
          <select className="input-base" value={address.country} onChange={(e) => setAddress(a => ({ ...a, country: e.target.value }))}>
            <option value="">{t("selectCountry")}</option>
            {["Canada","United States","United Kingdom","Australia","India","Germany","France","UAE","Saudi Arabia","Singapore","Other"].map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input className="input-base" placeholder={t("streetAddress")} value={address.line1} onChange={(e) => setAddress(a => ({ ...a, line1: e.target.value }))} />
          <input className="input-base" placeholder={t("aptSuite")} value={address.line2} onChange={(e) => setAddress(a => ({ ...a, line2: e.target.value }))} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="input-base" placeholder={t("city")} value={address.city} onChange={(e) => setAddress(a => ({ ...a, city: e.target.value }))} />
            <input className="input-base" placeholder={t("stateProvince")} value={address.state} onChange={(e) => setAddress(a => ({ ...a, state: e.target.value }))} />
            <input className="input-base" placeholder={t("postalCode")} value={address.zip} onChange={(e) => setAddress(a => ({ ...a, zip: e.target.value }))} />
          </div>
        </div>
      </div>

      <SaveBar saving={saving} onSave={save} onNext={onNext} nextLabel={t("saveAndContinue")} />
    </div>
  );
}

// ── Professional ──────────────────────────────────────────────────────────────

function ProfessionalSubsection({ token, profile, mutate, onNext }: any) {
  const t = useTranslations("Profile");
  const [careerStatus, setCareerStatus] = useState("");
  const [jobTitle,     setJobTitle]     = useState("");
  const [company,      setCompany]      = useState("");
  const [industry,     setIndustry]     = useState("");
  const [yearsExp,     setYearsExp]     = useState("");
  const [linkedin,     setLinkedin]     = useState("");
  const [entries,      setEntries]      = useState<ExperienceEntry[]>([]);
  const [newIds,       setNewIds]       = useState<Set<string>>(new Set());
  const [saving,       setSaving]       = useState(false);

  useEffect(() => {
    if (!profile) return;
    setCareerStatus(profile.career_status ?? "");
    setJobTitle(    profile.job_title     ?? "");
    setCompany(     profile.company       ?? "");
    setIndustry(    profile.industry      ?? "");
    setYearsExp(    profile.years_experience != null ? String(profile.years_experience) : "");
    setLinkedin(    profile.linkedin_url  ?? "");
    const raw = profile?.experience_entries;
    if (Array.isArray(raw) && raw.length > 0) setEntries(raw);
    else if (profile?.job_title || profile?.company) {
      setEntries([{ id: uid(), title: profile.job_title ?? "", company: profile.company ?? "", location: "", start_date: "", end_date: "", is_current: true, description: "" }]);
    }
  }, [profile]);

  function addEntry() {
    const id = uid();
    setEntries(prev => [...prev, { id, title: "", company: "", location: "", start_date: "", end_date: "", is_current: false, description: "" }]);
    setNewIds(prev => new Set(prev).add(id));
  }
  function removeEntry(id: string) { setEntries(prev => prev.filter(e => e.id !== id)); }
  function updateEntry(id: string, field: keyof ExperienceEntry, value: any) {
    setEntries(prev => prev.map(e => e.id === id ? { ...e, [field]: value } : e));
  }

  async function save() {
    setSaving(true);
    try {
      await api.patch<any>("/users/me/profile", {
        career_status:      careerStatus || null,
        job_title:          jobTitle     || null,
        company:            company      || null,
        industry:           industry     || null,
        years_experience:   yearsExp ? parseInt(yearsExp) : null,
        linkedin_url:       linkedin     || null,
        experience_entries: entries,
      }, token);
      await mutate();
      toast.success(t("professionalInfoSaved"));
    } catch (err: any) {
      toast.error(err.message ?? t("failedToSave"));
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <SectionTitle>{t("professionalBackground")}</SectionTitle>

      <Field label={t("careerStatus")}>
        <select className="input-base" value={careerStatus} onChange={(e) => setCareerStatus(e.target.value)}>
          <option value="">{t("select")}</option>
          <option value="professional">{t("workingProfessional")}</option>
          <option value="student">{t("student")}</option>
          <option value="other">{t("other")}</option>
        </select>
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("jobTitle")}>
          <input className="input-base" placeholder={t("jobTitlePlaceholder")} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
        </Field>
        <Field label={t("companyOrganization")}>
          <input className="input-base" placeholder={t("companyPlaceholder")} value={company} onChange={(e) => setCompany(e.target.value)} />
        </Field>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:items-end">
        <Field label={t("industry")}>
          <select className="input-base" value={industry} onChange={(e) => setIndustry(e.target.value)}>
            <option value="">{t("select")}</option>
            {["Technology","Finance","Healthcare","Education","Marketing","Consulting","Legal","Government","Other"].map(i => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>
        </Field>
        <Field label={t("yearsOfExperience")} hint={t("yearsOfExperienceHint")}>
          <input className="input-base" type="number" min="0" max="50" placeholder={t("yearsExperiencePlaceholder")} value={yearsExp} onChange={(e) => setYearsExp(e.target.value)} />
        </Field>
      </div>

      <Field label={t("linkedinProfileUrl")}>
        <input className="input-base" placeholder="https://linkedin.com/in/yourname" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
      </Field>

      {/* Career Experience */}
      <div className="pt-2">
        <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5 mb-3"><Building size={14} /> {t("careerExperience")}</h3>

        {entries.length === 0 && (
          <div className="text-center py-6 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl mb-3">
            {t("noExperienceEntries")}
          </div>
        )}

        <div className="space-y-3">
          {entries.map((entry) => (
            <ExperienceCard
              key={entry.id}
              entry={entry}
              defaultOpen={newIds.has(entry.id)}
              onChange={(f, v) => updateEntry(entry.id, f, v)}
              onRemove={() => removeEntry(entry.id)}
            />
          ))}
        </div>

        <button
          onClick={addEntry}
          className="flex items-center gap-2 text-sm font-semibold text-navy-700 hover:text-navy-900 border border-dashed border-navy-300 hover:border-navy-500 rounded-xl px-4 py-3 w-full justify-center transition-colors mt-3"
        >
          <Plus size={15} /> {t("addExperience")}
        </button>
      </div>

      <SaveBar saving={saving} onSave={save} onNext={onNext} nextLabel={t("saveAndContinue")} />
    </div>
  );
}

// ── Education ─────────────────────────────────────────────────────────────────

function EducationSubsection({ token, profile, mutate }: any) {
  const t = useTranslations("Profile");
  const [entries, setEntries] = useState<EducationEntry[]>([]);
  const [newIds,  setNewIds]  = useState<Set<string>>(new Set());
  const [saving,  setSaving]  = useState(false);

  useEffect(() => {
    const raw = profile?.education_entries;
    if (Array.isArray(raw) && raw.length > 0) {
      setEntries(raw);
    } else if (profile?.university) {
      // Seed from single-field profile values (populated from apply form)
      setEntries([{
        id: uid(),
        institution:    profile.university      ?? "",
        degree:         profile.degree_program  ?? "",
        field_of_study: "",
        start_year:     "",
        end_year:       profile.graduation_year ? String(profile.graduation_year) : "",
        is_current:     false,
      }]);
    }
  }, [profile]);

  function addEntry() {
    const id = uid();
    setEntries(prev => [...prev, {
      id, institution: "", degree: "", field_of_study: "",
      start_year: "", end_year: "", is_current: false,
    }]);
    setNewIds(prev => new Set(prev).add(id));
  }

  function removeEntry(id: string) {
    setEntries(prev => prev.filter(e => e.id !== id));
  }

  function updateEntry(id: string, field: keyof EducationEntry, value: any) {
    setEntries(prev => prev.map(e => e.id === id ? { ...e, [field]: value } : e));
  }

  async function save() {
    setSaving(true);
    try {
      await api.patch<any>("/users/me/profile", { education_entries: entries }, token);
      await mutate();
      toast.success(t("educationSaved"));
    } catch (err: any) {
      toast.error(err.message ?? t("failedToSave"));
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <SectionTitle>{t("education")}</SectionTitle>

      {entries.length === 0 && (
        <div className="text-center py-8 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl">
          {t("noEducationEntries")}
        </div>
      )}

      <div className="space-y-4">
        {entries.map((entry) => (
          <EducationCard
            key={entry.id}
            entry={entry}
            defaultOpen={newIds.has(entry.id)}
            onChange={(f, v) => updateEntry(entry.id, f, v)}
            onRemove={() => removeEntry(entry.id)}
          />
        ))}
      </div>

      <button
        onClick={addEntry}
        className="flex items-center gap-2 text-sm font-semibold text-navy-700 hover:text-navy-900 border border-dashed border-navy-300 hover:border-navy-500 rounded-xl px-4 py-3 w-full justify-center transition-colors"
      >
        <Plus size={15} /> {t("addEducationEntry")}
      </button>

      <SaveBar saving={saving} onSave={save} />
    </div>
  );
}

function EducationCard({ entry, defaultOpen, onChange, onRemove }: {
  entry: EducationEntry;
  defaultOpen?: boolean;
  onChange: (f: keyof EducationEntry, v: any) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("Profile");
  const [open, setOpen] = useState(!!defaultOpen);

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-slate-50 cursor-pointer" onClick={() => setOpen(v => !v)}>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy-900 truncate">{entry.institution || t("newEducationEntry")}</p>
          {entry.degree && <p className="text-xs text-slate-500">{entry.degree}{entry.field_of_study ? ` · ${entry.field_of_study}` : ""}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onRemove(); }} className="text-red-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
          {open ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
        </div>
      </div>

      {open && (
        <div className="p-4 space-y-4">
          <Field label={t("institutionUniversity")} required>
            <input className="input-base" placeholder={t("institutionPlaceholder")} value={entry.institution} onChange={(e) => onChange("institution", e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("degree")}>
              <select className="input-base" value={entry.degree} onChange={(e) => onChange("degree", e.target.value)}>
                <option value="">{t("select")}</option>
                {["High School Diploma","Associate's Degree","Bachelor's Degree","Master's Degree","MBA","Ph.D.","Professional Certificate","Other"].map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label={t("fieldOfStudy")}>
              <input className="input-base" placeholder={t("fieldOfStudyPlaceholder")} value={entry.field_of_study} onChange={(e) => onChange("field_of_study", e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Field label={t("startYear")}>
              <input className="input-base" type="number" min="1950" max="2030" placeholder="2018" value={entry.start_year} onChange={(e) => onChange("start_year", e.target.value)} />
            </Field>
            <Field label={t("endYear")}>
              <input className="input-base" type="number" min="1950" max="2030" placeholder="2022" value={entry.end_year} disabled={entry.is_current} onChange={(e) => onChange("end_year", e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600 pb-2 cursor-pointer">
              <input type="checkbox" checked={entry.is_current} onChange={(e) => { onChange("is_current", e.target.checked); if (e.target.checked) onChange("end_year", ""); }} className="rounded" />
              {t("currentlyEnrolled")}
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function ExperienceCard({ entry, defaultOpen, onChange, onRemove }: {
  entry: ExperienceEntry;
  defaultOpen?: boolean;
  onChange: (f: keyof ExperienceEntry, v: any) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("Profile");
  const [open, setOpen] = useState(!!defaultOpen);

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-slate-50 cursor-pointer" onClick={() => setOpen(v => !v)}>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy-900 truncate">{entry.title || t("newExperience")}</p>
          {entry.company && <p className="text-xs text-slate-500">{entry.company}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onRemove(); }} className="text-red-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
          {open ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
        </div>
      </div>

      {open && (
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("jobTitle")} required>
              <input className="input-base" placeholder={t("jobTitlePlaceholder")} value={entry.title} onChange={(e) => onChange("title", e.target.value)} />
            </Field>
            <Field label={t("company")} required>
              <input className="input-base" placeholder={t("companyPlaceholder")} value={entry.company} onChange={(e) => onChange("company", e.target.value)} />
            </Field>
          </div>
          <Field label={t("location")}>
            <input className="input-base" placeholder={t("locationPlaceholder")} value={entry.location} onChange={(e) => onChange("location", e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Field label={t("startDate")}>
              <input className="input-base" type="month" value={entry.start_date} onChange={(e) => onChange("start_date", e.target.value)} />
            </Field>
            <Field label={t("endDate")}>
              <input className="input-base" type="month" value={entry.end_date} disabled={entry.is_current} onChange={(e) => onChange("end_date", e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600 pb-2 cursor-pointer">
              <input type="checkbox" checked={entry.is_current} onChange={(e) => { onChange("is_current", e.target.checked); if (e.target.checked) onChange("end_date", ""); }} className="rounded" />
              {t("currentRole")}
            </label>
          </div>
          <Field label={t("descriptionLabel")}>
            <textarea className="input-base h-20 resize-none" placeholder={t("descriptionPlaceholder")} value={entry.description} onChange={(e) => onChange("description", e.target.value)} />
          </Field>
        </div>
      )}
    </div>
  );
}

// ── Security ──────────────────────────────────────────────────────────────────

function SecuritySection({ token }: { token: string }) {
  const t = useTranslations("Profile");
  const [currentPw, setCurrentPw] = useState("");
  const [newPw,     setNewPw]     = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw,    setShowPw]    = useState(false);
  const [saving,    setSaving]    = useState(false);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPw !== confirmPw) { toast.error(t("passwordsDoNotMatch")); return; }
    if (newPw.length < 8)   { toast.error(t("passwordTooShort")); return; }
    setSaving(true);
    try {
      await api.patch<any>("/users/me/password", { current_password: currentPw, new_password: newPw }, token);
      toast.success(t("passwordChangedSuccessfully"));
      setCurrentPw(""); setNewPw(""); setConfirmPw("");
    } catch (err: any) {
      toast.error(err.message ?? t("failedToChangePassword"));
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <SectionTitle>{t("loginSecurity")}</SectionTitle>
      <form onSubmit={changePassword} className="space-y-4">
        <div className="bg-slate-50 rounded-xl p-4 space-y-4">
          <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2"><Lock size={14} /> {t("changePassword")}</h3>
          <Field label={t("currentPassword")}>
            <div className="relative">
              <input type={showPw ? "text" : "password"} value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className="input-base pr-10" required autoComplete="current-password" />
              <button type="button" onClick={() => setShowPw(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </Field>
          <Field label={t("newPassword")} hint={t("newPasswordHint")}>
            <input type={showPw ? "text" : "password"} value={newPw} onChange={(e) => setNewPw(e.target.value)} className="input-base" required autoComplete="new-password" minLength={8} />
          </Field>
          <Field label={t("confirmNewPassword")}>
            <input type={showPw ? "text" : "password"} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className={`input-base ${confirmPw && newPw !== confirmPw ? "border-red-300 focus:ring-red-200" : ""}`} required autoComplete="new-password" />
            {confirmPw && newPw !== confirmPw && <p className="text-xs text-red-500 mt-1">{t("passwordsDoNotMatch")}</p>}
          </Field>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving || !currentPw || !newPw || newPw !== confirmPw} className="btn-primary !py-2 !px-5 !text-sm disabled:opacity-60">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
            {t("changePassword")}
          </button>
        </div>
      </form>
    </div>
  );
}

// ── Communication ─────────────────────────────────────────────────────────────

const NOTIF_TYPE_ICON: Record<string, any> = {
  course_invitation_received: Mail,
  course_invitation_accepted: CheckCircle2,
  course_invitation_rejected: XCircle,
  course_approved: CheckCircle2,
  course_rejected: XCircle,
  certification_recommendation_received: Award,
  application_submitted: ClipboardList,
  application_approved: CheckCircle2,
  application_rejected: XCircle,
};

const NOTIF_TYPE_LINK: Record<string, string> = {
  course_invitation_received: "/invitations",
  certification_recommendation_received: "/invitations",
};

function CommsSection({ token, profile, mutate }: any) {
  const confirm = useConfirm();
  const t = useTranslations("Profile");
  const router = useRouter();
  const [emailNotif,      setEmailNotif]      = useState(true);
  const [marketingEmails, setMarketingEmails] = useState(false);
  const [saving,          setSaving]          = useState(false);

  const { data: notifications, isLoading: loadingNotifs, mutate: mutateNotifs } = useSWR(
    token ? ["/notifications", token] : null,
    ([url, t]) => fetcher(url, t)
  );

  useEffect(() => {
    if (!profile) return;
    setEmailNotif(     profile.email_notifications ?? true);
    setMarketingEmails(profile.marketing_emails    ?? false);
  }, [profile]);

  async function save() {
    setSaving(true);
    try {
      await api.patch<any>("/users/me/profile", { email_notifications: emailNotif, marketing_emails: marketingEmails }, token);
      await mutate();
      toast.success(t("preferencesSaved"));
    } catch (err: any) {
      toast.error(err.message ?? t("failedToSave"));
    } finally { setSaving(false); }
  }

  async function markRead(id: string) {
    try {
      await api.patch(`/notifications/${id}/read`, {}, token);
      mutateNotifs();
    } catch {
      // best-effort
    }
  }

  function handleNotificationClick(n: any) {
    if (!n.read) markRead(n.id);
    const dest = NOTIF_TYPE_LINK[n.type];
    if (dest) router.push(dest);
  }

  async function markAllRead() {
    try {
      await api.patch("/notifications/read-all", {}, token);
      mutateNotifs();
    } catch {
      // best-effort
    }
  }

  async function clearAll() {
    if (!(await confirm({ description: t("clearAllConfirm"), danger: true }))) return;
    try {
      await api.delete("/notifications", token);
      mutateNotifs();
    } catch {
      // best-effort
    }
  }

  const notifList: any[] = notifications ?? [];
  const hasUnread = notifList.some((n) => !n.read);

  return (
    <div className="space-y-5">
      <SectionTitle>{t("communicationPreferences")}</SectionTitle>
      <div className="space-y-3">
        {[
          { label: t("accountNotifications"), desc: t("accountNotificationsDesc"), value: emailNotif, set: setEmailNotif },
          { label: t("marketingEmails"),       desc: t("marketingEmailsDesc"),              value: marketingEmails, set: setMarketingEmails },
        ].map(({ label, desc, value, set }) => (
          <div key={label} className="flex items-center justify-between p-4 border border-slate-200 rounded-xl">
            <div>
              <p className="text-sm font-semibold text-slate-800">{label}</p>
              <p className="text-xs text-slate-400">{desc}</p>
            </div>
            <button onClick={() => set((v: boolean) => !v)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${value ? "bg-navy-700" : "bg-slate-200"}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${value ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        ))}
      </div>
      <SaveBar saving={saving} onSave={save} />

      <div className="pt-2">
        <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
          <h2 className="text-base font-display font-bold text-navy-900">{t("recentNotifications")}</h2>
          <div className="flex items-center gap-4">
            {hasUnread && (
              <button onClick={markAllRead} className="text-xs font-semibold text-navy-600 hover:underline">
                {t("markAllRead")}
              </button>
            )}
            {notifList.length > 0 && (
              <button onClick={clearAll} className="text-xs font-semibold text-slate-400 hover:text-red-600 hover:underline">
                {t("clearAll")}
              </button>
            )}
          </div>
        </div>

        {loadingNotifs ? (
          <div className="space-y-2">
            {[1, 2].map((i) => <div key={i} className="h-14 rounded-xl animate-pulse bg-slate-100" />)}
          </div>
        ) : notifList.length === 0 ? (
          <div className="p-6 text-center border border-slate-200 rounded-xl">
            <Bell size={24} className="mx-auto mb-2 text-slate-300" />
            <p className="text-sm text-slate-400">{t("noNotificationsYet")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {notifList.slice(0, 10).map((n: any) => {
              const Icon = NOTIF_TYPE_ICON[n.type] ?? Bell;
              return (
                <button
                  key={n.id}
                  onClick={() => handleNotificationClick(n)}
                  className={`w-full text-left flex items-start gap-3 p-4 border rounded-xl transition-colors ${!n.read ? "bg-navy-50/40 border-navy-100" : "border-slate-200"}`}
                >
                  <div className="w-8 h-8 rounded-lg bg-navy-50 text-navy-700 flex items-center justify-center flex-shrink-0">
                    <Icon size={14} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{n.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{new Date(n.created_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>
                  </div>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-navy-600 flex-shrink-0 mt-1.5" />}
                </button>
              );
            })}
            {notifList.length > 10 && (
              <Link href="/notifications" className="block text-center text-xs font-semibold text-navy-600 hover:underline pt-2">
                {t("viewAllNotifications", { count: notifList.length })}
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Payment ───────────────────────────────────────────────────────────────────

function PaymentSection() {
  const t = useTranslations("Profile");
  const token = useAuthStore((s) => s.accessToken) ?? "";
  const [loading, setLoading] = useState(false);

  async function openBillingPortal() {
    setLoading(true);
    try {
      const res = await api.post<any>("/payments/billing-portal", {}, token);
      const data = res?.data ?? res;
      if (data.portal_url) {
        window.location.href = data.portal_url;
      }
    } catch (err: any) {
      toast.error(err.message ?? t("failedToOpenBillingPortal"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionTitle>{t("paymentMethods")}</SectionTitle>
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 flex items-center justify-center flex-shrink-0">
            <CreditCard size={22} className="text-indigo-600" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-800 mb-1">{t("managePaymentMethods")}</h3>
            <p className="text-xs text-slate-500 leading-relaxed mb-4">
              {t("managePaymentMethodsDesc")}
            </p>
            <button
              onClick={openBillingPortal}
              disabled={loading}
              className="btn-primary !text-sm !py-2.5 disabled:opacity-60"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
              {t("manageCardsViaStripe")}
            </button>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-400">
          <Lock size={11} className="text-emerald-500" />
          {t("securedByStripe")}
        </div>
      </div>
    </div>
  );
}

// ── Orders ────────────────────────────────────────────────────────────────────

function OrdersSection() {
  const t = useTranslations("Profile");
  const token = useAuthStore((s) => s.accessToken) ?? "";
  const currencies = useCurrencyStore((s) => s.currencies);
  const initCurrencies = useCurrencyStore((s) => s.init);

  useEffect(() => { initCurrencies(); }, [initCurrencies]);

  const { data, isLoading } = useSWR(
    token ? ["/payments/my-orders", token] : null,
    ([url, tok]) => api.get<any>(url, tok),
    { revalidateOnFocus: false },
  );
  const orders: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  // Each order's own stored currency (set at checkout time, back when it
  // actually happened) — never the viewer's current display preference,
  // since re-converting a historical receipt to today's rate would
  // misrepresent what was actually charged.
  function symbolFor(code: string | undefined) {
    return currencies.find((c) => c.code === code?.toUpperCase())?.symbol ?? "$";
  }

  const statusColor: Record<string, string> = {
    succeeded:          "bg-emerald-100 text-emerald-700",
    pending:            "bg-amber-100 text-amber-700",
    failed:             "bg-red-100 text-red-700",
    refunded:           "bg-slate-100 text-slate-600",
    partially_refunded: "bg-orange-100 text-orange-700",
  };
  const statusLabel: Record<string, string> = {
    succeeded:          t("statusPaid"),
    pending:            t("statusPending"),
    failed:             t("statusFailed"),
    refunded:           t("statusRefunded"),
    partially_refunded: t("statusPartialRefund"),
  };

  return (
    <div className="space-y-5">
      <SectionTitle>{t("orderHistory")}</SectionTitle>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 size={22} className="animate-spin text-slate-300" />
        </div>
      ) : orders.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <FileText size={36} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-medium">{t("noOrdersYet")}</p>
          <p className="text-xs mt-1 text-slate-300">{t("orderHistoryEmptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center gap-4 p-4 border border-slate-200 rounded-xl bg-white hover:border-slate-300 transition-colors">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                o.amount === 0 ? "bg-emerald-50" : "bg-teal-50"
              }`}>
                {o.amount === 0
                  ? <Award size={18} className="text-emerald-600" />
                  : <CreditCard size={18} className="text-teal-600" />}
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800 truncate">{o.description || t("enrollment")}</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <p className="text-xs text-slate-400 flex items-center gap-1">
                    <Calendar size={10} />
                    {new Date(o.date).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" })}
                  </p>
                  <span className="text-xs font-bold text-slate-700">
                    {o.amount === 0 ? t("free") : `${symbolFor(o.currency)}${Number(o.amount).toFixed(2)} ${o.currency?.toUpperCase()}`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                {o.amount === 0 ? (
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700">
                    {t("enrolled")}
                  </span>
                ) : (
                  <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${statusColor[o.status] ?? "bg-slate-100 text-slate-600"}`}>
                    {statusLabel[o.status] ?? o.status}
                  </span>
                )}
                {o.status === "failed" && (
                  <a
                    href="mailto:support@paii.ca"
                    className="flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-700 border border-red-200 hover:border-red-300 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    {t("contactSupport")}
                  </a>
                )}
                {o.source === "payment" && (
                  <>
                    <Link
                      href={`/orders/${o.id}/invoice`}
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700 border border-slate-200 hover:border-slate-300 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      {t("invoice")}
                    </Link>
                    <Link
                      href={`/orders/${o.id}/receipt`}
                      className="flex items-center gap-1.5 text-xs font-semibold text-teal-600 hover:text-teal-700 border border-teal-200 hover:border-teal-300 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <FileText size={11} /> {t("receipt")}
                    </Link>
                  </>
                )}
                {o.stripe_receipt_url && (
                  <a
                    href={o.stripe_receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-slate-600 border border-slate-200 hover:border-slate-300 px-3 py-1.5 rounded-lg transition-colors"
                    title="View original receipt on Stripe"
                  >
                    <ExternalLink size={11} /> Stripe
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function SupportSection() {
  const t = useTranslations("SupportPage");
  const token = useAuthStore((s) => s.accessToken) ?? "";
  const user = useAuthStore((s) => s.user);

  const { data: tickets, isLoading, mutate } = useSWR(
    token ? ["/support/my-tickets", token] : null,
    ([url, tok]) => fetcher(url, tok),
  );

  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSending(true);
    try {
      const name = user?.profile ? `${user.profile.first_name ?? ""} ${user.profile.last_name ?? ""}`.trim() : "";
      await api.post("/support", { name: name || user?.email, email: user?.email, subject, message }, token);
      toast.success(t("messageSent"));
      setSubject("");
      setMessage("");
      mutate();
    } catch {
      toast.error(t("submitError"));
    } finally {
      setSending(false);
    }
  }

  const list: any[] = tickets ?? [];

  return (
    <div className="space-y-5">
      <SectionTitle>{t("title")}</SectionTitle>
      <p className="text-slate-500 text-sm -mt-3">{t("intro")}</p>

      <form onSubmit={handleSubmit} className="space-y-4 border border-slate-200 rounded-xl p-5 bg-white">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t("subjectLabel")}</label>
          <input
            className="input-base"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t("subjectPlaceholder")}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t("messageLabel")}</label>
          <textarea
            className="input-base resize-none"
            required
            rows={6}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("messagePlaceholder")}
          />
        </div>
        <button type="submit" disabled={sending} className="btn-primary !py-2.5 !px-5 !text-sm disabled:opacity-60">
          {sending ? t("sending") : <>{t("sendMessage")} <Send size={14} /></>}
        </button>
      </form>

      <SectionTitle>{t("yourTickets")}</SectionTitle>
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 size={22} className="animate-spin text-slate-300" />
        </div>
      ) : list.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <MessageCircleQuestion size={36} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-medium">{t("noTickets")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((ticket: any) => (
            <div key={ticket.id} className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-xl bg-white">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">{ticket.subject}</p>
                <p className="text-sm text-slate-500 mt-0.5 whitespace-pre-wrap">{ticket.message}</p>
                <p className="text-xs text-slate-400 mt-1.5">{fmtDateTime(ticket.created_at)}</p>
              </div>
              <span className={cn(
                "text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1 flex-shrink-0",
                ticket.status === "resolved" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700",
              )}>
                {ticket.status === "resolved" ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                {ticket.status === "resolved" ? t("statusResolved") : t("statusOpen")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense>
      <ProfilePageContent />
    </Suspense>
  );
}
