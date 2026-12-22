-- Data invariants that must hold even if application code has a bug. Re-runnable.

-- One active employment per person.
CREATE UNIQUE INDEX IF NOT EXISTS employment_one_active ON "Employment" ("userId") WHERE "endedAt" IS NULL;

ALTER TABLE "Employment" DROP CONSTRAINT IF EXISTS employment_dates_ok;
ALTER TABLE "Employment" ADD CONSTRAINT employment_dates_ok CHECK ("endedAt" IS NULL OR "endedAt" >= "hiredAt");

-- A role grant must carry exactly the ids its scope level requires.
ALTER TABLE "RoleAssignment" DROP CONSTRAINT IF EXISTS roleassignment_scope_ok;
ALTER TABLE "RoleAssignment" ADD CONSTRAINT roleassignment_scope_ok CHECK (
  ("scopeType" = 'GLOBAL'     AND "countryId" IS NULL     AND "regionId" IS NULL     AND "restaurantId" IS NULL) OR
  ("scopeType" = 'COUNTRY'    AND "countryId" IS NOT NULL AND "regionId" IS NULL     AND "restaurantId" IS NULL) OR
  ("scopeType" = 'REGION'     AND "countryId" IS NOT NULL AND "regionId" IS NOT NULL AND "restaurantId" IS NULL) OR
  ("scopeType" = 'RESTAURANT' AND "countryId" IS NOT NULL AND "regionId" IS NOT NULL AND "restaurantId" IS NOT NULL));

-- Employment.countryId must equal the restaurant's country (RLS relies on this denormalised column).
CREATE OR REPLACE FUNCTION employment_country_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT "countryId" FROM "Restaurant" WHERE "id" = NEW."restaurantId") IS DISTINCT FROM NEW."countryId" THEN
    RAISE EXCEPTION 'employment country does not match restaurant country';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS employment_country_guard ON "Employment";
CREATE TRIGGER employment_country_guard BEFORE INSERT OR UPDATE ON "Employment" FOR EACH ROW EXECUTE FUNCTION employment_country_guard();

-- The runtime role can NEVER create or promote an OWNER (only the seed/owner role can). Defence in depth against app bugs.
CREATE OR REPLACE FUNCTION roleassignment_no_owner_escalation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role" = 'OWNER' AND current_user = 'academy_app' THEN
    RAISE EXCEPTION 'OWNER role cannot be granted by the application';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS roleassignment_no_owner_escalation ON "RoleAssignment";
CREATE TRIGGER roleassignment_no_owner_escalation BEFORE INSERT OR UPDATE ON "RoleAssignment" FOR EACH ROW EXECUTE FUNCTION roleassignment_no_owner_escalation();

-- ───────── Stage 6: submitted attempts are immutable (score, answers, correctness) ─────────
CREATE OR REPLACE FUNCTION attempt_lock_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; aid text;
BEGIN
  IF TG_TABLE_NAME = 'QuizAttempt' THEN
    IF TG_OP = 'UPDATE' AND OLD."status" <> 'IN_PROGRESS' THEN RAISE EXCEPTION 'attempt % is closed', OLD."id" USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'AttemptQuestion' THEN
    aid := COALESCE(NEW."attemptId", OLD."attemptId");
  ELSE -- AttemptAnswerOption
    SELECT "attemptId" INTO aid FROM "AttemptQuestion" WHERE "id" = COALESCE(NEW."attemptQuestionId", OLD."attemptQuestionId");
  END IF;
  SELECT "status"::text INTO st FROM "QuizAttempt" WHERE "id" = aid;
  IF st IS NOT NULL AND st <> 'IN_PROGRESS' THEN RAISE EXCEPTION 'attempt % is closed', aid USING ERRCODE = '23514'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS quizattempt_lock ON "QuizAttempt";
CREATE TRIGGER quizattempt_lock BEFORE UPDATE ON "QuizAttempt" FOR EACH ROW EXECUTE FUNCTION attempt_lock_guard();
DROP TRIGGER IF EXISTS attemptquestion_lock ON "AttemptQuestion";
CREATE TRIGGER attemptquestion_lock BEFORE UPDATE ON "AttemptQuestion" FOR EACH ROW EXECUTE FUNCTION attempt_lock_guard();
DROP TRIGGER IF EXISTS attemptanswer_lock ON "AttemptAnswerOption";
CREATE TRIGGER attemptanswer_lock BEFORE INSERT OR UPDATE OR DELETE ON "AttemptAnswerOption" FOR EACH ROW EXECUTE FUNCTION attempt_lock_guard();

-- ───────── Stage 8: a completed or cancelled inspection (and its answers) is immutable ─────────
CREATE OR REPLACE FUNCTION inspection_lock_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; iid text;
BEGIN
  IF TG_TABLE_NAME = 'Inspection' THEN
    IF TG_OP = 'UPDATE' AND OLD."status" <> 'IN_PROGRESS' THEN RAISE EXCEPTION 'inspection % is closed', OLD."id" USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  iid := COALESCE(NEW."inspectionId", OLD."inspectionId");
  SELECT "status"::text INTO st FROM "Inspection" WHERE "id" = iid;
  IF st IS NOT NULL AND st <> 'IN_PROGRESS' THEN RAISE EXCEPTION 'inspection % is closed', iid USING ERRCODE = '23514'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS inspection_lock ON "Inspection";
CREATE TRIGGER inspection_lock BEFORE UPDATE ON "Inspection" FOR EACH ROW EXECUTE FUNCTION inspection_lock_guard();
DROP TRIGGER IF EXISTS inspectionresult_lock ON "InspectionItemResult";
CREATE TRIGGER inspectionresult_lock BEFORE INSERT OR UPDATE OR DELETE ON "InspectionItemResult" FOR EACH ROW EXECUTE FUNCTION inspection_lock_guard();

-- A verified corrective action is final; findings cannot be re-pointed to another restaurant.
CREATE OR REPLACE FUNCTION corrective_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'VERIFIED' THEN RAISE EXCEPTION 'corrective action % is verified', OLD."id" USING ERRCODE = '23514'; END IF;
  IF NEW."restaurantId" <> OLD."restaurantId" OR NEW."countryId" <> OLD."countryId" OR NEW."resultId" <> OLD."resultId" THEN RAISE EXCEPTION 'corrective action keys are immutable' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS corrective_lock ON "CorrectiveAction";
CREATE TRIGGER corrective_lock BEFORE UPDATE ON "CorrectiveAction" FOR EACH ROW EXECUTE FUNCTION corrective_guard();

-- ───────── Stage 7: practical results are immutable once the assessment is decided ─────────
CREATE OR REPLACE FUNCTION practical_result_lock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; aid text;
BEGIN
  aid := COALESCE(NEW."assessmentId", OLD."assessmentId");
  SELECT "status"::text INTO st FROM "PracticalAssessment" WHERE "id" = aid;
  IF st IS NOT NULL AND st <> 'ASSIGNED' THEN RAISE EXCEPTION 'practical assessment % is not open for changes', aid USING ERRCODE = '23514'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS practicalresult_lock ON "PracticalCriterionResult";
CREATE TRIGGER practicalresult_lock BEFORE INSERT OR UPDATE OR DELETE ON "PracticalCriterionResult" FOR EACH ROW EXECUTE FUNCTION practical_result_lock();
DROP TRIGGER IF EXISTS practicalevidence_lock ON "PracticalEvidence";
CREATE TRIGGER practicalevidence_lock BEFORE INSERT OR UPDATE OR DELETE ON "PracticalEvidence" FOR EACH ROW EXECUTE FUNCTION practical_result_lock();
