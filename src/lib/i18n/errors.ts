import type { Lang } from "./config.ts";
import { t, type MsgKey } from "./messages.ts";

/** API error code -> translated message key. A unit test makes sure every AppError code in the source is listed here. */
export const ERROR_KEYS: Record<string, MsgKey> = {
  country_exists: "err.exists", region_exists: "err.exists", restaurant_code_exists: "err.exists", username_taken: "err.exists",
  country_has_active_restaurants: "err.has_active", region_has_active_restaurants: "err.has_active", restaurant_has_active_staff: "err.has_active",
  validation_error: "err.invalid", invalid_restaurant_code: "err.invalid", invalid_invite: "err.invalid", reason_required: "err.invalid", country_required: "err.invalid",
  weak_password: "err.weak", password_reused: "err.weak",
  forbidden: "err.forbidden", session_incomplete: "err.forbidden", wrong_session_state: "err.forbidden", mfa_not_required: "err.forbidden", mfa_not_configured: "err.forbidden", mfa_already_enabled: "err.forbidden", password_change_required: "err.forbidden", enrollment_not_started: "err.forbidden",
  service_frozen: "err.frozen", country_frozen: "err.frozen",
  not_found: "err.not_found", country_not_available: "err.not_found", region_not_available: "err.not_found",
  bad_csrf: "err.session", unauthorized: "err.session", bad_origin: "err.session",
  rate_limited: "err.rate",
  already_archived: "err.already", not_archived: "err.already", restaurant_archived: "err.already",
  invalid_credentials: "err.credentials",
  invalid_code: "err.code",
  hierarchy_violation: "err.hierarchy", self_modification: "err.self", no_active_employment: "err.no_employment",
  already_in_state: "err.state", same_restaurant: "err.state", user_archived: "err.state", user_not_archived: "err.state", no_pending_invite: "err.state",
  position_not_found: "err.not_found", invalid_date: "err.invalid",
  invalid_blocks: "err.invalid", bad_transition: "err.state", four_eyes: "err.forbidden", fallback_missing: "err.invalid", fallback_unreviewed: "err.invalid",
  storage_not_configured: "common.error", lesson_locked: "err.forbidden", too_fast: "err.state", upload_rejected: "err.invalid", upload_token_invalid: "err.invalid", cycle: "err.invalid", not_editable: "err.state", slug_exists: "err.exists",
  quiz_empty: "err.state", invalid_answer: "err.invalid", invalid_question: "err.invalid", attempt_expired: "err.state", attempt_closed: "err.state", no_attempts_left: "err.state", cooldown: "err.rate", course_incomplete: "err.forbidden",
  invalid_results: "err.invalid", self_assessment: "err.forbidden", evidence_required: "err.invalid",
  internal_error: "common.error",
};

export const errorDict = (lang: Lang): Record<string, string> =>
  Object.fromEntries(Object.entries(ERROR_KEYS).map(([code, key]) => [code, t(lang, key)]));
