import { z } from "zod";
import {
  applyCaptionChecks,
  captionCoreSchema,
  captionSegmentSchema,
  LIMITS,
  type CaptionSegment,
} from "./caption";
import { isSupportedLanguage } from "./languages";

/**
 * The public API contract shared by the Worker and the extension.
 *
 * JSON bodies and responses use camelCase (the same shape as the TypeScript
 * models); query parameters are camelCase too. Keeping one spelling avoids a
 * mapping layer on both sides.
 */

export const API_PREFIX = "/v1";

export const CAPTION_STATUSES = ["pending", "published", "hidden", "removed"] as const;
export type CaptionStatus = (typeof CAPTION_STATUSES)[number];

export const USER_KINDS = ["anon", "google"] as const;
export type UserKind = (typeof USER_KINDS)[number];

/** Anonymous identity header. The value is a client-generated uuid. */
export const ANON_ID_HEADER = "X-Anon-Id";

/** Reports needed before a caption is hidden automatically. */
export const REPORT_HIDE_THRESHOLD = 5;

export const QUOTAS = {
  submitPerHour: 5,
  editPerHour: 10,
  votePerHour: 100,
  reportPerHour: 20,
} as const;

export const READ_LIMITS = {
  defaultLimit: 5,
  maxLimit: 20,
  leaderboardLimit: 100,
} as const;

export const reportReasonSchema = z.string().trim().min(3).max(500);
export const voteValueSchema = z.union([z.literal(-1), z.literal(1)]);
export const anonIdSchema = z.uuid();

export const createCaptionSchema = captionCoreSchema
  .extend({
    language: z
      .string()
      .min(2)
      .max(LIMITS.maxLanguageChars)
      .refine((code) => isSupportedLanguage(code), "unsupported language"),
  })
  .superRefine(applyCaptionChecks);

export const updateCaptionSchema = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.maxTitleChars).optional(),
    segments: z.array(captionSegmentSchema).min(1).max(LIMITS.maxSegments),
  })
  .superRefine(applyCaptionChecks);

export const createVoteSchema = z.object({ value: voteValueSchema });
export const createReportSchema = z.object({ reason: reportReasonSchema });

export const moderationActionSchema = z.object({
  captionId: z.string().min(1).max(64),
  action: z.enum(["approve", "reject", "hide", "restore"]),
  note: z.string().trim().max(500).optional(),
});

export const authTokenSchema = z.object({
  code: z.string().min(10).max(200),
  verifier: z.string().min(20).max(200),
});

export interface CaptionSummary {
  id: string;
  videoId: string;
  language: string;
  title: string | null;
  lineCount: number;
  durationMs: number;
  upvotes: number;
  downvotes: number;
  score: number;
  reports: number;
  status: CaptionStatus;
  authorId: string;
  authorName: string | null;
  createdAt: string;
  updatedAt: string;
  /** The requesting user's vote, if any. */
  myVote: -1 | 1 | null;
  /** True when the requesting user owns the caption. */
  mine: boolean;
}

export interface CaptionDetail extends CaptionSummary {
  segments: CaptionSegment[];
}

export interface UserProfile {
  id: string;
  kind: UserKind;
  username: string | null;
  reputation: number;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string | null;
  reputation: number;
}

export interface CaptionsResponse {
  captions: CaptionSummary[];
}

export interface CaptionResponse {
  caption: CaptionDetail;
}

export interface CaptionMutationResponse {
  caption: CaptionDetail;
}

export interface VoteResponse {
  caption: Pick<CaptionSummary, "id" | "upvotes" | "downvotes" | "score">;
  vote: -1 | 1 | null;
}

export interface ReportResponse {
  reports: number;
  status: CaptionStatus;
  hidden: boolean;
}

export interface LanguagesResponse {
  languages: string[];
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  updatedAt: string | null;
}

export interface UserResponse {
  user: UserProfile;
}

export interface HealthResponse {
  ok: true;
  version: string;
  environment: string;
  database: "ok" | "error";
}

export interface AuthSessionResponse {
  user: UserProfile;
  expiresAt: string;
}

export interface AuthTokenResponse {
  token: string;
  expiresAt: string;
  user: UserProfile;
}

export interface ApiErrorBody {
  error: string;
  code: string;
}

export type ApiSuccess<T> = {
  ok: true;
  data: T;
  /** True when a cached response was used after a network/API failure. */
  stale?: boolean;
};

export type ApiFailure = {
  ok: false;
  error: ApiErrorBody;
};

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;
