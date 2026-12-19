import type {
  AdminMaterialDetail,
  AdminMaterialUpsertPayload,
  AdminReviewsResponse,
  AdminUserUpdatePayload,
  AudioQualityMetrics,
  AuthTokensResponse,
  ExamSession,
  FlashcardStatsResponse,
  LibraryMaterialItem,
  LibraryMaterialsResponse,
  LibraryQueryParams,
  MaterialStatus,
  MeHistoryResponse,
  MeStatsResponse,
  SM2Rating,
  SessionDetailResponse,
  SessionSubmitResponse,
  SpeakingAnswerRecord,
  SpeakingDisconnectEvent,
  SpeakingSessionDetailResponse,
  TestDetail,
  TestSummary,
  UserPublic,
  VocabularyReviewResponse,
  VocabularyTopicSummary,
  VocabularyWord,
} from "@/types/ielts";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export const DEFAULT_USER_ID = "demo-user";

const ACCESS_TOKEN_KEY = "ielts_access_token";
const REFRESH_TOKEN_KEY = "ielts_refresh_token";

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthTokens(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

let inFlightRefresh: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  const refresh = getRefreshToken();
  if (!refresh) return null;

  if (!inFlightRefresh) {
    inFlightRefresh = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refresh }),
          cache: "no-store",
        });
        if (!res.ok) {
          clearAuthTokens();
          return null;
        }
        const data = (await res.json()) as AuthTokensResponse;
        setAuthTokens(data.access_token, data.refresh_token);
        return data.access_token;
      } catch {
        clearAuthTokens();
        return null;
      } finally {
        inFlightRefresh = null;
      }
    })();
  }

  return inFlightRefresh;
}

function isAuthEndpoint(path: string): boolean {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return (
    normalized.startsWith("/auth/login") ||
    normalized.startsWith("/auth/register") ||
    normalized.startsWith("/auth/refresh")
  );
}

async function parseErrorDetail(res: Response): Promise<string> {
  let detail = `Request failed (${res.status})`;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") {
      detail = body.detail;
    } else if (body?.detail) {
      detail = JSON.stringify(body.detail);
    } else if (body?.message) {
      detail = String(body.message);
    }
  } catch {
    // keep default detail
  }
  return detail;
}

