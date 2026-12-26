"use client";

import type { ComponentType } from "react";

// The builder code in this package is shared by the admin and professors
// sites. Each site has its own API client, auth store and rich text editor,
// so instead of importing those directly (they live behind each app's own
// "@/" path alias), the builder reaches them through this adapter. Each site
// calls configureCourseBuilder() once, from a module its builder pages
// import, before anything renders.

export type ApiClient = {
  get: <T = any>(endpoint: string, token?: string) => Promise<T>;
  post: <T = any>(endpoint: string, body: unknown, token?: string) => Promise<T>;
  put: <T = any>(endpoint: string, body: unknown, token?: string) => Promise<T>;
  patch: <T = any>(endpoint: string, body: unknown, token?: string) => Promise<T>;
  delete: <T = any>(endpoint: string, token?: string) => Promise<T>;
};

export type RichTextEditorProps = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  token?: string;
};

export type HtmlCodeEditorProps = {
  value: string;
  onChange: (value: string) => void;
  height: number;
};

export type CourseBuilderAdapter = {
  api: ApiClient;
  // Raw fetch uploads (multipart) don't go through the api client's
  // refresh-and-retry, so they call this on a 401. Resolves to the new
  // access token, or null when the session can't be refreshed.
  refreshAccessToken: () => Promise<string | null>;
  // The signed-in user's access token (a React hook, called during render).
  useAccessToken: () => string | null;
  RichTextEditor: ComponentType<RichTextEditorProps>;
  // Optional code editor for HTML fields (the admin site uses Monaco).
  // Without one, HTML fields fall back to a plain monospace textarea.
  HtmlCodeEditor?: ComponentType<HtmlCodeEditorProps>;
};

let adapter: CourseBuilderAdapter | null = null;

export function configureCourseBuilder(a: CourseBuilderAdapter) {
  adapter = a;
}

function need(): CourseBuilderAdapter {
  if (!adapter) throw new Error("configureCourseBuilder() must be called before the builder renders");
  return adapter;
}

export const api: ApiClient = {
  get: (endpoint, token) => need().api.get(endpoint, token),
  post: (endpoint, body, token) => need().api.post(endpoint, body, token),
  put: (endpoint, body, token) => need().api.put(endpoint, body, token),
  patch: (endpoint, body, token) => need().api.patch(endpoint, body, token),
  delete: (endpoint, token) => need().api.delete(endpoint, token),
};

export function refreshAccessToken(): Promise<string | null> {
  return need().refreshAccessToken();
}

export function useAccessToken(): string | null {
  return need().useAccessToken();
}

export function RichTextEditor(props: RichTextEditorProps) {
  const Editor = need().RichTextEditor;
  return <Editor {...props} />;
}

export function getHtmlCodeEditor(): ComponentType<HtmlCodeEditorProps> | undefined {
  return need().HtmlCodeEditor;
}

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// POST a multipart body with the current token, refreshing it once on a 401.
export async function uploadWithRefresh(url: string, formData: FormData, token: string): Promise<Response> {
  let res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData });
  if (res.status === 401) {
    const fresh = await refreshAccessToken();
    if (!fresh) throw new Error("Session expired");
    res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${fresh}` }, body: formData });
  }
  return res;
}

// Save to a lesson route (or one nested under it) with the method that
// builder's API expects.
export function updateAt(paths: { updateMethod: "patch" | "put" }, endpoint: string, body: unknown, token: string) {
  return paths.updateMethod === "patch" ? api.patch(endpoint, body, token) : api.put(endpoint, body, token);
}

export function updateLesson(paths: { lesson: string; updateMethod: "patch" | "put" }, body: unknown, token: string) {
  return updateAt(paths, paths.lesson, body, token);
}
