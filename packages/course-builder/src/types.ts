// Shapes shared by every builder. Each site's own Lesson type is a superset
// or a subset of these optional fields, so its lesson objects pass straight
// through to the shared editors.

export type QuizQuestion = {
  id: string; lesson_id: string; question_text: string; question_type: string;
  options: string[]; correct_index: number; explanation?: string; points: number; sort_order: number;
};

export type RubricRow = { criterion: string; description?: string; points: number };

export type BuilderLesson = {
  id: string; module_id?: string; title: string; type: string; description?: string;
  assessment_kind?: string | null;
  content?: string; content_body?: string; video_url?: string; download_url?: string; allow_download?: boolean;
  external_url?: string; is_published: boolean; duration_minutes: number; order_index?: number;
  passing_score?: number; max_attempts?: number; time_limit_minutes?: number | null; max_score?: number; due_date?: string;
  allow_text_response?: boolean; text_word_limit?: number;
  blocks_json?: any[] | null;
  lab_cells_json?: any[] | null;
  available_from?: string | null;
  accept_submissions?: boolean;
  allow_late_submissions?: boolean;
  late_submission_deadline?: string | null;
  late_penalty_type?: "none" | "percentage" | "points" | null;
  late_penalty_value?: number | null;
  allow_file_upload?: boolean;
  max_files?: number;
  accepted_file_types?: string[];
  max_file_size_mb?: number;
  rubric_json?: RubricRow[] | null;
};

export type LessonResource = { id: string; title: string; url: string; file_name?: string; file_type?: string };

export const ACCEPTED_FILE_TYPE_OPTIONS = [
  { ext: ".pdf", label: "PDF" }, { ext: ".doc", label: "Word (.doc)" }, { ext: ".docx", label: "Word (.docx)" },
  { ext: ".ppt", label: "PowerPoint (.ppt)" }, { ext: ".pptx", label: "PowerPoint (.pptx)" },
  { ext: ".xls", label: "Excel (.xls)" }, { ext: ".xlsx", label: "Excel (.xlsx)" },
  { ext: ".jpg", label: "Image (.jpg)" }, { ext: ".png", label: "Image (.png)" },
  { ext: ".txt", label: "Text (.txt)" }, { ext: ".zip", label: "Zip Archive" },
];

// Where one lesson's data lives in the API. The admin course builder nests
// lessons under their course and module and saves with PATCH; the
// professors' course builder and both certification builders use flat
// lesson routes and save with PUT.
export type LessonPaths = {
  // Lesson itself; also the root for /blocks, /blocks/preview, /questions.
  lesson: string;
  // Root for /resources and /duplicate.
  lessonRoot: string;
  updateMethod: "patch" | "put";
};
