"use client";

import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { useLocale, useTranslations } from "next-intl";
import {
  Loader2, CheckCircle2, ChevronRight, Award,
  User, Briefcase, GraduationCap, FileText, AlertCircle, Eye, EyeOff, ShoppingCart, AlertTriangle,
  Plus, Trash2, ChevronDown, ChevronUp, Paperclip, X,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useCartStore } from "@/store/cart.store";
import { useCurrencyStore } from "@/store/currency.store";
import { api, ApiError } from "@/lib/api";
import { CertIcon } from "@/lib/cert-icons";
import { getRefCookie } from "@/lib/referral";
import { COUNTRIES } from "@/lib/countries";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// Resume upload: optional, PDF or Word (.docx) only. The backend's
// /uploads/document route re-checks the real file type from its bytes.
const RESUME_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const RESUME_EXTENSIONS = [".pdf", ".docx"];
const RESUME_MAX_BYTES = 10 * 1024 * 1024;

function isAllowedResume(file: File): boolean {
  const name = file.name.toLowerCase();
  return RESUME_EXTENSIONS.some((ext) => name.endsWith(ext))
    && (file.type === "" || RESUME_MIME_TYPES.includes(file.type));
}

type Cert = {
  id: string; slug: string; acronym: string; title: string;
  badge_icon: string; price: number;
  resolved_price?: { currency_code: string; symbol: string; price: number; compare_at_price: number | null; is_converted: boolean };
  description: string;
  duration_weeks: number; passing_score: number; status: string;
  min_years_experience?: number | null;
  min_training_hours?: number | null;
  required_documents?: string[];
};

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

function uid() {
  return Math.random().toString(36).slice(2);
}

function draftKey(slug: string) {
  return `apply_draft_${slug}`;
}

// Everything the multi-step form holds, minus the password — a draft never
// writes a plaintext password to localStorage, so that field alone still
// has to be re-typed if an anonymous applicant leaves and comes back.
type ApplyDraft = {
  step: number;
  savedAt: number;
  firstName: string; lastName: string; email: string;
  phone: string; dob: string; gender: string; country: string;
  careerStatus: string; jobTitle: string; company: string;
  yearsExp: string; trainingHours: string; linkedin: string;
  motivation: string; howHeard: string;
  educationEntries: EducationEntry[];
  experienceEntries: ExperienceEntry[];
};

// A draft older than this is treated as abandoned rather than resumable —
// bounds how long a stale applicant's PII could still turn up on a shared
// device, even before the explicit confirm-to-resume prompt below.
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const STEPS: { id: number }[] = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];

const STEP_ICONS: Record<number, React.ElementType> = {
  1: User,
  2: Briefcase,
  3: GraduationCap,
  4: FileText,
};

const STEP_LABEL_KEYS: Record<number, string> = {
  1: "stepPersonal",
  2: "stepProfessional",
  3: "stepEducation",
  4: "stepReview",
};

// Same rule the API enforces on sign-up (register.dto.ts): 8+ characters
// with a lowercase letter, an uppercase letter and a digit. Checking it here
// stops an applicant from finishing all four steps only to be refused.
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Values kept in English — submitted to the backend as-is; translated at display time via HOW_HEARD_KEYS.
const HOW_HEARD_OPTIONS = [
  "Google / Search Engine", "LinkedIn", "Colleague or Friend",
  "Social Media", "Conference or Event", "Email Newsletter",
  "Marketing Site", "Other",
];

const HOW_HEARD_KEYS = [
  "howHeardGoogle", "howHeardLinkedin", "howHeardColleague",
  "howHeardSocial", "howHeardConference", "howHeardEmail",
  "howHeardMarketingSite", "howHeardOther",
];

/**
 * Label + control with the label tied to the control (htmlFor/id), the hint
 * and error read out via aria-describedby. A single <input>/<select>/
 * <textarea> child gets its id wired automatically; for a wrapped control
 * (e.g. the password field with its show/hide button) pass `id` and put the
 * same id on the control.
 */
function Field({ label, hint, required, error, id, optionalLabel, children }: {
  label: string; hint?: string; required?: boolean; error?: string | null;
  id?: string; optionalLabel?: string; children: React.ReactNode;
}) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  let control = children;
  if (isValidElement(children) && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type)) {
    control = cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      id: controlId,
      "aria-describedby": describedBy,
      "aria-invalid": error ? true : undefined,
      "aria-required": required ? true : undefined,
    });
  }
  return (
    <div>
      <label htmlFor={controlId} className="block text-xs font-semibold text-slate-700 mb-1.5">
        {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
        {!required && optionalLabel && <span className="font-normal text-slate-500"> ({optionalLabel})</span>}
      </label>
      {hint && <p id={hintId} className="text-[11px] text-slate-500 mb-1.5">{hint}</p>}
      {control}
      {error && <p id={errorId} className="text-[11px] text-red-600 mt-1">{error}</p>}
    </div>
  );
}

function getEligibilityFailures(
  cert: Cert,
  yearsExp: string,
  trainingHours: string,
  t: (key: string, values?: Record<string, string | number>) => string,
): string[] {
  const failures: string[] = [];
  if (cert.min_years_experience != null) {
    const exp = yearsExp ? parseInt(yearsExp) : 0;
    if (exp < cert.min_years_experience) {
      failures.push(
        t("yearsExperienceFailure", {
          count: cert.min_years_experience,
          years: cert.min_years_experience !== 1 ? t("yearOther") : t("yearOne"),
          entered: exp || 0,
        })
      );
    }
  }
  if (cert.min_training_hours != null) {
    const hrs = trainingHours ? parseInt(trainingHours) : 0;
    if (hrs < cert.min_training_hours) {
      failures.push(t("trainingHoursFailure", { count: cert.min_training_hours, entered: hrs || 0 }));
    }
  }
  return failures;
}