export async function request<T>(
  path: string,
  init?: RequestInit,
  hasRetried = false
): Promise<T> {
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const token = getAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (res.status === 401 && !hasRetried && !isAuthEndpoint(path)) {
    const newAccess = await attemptTokenRefresh();
    if (newAccess) {
      return request<T>(path, init, true);
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }

  return res.json() as Promise<T>;
}

export async function getHealth(): Promise<{ status: string; service: string }> {
  return request("/health");
}

export async function listTests(): Promise<TestSummary[]> {
  return request<TestSummary[]>("/tests");
}

export async function getTest(
  testId: string,
  includeKey = false
): Promise<TestDetail> {
  const qs = includeKey ? "?include_key=true" : "";
  return request<TestDetail>(`/tests/${encodeURIComponent(testId)}${qs}`);
}

export async function createSession(
  testId: string,
  userId: string = DEFAULT_USER_ID,
  autoStart = true, mode="exam"
): Promise<ExamSession> {
  return request<ExamSession>("/sessions", {
    method: "POST",
    body: JSON.stringify({
      test_id: testId,
      user_id: userId,
      auto_start: autoStart,mode,
    }),
  });
}

export async function listSessions(
  userId: string = DEFAULT_USER_ID
): Promise<ExamSession[]> {
  return request<ExamSession[]>(
    `/sessions?user_id=${encodeURIComponent(userId)}`
  );
}

/**
 * Normalizes GET /api/v1/sessions/{session_id} so callers always receive
 * `{ session, test, scoring_run, result }` regardless of whether backend
 * nests `session` or flattens session fields at the root.
 */
export async function getSessionDetail(
  sessionId: string
): Promise<SessionDetailResponse> {
  const raw = await request<Record<string, unknown>>(
    `/sessions/${encodeURIComponent(sessionId)}`
  );

  if (raw.session && typeof raw.session === "object") {
    return raw as unknown as SessionDetailResponse;
  }

  const { test, scoring_run, result, ...sessionFields } = raw;
  return {
    session: sessionFields as unknown as ExamSession,
    test: test as unknown as TestDetail,
    scoring_run: (scoring_run as SessionDetailResponse["scoring_run"]) ?? null,
    result: (result as SessionDetailResponse["result"]) ?? null,
  };
}

export async function saveSessionAnswers(
  sessionId: string,
  payload: {
    answers?: Record<string, string>;
    writing_task1_text?: string;
    writing_task2_text?: string;
  }
): Promise<ExamSession> {
  return request<ExamSession>(
    `/sessions/${encodeURIComponent(sessionId)}/answers`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function submitSession(
  sessionId: string
): Promise<SessionSubmitResponse> {
  return request<SessionSubmitResponse>(
    `/sessions/${encodeURIComponent(sessionId)}/submit`,
    {
      method: "POST",
    }
  );
}

export async function listVocabularyTopics(
  userId: string = DEFAULT_USER_ID
): Promise<VocabularyTopicSummary[]> {
  return request<VocabularyTopicSummary[]>(
    `/vocabulary/topics?user_id=${encodeURIComponent(userId)}`
  );
}

export async function listVocabularyWords(params?: {
  topic?: string;
  target_band?: number | string;
  due_only?: boolean;
  user_id?: string;
}): Promise<VocabularyWord[]> {
  const search = new URLSearchParams();
  if (params?.topic && params.topic !== "All") {
    search.set("topic", params.topic);
  }
  if (params?.target_band && params.target_band !== "All") {
    search.set("target_band", String(params.target_band));
  }
  if (params?.due_only) {
    search.set("due_only", "true");
  }
  search.set("user_id", params?.user_id || DEFAULT_USER_ID);
  const qs = search.toString();
  return request<VocabularyWord[]>(`/vocabulary/words${qs ? `?${qs}` : ""}`);
}

export async function reviewVocabularyWord(
  wordId: string,
  rating: SM2Rating,
  userId: string = DEFAULT_USER_ID
): Promise<VocabularyReviewResponse> {
  return request<VocabularyReviewResponse>(
    `/vocabulary/words/${encodeURIComponent(wordId)}/review`,
    {
      method: "POST",
      body: JSON.stringify({
        rating,
        user_id: userId,
      }),
    }
  );
}

/* ===========================
 * Phase 2: Speaking API
 * =========================== */

export function resolveMediaUrl(path?: string | null): string | null {
  if (!path) return null;
  if (/^(https?:|blob:|data:)/i.test(path)) return path;
  try {
    const apiOrigin = new URL(API_BASE_URL).origin;
    return `${apiOrigin}${path.startsWith("/") ? path : `/${path}`}`;
  } catch {
    return path;
  }
}

export async function requestMultipart<T>(
  path: string,
  formData: FormData,
  hasRetried = false
): Promise<T> {
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const token = getAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    method: "POST",
    body: formData,
    headers,
    cache: "no-store",
  });

  if (res.status === 401 && !hasRetried && !isAuthEndpoint(path)) {
    const newAccess = await attemptTokenRefresh();
    if (newAccess) {
      return requestMultipart<T>(path, formData, true);
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }

  return res.json() as Promise<T>;
}

export async function getSpeakingSession(
  sessionId: string
): Promise<SpeakingSessionDetailResponse> {
  return request<SpeakingSessionDetailResponse>(
    `/speaking/sessions/${encodeURIComponent(sessionId)}`
  );
}

export async function checkSpeakingMic(
  sessionId: string,
  file: Blob,
  filename = "mic-check.webm"
): Promise<AudioQualityMetrics> {
  const formData = new FormData();
  formData.append("file", file, filename);
  return requestMultipart<AudioQualityMetrics>(
    `/speaking/sessions/${encodeURIComponent(sessionId)}/mic-check`,
    formData
  );
}

export async function uploadSpeakingAnswer(
  sessionId: string,
  params: {
    file: Blob;
    filename?: string;
    question_id: string;
    part: 1 | 2 | 3;
    started_at?: string | null;
    ended_at?: string | null;
    prep_duration_sec?: number;
    speaking_duration_sec?: number;
    replay_count?: number;
    disconnect_events?: SpeakingDisconnectEvent[];
  }
): Promise<SpeakingAnswerRecord> {
  const formData = new FormData();
  formData.append(
    "file",
    params.file,
    params.filename || `part${params.part}-${params.question_id}.webm`
  );
  formData.append("question_id", params.question_id);
  formData.append("part", String(params.part));
  if (params.started_at) formData.append("started_at", params.started_at);
  if (params.ended_at) formData.append("ended_at", params.ended_at);
  formData.append("prep_duration_sec", String(params.prep_duration_sec ?? 0));
  formData.append(
    "speaking_duration_sec",
    String(params.speaking_duration_sec ?? 0)
  );
  formData.append("replay_count", String(params.replay_count ?? 0));
  formData.append(
    "disconnect_events",
    JSON.stringify(params.disconnect_events ?? [])
  );

  return requestMultipart<SpeakingAnswerRecord>(
    `/speaking/sessions/${encodeURIComponent(sessionId)}/answers`,
    formData
  );
}

export async function submitSpeakingSession(
  sessionId: string,
  sync = false
): Promise<SpeakingSessionDetailResponse> {
  return request<SpeakingSessionDetailResponse>(
    `/speaking/sessions/${encodeURIComponent(sessionId)}/submit?sync=${sync ? "true" : "false"}`,
    { method: "POST" }
  );
}

/* ===========================
 * Phase 3: Library & Admin API
 * =========================== */

export async function listLibraryMaterials(
  params: LibraryQueryParams = {}
): Promise<LibraryMaterialsResponse> {
  const search = new URLSearchParams();
  if (params.q && params.q.trim()) search.set("q", params.q.trim());
  if (params.skill) search.set("skill", params.skill);
  if (params.level) search.set("level", params.level);
  if (params.exam_type) search.set("exam_type", params.exam_type);
  if (params.topic) search.set("topic", params.topic);
  if (params.completion_status) {
    search.set("completion_status", params.completion_status);
  }
  if (params.scope) search.set("scope", params.scope);
  if (params.sort) search.set("sort", params.sort);
  if (params.page) search.set("page", String(params.page));
  if (params.page_size) search.set("page_size", String(params.page_size));
  search.set("user_id", params.user_id || DEFAULT_USER_ID);
  const qs = search.toString();
  return request<LibraryMaterialsResponse>(
    `/library/materials${qs ? `?${qs}` : ""}`
  );
}

export async function getLibraryMaterial(
  id: string
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>(
    `/library/materials/${encodeURIComponent(id)}`
  );
}

export async function listAdminMaterials(params?: {
  q?: string;
  skill?: string;
  status?: string;
  exam_type?: string;
}): Promise<LibraryMaterialItem[]> {
  const search = new URLSearchParams();
  if (params?.q && params.q.trim()) search.set("q", params.q.trim());
  if (params?.skill) search.set("skill", params.skill);
  if (params?.status) search.set("status", params.status);
  if (params?.exam_type) search.set("exam_type", params.exam_type);
  const qs = search.toString();
  return request<LibraryMaterialItem[]>(
    `/admin/materials${qs ? `?${qs}` : ""}`
  );
}

export async function getAdminMaterial(
  id: string
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>(
    `/admin/materials/${encodeURIComponent(id)}`
  );
}

export async function createAdminMaterial(
  payload: AdminMaterialUpsertPayload
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>("/admin/materials", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminMaterial(
  id: string,
  payload: Partial<AdminMaterialUpsertPayload>
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>(
    `/admin/materials/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function toggleMaterialPublish(
  id: string,
  status: MaterialStatus
): Promise<LibraryMaterialItem> {
  return request<LibraryMaterialItem>(
    `/admin/materials/${encodeURIComponent(id)}/publish`,
    {
      method: "POST",
      body: JSON.stringify({ status }),
    }
  );
}

export async function deleteAdminMaterial(
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request<{ deleted: boolean; id: string }>(
    `/admin/materials/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    }
  );
}

export async function importAdminMaterialsJson(
  payload:
    | AdminMaterialUpsertPayload
    | { materials: AdminMaterialUpsertPayload[] }
): Promise<{ created_count: number; items: LibraryMaterialItem[] }> {
  return request<{ created_count: number; items: LibraryMaterialItem[] }>(
    "/admin/materials/import-json",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function uploadAdminAudio(
  file: File
): Promise<{ audio_url: string; filename: string }> {
  const formData = new FormData();
  formData.append("file", file, file.name);
  return requestMultipart<{ audio_url: string; filename: string }>(
    "/admin/materials/upload-audio",
    formData
  );
}

/* ===========================
 * Phase 4: Auth, My Materials & Admin Users
 * =========================== */

export async function registerUser(payload: {
  email: string;
  username: string;
  full_name?: string;
  password: string;
}): Promise<AuthTokensResponse> {
  const data = await request<AuthTokensResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAuthTokens(data.access_token, data.refresh_token);
  return data;
}

export async function loginUser(payload: {
  identifier: string;
  password: string;
}): Promise<AuthTokensResponse> {
  const data = await request<AuthTokensResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAuthTokens(data.access_token, data.refresh_token);
  return data;
}

export async function refreshAuthToken(
  refreshToken?: string
): Promise<AuthTokensResponse> {
  const token = refreshToken ?? getRefreshToken();
  if (!token) {
    throw new ApiError(401, "No refresh token available");
  }
  const data = await request<AuthTokensResponse>("/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refresh_token: token }),
  });
  setAuthTokens(data.access_token, data.refresh_token);
  return data;
}

export async function getMe(): Promise<UserPublic> {
  return request<UserPublic>("/auth/me");
}

export async function listMyMaterials(params?: {
  q?: string;
  skill?: string;
}): Promise<LibraryMaterialItem[]> {
  const search = new URLSearchParams();
  if (params?.q && params.q.trim()) search.set("q", params.q.trim());
  if (params?.skill) search.set("skill", params.skill);
  const qs = search.toString();
  return request<LibraryMaterialItem[]>(
    `/my-materials${qs ? `?${qs}` : ""}`
  );
}

export async function getMyMaterial(id: string): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>(
    `/my-materials/${encodeURIComponent(id)}`
  );
}

export async function createMyMaterial(
  payload: AdminMaterialUpsertPayload
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>("/my-materials", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateMyMaterial(
  id: string,
  payload: Partial<AdminMaterialUpsertPayload>
): Promise<AdminMaterialDetail> {
  return request<AdminMaterialDetail>(
    `/my-materials/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteMyMaterial(
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request<{ deleted: boolean; id: string }>(
    `/my-materials/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    }
  );
}

export async function importMyMaterialsJson(
  payload:
    | AdminMaterialUpsertPayload
    | { materials: AdminMaterialUpsertPayload[] }
): Promise<{ created_count: number; items: LibraryMaterialItem[] }> {
  return request<{ created_count: number; items: LibraryMaterialItem[] }>(
    "/my-materials/import-json",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function uploadMyAudio(
  file: File
): Promise<{ audio_url: string; filename: string }> {
  const formData = new FormData();
  formData.append("file", file, file.name);
  return requestMultipart<{ audio_url: string; filename: string }>(
    "/my-materials/upload-audio",
    formData
  );
}

export async function listAdminUsers(params?: {
  q?: string;
  is_active?: string | boolean;
  is_staff?: string | boolean;
}): Promise<UserPublic[]> {
  const search = new URLSearchParams();
  if (params?.q && params.q.trim()) search.set("q", params.q.trim());
  if (params?.is_active !== undefined && params.is_active !== "") {
    search.set("is_active", String(params.is_active));
  }
  if (params?.is_staff !== undefined && params.is_staff !== "") {
    search.set("is_staff", String(params.is_staff));
  }
  const qs = search.toString();
  return request<UserPublic[]>(`/admin/users${qs ? `?${qs}` : ""}`);
}

export async function updateAdminUser(
  userId: string,
  payload: AdminUserUpdatePayload
): Promise<UserPublic> {
  return request<UserPublic>(
    `/admin/users/${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

/* ===========================
 * Phase 5: Material Review Workflow
 * =========================== */

export async function submitMaterialForReview(
  id: string
): Promise<LibraryMaterialItem> {
  return request<LibraryMaterialItem>(
    `/my-materials/${encodeURIComponent(id)}/submit-review`,
    { method: "POST" }
  );
}

export async function withdrawMaterialReview(
  id: string
): Promise<LibraryMaterialItem> {
  return request<LibraryMaterialItem>(
    `/my-materials/${encodeURIComponent(id)}/withdraw-review`,
    { method: "POST" }
  );
}

export async function listAdminReviews(params?: {
  skill?: string;
  page?: number;
  page_size?: number;
}): Promise<AdminReviewsResponse> {
  const search = new URLSearchParams();
  if (params?.skill) search.set("skill", params.skill);
  if (params?.page) search.set("page", String(params.page));
  if (params?.page_size) search.set("page_size", String(params.page_size));
  const qs = search.toString();
  return request<AdminReviewsResponse>(
    `/admin/reviews${qs ? `?${qs}` : ""}`
  );
}

export async function approveAdminReview(
  id: string,
  isOfficial = false
): Promise<LibraryMaterialItem> {
  return request<LibraryMaterialItem>(
    `/admin/reviews/${encodeURIComponent(id)}/approve`,
    {
      method: "POST",
      body: JSON.stringify({ is_official: isOfficial }),
    }
  );
}

export async function rejectAdminReview(
  id: string,
  reason: string
): Promise<LibraryMaterialItem> {
  return request<LibraryMaterialItem>(
    `/admin/reviews/${encodeURIComponent(id)}/reject`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    }
  );
}

/* ===========================
 * Phase 6: Personal History, Stats & Flashcards
 * =========================== */

export async function getMyHistory(params?: {
  skill?: string;
  status?: string;
  page?: number;
  page_size?: number;
}): Promise<MeHistoryResponse> {
  const search = new URLSearchParams();
  if (params?.skill) search.set("skill", params.skill);
  if (params?.status) search.set("status", params.status);
  if (params?.page) search.set("page", String(params.page));
  if (params?.page_size) search.set("page_size", String(params.page_size));
  const qs = search.toString();
  return request<MeHistoryResponse>(`/me/history${qs ? `?${qs}` : ""}`);
}

export async function getMyStats(): Promise<MeStatsResponse> {
  return request<MeStatsResponse>("/me/stats");
}

export async function getDueFlashcards(params?: {
  topic?: string;
  target_band?: string | number;
  limit?: number;
}): Promise<VocabularyWord[]> {
  const search = new URLSearchParams();
  if (params?.topic && params.topic !== "All") {
    search.set("topic", params.topic);
  }
  if (params?.target_band && params.target_band !== "All") {
    search.set("target_band", String(params.target_band));
  }
  if (params?.limit) search.set("limit", String(params.limit));
  const qs = search.toString();
  return request<VocabularyWord[]>(`/flashcards/due${qs ? `?${qs}` : ""}`);
}

export async function reviewFlashcard(
  vocabId: string,
  rating: SM2Rating
): Promise<VocabularyReviewResponse> {
  return request<VocabularyReviewResponse>(
    `/flashcards/${encodeURIComponent(vocabId)}/review`,
    {
      method: "POST",
      body: JSON.stringify({ rating }),
    }
  );
}

export async function getFlashcardStats(): Promise<FlashcardStatsResponse> {
  return request<FlashcardStatsResponse>("/flashcards/stats");
}

export interface Mistake {
  id:string; session:string; task:number; category:string; before:string; after:string;
  original:string; replacement:string; why:string; done?:boolean; saved?:boolean; tries?:number; date:string;
}
export interface Notebook {
  trends:{category:string;current:number;previous:number}[]; window:number; items:Mistake[]; attempts:number; priorities:[string,number][]; bands:number[];
}
export const getNotebook=()=>request<Notebook>("/me/writing/notebook");
export const changeReview=(id:string, update:{answer?:string;saved?:boolean;reset?:boolean})=>
  request<Partial<Mistake>>("/me/writing/review/"+id,{method:"PUT",body:JSON.stringify(update)});
export const tutorText=(session:string,task:number,kind:"sample"|"upgrade")=>
  request<{text:string;cached:boolean}>(`/me/writing/${session}/${task}/${kind}`,{method:"POST"});

type Revision={version:string;text:string;date?:string};
export type SkillData={versions:Revision[];provider:string;usage:Record<string,number>};
export const getSkill=(n:number)=>request<SkillData>("/admin/skills/"+n);
export const publishSkill=(n:number,text:string,previous:string)=>request<Revision>("/admin/skills/"+n,{method:"POST",body:JSON.stringify({text,previous})});
