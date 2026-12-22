-- Least privilege for the runtime role. Re-runnable.
GRANT USAGE ON SCHEMA public TO academy_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO academy_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO academy_app;

-- AuditLog: the app can only READ (rows are written exclusively through audit_append()).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM academy_app;
GRANT SELECT ON "AuditLog" TO academy_app;
-- FreezeEvent: append-only for the app.
REVOKE UPDATE, DELETE, TRUNCATE ON "FreezeEvent" FROM academy_app;
-- Learning history is never deleted by the app (archive instead).
-- PracticalCriterionResult keeps DELETE so a trainer can re-evaluate after "send back"; 04_invariants.sql locks it once decided.
-- AttemptAnswerOption keeps DELETE so a learner can change an answer while the attempt is open;
-- 04_invariants.sql makes it (and the attempt itself) immutable once submitted.
REVOKE DELETE, TRUNCATE ON "QuizAttempt", "AttemptQuestion", "Certificate",
  "PracticalAssessment", "Employment", "StandardApproval", "Inspection",
  "InspectionItemResult", "CorrectiveAction", "LoginAttempt" FROM academy_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO academy_app;
