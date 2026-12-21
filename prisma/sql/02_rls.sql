-- Row-Level Security = hard country boundary enforced by PostgreSQL itself.
-- Per request the app runs:  SELECT set_config('app.is_global','on|off',true), set_config('app.country_ids','id1,id2',true)
-- Missing/empty settings => no rows (fail closed).

CREATE OR REPLACE FUNCTION app_country_visible(cid text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('app.is_global', true), 'off') = 'on'
      OR (cid IS NOT NULL
          AND cid = ANY (string_to_array(COALESCE(NULLIF(current_setting('app.country_ids', true), ''), '-'), ',')))
$$;

-- Tables whose row has a country column. (Stage 3+ extends this list as tables get used.)
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
      ('Region','countryId'), ('Restaurant','countryId'), ('Employment','countryId'),
      ('PracticalAssessment','countryId'), ('Inspection','countryId'), ('CorrectiveAction','countryId'),
      ('RoleAssignment','countryId')
  ) AS v(tbl, col)
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS country_isolation ON %I', t.tbl);
    EXECUTE format('CREATE POLICY country_isolation ON %I USING (app_country_visible(%I::text)) WITH CHECK (app_country_visible(%I::text))', t.tbl, t.col, t.col);
  END LOOP;
END $$;

-- Country itself: visible by id.
ALTER TABLE "Country" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS country_isolation ON "Country";
CREATE POLICY country_isolation ON "Country" USING (app_country_visible("id"::text)) WITH CHECK (app_country_visible("id"::text));

-- AuditLog: readable only inside the caller's countries (global-scope users see everything).
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS country_isolation ON "AuditLog";
CREATE POLICY country_isolation ON "AuditLog" FOR SELECT USING (app_country_visible("countryId"::text));

-- NOTE: "User", "Session", "LoginAttempt", "UserInvite", "TwoFactorSecret" are deliberately WITHOUT RLS:
-- authentication must look users up before any scope exists. Their isolation is enforced in the service layer
-- (users are only listed through RoleAssignment/Employment joins, which ARE under RLS).
-- RoleAssignment has a nullable countryId: GLOBAL grants have NULL and are only visible to global-scope callers.
-- The login path reads grants with a dedicated SECURITY DEFINER function:
CREATE OR REPLACE FUNCTION auth_grants_for_user(uid text)
RETURNS TABLE(role text, scope_type text, country_id text, region_id text, restaurant_id text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT "role"::text, "scopeType"::text, "countryId", "regionId", "restaurantId"
  FROM "RoleAssignment" WHERE "userId" = uid AND "revokedAt" IS NULL
$$;
REVOKE ALL ON FUNCTION auth_grants_for_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_grants_for_user(text) TO academy_app;