export default function ApplyPage() {
  const t = useTranslations("Apply");
  const locale = useLocale();
  const { slug } = useParams<{ slug: string }>();
  const router   = useRouter();
  const { user, accessToken, _hasHydrated, fetchMe } = useAuthStore();
  const { addItem, hasItem } = useCartStore();

  const [step,       setStep]       = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [submitted,  setSubmitted]  = useState(false);
  const [showPw,     setShowPw]     = useState(false);

  // Account creation fields (only used when not logged in)
  const [firstName,    setFirstName]    = useState("");
  const [lastName,     setLastName]     = useState("");
  const [email,        setEmail]        = useState("");
  const [password,     setPassword]     = useState("");
  // Field errors show once the applicant tries to continue past a step.
  const [showErrors,   setShowErrors]   = useState(false);

  // Application flat fields
  const [phone,         setPhone]         = useState("");
  const [dob,           setDob]           = useState("");
  const [gender,        setGender]        = useState("");
  const [country,       setCountry]       = useState("");
  const [careerStatus,  setCareerStatus]  = useState("");
  const [jobTitle,      setJobTitle]      = useState("");
  const [company,       setCompany]       = useState("");
  const [yearsExp,      setYearsExp]      = useState("");
  const [trainingHours, setTrainingHours] = useState("");
  const [linkedin,      setLinkedin]      = useState("");
  const [motivation,    setMotivation]    = useState("");
  const [howHeard,      setHowHeard]      = useState("");
  // Kept in memory only: a File can't go into the localStorage draft, so a
  // restored draft comes back without it and the student picks it again.
  const [resumeFile,    setResumeFile]    = useState<File | null>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);

  // Multi-entry arrays
  const [educationEntries,  setEducationEntries]  = useState<EducationEntry[]>([]);
  const [experienceEntries, setExperienceEntries] = useState<ExperienceEntry[]>([]);

  // True once a draft has been checked for and (if present) applied — the
  // save effect below waits for this so it doesn't fire on the initial
  // render with blank state and clobber a draft before it's been restored.
  const [draftChecked, setDraftChecked] = useState(false);
  const hadDraftRef = useRef(false);

  // A found draft is held here, unapplied, until the visitor confirms it's
  // theirs — this is a public/anonymous form with no account yet, so on a
  // shared or kiosk device a later visitor to the same URL would otherwise
  // get a previous applicant's name/email/phone/DOB/work history silently
  // filled into the form with no prompt at all. Only a first name (if any)
  // is shown in the confirmation prompt; everything else stays out of the
  // DOM until "Resume" is clicked.
  const [pendingDraft, setPendingDraft] = useState<ApplyDraft | null>(null);

  useEffect(() => {
    if (!_hasHydrated) return;
    if (accessToken) fetchMe();
  }, [_hasHydrated, accessToken]);

  // Detect an in-progress attempt for this exact certification, saved
  // locally as the applicant filled in fields — see the save effect further
  // down. Runs once per slug. Does NOT apply the draft directly: it's held
  // in `pendingDraft` for the visitor to explicitly confirm (see the banner
  // in the render below), since this form has no logged-in user yet to bind
  // the draft to — the only thing distinguishing "it's still me" from "a
  // different person is now at this computer" is that explicit confirmation.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey(slug));
      if (raw) {
        const d: Partial<ApplyDraft> = JSON.parse(raw);
        const age = Date.now() - (d.savedAt ?? 0);
        if (!d.savedAt || age > DRAFT_MAX_AGE_MS) {
          localStorage.removeItem(draftKey(slug));
        } else {
          setPendingDraft(d as ApplyDraft);
          setDraftChecked(true);
          return;
        }
      }
    } catch { /* corrupt/old draft — ignore, start fresh */ }
    setDraftChecked(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  function resumeDraft() {
    const d = pendingDraft;
    if (!d) return;
    hadDraftRef.current = true;
    if (d.step != null) setStep(d.step);
    setFirstName(d.firstName ?? "");
    setLastName(d.lastName ?? "");
    setEmail(d.email ?? "");
    setPhone(d.phone ?? "");
    setDob(d.dob ?? "");
    setGender(d.gender ?? "");
    setCountry(d.country ?? "");
    setCareerStatus(d.careerStatus ?? "");
    setJobTitle(d.jobTitle ?? "");
    setCompany(d.company ?? "");
    setYearsExp(d.yearsExp ?? "");
    setTrainingHours(d.trainingHours ?? "");
    setLinkedin(d.linkedin ?? "");
    setMotivation(d.motivation ?? "");
    setHowHeard(d.howHeard ?? "");
    if (Array.isArray(d.educationEntries))  setEducationEntries(d.educationEntries);
    if (Array.isArray(d.experienceEntries)) setExperienceEntries(d.experienceEntries);
    setPendingDraft(null);
    toast.success(t("draftRestored"));
  }

  function discardDraft() {
    try { localStorage.removeItem(draftKey(slug)); } catch { /* non-critical */ }
    setPendingDraft(null);
  }

  // Autosave the whole form (minus password) on every change, once the
  // draft-restore pass above has had a chance to run first — and never while
  // a found draft is still awaiting the visitor's resume/discard decision,
  // or the still-blank form would overwrite it before they get to choose.
  useEffect(() => {
    if (!draftChecked || pendingDraft) return;
    const draft: ApplyDraft = {
      step, savedAt: Date.now(), firstName, lastName, email, phone, dob, gender, country,
      careerStatus, jobTitle, company, yearsExp, trainingHours, linkedin,
      motivation, howHeard, educationEntries, experienceEntries,
    };
    try { localStorage.setItem(draftKey(slug), JSON.stringify(draft)); } catch { /* storage full/unavailable — non-critical */ }
  }, [
    draftChecked, pendingDraft, slug, step, firstName, lastName, email, phone, dob, gender, country,
    careerStatus, jobTitle, company, yearsExp, trainingHours, linkedin,
    motivation, howHeard, educationEntries, experienceEntries,
  ]);

  const currency = useCurrencyStore((s) => s.currency);
  const initCurrencies = useCurrencyStore((s) => s.init);
  useEffect(() => { initCurrencies(); }, [initCurrencies]);

  const { data: certData, isLoading: certLoading } = useSWR(
    slug ? `/courses/${slug}?currency=${currency}` : null,
    (url) => api.get<any>(url),
  );

  const { data: appsData } = useSWR(
    accessToken ? ["/applications/my", accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
  );

  const { data: enrollmentsData } = useSWR(
    accessToken ? ["/enrollments/my", accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
  );

  const { data: profileData } = useSWR(
    accessToken ? ["/users/me/profile", accessToken] : null,
    ([url, token]) => api.get<any>(url, token),
  );

  const enrollmentIdForAttempts: string | null = (() => {
    const enrollments: any[] = Array.isArray(enrollmentsData?.data) ? enrollmentsData.data
      : Array.isArray(enrollmentsData) ? enrollmentsData : [];
    const certObj = certData?.data ?? certData;
    if (!certObj) return null;
    const e = enrollments.find((e: any) => e.certification_id === certObj.id || e.certification?.id === certObj.id);
    return e?.status === "active" ? (e?.id ?? null) : null;
  })();

  const { data: attemptsRaw, isLoading: attemptsLoading } = useSWR(
    accessToken && enrollmentIdForAttempts
      ? [`/exams/enrollments/${enrollmentIdForAttempts}/attempts`, accessToken]
      : null,
    ([url, token]) => api.get<any>(url, token),
  );

  const cert: Cert | null = certData?.data ?? certData ?? null;
  const myApps: any[] = Array.isArray(appsData?.data) ? appsData.data
    : Array.isArray(appsData) ? appsData : [];
  const myEnrollments: any[] = Array.isArray(enrollmentsData?.data) ? enrollmentsData.data
    : Array.isArray(enrollmentsData) ? enrollmentsData : [];

  const certEnrollment = cert
    ? myEnrollments.find((e) => e.certification_id === cert.id || e.certification?.id === cert.id)
    : null;

  const allAttempts: any[] = Array.isArray(attemptsRaw?.data) ? attemptsRaw.data
    : Array.isArray(attemptsRaw) ? attemptsRaw : [];
  const latestAttempt = allAttempts.length > 0 ? allAttempts[allAttempts.length - 1] : null;
  const hadFailedExam = latestAttempt?.status === "failed" && latestAttempt?.passed === false;

  const existingApp = cert
    ? myApps.find((a) =>
        a.certification_id === cert.id &&
        ["pending_payment", "payment_submitted", "pending_review"].includes(a.status)
      )
    : null;

  const isReturningStudent = false;

  // Pre-populate from stored profile when data arrives — skipped entirely
  // once a local draft was restored above, since that draft already
  // reflects whatever profile data was relevant last time plus any edits
  // made since, and this would otherwise clobber those edits.
  useEffect(() => {
    if (hadDraftRef.current) return;
    const p = profileData?.data?.profile ?? profileData?.profile;
    if (!p) return;
    if (p.phone)           setPhone(p.phone);
    if (p.date_of_birth)   setDob(p.date_of_birth.slice(0, 10));
    if (p.gender)          setGender(p.gender);
    if (p.country)         setCountry(p.country);
    if (p.career_status)   setCareerStatus(p.career_status);
    if (p.job_title)       setJobTitle(p.job_title);
    if (p.company)         setCompany(p.company);
    if (p.years_experience != null) setYearsExp(String(p.years_experience));
    if (p.linkedin_url)    setLinkedin(p.linkedin_url);

    // Education: prefer stored array, fall back to flat fields
    const rawEdu = p.education_entries;
    if (Array.isArray(rawEdu) && rawEdu.length > 0) {
      setEducationEntries(rawEdu);
    } else if (p.university) {
      setEducationEntries([{
        id: uid(),
        institution:    p.university     ?? "",
        degree:         p.degree_program ?? "",
        field_of_study: "",
        start_year:     "",
        end_year:       p.graduation_year ? String(p.graduation_year) : "",
        is_current:     false,
      }]);
    }

    // Experience: prefer stored array, fall back to flat fields
    const rawExp = p.experience_entries;
    if (Array.isArray(rawExp) && rawExp.length > 0) {
      setExperienceEntries(rawExp);
    } else if (p.job_title || p.company) {
      setExperienceEntries([{
        id: uid(),
        title:       p.job_title ?? "",
        company:     p.company   ?? "",
        location:    "",
        start_date:  "",
        end_date:    "",
        is_current:  true,
        description: "",
      }]);
    }
  }, [profileData]);

  const isLoggedIn  = !!accessToken && _hasHydrated;
  const displayName = user ? `${user.profile?.first_name ?? ""} ${user.profile?.last_name ?? ""}`.trim() : "";

  const eligibilityFailures = cert ? getEligibilityFailures(cert, yearsExp, trainingHours, t) : [];
  const hasRequirements = cert && (cert.min_years_experience != null || cert.min_training_hours != null);
  const isEligible = eligibilityFailures.length === 0;

  async function handleSubmit() {
    setSubmitting(true);
    try {
      if (isReturningStudent) {
        addItem({
          id:           cert!.id,
          type:         "certification",
          slug:         cert!.slug,
          title:        cert!.title,
          price:        Number(cert!.price),
          cert_acronym: cert!.acronym,
        });
        toast.success(t("addedToCart"));
        router.push("/cart");
        return;
      }

      let token = accessToken;

      if (!token) {
        try {
          await api.post("/auth/register", {
            email, password, first_name: firstName, last_name: lastName,
            // Falls back to the referral cookie set on first landing (e.g. from
            // a product link on the marketing site) since this form has no
            // ref param of its own — see RegisterForm.tsx for the same pattern.
            referral_code: getRefCookie() || undefined,
          });
        } catch (err: any) {
          if (err instanceof ApiError && err.status === 409) {
            toast.error(t("accountExistsError"));
            setSubmitting(false);
            return;
          }
          throw err;
        }
        const loginData = await api.post<any>("/auth/login", { email, password });
        token = loginData.data?.access_token ?? loginData.access_token;
        const refreshToken = loginData.data?.refresh_token ?? loginData.refresh_token;
        const userObj      = loginData.data?.user ?? loginData.user;
        useAuthStore.setState({ accessToken: token, refreshToken, user: userObj, _hasHydrated: true });
      }

      // Upload the resume before the application exists, so a failed upload
      // stops here and the student can fix it, instead of leaving a submitted
      // application with a missing file.
      let uploadedResume: { file_url: string; s3_key: string; file_name: string; mime_type?: string; file_size?: number } | null = null;
      if (resumeFile) {
        try {
          const formData = new FormData();
          formData.append("file", resumeFile);
          const res = await fetch(`${API_BASE}/uploads/document?purpose=application_resume`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: formData,
          });
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.message ?? `${res.status}`);
          }
          const json = await res.json();
          const d = json.data ?? json;
          uploadedResume = {
            file_url:  d.file_url,
            s3_key:    d.s3_key,
            file_name: d.file_name ?? resumeFile.name,
            mime_type: d.mime_type ?? (resumeFile.type || undefined),
            file_size: d.file_size ?? resumeFile.size,
          };
        } catch (uploadErr: any) {
          toast.error(t("resumeUploadFailed", { error: uploadErr?.message ?? "unknown error" }));
          setSubmitting(false);
          return;
        }
      }

      // Derive flat fields from first entries for profile backwards compat
      const firstEdu = educationEntries[0];
      const firstExp = experienceEntries[0];

      const created = await api.post<any>("/applications", {
        certification_slug: cert!.slug,
        phone:              phone        || undefined,
        date_of_birth:      dob          || undefined,
        gender:             gender       || undefined,
        country:            country      || undefined,
        career_status:      careerStatus || undefined,
        job_title:          firstExp?.title   || jobTitle  || undefined,
        company:            firstExp?.company || company   || undefined,
        years_experience:   yearsExp ? parseInt(yearsExp) : undefined,
        training_hours:     trainingHours ? parseInt(trainingHours) : undefined,
        linkedin_url:       linkedin     || undefined,
        university:         firstEdu?.institution || undefined,
        degree_program:     firstEdu?.degree      || undefined,
        graduation_year:    firstEdu?.end_year ? parseInt(firstEdu.end_year) : undefined,
        education_entries:  educationEntries.length > 0 ? educationEntries : undefined,
        experience_entries: experienceEntries.length > 0 ? experienceEntries : undefined,
        motivation:         motivation   || undefined,
        how_heard:          howHeard     || undefined,
      }, token!);

      if (uploadedResume) {
        const applicationId = created?.data?.id ?? created?.id;
        try {
          if (!applicationId) throw new Error("missing application id");
          await api.post(`/applications/${applicationId}/documents`, { ...uploadedResume, kind: "resume" }, token!);
        } catch {
          toast.error(t("resumeAttachFailed"));
        }
      }

      try { localStorage.removeItem(draftKey(slug)); } catch { /* non-critical */ }
      setSubmitted(true);
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error(t("duplicateApplicationError"));
      } else if (err instanceof ApiError && err.status === 400 && err.message?.includes("not eligible")) {
        toast.error(err.message);
      } else {
        toast.error(err.message ?? t("submitFailedError"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  // ── Guards ─────────────────────────────────────────────────────────────────

  if (!_hasHydrated || certLoading || (enrollmentIdForAttempts && attemptsLoading)) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 size={28} className="animate-spin text-slate-300" />
      </div>
    );
  }

  if (!cert) {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <AlertCircle size={40} className="text-red-300 mx-auto mb-4" />
        <h2 className="text-lg font-display font-bold text-navy-900 mb-2">{t("certNotFoundHeading")}</h2>
        <p className="text-slate-500 text-sm mb-6">{t("certNotFoundBody")}</p>
        <a href={process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"} className="btn-primary !py-2.5 !px-6 !text-sm inline-flex">
          {t("browseCertifications")}
        </a>
      </div>
    );
  }

  if (cert.status !== "active") {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <AlertCircle size={40} className="text-amber-300 mx-auto mb-4" />
        <h2 className="text-lg font-display font-bold text-navy-900 mb-2">{t("notAvailableHeading")}</h2>
        <p className="text-slate-500 text-sm mb-6">
          {t.rich("notAvailableBody", { acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
        </p>
        <a href={process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"} className="btn-primary !py-2.5 !px-6 !text-sm inline-flex">
          {t("browseCertifications")}
        </a>
      </div>
    );
  }

  // ── Success ────────────────────────────────────────────────────────────────

  if (submitted) {
    function handleProceedToPayment() {
      addItem({
        id:           cert!.id,
        type:         "certification",
        slug:         cert!.slug,
        title:        cert!.title,
        price:        Number(cert!.price),
        cert_acronym: cert!.acronym,
      });
      router.push("/cart");
    }

    return (
      <div className="max-w-lg mx-auto py-10 text-center">
        <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-5">
          <CheckCircle2 size={32} className="text-emerald-600" />
        </div>
        <div className="w-14 h-14 rounded-2xl bg-navy-50 flex items-center justify-center mx-auto mb-3">
          <CertIcon iconKey={cert.badge_icon} size={26} className="text-navy-700" />
        </div>
        <h1 className="text-2xl font-display font-black text-navy-900 mb-2">{t("applicationReceivedHeading")}</h1>
        <p className="text-slate-500 text-sm leading-relaxed mb-8">
          {t.rich("applicationReceivedBody", { title: cert.title, acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
        </p>

        <button
          onClick={handleProceedToPayment}
          className="btn-primary !py-3.5 !px-10 !text-sm inline-flex items-center gap-2 mb-4 w-full justify-center"
        >
          <ShoppingCart size={16} />
          {t("proceedToPayment", { price: Number(cert.price).toLocaleString() })}
        </button>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-left space-y-3 mb-6 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4">{t("whatHappensNext")}</p>
          {[
            t("nextStep1"),
            t("nextStep2"),
            t("nextStep3"),
            t("nextStep4"),
          ].map((s, i) => (
            <div key={i} className="flex items-start gap-3 text-sm text-slate-700">
              <div className="w-5 h-5 rounded-full bg-navy-100 text-navy-700 flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">{i + 1}</div>
              {s}
            </div>
          ))}
        </div>

        <Link href="/dashboard" className="text-sm text-slate-400 hover:text-slate-600 transition-colors">
          {t("payLater")}
        </Link>
      </div>
    );
  }

  // ── Certificate already earned ─────────────────────────────────────────────

  if (certEnrollment?.status === "completed") {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-4">
          <Award size={32} className="text-emerald-600" />
        </div>
        <h2 className="text-lg font-display font-bold text-navy-900 mb-2">{t("certificateEarnedHeading")}</h2>
        <p className="text-slate-500 text-sm mb-6">
          {t.rich("certificateEarnedBody", { acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
        </p>
        <Link href="/certificates" className="btn-primary !py-2.5 !px-6 !text-sm inline-flex">
          {t("viewCertificates")}
        </Link>
      </div>
    );
  }

  // ── Currently enrolled (active) ────────────────────────────────────────────

  if (certEnrollment?.status === "active" && !hadFailedExam) {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <AlertCircle size={40} className="text-teal-400 mx-auto mb-4" />
        <h2 className="text-lg font-display font-bold text-navy-900 mb-2">{t("alreadyEnrolledHeading")}</h2>
        <p className="text-slate-500 text-sm mb-6">
          {t.rich("alreadyEnrolledBody", { acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
        </p>
        <Link href={`/certificates/${cert.id}`} className="btn-primary !py-2.5 !px-6 !text-sm inline-flex">
          {t("goToProgram")}
        </Link>
      </div>
    );
  }

  // ── Application in progress ────────────────────────────────────────────────

  if (existingApp) {
    const isPendingPayment = existingApp.status === "pending_payment";

    function handleProceedToPaymentFromGuard() {
      addItem({
        id:           cert!.id,
        type:         "certification",
        slug:         cert!.slug,
        title:        cert!.title,
        price:        Number(cert!.price),
        cert_acronym: cert!.acronym,
      });
      router.push("/cart");
    }

    if (isPendingPayment) {
      return (
        <div className="max-w-lg mx-auto py-10 text-center">
          <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 size={32} className="text-emerald-600" />
          </div>
          <div className="w-14 h-14 rounded-2xl bg-navy-50 flex items-center justify-center mx-auto mb-3">
          <CertIcon iconKey={cert.badge_icon} size={26} className="text-navy-700" />
        </div>
          <h1 className="text-2xl font-display font-black text-navy-900 mb-2">{t("applicationPendingPaymentHeading")}</h1>
          <p className="text-slate-500 text-sm leading-relaxed mb-8">
            {t.rich("applicationPendingPaymentBody", { title: cert.title, acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
          </p>
          <button
            onClick={handleProceedToPaymentFromGuard}
            className="btn-primary !py-3.5 !px-10 !text-sm inline-flex items-center gap-2 mb-4 w-full justify-center"
          >
            <ShoppingCart size={16} />
            {t("proceedToPayment", { price: Number(cert.price).toLocaleString() })}
          </button>
          <Link href={`/certificates/${cert.id}`} className="text-sm text-slate-400 hover:text-slate-600 transition-colors block">
            {t("trackApplication")}
          </Link>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <AlertCircle size={40} className="text-amber-400 mx-auto mb-4" />
        <h2 className="text-lg font-display font-bold text-navy-900 mb-2">{t("applicationInProgressHeading")}</h2>
        <p className="text-slate-500 text-sm mb-1">
          {t.rich("applicationInProgressBody", { acronym: cert.acronym, b: (chunks) => <strong>{chunks}</strong> })}
        </p>
        <p className="text-xs text-slate-400 mb-6">
          {t("statusLabel")} <span className="font-semibold text-slate-600">
            {existingApp.status === "payment_submitted" ? t("statusPaymentProcessing") : t("statusUnderReview")}
          </span>
        </p>
        <Link href={`/certificates/${cert.id}`} className="btn-primary !py-2.5 !px-6 !text-sm inline-flex">
          {t("trackApplication")}
        </Link>
      </div>
    );
  }

  function stepErrors(): Record<string, string> {
    const e: Record<string, string> = {};
    if (step === 1) {
      if (!isLoggedIn) {
        if (!firstName.trim()) e.firstName = t("fieldRequired");
        if (!lastName.trim()) e.lastName = t("fieldRequired");
        if (!email.trim()) e.email = t("fieldRequired");
        else if (!EMAIL_RULE.test(email.trim())) e.email = t("emailInvalid");
        if (!PASSWORD_RULE.test(password)) e.password = t("passwordRuleError");
      }
      if (!country.trim()) e.country = t("fieldRequired");
    }
    if (step === 2 && !careerStatus.trim()) e.careerStatus = t("fieldRequired");
    // Step 3 shortfalls don't block submission — flagged for manual review instead.
    return e;
  }

  function canProceed() {
    return Object.keys(stepErrors()).length === 0;
  }

  const errors = showErrors ? stepErrors() : {};

  function handleContinue() {
    if (!canProceed()) {
      setShowErrors(true);
      // Move focus to the first field that needs attention.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>("[aria-invalid='true']");
        first?.focus();
      });
      return;
    }
    setShowErrors(false);
    setStep((s) => s + 1);
  }

  // ── Form ───────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-2xl mx-auto">

      {pendingDraft && (
        <div className="mb-6 p-5 rounded-2xl border border-amber-200 bg-amber-50 flex items-start gap-3">
          <AlertTriangle size={20} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-amber-900 text-sm">
              {pendingDraft.firstName ? t("draftFoundNamed", { name: pendingDraft.firstName }) : t("draftFound")}
            </p>
            <p className="text-amber-800 text-sm mt-1">{t("draftFoundBody")}</p>
            <div className="flex gap-3 mt-3">
              <button onClick={resumeDraft} className="btn-primary !py-2 !px-4 !text-xs">
                {t("draftResume")}
              </button>
              <button onClick={discardDraft} className="btn-outline !py-2 !px-4 !text-xs">
                {t("draftStartFresh")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cert header */}
      <div className="flex items-center gap-4 mb-8 p-5 bg-navy-900 rounded-2xl">
        <div className="w-14 h-14 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0">
          <CertIcon iconKey={cert.badge_icon} size={26} className="text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white/60 text-xs font-semibold uppercase tracking-widest mb-0.5">{t("applyingFor")}</p>
          <h1 className="text-white font-display font-black text-lg leading-snug">{cert.title}</h1>
          <p className="text-white/60 text-sm">{cert.acronym} · {cert.resolved_price?.symbol ?? "$"}{(cert.resolved_price?.price ?? Number(cert.price)).toLocaleString()}</p>
        </div>
        <Award size={28} className="text-white/20 flex-shrink-0" />
      </div>

      {/* Step bar */}
      <div className="flex items-center mb-8">
        {STEPS.map((s, i) => {
          const Icon    = STEP_ICONS[s.id];
          const done    = step > s.id;
          const current = step === s.id;
          return (
            <div key={s.id} className="flex items-center flex-1">
              <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  done ? "bg-emerald-500" : current ? "bg-navy-900" : "bg-slate-100"
                }`}>
                  {done
                    ? <CheckCircle2 size={16} className="text-white" />
                    : <Icon size={15} className={current ? "text-white" : "text-slate-400"} />
                  }
                </div>
                <span className={`text-[10px] font-semibold whitespace-nowrap ${
                  current ? "text-navy-900" : done ? "text-emerald-600" : "text-slate-400"
                }`}>{t(STEP_LABEL_KEYS[s.id] as any)}</span>
              </div>
              {i < STEPS.length - 1 && (
                <div className={`flex-1 h-0.5 mb-4 mx-2 ${step > s.id ? "bg-emerald-300" : "bg-slate-100"}`} />
              )}
            </div>
          );
        })}
      </div>

      {/* Step card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">

        {/* ── Step 1: Personal ──────────────────────────────────────────── */}
        {step === 1 && (
          <>
            <div>
              <h2 className="text-lg font-display font-bold text-navy-900 mb-0.5">{t("personalInfoHeading")}</h2>
              <p className="text-slate-400 text-xs">
                {isLoggedIn ? t("personalInfoPrefilled") : t("personalInfoCreateAccount")}
              </p>
            </div>

            {isLoggedIn ? (
              <div className="grid grid-cols-2 gap-4">
                <Field label={t("fullNameLabel")}>
                  <input className="input-base bg-slate-50 cursor-not-allowed" value={displayName || "—"} readOnly />
                </Field>
                <Field label={t("emailLabel")}>
                  <input className="input-base bg-slate-50 cursor-not-allowed" value={user?.email ?? ""} readOnly />
                </Field>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <Field label={t("firstNameLabel")} required error={errors.firstName}>
                    <input className="input-base" autoComplete="given-name" placeholder={t("firstNamePlaceholder")} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  </Field>
                  <Field label={t("lastNameLabel")} required error={errors.lastName}>
                    <input className="input-base" autoComplete="family-name" placeholder={t("lastNamePlaceholder")} value={lastName} onChange={(e) => setLastName(e.target.value)} />
                  </Field>
                </div>
                <Field label={t("emailLabel")} required error={errors.email}>
                  <input className="input-base" type="email" autoComplete="email" placeholder={t("emailPlaceholder")} value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <Field id="apply-password" label={t("passwordLabel")} required hint={t("passwordHint")} error={errors.password ?? (password.length >= 8 && !PASSWORD_RULE.test(password) ? t("passwordRuleError") : null)}>
                  <div className="relative">
                    <input
                      id="apply-password"
                      autoComplete="new-password"
                      aria-describedby="apply-password-hint"
                      aria-invalid={errors.password || (password.length >= 8 && !PASSWORD_RULE.test(password)) ? true : undefined}
                      aria-required
                      className="input-base pr-10"
                      type={showPw ? "text" : "password"}
                      placeholder={t("passwordPlaceholder")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={showPw ? t("hidePassword") : t("showPassword")}
                      aria-pressed={showPw}
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </Field>
                <p className="text-[11px] text-slate-400">
                  {t("haveAccount")}{" "}
                  <Link href={`/login?redirect=/apply/${slug}`} className="text-navy-700 font-semibold hover:underline">
                    {t("logInInstead")}
                  </Link>
                </p>
              </>
            )}

            <div className="grid grid-cols-2 gap-4">
              <Field label={t("phoneLabel")} optionalLabel={t("optional")}>
                <input className="input-base" type="tel" autoComplete="tel" placeholder={t("phonePlaceholder")} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
              <Field label={t("dobLabel")} optionalLabel={t("optional")}>
                <input className="input-base" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t("genderLabel")} optionalLabel={t("optional")}>
                <select className="input-base" value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="">{t("genderPreferNot")}</option>
                  <option value="male">{t("genderMale")}</option>
                  <option value="female">{t("genderFemale")}</option>
                  <option value="non_binary">{t("genderNonBinary")}</option>
                  <option value="other">{t("genderOther")}</option>
                </select>
              </Field>
              <Field label={t("countryLabel")} required error={errors.country}>
                <select className="input-base" autoComplete="country-name" value={country} onChange={(e) => setCountry(e.target.value)}>
                  <option value="">{t("selectCountry")}</option>
                  {/* Keep a value saved from the old short list (e.g. "UAE") selectable. */}
                  {country && !COUNTRIES.includes(country) && <option value={country}>{country}</option>}
                  {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            </div>
          </>
        )}

        {/* ── Step 2: Professional ──────────────────────────────────────── */}
        {step === 2 && (
          <>
            <div>
              <h2 className="text-lg font-display font-bold text-navy-900 mb-0.5">{t("professionalHeading")}</h2>
              <p className="text-slate-400 text-xs">{t("professionalSubheading")}</p>
            </div>
            <Field label={t("careerStatusLabel")} required error={errors.careerStatus}>
              <select className="input-base" value={careerStatus} onChange={(e) => setCareerStatus(e.target.value)}>
                <option value="">{t("selectStatus")}</option>
                <option value="professional">{t("careerStatusProfessional")}</option>
                <option value="student">{t("careerStatusStudent")}</option>
                <option value="other">{t("careerStatusOther")}</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-4 items-end">
              <Field
                label={t("yearsExperienceLabel")}
                hint={cert.min_years_experience != null ? t("yearsExperienceMinHint", { count: cert.min_years_experience, years: cert.min_years_experience !== 1 ? t("yearOther") : t("yearOne") }) : t("yearsExperienceHint")}
              >
                <input
                  className={`input-base ${cert.min_years_experience != null && yearsExp && parseInt(yearsExp) < cert.min_years_experience ? "border-red-300 focus:border-red-400" : ""}`}
                  type="number" min="0" max="50" placeholder={t("yearsExperiencePlaceholder")}
                  value={yearsExp} onChange={(e) => setYearsExp(e.target.value)}
                />
              </Field>
              <Field
                label={t("trainingHoursLabel")}
                hint={cert.min_training_hours != null ? t("trainingHoursMinHint", { count: cert.min_training_hours }) : t("trainingHoursHint")}
              >
                <input
                  className={`input-base ${cert.min_training_hours != null && trainingHours && parseInt(trainingHours) < cert.min_training_hours ? "border-red-300 focus:border-red-400" : ""}`}
                  type="number" min="0" placeholder={t("trainingHoursPlaceholder")}
                  value={trainingHours} onChange={(e) => setTrainingHours(e.target.value)}
                />
              </Field>
            </div>
            <details className="group rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 -mt-2">
              <summary className="cursor-pointer select-none font-semibold text-navy-700 list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5">
                <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
                {t("whatCountsToggle")}
              </summary>
              <div className="mt-3 space-y-3 pb-1">
                <div>
                  <p className="font-semibold text-slate-700 mb-0.5">{t("whatCountsYearsTitle")}</p>
                  <p className="leading-relaxed">{t("whatCountsYearsBody")}</p>
                  <p className="text-slate-400 mt-1">{t("whatCountsYearsExample")}</p>
                </div>
                <div>
                  <p className="font-semibold text-slate-700 mb-0.5">{t("whatCountsHoursTitle")}</p>
                  <p className="leading-relaxed">{t("whatCountsHoursBody")}</p>
                  <p className="text-slate-400 mt-1">{t("whatCountsHoursExample")}</p>
                </div>
              </div>
            </details>
            <Field label={t("linkedinLabel")}>
              <input className="input-base" placeholder={t("linkedinPlaceholder")} value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
            </Field>
            <Field label={t("resumeLabel")} hint={t("resumeHint")}>
              <input
                ref={resumeInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  if (!file) return;
                  if (!isAllowedResume(file)) { toast.error(t("resumeWrongType")); return; }
                  if (file.size > RESUME_MAX_BYTES) { toast.error(t("resumeTooLarge")); return; }
                  setResumeFile(file);
                }}
              />
              {resumeFile ? (
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                  <FileText size={15} className="text-slate-400 flex-shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-sm text-navy-900">{resumeFile.name}</span>
                  <button type="button" onClick={() => resumeInputRef.current?.click()} className="text-xs font-semibold text-navy-700 hover:underline">
                    {t("resumeReplace")}
                  </button>
                  <button type="button" onClick={() => setResumeFile(null)} aria-label={t("resumeRemove")} title={t("resumeRemove")} className="p-1 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50">
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => resumeInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 px-3 py-3 text-sm font-semibold text-slate-500 hover:border-navy-300 hover:text-navy-700 transition-colors"
                >
                  <Paperclip size={15} /> {t("resumeChoose")}
                </button>
              )}
            </Field>

            {/* Career Experience entries */}
            <div className="pt-1">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">{t("careerExperienceHeading")}</p>

              {experienceEntries.length === 0 && (
                <div className="text-center py-5 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl mb-3">
                  {t("noExperienceEntries")}
                </div>
              )}

              <div className="space-y-3">
                {experienceEntries.map((entry) => (
                  <AppExperienceCard
                    key={entry.id}
                    entry={entry}
                    onChange={(f, v) => setExperienceEntries(prev => prev.map(e => e.id === entry.id ? { ...e, [f]: v } : e))}
                    onRemove={() => setExperienceEntries(prev => prev.filter(e => e.id !== entry.id))}
                  />
                ))}
              </div>

              <button
                onClick={() => setExperienceEntries(prev => [...prev, {
                  id: uid(), title: "", company: "", location: "",
                  start_date: "", end_date: "", is_current: false, description: "",
                }])}
                className="flex items-center gap-2 text-sm font-semibold text-navy-700 hover:text-navy-900 border border-dashed border-navy-300 hover:border-navy-500 rounded-xl px-4 py-3 w-full justify-center transition-colors mt-3"
              >
                <Plus size={15} /> {t("addExperience")}
              </button>
            </div>
          </>
        )}

        {/* ── Step 3: Education ─────────────────────────────────────────── */}
        {step === 3 && (
          <>
            <div>
              <h2 className="text-lg font-display font-bold text-navy-900 mb-0.5">{t("educationHeading")}</h2>
              <p className="text-slate-400 text-xs">{t("educationSubheading")}</p>
            </div>

            {educationEntries.length === 0 && (
              <div className="text-center py-6 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl">
                {t("noEducationEntries")}
              </div>
            )}

            <div className="space-y-3">
              {educationEntries.map((entry) => (
                <AppEducationCard
                  key={entry.id}
                  entry={entry}
                  onChange={(f, v) => setEducationEntries(prev => prev.map(e => e.id === entry.id ? { ...e, [f]: v } : e))}
                  onRemove={() => setEducationEntries(prev => prev.filter(e => e.id !== entry.id))}
                />
              ))}
            </div>

            <button
              onClick={() => setEducationEntries(prev => [...prev, {
                id: uid(), institution: "", degree: "", field_of_study: "",
                start_year: "", end_year: "", is_current: false,
              }])}
              className="flex items-center gap-2 text-sm font-semibold text-navy-700 hover:text-navy-900 border border-dashed border-navy-300 hover:border-navy-500 rounded-xl px-4 py-3 w-full justify-center transition-colors"
            >
              <Plus size={15} /> {t("addEducationEntry")}
            </button>

            <Field label={t("motivationLabel", { acronym: cert.acronym })} hint={t("motivationHint")}>
              <textarea
                className="input-base h-28 resize-none"
                placeholder={t("motivationPlaceholder", { acronym: cert.acronym })}
                value={motivation}
                onChange={(e) => setMotivation(e.target.value)}
              />
            </Field>
            <Field label={t("howHeardLabel")}>
              <select className="input-base" value={howHeard} onChange={(e) => setHowHeard(e.target.value)}>
                <option value="">{t("selectOption")}</option>
                {HOW_HEARD_OPTIONS.map((o, i) => <option key={o} value={o}>{t(HOW_HEARD_KEYS[i] as any)}</option>)}
              </select>
            </Field>

            {/* Eligibility result */}
            {hasRequirements && (
              <div className={`rounded-xl border p-4 ${isEligible ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
                {isEligible ? (
                  <div className="flex items-start gap-3">
                    <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-emerald-800">{t("eligibleHeading")}</p>
                      <p className="text-xs text-emerald-700 mt-0.5">{t("eligibleBody")}</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-amber-800">{t("ineligibleHeading")}</p>
                      <p className="text-xs text-amber-700 mt-1 leading-relaxed">
                        {t("ineligibleBody", { failures: eligibilityFailures.join(` ${locale === "ar" ? "و" : locale === "fr" ? "et" : "and"} `) })}
                      </p>
                      <p className="text-xs text-amber-600 mt-2">
                        {t("ineligibleFooterPrefix")}{" "}
                        <a href={process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"} className="underline font-semibold">
                          {t("ineligibleFooterLink")}
                        </a>{" "}
                        {t("ineligibleFooterSuffix")}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Required supporting documents — informational, prepares them before submission */}
            {cert.required_documents != null && cert.required_documents.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start gap-3">
                  <FileText size={16} className="text-slate-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-700">{t("requiredDocsHeading")}</p>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      {t("requiredDocsBody", { documents: cert.required_documents.join(", ") })}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Step 4: Review ────────────────────────────────────────────── */}
        {step === 4 && (
          <>
            <div>
              <h2 className="text-lg font-display font-bold text-navy-900 mb-0.5">{t("reviewHeading")}</h2>
              <p className="text-slate-400 text-xs">{t("reviewSubheading")}</p>
            </div>
            <div className="space-y-4">
              <ReviewSection title={t("reviewPersonalInfo")}>
                <ReviewRow label={t("reviewFullName")} value={isLoggedIn ? (displayName || "—") : `${firstName} ${lastName}`.trim()} />
                <ReviewRow label={t("reviewEmail")}     value={isLoggedIn ? (user?.email ?? "") : email} />
                <ReviewRow label={t("reviewPhone")}     value={phone} />
                <ReviewRow label={t("reviewCountry")}   value={country} />
                <ReviewRow label={t("reviewGender")}    value={gender || t("notSpecified")} />
              </ReviewSection>

              <ReviewSection title={t("reviewProfessionalBackground")}>
                <ReviewRow label={t("reviewCareerStatus")} value={
                  careerStatus === "professional" ? t("careerStatusProfessional")
                  : careerStatus === "student" ? t("careerStatusStudent")
                  : careerStatus || "—"
                } />
                <ReviewRow label={t("reviewExperience")}     value={yearsExp ? t("reviewExperienceValue", { count: yearsExp }) : ""} />
                <ReviewRow label={t("reviewTrainingHours")} value={trainingHours ? t("reviewTrainingHoursValue", { count: trainingHours }) : ""} />
                <ReviewRow label={t("reviewLinkedin")}       value={linkedin} />
                <ReviewRow label={t("reviewResume")}         value={resumeFile?.name ?? ""} />
                {experienceEntries.length > 0 && (
                  <div className="pt-1 space-y-1">
                    {experienceEntries.map((e) => (
                      <div key={e.id} className="flex items-start gap-3 text-sm">
                        <span className="text-slate-400 w-28 flex-shrink-0">{t("reviewExperience")}</span>
                        <span className="text-slate-800 font-medium">
                          {[e.title, e.company].filter(Boolean).join(" · ")}
                          {(e.start_date || e.is_current) ? ` (${e.start_date || ""}${e.is_current ? ` – ${t("presentDate")}` : e.end_date ? ` – ${e.end_date}` : ""})` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </ReviewSection>

              <ReviewSection title={t("reviewEducation")}>
                {educationEntries.length === 0 ? (
                  <p className="text-sm text-slate-400 italic">{t("noEducationEntriesAdded")}</p>
                ) : (
                  <div className="space-y-1">
                    {educationEntries.map((e) => (
                      <div key={e.id} className="flex items-start gap-3 text-sm">
                        <span className="text-slate-400 w-28 flex-shrink-0">{t("reviewDegree")}</span>
                        <span className="text-slate-800 font-medium">
                          {[e.institution, e.degree, e.field_of_study].filter(Boolean).join(" · ")}
                          {e.end_year ? ` (${e.end_year})` : e.is_current ? ` (${t("inProgress")})` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </ReviewSection>

              {motivation && (
                <ReviewSection title={t("reviewMotivation")}>
                  <p className="text-sm text-slate-700 leading-relaxed">{motivation}</p>
                </ReviewSection>
              )}
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-800 leading-relaxed">
              {t("confirmSubmitNotice")}
            </div>
          </>
        )}
      </div>

      {/* Nav buttons */}
      <div className="flex items-center justify-between mt-6">
        {step > 1 ? (
          <button onClick={() => setStep((s) => s - 1)} className="btn-outline !py-2.5 !px-5 !text-sm">
            {t("back")}
          </button>
        ) : (
          <a href={process.env.NEXT_PUBLIC_MARKETING_URL || "https://paii.ca"} className="btn-outline !py-2.5 !px-5 !text-sm">
            {t("cancel")}
          </a>
        )}

        {step < 4 ? (
          <button
            onClick={handleContinue}
            className="btn-primary !py-2.5 !px-6 !text-sm"
          >
            {t("continue")} <ChevronRight size={16} />
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="btn-primary !py-2.5 !px-6 !text-sm disabled:opacity-60"
          >
            {submitting
              ? <><Loader2 size={15} className="animate-spin" /> {t("submitting")}</>
              : <><CheckCircle2 size={15} /> {t("submitApplication")}</>
            }
          </button>
        )}
      </div>
    </div>
  );
}

function ReviewSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200">
        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{title}</span>
      </div>
      <div className="px-4 py-3 space-y-2">{children}</div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-3 text-sm">
      <span className="text-slate-400 w-28 flex-shrink-0">{label}</span>
      <span className="text-slate-800 font-medium">{value}</span>
    </div>
  );
}

function AppEducationCard({ entry, onChange, onRemove }: {
  entry: EducationEntry;
  onChange: (f: keyof EducationEntry, v: any) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-slate-50 cursor-pointer" onClick={() => setOpen(v => !v)}>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy-900 truncate">{entry.institution || "New Education Entry"}</p>
          {entry.degree && <p className="text-xs text-slate-500">{entry.degree}{entry.field_of_study ? ` · ${entry.field_of_study}` : ""}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onRemove(); }} className="text-red-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
          {open ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
        </div>
      </div>
      {open && (
        <div className="p-4 space-y-4">
          <Field label="Institution / University">
            <input className="input-base" placeholder="e.g. University of Toronto" value={entry.institution} onChange={(e) => onChange("institution", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Degree">
              <select className="input-base" value={entry.degree} onChange={(e) => onChange("degree", e.target.value)}>
                <option value="">Select…</option>
                {["High School Diploma","Associate's Degree","Bachelor's Degree","Master's Degree","MBA","Ph.D.","Professional Certificate","Other"].map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Field of Study">
              <input className="input-base" placeholder="e.g. Computer Science" value={entry.field_of_study} onChange={(e) => onChange("field_of_study", e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-4 items-end">
            <Field label="Start Year">
              <input className="input-base" type="number" min="1950" max="2030" placeholder="2018" value={entry.start_year} onChange={(e) => onChange("start_year", e.target.value)} />
            </Field>
            <Field label="End Year">
              <input className="input-base" type="number" min="1950" max="2030" placeholder="2022" value={entry.end_year} disabled={entry.is_current} onChange={(e) => onChange("end_year", e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600 pb-2 cursor-pointer">
              <input type="checkbox" checked={entry.is_current} onChange={(e) => { onChange("is_current", e.target.checked); if (e.target.checked) onChange("end_year", ""); }} className="rounded" />
              Currently enrolled
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function AppExperienceCard({ entry, onChange, onRemove }: {
  entry: ExperienceEntry;
  onChange: (f: keyof ExperienceEntry, v: any) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-slate-50 cursor-pointer" onClick={() => setOpen(v => !v)}>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy-900 truncate">{entry.title || "New Experience"}</p>
          {entry.company && <p className="text-xs text-slate-500">{entry.company}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={(e) => { e.stopPropagation(); onRemove(); }} className="text-red-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
          {open ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
        </div>
      </div>
      {open && (
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Job Title">
              <input className="input-base" placeholder="e.g. Product Manager" value={entry.title} onChange={(e) => onChange("title", e.target.value)} />
            </Field>
            <Field label="Company">
              <input className="input-base" placeholder="e.g. Accenture" value={entry.company} onChange={(e) => onChange("company", e.target.value)} />
            </Field>
          </div>
          <Field label="Location">
            <input className="input-base" placeholder="e.g. Toronto, ON" value={entry.location} onChange={(e) => onChange("location", e.target.value)} />
          </Field>
          <div className="grid grid-cols-3 gap-4 items-end">
            <Field label="Start Date">
              <input className="input-base" type="month" value={entry.start_date} onChange={(e) => onChange("start_date", e.target.value)} />
            </Field>
            <Field label="End Date">
              <input className="input-base" type="month" value={entry.end_date} disabled={entry.is_current} onChange={(e) => onChange("end_date", e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-600 pb-2 cursor-pointer">
              <input type="checkbox" checked={entry.is_current} onChange={(e) => { onChange("is_current", e.target.checked); if (e.target.checked) onChange("end_date", ""); }} className="rounded" />
              Current role
            </label>
          </div>
          <Field label="Description">
            <textarea className="input-base h-20 resize-none" placeholder="Describe your responsibilities…" value={entry.description} onChange={(e) => onChange("description", e.target.value)} />
          </Field>
        </div>
      )}
    </div>
  );
}
